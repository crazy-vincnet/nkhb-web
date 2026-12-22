import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import SEO from '../components/SEO';
import { useI18n } from '../lib/i18n';
import { fetchPrograms, searchEpisodes, sortPrograms, programTitle, programThumb, isEnded, type EpisodeHit, type Program, type SortKey } from '../lib/programs';
import { ProgramCard, programHref } from '../components/programs/ProgramUI';
import { RadioPlayer } from '../components/TodayBroadcast';
import '../programs.css';

const PROGRAMS_SEO = {
    title_ko: '프로그램 | 뉴코리아 희망방송',
    title_en: 'Programs | NKHB',
    description_ko: '뉴코리아 희망방송에서 진행되는 모든 프로그램과 회차를 만나보세요.',
    description_en: 'Browse every New Korea Hope Broadcasting program and its episodes.',
};

const SORTS: SortKey[] = ['order', 'latest', 'views', 'likes'];

const Programs: React.FC = () => {
    const { lang } = useI18n();
    const t = (ko: string, en: string) => (lang === 'en' ? en : ko);
    const [programs, setPrograms] = useState<Program[] | null>(null);
    const [params, setParams] = useSearchParams();
    const category = params.get('category') ?? '';
    const status = params.get('status') ?? ''; // '' | 'on' | 'ended'
    const q = params.get('q') ?? '';
    const sort = (SORTS.includes(params.get('sort') as SortKey) ? params.get('sort') : 'order') as SortKey;

    useEffect(() => { fetchPrograms().then(setPrograms); }, []);

    // Menu "프로그램" links to /programs#programs; "방송듣기" to /programs. Re-run once the grid has loaded so the target exists.
    const { hash } = useLocation();
    const loaded = programs !== null;
    useEffect(() => {
        if (!hash) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
        const target = document.getElementById(hash.slice(1));
        const above = document.querySelector('.pg-listen');
        if (!target || !above) return;
        target.scrollIntoView({ behavior: 'smooth' });
        // The player above grows after its own fetch (wrapped title, schedule button), pushing the target down
        // mid-scroll: re-align on each resize for a moment.
        let initial = true; // observe() fires once right away; skip it so the smooth scroll isn't cut short
        const ro = new ResizeObserver(() => { if (initial) initial = false; else target.scrollIntoView(); });
        ro.observe(above);
        const stop = setTimeout(() => ro.disconnect(), 2000);
        return () => { clearTimeout(stop); ro.disconnect(); };
    }, [hash, loaded]);

    // Episode search runs server-side (scripts are too big to ship to the client); debounced per keystroke.
    const [hits, setHits] = useState<EpisodeHit[] | null>(null);
    useEffect(() => {
        if (!q.trim()) { setHits(null); return; }
        let alive = true;
        const id = setTimeout(() => searchEpisodes(q).then(r => alive && setHits(r)), 250);
        return () => { alive = false; clearTimeout(id); };
    }, [q]);

    const setParam = (key: string, value: string, def: string) => {
        const next = new URLSearchParams(params);
        if (value === def) next.delete(key); else next.set(key, value);
        setParams(next, { replace: true });
    };

    const sortLabel: Record<SortKey, string> = {
        order: t('기본순', 'Default'), latest: t('최신순', 'Latest'),
        views: t('조회순', 'Most viewed'), likes: t('좋아요순', 'Most liked'),
    };

    const list = useMemo(() => programs ?? [], [programs]);
    const categories = useMemo(() => [...new Set(list.map(p => p.category).filter(Boolean))], [list]);
    const byId = useMemo(() => new Map(list.map(p => [p.id, p])), [list]);
    // Only episodes of visible programs (inactive programs are not in `list`), respecting the category chip.
    const epHits = (hits ?? []).filter(h => {
        const p = byId.get(h.program_id);
        return p && (!category || p.category === category);
    });
    const grid = useMemo(() => {
        // Ignore case and spaces so "음악한곡" finds "음악 한 곡".
        const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '');
        const needle = norm(q);
        const sorted = sortPrograms(list.filter(p =>
            (!category || p.category === category) &&
            (!status || (status === 'ended') === isEnded(p)) &&
            (!needle || norm([p.title_ko, p.title_en, p.description_ko, p.description_en, p.host, p.category].join(' ')).includes(needle)),
        ), sort);
        // Default order: ended corners go last.
        return sort === 'order' ? [...sorted.filter(p => !isEnded(p)), ...sorted.filter(isEnded)] : sorted;
    }, [list, category, status, sort, q]);

    return (
        <main>
            <SEO slug="programs" fallback={PROGRAMS_SEO} />

            {/* Listen merged in here (/listen redirects). Outside .pg-page so its svg/button rules don't touch the player. */}
            <section className="pg-listen">
                {/* RadioPlayer returns [player, schedule button] as a fragment: both land in this grid, the button under the text. */}
                <div className="pg-container pg-listen-grid">
                    <div className="pg-listen-text">
                        <span className="pg-eyebrow">{t('희망의 전파', 'On the Air')}</span>
                        <h1>{t('오늘의 방송', 'Today\'s Broadcast')}</h1>
                        <p>{t('북한의 밤하늘로 보내는 뉴코리아 희망방송을 지금 들어보세요.', 'Hear the New Korea Hope Broadcasting programs we send into the North Korean night.')}</p>
                    </div>
                    <RadioPlayer />
                </div>
            </section>

            <div className="pg-page">
            {programs === null ? (
                <div className="pg-container">
                    <div className="pg-skel-row">{Array.from({ length: 5 }, (_, i) => <div key={i} className="pg-skel pg-skel--card" />)}</div>
                </div>
            ) : !list.length ? (
                <div className="pg-container pg-empty">{t('등록된 프로그램이 없습니다', 'No programs yet')}</div>
            ) : (
                <>
                    <div className="pg-container">
                        <h2 id="programs" className="pg-section-title">{t('프로그램', 'Programs')} <span>{grid.length}</span></h2>
                        <div className="pg-filters">
                            <div className="pg-chips" role="group" aria-label={t('카테고리', 'Category')}>
                                {['', ...categories].map(c => (
                                    <button key={c || 'all'} type="button" className="pg-chip" aria-pressed={category === c}
                                        onClick={() => setParam('category', c, '')}>
                                        {c || t('전체', 'All')}
                                    </button>
                                ))}
                            </div>
                            <div className="pg-tools">
                                <label className="pg-search">
                                    <span className="pg-sr">{t('프로그램·회차 검색', 'Search programs & episodes')}</span>
                                    <input type="search" value={q} placeholder={t('프로그램·회차 검색', 'Search programs & episodes')}
                                        onChange={e => setParam('q', e.target.value, '')} />
                                </label>
                                <label className="pg-sort">
                                    <span className="pg-sr">{t('방송 상태', 'Status')}</span>
                                    <select value={status} onChange={e => setParam('status', e.target.value, '')}>
                                        <option value="">{t('전체 방송', 'All')}</option>
                                        <option value="on">{t('방송 중', 'On air')}</option>
                                        <option value="ended">{t('종영', 'Ended')}</option>
                                    </select>
                                </label>
                                <label className="pg-sort">
                                    <span className="pg-sr">{t('정렬', 'Sort')}</span>
                                    <select value={sort} onChange={e => setParam('sort', e.target.value, 'order')}>
                                        {SORTS.map(s => <option key={s} value={s}>{sortLabel[s]}</option>)}
                                    </select>
                                </label>
                            </div>
                        </div>

                        {grid.length ? (
                            <div className="pg-grid">
                                {grid.map((p, i) => <ProgramCard key={p.id} p={p} lang={lang} rank={sort === 'views' || sort === 'likes' ? i + 1 : undefined} />)}
                            </div>
                        ) : <div className="pg-empty">{q ? t(`'${q}' 프로그램 검색 결과가 없습니다`, `No programs match '${q}'`) : t('등록된 프로그램이 없습니다', 'No programs yet')}</div>}

                        {q && (
                            <section aria-live="polite">
                                <h2 className="pg-result-title">{t('회차', 'Episodes')} <span>{hits === null ? '…' : epHits.length}</span></h2>
                                {hits === null ? (
                                    <div className="pg-skel pg-skel--line" />
                                ) : epHits.length ? (
                                    <ul className="pg-hit-list">
                                        {epHits.map(h => {
                                            const p = byId.get(h.program_id)!;
                                            return (
                                                <li key={h.id}>
                                                    <Link to={`${programHref(lang, p.slug)}?ep=${h.id}`} className="pg-hit">
                                                        <span className="pg-hit-thumb">
                                                            {programThumb(p, lang) ? <img src={programThumb(p, lang)!} alt="" loading="lazy" /> : <span className="pg-thumb-fallback">{h.episode_no}</span>}
                                                        </span>
                                                        <span className="pg-hit-body">
                                                            <span className="pg-hit-meta">
                                                                {programTitle(p, lang)} · <b>{lang === 'en' ? `Ep. ${h.episode_no}` : `${h.episode_no}회`}</b>
                                                                {h.aired_at && <> · <time dateTime={h.aired_at}>{h.aired_at.replace(/-/g, '.')}</time></>}
                                                            </span>
                                                            <span className="pg-hit-title">{programTitle(h, lang)}</span>
                                                        </span>
                                                    </Link>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                ) : <div className="pg-empty">{t(`'${q}' 회차 검색 결과가 없습니다`, `No episodes match '${q}'`)}</div>}
                            </section>
                        )}
                    </div>
                </>
            )}
            </div>
        </main>
    );
};

export default Programs;
