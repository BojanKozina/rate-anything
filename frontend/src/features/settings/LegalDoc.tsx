/**
 * One legal page or Credits. In Settings the in-app links swap documents in place;
 * on the public routes they are plain links to the other routes.
 */
import { useNavigate } from 'react-router';
import { CONTACT, DOC_PATH, DOCS, GITHUB } from './docs';
import type { DocKey, DocLink } from './docs';

const A = 'w-fit text-[14px] font-bold text-white underline decoration-white/35 underline-offset-4 hover:decoration-coral focus-visible:outline-2 focus-visible:outline-white';
const P = 'm-0 mb-3 text-[15px] leading-[1.7] text-white/75';
const NOTICE = 'rounded-lg bg-white/4 px-2.5 py-2 text-[13px] leading-normal text-white/80';

export function LegalDoc({ which, onLink }: { which: DocKey; onLink: (to: DocKey | 'data') => void }) {
  const d = DOCS[which];
  const link = ([label, to]: DocLink) =>
    to === 'mail' ? (
      <a key={label} href={`mailto:${CONTACT}`} className={A}>{label}</a>
    ) : to.startsWith('https://') ? (
      <a key={label} href={to} target="_blank" rel="noopener noreferrer" className={A}>{label} ↗</a>
    ) : (
      <button key={label} type="button" onClick={() => onLink(to as DocKey | 'data')} className={`${A} cursor-pointer`}>{label} →</button>
    );

  return (
    <article className="flex max-w-165 flex-col">
      <h1 className="m-0 mb-1.5 text-[30px] font-extrabold tracking-[-0.02em]">{d.title}</h1>
      <span className="text-[13px] text-white/55">{d.meta}</span>
      {d.intro && <p className="m-0 mt-1.5 text-[16px] leading-[1.7] text-white">{d.intro}</p>}
      {d.introLinks && <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-2">{d.introLinks.map(link)}</div>}
      {d.summary && (
        <div className="mb-2 mt-5.5 rounded-[14px] border border-white/8 bg-[#141012] px-5 py-4.5">
          <span className="mb-2 block text-[12px] font-extrabold uppercase tracking-[.06em] text-white/50">The short version</span>
          <ul className="m-0 flex flex-col gap-1.5 pl-4.5 text-[15px] leading-[1.55] text-white/88 marker:text-coral">
            {d.summary.map(t => <li key={t}>{t}</li>)}
          </ul>
        </div>
      )}
      {d.sources && (
        <>
          <h2 className="m-0 mb-2.5 mt-6.5 text-[17px] font-extrabold">Where the data comes from</h2>
          <div className="flex flex-col gap-3">
            {d.sources.map(s => (
              <div key={s.name} className="flex items-start gap-4 rounded-[14px] border border-white/8 bg-[#141012] p-4.5">
                <span aria-hidden className="flex h-12 w-21 shrink-0 items-center justify-center rounded-lg text-[15px] font-black tracking-[.02em]" style={{ background: s.bg, color: s.fg }}>
                  {s.mark}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <span className="text-[16px] font-extrabold">{s.name}</span>
                  <span className="text-[15px] leading-[1.7] text-white/75">{s.what}</span>
                  {s.notice && <span className={NOTICE}>{s.notice}</span>}
                  <a href={s.url} target="_blank" rel="noopener noreferrer" className={A}>{s.host} ↗</a>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      {d.sections.map(([h, ps, x]) => (
        <section key={h} className="mt-6.5">
          <h2 className="m-0 mb-2.5 text-[17px] font-extrabold">{h}</h2>
          {ps.map(t => <p key={t} className={P}>{t}</p>)}
          {x?.notice && <span className={`${NOTICE} mt-2.5 block`}>{x.notice}</span>}
          {x?.links && <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-2">{x.links.map(link)}</div>}
        </section>
      ))}
      <div className="mt-7.5 flex gap-1.5 border-t border-white/7 pt-4.5 text-[14px] text-white/60">
        <span>Questions?</span> <a href={`mailto:${CONTACT}`} className={A}>{CONTACT}</a>
      </div>
    </article>
  );
}

/** The public route: readable signed out, from the auth screen's footer. */
export function LegalPage({ which }: { which: DocKey }) {
  const navigate = useNavigate();
  return (
    <div className="h-full overflow-y-auto bg-ground px-6 pb-24 pt-12 text-white scrollbar-thin">
      <div className="mx-auto max-w-165">
        <button type="button" onClick={() => (history.length > 1 ? navigate(-1) : navigate('/'))}
                className="mb-6 inline-flex cursor-pointer items-center gap-1.5 text-[13px] font-bold text-white/65 hover:text-white">
          ‹ Back
        </button>
        <LegalDoc which={which} onLink={to => navigate(to === 'data' ? '/settings/data' : DOC_PATH[to])} />
      </div>
    </div>
  );
}

/** "Terms · Privacy · Credits", under the auth forms. */
export function LegalFooter() {
  const navigate = useNavigate();
  const L = 'cursor-pointer hover:text-white hover:underline';
  return (
    <nav aria-label="Legal" className="flex justify-center gap-2 text-[12px] text-white/50">
      <button type="button" className={L} onClick={() => navigate('/terms')}>Terms</button> ·
      <button type="button" className={L} onClick={() => navigate('/privacy')}>Privacy</button> ·
      <button type="button" className={L} onClick={() => navigate('/credits')}>Credits</button> ·
      <a className={L} href={GITHUB} target="_blank" rel="noopener noreferrer">GitHub</a>
    </nav>
  );
}
