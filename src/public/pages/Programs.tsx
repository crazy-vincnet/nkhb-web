import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import SEO from '../components/SEO';
import { useI18n } from '../lib/i18n';
import { fetchPrograms, sortPrograms, programTitle, programDesc, type Program, type SortKey } from '../lib/programs';
import { ProgramCard, Row, programHref, HeroPoster } from '../components/programs/ProgramUI';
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
    const sort = (SORTS.includes(params.get('sort') as SortKey) ? params.get('sort') : 'order') as SortKey;

    useEffect(() => { fetchPrograms().then(setPrograms); }, []);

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
    const featured = list.find(p => p.is_featured) ?? list[0];
    const filtered = category || sort !== 'order';
    const grid = useMemo(
        () => sortPrograms(category ? list.filter(p => p.category === category) : list, sort),
        [list, category, sort],
    );

    return (
        <main className="pg-page">
            <SEO slug="programs" fallback={PROGRAMS_SEO} />

            {programs === null ? (
                <div className="pg-container">
                    <div className="pg-skel pg-skel--hero" />
                    <div className="pg-skel-row">{Array.from({ length: 5 }, (_, i) => <div key={i} className="pg-skel pg-skel--card" />)}</div>
                </div>
            ) : !featured ? (
                <div className="pg-container pg-empty">{t('등록된 프로그램이 없습니다', 'No programs yet')}</div>
            ) : (
                <>
                    <section className={`pg-hero${featured.banner_url ? '' : ' pg-hero--poster'}`} style={{ backgroundImage: featured.banner_url ? `url("${featured.banner_url}")` : undefined }}>
                        <HeroPoster program={featured} lang={lang} />
                        <div className="pg-hero-inner pg-container">
                            <span className="pg-meta">{[featured.category, featured.host].filter(Boolean).join(' · ')}</span>
                            <h1>{programTitle(featured, lang)}</h1>
                            <p className="pg-hero-desc">{programDesc(featured, lang)}</p>
                            <Link to={programHref(lang, featured.slug)} className="pg-btn">{t('자세히 보기', 'View details')}</Link>
                        </div>
                    </section>

                    <div className="pg-container">
                        <div className="pg-filters">
                            <div className="pg-chips" role="group" aria-label={t('카테고리', 'Category')}>
                                {['', ...categories].map(c => (
                                    <button key={c || 'all'} type="button" className="pg-chip" aria-pressed={category === c}
                                        onClick={() => setParam('category', c, '')}>
                                        {c || t('전체', 'All')}
                                    </button>
                                ))}
                            </div>
                            <label className="pg-sort">
                                <span className="pg-sr">{t('정렬', 'Sort')}</span>
                                <select value={sort} onChange={e => setParam('sort', e.target.value, 'order')}>
                                    {SORTS.map(s => <option key={s} value={s}>{sortLabel[s]}</option>)}
                                </select>
                            </label>
                        </div>

                        {filtered ? (
                            grid.length ? (
                                <div className="pg-grid">
                                    {grid.map((p, i) => <ProgramCard key={p.id} p={p} lang={lang} rank={sort === 'views' || sort === 'likes' ? i + 1 : undefined} />)}
                                </div>
                            ) : <div className="pg-empty">{t('등록된 프로그램이 없습니다', 'No programs yet')}</div>
                        ) : (
                            <>
                                <Row title={t('인기 TOP 10', 'Top 10')}>
                                    {sortPrograms(list, 'views').slice(0, 10).map((p, i) => <ProgramCard key={p.id} p={p} lang={lang} rank={i + 1} />)}
                                </Row>
                                <Row title={t('좋아요 많은 프로그램', 'Most Liked')}>
                                    {sortPrograms(list, 'likes').slice(0, 10).map(p => <ProgramCard key={p.id} p={p} lang={lang} />)}
                                </Row>
                                {categories.map(c => (
                                    <Row key={c} title={c}>
                                        {list.filter(p => p.category === c).map(p => <ProgramCard key={p.id} p={p} lang={lang} />)}
                                    </Row>
                                ))}
                            </>
                        )}
                    </div>
                </>
            )}
        </main>
    );
};

export default Programs;
