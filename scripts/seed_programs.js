// Test data for the programs feature. All slugs start with "test-".
//   node scripts/seed_programs.js          -> insert (re-run safe: replaces test- rows)
//   node scripts/seed_programs.js --clean  -> delete all test- programs (episodes cascade)
import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';

dotenv.config();
const { VITE_SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
if (!url || !key) { console.error('VITE_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing in .env'); process.exit(1); }
const db = createClient(url, key, { auth: { persistSession: false } });

const img = (seed, w, h) => `https://picsum.photos/seed/nkhb-${seed}/${w}/${h}`;

const PROGRAMS = [
    ['morning-hope', '희망의 아침', 'Morning of Hope', '말씀', '김은혜 목사', '하루를 여는 짧은 말씀과 기도. 북녘 동포들에게 소망의 메시지를 전합니다.', true],
    ['bible-story', '성경 이야기', 'Bible Stories', '말씀', '이요한 전도사', '창세기부터 요한계시록까지, 성경 속 인물과 사건을 쉽고 재미있게 들려드립니다.', false],
    ['world-news', '세상 소식', 'World News', '시사', '박세계 기자', '바깥 세상에서 일어나는 일들을 정확하고 따뜻하게 전하는 뉴스 프로그램.', false],
    ['korea-today', '오늘의 한국', 'Korea Today', '시사', '정한국 앵커', '남한 사회의 일상과 문화, 탈북민들의 정착 이야기를 소개합니다.', false],
    ['hymn-hour', '찬양의 시간', 'Hymn Hour', '음악', '최찬양 지휘자', '마음을 위로하는 찬송가와 복음성가를 해설과 함께 들려드립니다.', false],
    ['letters', '희망 편지', 'Letters of Hope', '음악', '한소망 아나운서', '청취자와 후원자들이 보낸 편지를 읽고 신청곡을 함께 나눕니다.', false],
];

const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

if (process.argv.includes('--clean')) {
    const { error, count } = await db.from('programs').delete({ count: 'exact' }).like('slug', 'test-%');
    console.log(error ? error.message : `deleted ${count} test programs`);
    process.exit(error ? 1 : 0);
}

await db.from('programs').delete().like('slug', 'test-%');

for (const [i, [slug, ko, en, category, host, desc, featured]] of PROGRAMS.entries()) {
    const { data: p, error } = await db.from('programs').insert({
        slug: `test-${slug}`, title_ko: ko, title_en: en, category, host,
        description_ko: desc, description_en: `${en} — test program.`,
        thumbnail_url: img(slug, 1280, 720), banner_url: img(`${slug}-b`, 1920, 820),
        is_featured: featured, order: i,
        view_count: rand(50, 3000), like_count: rand(5, 400),
    }).select('id').single();
    if (error) { console.error(slug, error.message); process.exit(1); }

    const n = rand(4, 10);
    const episodes = Array.from({ length: n }, (_, k) => {
        const d = new Date(Date.now() - (n - k) * 7 * 864e5);
        return {
            program_id: p.id, episode_no: k + 1,
            title_ko: `${ko} ${k + 1}회`, title_en: `${en} Ep. ${k + 1}`,
            description_ko: `${ko} ${k + 1}번째 방송입니다. 테스트용 회차 설명이 들어갑니다. 길이가 긴 설명이 두 줄을 넘어가면 접혔다가 클릭하면 펼쳐지는지 확인하기 위한 문장입니다.`,
            description_en: `Episode ${k + 1} of ${en}. Test description.`,
            thumbnail_url: k % 3 ? img(`${slug}-e${k}`, 640, 360) : null,
            aired_at: d.toISOString().slice(0, 10),
            view_count: rand(10, 800), like_count: rand(0, 120),
        };
    });
    const { error: e2 } = await db.from('program_episodes').insert(episodes);
    if (e2) { console.error(slug, 'episodes', e2.message); process.exit(1); }
    console.log(`✓ ${ko} (${n}회)`);
}
