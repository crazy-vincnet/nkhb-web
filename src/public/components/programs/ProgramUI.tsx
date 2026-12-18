import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Eye, Heart } from 'lucide-react';
import { engage, programTitle, type Program } from '../../lib/programs';

export const fmt = (n: number) => n.toLocaleString();

export const programHref = (lang: string, slug: string) => `${lang === 'en' ? '/en' : ''}/programs/${slug}`;

export const Stats: React.FC<{ views: number; likes?: number }> = ({ views, likes }) => (
    <span className="pg-stats">
        <span><Eye aria-hidden /> {fmt(views)}</span>
        {likes !== undefined && <span><Heart aria-hidden /> {fmt(likes)}</span>}
    </span>
);

export const ProgramCard: React.FC<{ p: Program; lang: string; rank?: number }> = ({ p, lang, rank }) => {
    const title = programTitle(p, lang);
    return (
        <Link to={programHref(lang, p.slug)} className={`pg-card${rank ? ' pg-card--ranked' : ''}`}>
            {rank && <span className="pg-rank" aria-hidden>{rank}</span>}
            <span className="pg-card-body">
                <span className="pg-thumb">
                    {p.thumbnail_url
                        ? <img src={p.thumbnail_url} alt={title} loading="lazy" />
                        : <span className="pg-thumb-fallback">{title}</span>}
                </span>
                <span className="pg-card-title">{title}</span>
                <Stats views={p.view_count} likes={p.like_count} />
            </span>
        </Link>
    );
};

export const Row: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => {
    const ref = useRef<HTMLDivElement>(null);
    const scroll = (dir: number) => {
        const el = ref.current;
        if (el) el.scrollBy({ left: dir * el.clientWidth * 0.9, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    };
    return (
        <section className="pg-row">
            <h2 className="pg-row-title">{title}</h2>
            <div className="pg-row-wrap">
                <button type="button" className="pg-arrow pg-arrow--l" aria-label="이전 / Previous" onClick={() => scroll(-1)}><ChevronLeft /></button>
                <div className="pg-row-track" ref={ref}>{children}</div>
                <button type="button" className="pg-arrow pg-arrow--r" aria-label="다음 / Next" onClick={() => scroll(1)}><ChevronRight /></button>
            </div>
        </section>
    );
};

interface LikeProps {
    type: 'program' | 'episode';
    id: string;
    liked: boolean;
    count: number;
    lang: string;
    onChange: (liked: boolean, count: number) => void;
}

/** Optimistic like toggle; reverts silently if /api/engage fails. */
export const LikeButton: React.FC<LikeProps> = ({ type, id, liked, count, lang, onChange }) => {
    const [pending, setPending] = useState(false);
    const toggle = async () => {
        const next = !liked;
        setPending(true);
        onChange(next, Math.max(0, count + (next ? 1 : -1)));
        const r = await engage(next ? 'like' : 'unlike', type, id);
        onChange(r ? r.liked : liked, r ? r.like_count : count);
        setPending(false);
    };
    const label = lang === 'en' ? (liked ? 'Unlike' : 'Like') : (liked ? '좋아요 취소' : '좋아요');
    return (
        <button type="button" className={`pg-like${liked ? ' is-liked' : ''}`} aria-pressed={liked} aria-label={label}
            disabled={pending} onClick={toggle}>
            <Heart aria-hidden /> <span>{fmt(count)}</span>
        </button>
    );
};

/** Square artwork for heroes without a wide banner: blurred backdrop + poster. */
export const HeroPoster: React.FC<{ program: Program; lang: string }> = ({ program, lang }) =>
    program.banner_url || !program.thumbnail_url ? null : (
        <>
            <img className="pg-hero-blur" src={program.thumbnail_url} alt="" aria-hidden />
            <img className="pg-hero-poster" src={program.thumbnail_url} alt={programTitle(program, lang)} />
        </>
    );
