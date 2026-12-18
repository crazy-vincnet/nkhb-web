// Real NKHB programs (artwork in public/images/programs/). Text is transcribed from the artwork;
// edit details later in the admin. Upserts on slug, so re-running is safe and keeps view/like counts.
//   node scripts/import_programs.js
import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';

dotenv.config();
const { VITE_SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
if (!url || !key) { console.error('VITE_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing in .env'); process.exit(1); }
const db = createClient(url, key, { auth: { persistSession: false } });

// [slug, title_ko, title_en, host, description_ko]
const PROGRAMS = [
    ['amazing-south-korea', '놀라운 남조선 이야기', '', '', ''],
    ['amazing-south-korea-2', '놀라운 남조선 이야기 2', 'Amazing South Korea Series', '', '북녘에 전하는, 오늘의 대한민국 이야기'],
    ['one-korea', '통일이야기', 'One Korea Series', '', '남과 북이 하나 되는 그날까지'],
    ['one-korea-2', '통일이야기 시리즈 2', 'One Korea Series', '', '분단을 넘어, 하나 된 코리아를 꿈꾸는 이야기'],
    ['freedom-series', '자유시리즈', 'Freedom Series', '', '생각의 자유 · 표현의 자유 · 종교의 자유 · 정보의 자유'],
    ['freedom-stories-2', '자유이야기 시리즈 2', 'Freedom Stories', '', '자유를 향한 이야기, 그리고 더 나은 내일을 위한 희망.\n자유를 말하고, 희망을 나누는 시간'],
    ['dreaming-of-reunified-korea', '통일 대한민국을 꿈꾸며', 'Dreaming of a Reunified Korea', '케네스 배',
        '시사평론 프로그램.\n왜 통일을 해야 하는가? 통일된 한반도는 어떤 모습일까? 2500만 북한 주민에게는 어떤 변화가 올까?'],
    ['kenneth-bae-song-story', '케네스 배의 노래이야기', "Kenneth Bae's Song Story", '케네스 배', ''],
    ['from-the-north', '혹시 북에서 오셨습네까', '', '김영식 목사',
        '김영식 목사님과 함께 하는, 오랜 탈북민 목회와 사역의 현장에서 나누는 진솔한 이야기.\n탈북민의 삶과 신앙 · 정착과 회복의 여정 · 사역 현장의 이야기 · 자유와 통일을 향한 비전'],
    ['wanted-to-meet', '만나고 싶었습니다', '', '', '북한 복음화와 통일을 위해 달려오신 전문인·명사 초청 대담시리즈'],
    ['living-well', '잘살고 있습니다', '', '',
        '대한민국에 정착한 탈북민들의 진솔한 이야기 대담시리즈.\n북녘을 떠나, 대한민국에서 다시 일어선 사람들의 희망과 회복, 그리고 새로운 삶의 이야기'],
    ['dongmun-seodap', '동문서답', '', '', '남북의 다른 말, 통하는 마음.\n남과 북의 다른 용어와 표현을 재미있는 대화극으로 풀어주는 프로그램'],
    ['letters-of-hope', '희망의 편지', 'Letters of Hope', '', '전 세계에서 북한 주민들에게 보내는 사랑과 응원, 그리고 희망의 편지를 함께 읽어 드립니다.'],
    ['sunnys-healing', '써니의 힐링', "Sunny's Healing", '', '북녘 동포들의 마음을 위한 치유와 회복의 시간'],
    ['music-pause', '마음의 쉼표, 음악한곡', '', '유은지', ''],
    ['health-medicine', '건강의학상식', '', '', '북녘의 동포들에게 보내는 건강 의학상식 이야기'],
];

// Test data from scripts/seed_programs.js is replaced by the real catalogue.
const { error: cleanErr } = await db.from('programs').delete().like('slug', 'test-%');
if (cleanErr) { console.error('clean:', cleanErr.message); process.exit(1); }

const rows = PROGRAMS.map(([slug, title_ko, title_en, host, description_ko], i) => ({
    slug, title_ko, title_en, host, description_ko,
    thumbnail_url: `/images/programs/${slug}.jpg`,
    order: i,
}));
const { error } = await db.from('programs').upsert(rows, { onConflict: 'slug' });
if (error) { console.error(error.message); process.exit(1); }
console.log(`imported ${rows.length} programs`);
