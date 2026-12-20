import React, { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import DOMPurify from 'dompurify';
import { ArrowLeft } from 'lucide-react';
import SEO from '../components/SEO';
import { useI18n } from '../lib/i18n';
import { engage, likedIds, fetchProgramBySlug, programTitle, programDesc, programThumb, isEnded, endedLabel, recordPlay, type Episode, type Program } from '../lib/programs';
import { LikeButton, Stats } from '../components/programs/ProgramUI';
import '../programs.css';

type EpState = Episode & { liked?: boolean; open?: boolean; seen?: boolean; script?: boolean };

const ProgramDetail: React.FC = () => {
    const { slug = '' } = useParams();
    const target = useSearchParams()[0].get('ep'); // from search results
    const { lang } = useI18n();
    const t = (ko: string, en: string) => (lang === 'en' ? en : ko);
    const [program, setProgram] = useState<Program | null | undefined>(undefined);
    const [liked, setLiked] = useState(false);
    const [episodes, setEpisodes] = useState<EpState[]>([]);
    const [oldestFirst, setOldestFirst] = useState(false);
    const viewed = useRef<string | null>(null);

    useEffect(() => {
        let alive = true;
        setProgram(undefined);
        setLiked(false);
        fetchProgramBySlug(slug).then(({ program, episodes }) => {
            if (!alive) return;
            setProgram(program);
            setEpisodes(episodes);
            if (!program) return;
            likedIds('episode', episodes.map(e => e.id)).then(ids => {
                if (!alive || !ids.length) return;
                const set = new Set(ids);
                setEpisodes(list => list.map(e => (set.has(e.id) ? { ...e, liked: true } : e)));
            });
            if (viewed.current !== program.id) { // ref guards StrictMode double-run
                viewed.current = program.id;
                engage('view', 'program', program.id)
                    .then(r => r ?? engage('status', 'program', program.id)) // rate-limited view still needs liked state
                    .then(r => {
                        if (!r || !alive) return;
                        setLiked(r.liked);
                        setProgram(p => p && { ...p, view_count: r.view_count, like_count: r.like_count });
                    });
            }
        });
        return () => { alive = false; };
    }, [slug]);

    // Search result link: open that episode's script and scroll to it once the list renders.
    useEffect(() => {
        if (!target || !episodes.some(e => e.id === target)) return;
        setEpisodes(list => list.map(e => (e.id === target ? { ...e, script: true } : e)));
        requestAnimationFrame(() => document.getElementById(`ep-${target}`)?.scrollIntoView({ block: 'start' })); // html scroll-padding-top clears the fixed header
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [target, episodes.length]);

    const patchEp = (id: string, patch: Partial<EpState>) =>
        setEpisodes(list => list.map(e => (e.id === id ? { ...e, ...patch } : e)));

    const markSeen = (e: EpState) => {
        if (e.seen) return;
        patchEp(e.id, { seen: true });
        engage('view', 'episode', e.id).then(r => r && patchEp(e.id, { liked: r.liked, view_count: r.view_count, like_count: r.like_count }));
    };
    const toggleEp = (e: EpState) => { patchEp(e.id, { open: !e.open }); markSeen(e); };
    const toggleScript = (e: EpState) => { patchEp(e.id, { script: !e.script }); markSeen(e); };

    const base = lang === 'en' ? '/en' : '';
    const seo = program ? {
        title_ko: `${program.title_ko} | 뉴코리아 희망방송`,
        title_en: `${program.title_en || program.title_ko} | NKHB`,
        description_ko: program.description_ko.slice(0, 150),
        description_en: (program.description_en || program.description_ko).slice(0, 150),
        og_image_url: program.banner_url || programThumb(program, lang) || undefined,
    } : undefined;

    if (program === undefined) {
        return <main className="pg-page"><div className="pg-container"><div className="pg-skel pg-skel--hero" /></div></main>;
    }
    if (!program) {
        return (
            <main className="pg-page">
                <div className="pg-container pg-empty">
                    <p>{t('프로그램을 찾을 수 없습니다.', 'Program not found.')}</p>
                    <Link to={`${base}/programs`} className="pg-btn">{t('프로그램 목록으로', 'Back to programs')}</Link>
                </div>
            </main>
        );
    }

    const title = programTitle(program, lang);
    // Square artwork sits left of the title; a wide banner (if any) stays as the backdrop instead.
    const poster = program.banner_url ? null : programThumb(program, lang);
    const sorted = oldestFirst ? [...episodes].reverse() : episodes; // fetched newest first

    return (
        <main className="pg-page">
            <SEO slug={`programs/${program.slug}`} fallback={seo} />
            <section className="pg-hero pg-hero--split" style={{ backgroundImage: program.banner_url ? `url("${program.banner_url}")` : undefined }}>
                {poster && <img className="pg-hero-blur" src={poster} alt="" aria-hidden />}
                <div className="pg-hero-inner pg-container pg-split">
                    {poster && <img className="pg-split-poster" src={poster} alt={title} />}
                    <div className="pg-split-text">
                    <Link to={`${base}/programs`} className="pg-back"><ArrowLeft aria-hidden /> {t('프로그램', 'Programs')}</Link>
                    <span className="pg-meta">{[program.category, program.host, isEnded(program) && endedLabel(program, lang)].filter(Boolean).join(' · ')}</span>
                    <h1>{title}</h1>
                    <p className="pg-detail-desc">{programDesc(program, lang)}</p>
                    <div className="pg-detail-actions">
                        <LikeButton type="program" id={program.id} liked={liked} count={program.like_count} lang={lang}
                            onChange={(l, c) => { setLiked(l); setProgram(p => p && { ...p, like_count: c }); }} />
                        <Stats views={program.view_count} />
                    </div>
                    </div>
                </div>
            </section>

            <div className="pg-container">
                <div className="pg-ep-head">
                    <h2>{t('회차', 'Episodes')} <span>{episodes.length}</span></h2>
                    <div className="pg-seg" role="group" aria-label={t('회차 정렬', 'Episode order')}>
                        <button type="button" aria-pressed={!oldestFirst} onClick={() => setOldestFirst(false)}>{t('최신회차', 'Newest')}</button>
                        <button type="button" aria-pressed={oldestFirst} onClick={() => setOldestFirst(true)}>{t('첫회부터', 'From first')}</button>
                    </div>
                </div>

                {sorted.length === 0 ? (
                    <div className="pg-empty">{t('등록된 회차가 없습니다', 'No episodes yet')}</div>
                ) : (
                    <ul className="pg-ep-list">
                        {sorted.map(e => {
                            const epTitle = programTitle(e, lang);
                            const script = (lang === 'en' && e.content_en) || e.content_ko;
                            return (
                                <li key={e.id} id={`ep-${e.id}`} className={`pg-ep${e.thumbnail_url ? '' : ' pg-ep--text'}${e.id === target ? ' is-target' : ''}`}>
                                    {/* Only an episode's own image; repeating the program artwork on every row is noise. */}
                                    {e.thumbnail_url && (
                                        <span className="pg-ep-thumb"><img src={e.thumbnail_url} alt={epTitle} loading="lazy" /></span>
                                    )}
                                    <div className="pg-ep-body">
                                        <div className="pg-ep-top">
                                            <span className="pg-ep-no">{lang === 'en' ? `Ep. ${e.episode_no}` : `${e.episode_no}회`}</span>
                                            {e.aired_at && <time dateTime={e.aired_at}>{e.aired_at.replace(/-/g, '.')}</time>}
                                        </div>
                                        <h3>{epTitle}</h3>
                                        {programDesc(e, lang) && (
                                            <button type="button" className={`pg-ep-desc${e.open ? ' is-open' : ''}`} aria-expanded={!!e.open} onClick={() => toggleEp(e)}>
                                                {programDesc(e, lang)}
                                            </button>
                                        )}
                                        {e.audio_url && (
                                            <audio className="pg-ep-audio" controls preload="none" src={e.audio_url}
                                                onPlay={() => { markSeen(e); recordPlay('episode', e.id); }} aria-label={`${epTitle} ${t('듣기', 'audio')}`} />
                                        )}
                                        {script && (
                                            <>
                                                <button type="button" className="pg-ep-script-toggle" aria-expanded={!!e.script} onClick={() => toggleScript(e)}>
                                                    {e.script ? t('원고 접기', 'Hide script') : t('원고 보기', 'Show script')}
                                                </button>
                                                {e.script && <div className="pg-ep-script" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(script) }} />}
                                            </>
                                        )}
                                        <div className="pg-ep-actions">
                                            <LikeButton type="episode" id={e.id} liked={!!e.liked} count={e.like_count} lang={lang}
                                                onChange={(l, c) => patchEp(e.id, { liked: l, like_count: c })} />
                                            <Stats views={e.view_count} />
                                        </div>
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>
        </main>
    );
};

export default ProgramDetail;
