-- Programs (Netflix-style catalogue) + episodes + abuse-resistant views/likes.
-- Run in the Supabase SQL editor.

-- 1. Programs
CREATE TABLE IF NOT EXISTS public.programs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
    title_ko TEXT NOT NULL,
    title_en TEXT NOT NULL DEFAULT '',
    description_ko TEXT NOT NULL DEFAULT '',
    description_en TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT '',
    host TEXT NOT NULL DEFAULT '',
    thumbnail_url TEXT,          -- card image (16:9)
    banner_url TEXT,             -- wide hero image
    is_featured BOOLEAN NOT NULL DEFAULT false,
    is_active BOOLEAN NOT NULL DEFAULT true,
    "order" INT NOT NULL DEFAULT 0,
    view_count INT NOT NULL DEFAULT 0,
    like_count INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Episodes (no audio for now)
CREATE TABLE IF NOT EXISTS public.program_episodes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    program_id UUID NOT NULL REFERENCES public.programs(id) ON DELETE CASCADE,
    episode_no INT NOT NULL,
    title_ko TEXT NOT NULL,
    title_en TEXT NOT NULL DEFAULT '',
    description_ko TEXT NOT NULL DEFAULT '',
    description_en TEXT NOT NULL DEFAULT '',
    thumbnail_url TEXT,
    aired_at DATE,
    is_active BOOLEAN NOT NULL DEFAULT true,
    view_count INT NOT NULL DEFAULT 0,
    like_count INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (program_id, episode_no)
);
CREATE INDEX IF NOT EXISTS idx_program_episodes_program ON public.program_episodes(program_id);

ALTER TABLE public.programs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.program_episodes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read active programs" ON public.programs;
CREATE POLICY "Public can read active programs" ON public.programs
    FOR SELECT USING (is_active OR public.is_admin());
DROP POLICY IF EXISTS "Admins manage programs" ON public.programs;
CREATE POLICY "Admins manage programs" ON public.programs
    FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Public can read active episodes" ON public.program_episodes;
CREATE POLICY "Public can read active episodes" ON public.program_episodes
    FOR SELECT USING (is_active OR public.is_admin());
DROP POLICY IF EXISTS "Admins manage episodes" ON public.program_episodes;
CREATE POLICY "Admins manage episodes" ON public.program_episodes
    FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- 3. Engagement log. Only the server (/api/engage, service role) writes here.
--    ip_hash = sha256(salt + ip): raw IPs are never stored.
--    device_id = random id in an httpOnly cookie set by the server.
CREATE TABLE IF NOT EXISTS public.program_likes (
    target_type TEXT NOT NULL CHECK (target_type IN ('program', 'episode')),
    target_id UUID NOT NULL,
    ip_hash TEXT NOT NULL,
    device_id TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- One like per target per IP AND per device (either match blocks a second like).
CREATE UNIQUE INDEX IF NOT EXISTS uq_program_likes_ip ON public.program_likes(target_type, target_id, ip_hash);
CREATE UNIQUE INDEX IF NOT EXISTS uq_program_likes_device ON public.program_likes(target_type, target_id, device_id);

CREATE TABLE IF NOT EXISTS public.program_views (
    target_type TEXT NOT NULL CHECK (target_type IN ('program', 'episode')),
    target_id UUID NOT NULL,
    ip_hash TEXT NOT NULL,
    day DATE NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Seoul')::date,
    PRIMARY KEY (target_type, target_id, ip_hash, day)  -- one view per IP per target per day
);

-- Rolling log for rate limiting (pruned inside the function).
CREATE TABLE IF NOT EXISTS public.engage_hits (
    ip_hash TEXT NOT NULL,
    at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_engage_hits ON public.engage_hits(ip_hash, at);

-- RLS on, no policies: anon/authenticated cannot read or write these tables.
ALTER TABLE public.program_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.program_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.engage_hits ENABLE ROW LEVEL SECURITY;

-- 4. Single entry point used by /api/engage (service role only).
--    p_action: 'view' | 'like' | 'unlike' | 'status'
--    Returns { ok, liked, like_count, view_count } or { ok:false, error }.
CREATE OR REPLACE FUNCTION public.record_engagement(
    p_action TEXT, p_target_type TEXT, p_target_id UUID, p_ip_hash TEXT, p_device_id TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_tbl TEXT;
    v_liked BOOLEAN;
    v_likes INT;
    v_views INT;
    v_rows INT;
BEGIN
    IF p_target_type = 'program' THEN v_tbl := 'programs';
    ELSIF p_target_type = 'episode' THEN v_tbl := 'program_episodes';
    ELSE RETURN jsonb_build_object('ok', false, 'error', 'bad_target');
    END IF;

    EXECUTE format('SELECT like_count, view_count FROM %I WHERE id = $1 AND is_active', v_tbl)
        INTO v_likes, v_views USING p_target_id;
    IF v_likes IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'not_found'); END IF;

    IF p_action <> 'status' THEN
        -- Rate limit: 30 writes / minute / IP.
        DELETE FROM engage_hits WHERE at < now() - interval '10 minutes';
        IF (SELECT count(*) FROM engage_hits WHERE ip_hash = p_ip_hash AND at > now() - interval '1 minute') >= 30 THEN
            RETURN jsonb_build_object('ok', false, 'error', 'rate_limited');
        END IF;
        INSERT INTO engage_hits(ip_hash) VALUES (p_ip_hash);
    END IF;

    IF p_action = 'view' THEN
        INSERT INTO program_views(target_type, target_id, ip_hash)
        VALUES (p_target_type, p_target_id, p_ip_hash) ON CONFLICT DO NOTHING;
        GET DIAGNOSTICS v_rows = ROW_COUNT;
        IF v_rows > 0 THEN
            EXECUTE format('UPDATE %I SET view_count = view_count + 1 WHERE id = $1 RETURNING view_count', v_tbl)
                INTO v_views USING p_target_id;
        END IF;
    ELSIF p_action = 'like' THEN
        INSERT INTO program_likes(target_type, target_id, ip_hash, device_id)
        VALUES (p_target_type, p_target_id, p_ip_hash, p_device_id) ON CONFLICT DO NOTHING;
        GET DIAGNOSTICS v_rows = ROW_COUNT;
        IF v_rows > 0 THEN
            EXECUTE format('UPDATE %I SET like_count = like_count + 1 WHERE id = $1 RETURNING like_count', v_tbl)
                INTO v_likes USING p_target_id;
        END IF;
    ELSIF p_action = 'unlike' THEN
        DELETE FROM program_likes
        WHERE target_type = p_target_type AND target_id = p_target_id
          AND (ip_hash = p_ip_hash OR device_id = p_device_id);
        GET DIAGNOSTICS v_rows = ROW_COUNT;
        IF v_rows > 0 THEN
            EXECUTE format('UPDATE %I SET like_count = GREATEST(like_count - $2, 0) WHERE id = $1 RETURNING like_count', v_tbl)
                INTO v_likes USING p_target_id, v_rows;
        END IF;
    ELSIF p_action <> 'status' THEN
        RETURN jsonb_build_object('ok', false, 'error', 'bad_action');
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM program_likes
        WHERE target_type = p_target_type AND target_id = p_target_id
          AND (ip_hash = p_ip_hash OR device_id = p_device_id)
    ) INTO v_liked;

    RETURN jsonb_build_object('ok', true, 'liked', v_liked, 'like_count', v_likes, 'view_count', v_views);
END;
$$;
REVOKE ALL ON FUNCTION public.record_engagement(TEXT, TEXT, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_engagement(TEXT, TEXT, UUID, TEXT, TEXT) TO service_role;

-- 5. Menu: "참여·후원" dropdown placed before "프로그램", then "방송듣기".
--    Moves the existing top-level "참여 안내" (/#guide) and "후원하기" (/#support) under it.
DO $$
DECLARE v_join UUID; v_base INT;
BEGIN
    IF EXISTS (SELECT 1 FROM public.menu_items WHERE path = '/programs') THEN RETURN; END IF;

    SELECT COALESCE(MAX("order"), 0) INTO v_base FROM public.menu_items
    WHERE parent_id IS NULL AND path NOT IN ('/#guide', '/#support', '/listen');

    INSERT INTO public.menu_items (label_ko, label_en, path, "order")
    VALUES ('참여·후원', 'Get Involved', '#', v_base + 1) RETURNING id INTO v_join;

    UPDATE public.menu_items SET parent_id = v_join, "order" = 1 WHERE path = '/#guide' AND parent_id IS NULL;
    UPDATE public.menu_items SET parent_id = v_join, "order" = 2 WHERE path = '/#support' AND parent_id IS NULL;

    INSERT INTO public.menu_items (label_ko, label_en, path, "order") VALUES ('프로그램', 'Programs', '/programs', v_base + 2);
    UPDATE public.menu_items SET "order" = v_base + 3 WHERE path = '/listen' AND parent_id IS NULL;
END $$;

-- 6. Home slider: insert "programs" right after "today_radio" on an already-saved layout.
DO $$
DECLARE v_pos INT;
BEGIN
    SELECT COALESCE((SELECT i FROM jsonb_array_elements_text(style_props->'order') WITH ORDINALITY AS t(k, i) WHERE k = 'today_radio'), 1)
    INTO v_pos FROM public.content WHERE key = 'page_layout_home';

    UPDATE public.content
    SET style_props = jsonb_insert(style_props, ARRAY['order', v_pos::text], '"programs"')
    WHERE key = 'page_layout_home'
      AND jsonb_typeof(style_props->'order') = 'array'
      AND NOT (style_props->'order') ? 'programs';
EXCEPTION WHEN others THEN
    RAISE NOTICE 'Layout not updated (%); add "programs" from the admin Content page.', SQLERRM;
END $$;
