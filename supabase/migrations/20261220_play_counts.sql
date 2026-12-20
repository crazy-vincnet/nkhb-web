-- Play counts for today's broadcast (audio_tracks) and program episodes.
-- Counted through /api/engage (service role) like views: one play per IP per target per day (KST).

ALTER TABLE public.audio_tracks ADD COLUMN IF NOT EXISTS play_count INT NOT NULL DEFAULT 0;
ALTER TABLE public.program_episodes ADD COLUMN IF NOT EXISTS play_count INT NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.program_plays (
    target_type TEXT NOT NULL CHECK (target_type IN ('episode', 'track')),
    target_id UUID NOT NULL,
    ip_hash TEXT NOT NULL,
    day DATE NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Seoul')::date,
    PRIMARY KEY (target_type, target_id, ip_hash, day)
);
-- RLS on, no policies: only the service role (via the function below) touches it.
ALTER TABLE public.program_plays ENABLE ROW LEVEL SECURITY;

-- Returns { ok, play_count } or { ok:false, error }.
CREATE OR REPLACE FUNCTION public.record_play(p_target_type TEXT, p_target_id UUID, p_ip_hash TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_tbl TEXT;
    v_plays INT;
    v_rows INT;
BEGIN
    IF p_target_type = 'episode' THEN v_tbl := 'program_episodes';
    ELSIF p_target_type = 'track' THEN v_tbl := 'audio_tracks';
    ELSE RETURN jsonb_build_object('ok', false, 'error', 'bad_target');
    END IF;

    EXECUTE format('SELECT play_count FROM %I WHERE id = $1 AND is_active', v_tbl) INTO v_plays USING p_target_id;
    IF v_plays IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'not_found'); END IF;

    -- Same rate limit as likes/views: 30 writes / minute / IP.
    DELETE FROM engage_hits WHERE at < now() - interval '10 minutes';
    IF (SELECT count(*) FROM engage_hits WHERE ip_hash = p_ip_hash AND at > now() - interval '1 minute') >= 30 THEN
        RETURN jsonb_build_object('ok', false, 'error', 'rate_limited');
    END IF;
    INSERT INTO engage_hits(ip_hash) VALUES (p_ip_hash);

    INSERT INTO program_plays(target_type, target_id, ip_hash)
    VALUES (p_target_type, p_target_id, p_ip_hash) ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows > 0 THEN
        EXECUTE format('UPDATE %I SET play_count = play_count + 1 WHERE id = $1 RETURNING play_count', v_tbl)
            INTO v_plays USING p_target_id;
    END IF;

    RETURN jsonb_build_object('ok', true, 'play_count', v_plays);
END;
$$;
REVOKE ALL ON FUNCTION public.record_play(TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_play(TEXT, UUID, TEXT) TO service_role;
