-- Move program episode posts (nkhb_posts, post_type='audio') into program_episodes.
-- Idempotent: source_post_id is unique, re-running skips rows already moved.
-- nkhb_posts is left untouched.

-- 1. Episodes need the audio + script the posts carry.
ALTER TABLE public.program_episodes
    ADD COLUMN IF NOT EXISTS audio_url TEXT,
    ADD COLUMN IF NOT EXISTS content_ko TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS content_en TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS source_post_id UUID UNIQUE REFERENCES public.nkhb_posts(id) ON DELETE SET NULL;

-- 2. Programs that only existed as board categories.
INSERT INTO public.programs (slug, title_ko, title_en, "order", is_active)
VALUES
    ('topic-news',      '주제뉴스',          'Topic News',                16, true),
    ('world-today',     '세계는 지금',        'The World Today',           17, true),
    ('southern-cities', '남쪽 도시 이야기',   'Stories of Southern Cities', 18, true)
ON CONFLICT (slug) DO NOTHING;

-- 3. Copy posts. Category names vary in spacing/English suffix, so match by Korean prefix.
WITH src AS (
    SELECT p.*,
        coalesce(p.title_ko, p.title, '') AS t,
        CASE
            WHEN p.category LIKE '놀라운 남조선%'   THEN 'amazing-south-korea'
            WHEN p.category LIKE '통일이야기%'      THEN 'one-korea'
            WHEN p.category LIKE '자유시리즈%'      THEN 'freedom-series'
            WHEN p.category LIKE '통일 대한민국%'   THEN 'dreaming-of-reunified-korea'
            WHEN p.category LIKE '마음의 쉼표%'     THEN 'music-pause'
            WHEN p.category LIKE '케네스%'          THEN 'kenneth-bae-song-story'
            WHEN p.category LIKE '혹시 북에서%'     THEN 'from-the-north'
            WHEN p.category LIKE '써니%'            THEN 'sunnys-healing'
            WHEN p.category LIKE '동문서답%'        THEN 'dongmun-seodap'
            WHEN p.category LIKE '건강상식%'        THEN 'health-medicine'
            WHEN p.category LIKE '주제뉴스%'        THEN 'topic-news'
            WHEN p.category LIKE '세계는 지금%'     THEN 'world-today'
            WHEN p.category LIKE '남쪽 도시%'       THEN 'southern-cities'
        END AS slug
    FROM public.nkhb_posts p
    WHERE p.post_type = 'audio'
),
numbered AS (
    SELECT src.*,
        CASE
            -- Source typo: second "음악 한 곡 35" (aired 12-14) is really #36.
            WHEN src.id = '40f2d641-6653-4f43-9d3d-12c7d885554a' THEN 36
            ELSE coalesce(
                (regexp_match(src.t, '(\d+)\s*(편|화|회)'))[1],
                (regexp_match(src.t, '\s(\d+)\s*[-–:]'))[1],
                (regexp_match(coalesce(src.title_en, ''), '#\s*(\d+)'))[1]
            )::int
        END AS ep_no,
        -- "놀라운 남조선 이야기 3편 : 자동차가…" -> "자동차가…"; keep full title if nothing follows.
        -- No lazy .*? here: in Postgres it makes the whole regex lazy, so \d+ grabs one digit.
        nullif(regexp_replace(regexp_replace(src.t, '^\D*\d+\s*(편|화|회)?\s*[-–:]?', ''),
            '^[\s\u00a0]+|[\s\u00a0]+$', '', 'g'), '') AS sub_ko,
        nullif(regexp_replace(regexp_replace(coalesce(src.title_en, ''), '^\D*\d+\s*[-–:]?', ''),
            '^[\s\u00a0]+|[\s\u00a0]+$', '', 'g'), '') AS sub_en
    FROM src
)
INSERT INTO public.program_episodes
    (program_id, episode_no, title_ko, title_en, content_ko, content_en,
     audio_url, aired_at, is_active, source_post_id, created_at)
SELECT pr.id, n.ep_no,
    coalesce(n.sub_ko, btrim(n.t, E' \t\u00a0')),
    coalesce(n.sub_en, btrim(coalesce(n.title_en, ''), E' \t\u00a0')),
    coalesce(nullif(n.content_ko, ''), n.content, ''),
    coalesce(n.content_en, ''),
    nullif(n.audio_url, ''),
    n.created_at::date,
    coalesce(n.is_approved, true),
    n.id,
    n.created_at
FROM numbered n
JOIN public.programs pr ON pr.slug = n.slug
WHERE n.ep_no IS NOT NULL
ON CONFLICT DO NOTHING;
