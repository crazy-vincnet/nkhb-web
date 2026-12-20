import { supabase } from './supabase';

export interface Program {
    id: string;
    slug: string;
    title_ko: string;
    title_en: string;
    description_ko: string;
    description_en: string;
    category: string;
    host: string;
    thumbnail_url: string | null;
    thumbnail_url_en: string | null;
    banner_url: string | null;
    ended_at: string | null;
    is_featured: boolean;
    is_active: boolean;
    order: number;
    view_count: number;
    like_count: number;
    created_at: string;
}

export interface Episode {
    id: string;
    program_id: string;
    episode_no: number;
    title_ko: string;
    title_en: string;
    description_ko: string;
    description_en: string;
    thumbnail_url: string | null;
    aired_at: string | null; // YYYY-MM-DD
    audio_url: string | null;
    content_ko: string; // HTML script, migrated from nkhb_posts
    content_en: string;
    source_post_id: string | null;
    is_active: boolean;
    view_count: number;
    like_count: number;
    play_count: number;
    created_at: string;
}

export type SortKey = 'order' | 'latest' | 'views' | 'likes';

/** All active programs, admin order. Sort/filter client-side (catalogue is small). */
export async function fetchPrograms(): Promise<Program[]> {
    const { data, error } = await supabase
        .from('programs')
        .select('*')
        .eq('is_active', true)
        .order('order', { ascending: true })
        .order('created_at', { ascending: false });
    if (error) console.error('fetchPrograms:', error);
    return data ?? [];
}

export async function fetchProgramBySlug(slug: string): Promise<{ program: Program | null; episodes: Episode[] }> {
    const { data: program, error } = await supabase
        .from('programs').select('*').eq('slug', slug).eq('is_active', true).maybeSingle();
    if (error) console.error('fetchProgramBySlug:', error);
    if (!program) return { program: null, episodes: [] };
    const { data: episodes } = await supabase
        .from('program_episodes').select('*')
        .eq('program_id', program.id).eq('is_active', true)
        .order('episode_no', { ascending: false });
    return { program, episodes: episodes ?? [] };
}

export type EpisodeHit = Pick<Episode, 'id' | 'program_id' | 'episode_no' | 'title_ko' | 'title_en' | 'aired_at'>;

/** Active episodes whose title or script contains q. Spaces in q match anything. */
export async function searchEpisodes(q: string): Promise<EpisodeHit[]> {
    // Strip PostgREST filter syntax chars; a space becomes a wildcard so "음악 한" finds "음악 한 곡".
    const term = q.replace(/[,()%*\\"':.]/g, ' ').trim().replace(/\s+/g, '%');
    if (!term) return [];
    const like = `%${term}%`;
    const { data, error } = await supabase
        .from('program_episodes')
        .select('id, program_id, episode_no, title_ko, title_en, aired_at')
        .eq('is_active', true)
        .or(['title_ko', 'title_en', 'content_ko', 'content_en'].map(c => `${c}.ilike.${like}`).join(','))
        .order('aired_at', { ascending: false, nullsFirst: false })
        .order('episode_no', { ascending: false })
        .limit(60);
    if (error) console.error('searchEpisodes:', error);
    return data ?? [];
}

export function sortPrograms<T extends { order?: number; created_at: string; view_count: number; like_count: number }>(
    list: T[], key: SortKey,
): T[] {
    const by: Record<SortKey, (a: T, b: T) => number> = {
        order: (a, b) => (a.order ?? 0) - (b.order ?? 0),
        latest: (a, b) => b.created_at.localeCompare(a.created_at),
        views: (a, b) => b.view_count - a.view_count,
        likes: (a, b) => b.like_count - a.like_count,
    };
    return [...list].sort(by[key]);
}

// English artwork on /en when uploaded, else the Korean one
export const programThumb = (p: { thumbnail_url: string | null; thumbnail_url_en?: string | null }, lang: string) =>
    (lang === 'en' && p.thumbnail_url_en) || p.thumbnail_url;
export const programTitle = (p: { title_ko: string; title_en: string }, lang: string) =>
    (lang === 'en' && p.title_en) || p.title_ko;
export const programDesc = (p: { description_ko: string; description_en: string }, lang: string) =>
    (lang === 'en' && p.description_en) || p.description_ko;

export interface EngageResult { liked: boolean; like_count: number; view_count: number }

/** Views/likes go through /api/engage (IP + device dedupe server-side). Returns null on failure. */
export async function engage(
    action: 'view' | 'like' | 'unlike' | 'status', type: 'program' | 'episode', id: string,
): Promise<EngageResult | null> {
    try {
        const r = await fetch('/api/engage', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ action, type, id }),
        });
        return r.ok ? await r.json() : null;
    } catch {
        return null;
    }
}

/** Ids (of the given ones) this device has liked. Empty on failure. */
export async function likedIds(type: 'program' | 'episode', ids: string[]): Promise<string[]> {
    if (!ids.length) return [];
    try {
        const r = await fetch('/api/engage', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ action: 'liked', type, ids }),
        });
        return r.ok ? (await r.json()).ids ?? [] : [];
    } catch {
        return [];
    }
}

// Ended once ended_at has passed (a future date schedules the end).
export const isEnded = (p: { ended_at?: string | null }) =>
    !!p.ended_at && p.ended_at <= new Date().toISOString().slice(0, 10);
export const endedLabel = (p: { ended_at?: string | null }, lang: string) =>
    `${lang === 'en' ? 'Ended' : '종영'} · ${p.ended_at!.slice(0, 7).replace('-', '.')}`;

// Plays are sent once per target per page load; the server counts one per IP per day.
const played = new Set<string>();
export function recordPlay(type: 'episode' | 'track', id: string) {
    if (played.has(id)) return;
    played.add(id);
    fetch('/api/engage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ action: 'play', type, id }),
    }).catch(() => { /* best effort */ });
}
