-- Follow-up to 20261218_programs.sql (review fixes). Run in the Supabase SQL editor.
--
-- Shared IPs (mobile carrier CGNAT, church/office wifi) made "one like per IP" block real users.
-- New rule: one like per device (signed cookie), plus at most 5 likes per IP per target,
-- so cookie-clearing from one network is still capped. liked / unlike match the device only.

DROP INDEX IF EXISTS public.uq_program_likes_ip;
CREATE INDEX IF NOT EXISTS idx_program_likes_ip ON public.program_likes(target_type, target_id, ip_hash);
CREATE INDEX IF NOT EXISTS idx_engage_hits_at ON public.engage_hits(at);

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
        IF NOT EXISTS (SELECT 1 FROM program_likes WHERE target_type = p_target_type AND target_id = p_target_id AND device_id = p_device_id)
           AND (SELECT count(*) FROM program_likes WHERE target_type = p_target_type AND target_id = p_target_id AND ip_hash = p_ip_hash) >= 5 THEN
            RETURN jsonb_build_object('ok', false, 'error', 'ip_limit');
        END IF;
        INSERT INTO program_likes(target_type, target_id, ip_hash, device_id)
        VALUES (p_target_type, p_target_id, p_ip_hash, p_device_id) ON CONFLICT DO NOTHING;
        GET DIAGNOSTICS v_rows = ROW_COUNT;
        IF v_rows > 0 THEN
            EXECUTE format('UPDATE %I SET like_count = like_count + 1 WHERE id = $1 RETURNING like_count', v_tbl)
                INTO v_likes USING p_target_id;
        END IF;
    ELSIF p_action = 'unlike' THEN
        DELETE FROM program_likes
        WHERE target_type = p_target_type AND target_id = p_target_id AND device_id = p_device_id;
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
        WHERE target_type = p_target_type AND target_id = p_target_id AND device_id = p_device_id
    ) INTO v_liked;

    RETURN jsonb_build_object('ok', true, 'liked', v_liked, 'like_count', v_likes, 'view_count', v_views);
END;
$$;
REVOKE ALL ON FUNCTION public.record_engagement(TEXT, TEXT, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_engagement(TEXT, TEXT, UUID, TEXT, TEXT) TO service_role;

-- Which of these targets has this device liked? (episode hearts on page load)
CREATE OR REPLACE FUNCTION public.liked_targets(p_target_type TEXT, p_ids UUID[], p_device_id TEXT)
RETURNS UUID[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(array_agg(target_id), '{}')
    FROM program_likes
    WHERE target_type = p_target_type AND target_id = ANY(p_ids) AND device_id = p_device_id;
$$;
REVOKE ALL ON FUNCTION public.liked_targets(TEXT, UUID[], TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.liked_targets(TEXT, UUID[], TEXT) TO service_role;
