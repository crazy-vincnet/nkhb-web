import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../lib/i18n';
import { fetchPrograms, programTitle, programThumb, type Program } from '../lib/programs';
import '../programs-slider.css';

const ProgramsSlider: React.FC = () => {
    const { lang } = useI18n();
    const [programs, setPrograms] = useState<Program[]>([]);
    const trackRef = useRef<HTMLDivElement>(null);
    const paused = useRef(false);
    const base = lang === 'en' ? '/en' : '';
    const label = lang === 'en' ? 'NKHB Programs' : 'NKHB 프로그램';

    useEffect(() => { fetchPrograms().then(setPrograms); }, []);

    const scroll = (dir: 1 | -1) => {
        const el = trackRef.current;
        if (!el) return;
        const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4;
        if (dir === 1 && atEnd) el.scrollTo({ left: 0 });
        else el.scrollBy({ left: dir * el.clientWidth });
    };

    useEffect(() => {
        if (programs.length < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const id = setInterval(() => { if (!paused.current) scroll(1); }, 5000);
        return () => clearInterval(id);
    }, [programs.length]);

    if (programs.length === 0) return null;
    const pause = (v: boolean) => () => { paused.current = v; };

    return (
        <section id="programs" className="ps-section" role="region" aria-label={label}>
            <div className="container">
                <div className="ps-head">
                    <h2 className="ps-title">{label}</h2>
                    <Link className="ps-all" to={`${base}/programs`}>{lang === 'en' ? 'View all →' : '전체 보기 →'}</Link>
                </div>
                <div className="ps-wrap" onMouseEnter={pause(true)} onMouseLeave={pause(false)}
                    onFocus={pause(true)} onBlur={pause(false)} onTouchStart={pause(true)} onTouchEnd={pause(false)}>
                    <button className="ps-arrow ps-prev" aria-label={lang === 'en' ? 'Previous' : '이전'} onClick={() => scroll(-1)}>‹</button>
                    <div className="ps-track" ref={trackRef}>
                        {programs.map(p => (
                            <Link key={p.id} className="ps-card" to={`${base}/programs/${p.slug}`}>
                                {programThumb(p, lang)
                                    ? <img src={programThumb(p, lang)!} alt={programTitle(p, lang)} loading="lazy" />
                                    : <div className="ps-ph" />}
                                <span className="ps-name">{programTitle(p, lang)}</span>
                            </Link>
                        ))}
                    </div>
                    <button className="ps-arrow ps-next" aria-label={lang === 'en' ? 'Next' : '다음'} onClick={() => scroll(1)}>›</button>
                </div>
            </div>
        </section>
    );
};

export default React.memo(ProgramsSlider);
