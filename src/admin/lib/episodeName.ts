/**
 * Guesses an episode number and title from an audio file name, e.g.
 *   "케네스 배의 노래이야기 15편 축복하노라.mp3" -> { no: 15, title: "축복하노라" }
 *   "#18 - South Korea's Daily Life.mp3"        -> { no: 18, title: "South Korea's Daily Life" }
 *   "03_첫 만남.mp3"                             -> { no: 3,  title: "첫 만남" }
 * Same rules as the board migration (supabase/migrations/20261219_episodes_from_posts.sql).
 * Only a suggestion: the admin can edit both before saving.
 */
const PATTERNS = [
    /(\d+)\s*(?:편|화|회)/,           // 15편 / 15화 / 15회
    /#\s*(\d+)/,                       // #15
    /\b(?:ep|episode)\.?\s*(\d+)/i,    // Ep.15 / Episode 15
    /^(\d+)(?=[\s._\-)]|$)/,           // 15 제목 / 15_제목
];
const SEP = /^[\s\-–—:.·_)\]]+|[\s\-–—:.·_(\[]+$/g;
const squash = (s: string) => s.replace(/\s+/g, '');

export function parseEpisodeName(fileName: string, programTitle = ''): { no?: number; title: string } {
    const base = fileName.normalize('NFC').replace(/\.[^.]+$/, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
    for (const re of PATTERNS) {
        const m = base.match(re);
        if (!m || m.index === undefined) continue;
        const no = parseInt(m[1], 10);
        const after = base.slice(m.index + m[0].length).replace(SEP, '').trim();
        const before = base.slice(0, m.index).replace(SEP, '').trim();
        // The part before the number is usually the program name: only use it if nothing follows.
        const title = after || (programTitle && squash(before) === squash(programTitle) ? '' : before);
        return { no, title: title || base };
    }
    return { title: base };
}
