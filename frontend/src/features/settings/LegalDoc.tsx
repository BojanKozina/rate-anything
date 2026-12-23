/**
 * One legal page or Credits. In Settings the in-app links swap documents in place;
 * on the public routes they are plain links to the other routes.
 */
import { useNavigate } from 'react-router';
import { CONTACT, DOC_PATH, DOCS, GITHUB } from './docs';
import type { DocKey, DocLink } from './docs';

const A = 'w-fit text-[15px] font-bold text-coral-soft underline-offset-4 hover:underline';
const H3 = 'mb-2 mt-8.5 text-[20px] font-bold tracking-[-0.01em] text-ink';
const LINKS = 'flex flex-wrap gap-x-6 gap-y-2';

export function LegalDoc({ which, onLink }: { which: DocKey; onLink: (to: DocKey | 'data') => void }) {
  const d = DOCS[which];
  const link = ([label, to]: DocLink) =>
    to === 'mail' ? (
      <a key={label} href={`mailto:${CONTACT}`} className={A}>{label}</a>
    ) : to.startsWith('https://') ? (
      <a key={label} href={to} target="_blank" rel="noopener noreferrer" className={A}>{label} ↗</a>
    ) : (
      <button key={label} type="button" onClick={() => onLink(to as DocKey | 'data')} className={`${A} cursor-pointer`}>{label}</button>
    );

  return (
    <article className="max-w-170 text-[16px] leading-[1.65] text-ink/84">
      <h1 className="text-[42px] font-bold leading-[.98] tracking-[-0.035em] text-ink">{d.title}</h1>
      <p className="mb-6.5 mt-2.5 text-[15px] text-ink/62">{d.meta}</p>
      {d.intro && <p className="mb-3 text-[18px]">{d.intro}</p>}
      {d.introLinks && <div className={LINKS}>{d.introLinks.map(link)}</div>}
      {d.summary && (
        <>
          <h2 className={H3}>The short version</h2>
          <ul className="list-disc pl-5">{d.summary.map(t => <li key={t}>{t}</li>)}</ul>
        </>
      )}
      {d.sources?.map(s => (
        <div key={s.name} className="flex items-center gap-5 border-b border-ink/10 py-4">
          <span aria-hidden className="flex h-16 w-16 shrink-0 items-center justify-center rounded-panel text-[16px] font-bold" style={{ background: s.bg, color: s.fg }}>{s.mark}</span>
          <div>
            <b className="text-[18px] text-ink">{s.name}</b>
            <p className="mt-0.5 leading-normal">{s.what} {s.notice}</p>
            <a href={s.url} target="_blank" rel="noopener noreferrer" className={A}>{s.host} ↗</a>
          </div>
        </div>
      ))}
      {d.sections.map(([h, ps, x]) => (
        <section key={h}>
          <h2 className={H3}>{h}</h2>
          {ps.map(t => <p key={t} className="mb-3">{t}</p>)}
          {x?.notice && <p className="mb-3">{x.notice}</p>}
          {x?.links && <div className={LINKS}>{x.links.map(link)}</div>}
        </section>
      ))}
      <p className="mt-8.5">Questions? <a href={`mailto:${CONTACT}`} className={A}>{CONTACT}</a></p>
    </article>
  );
}

/** The public route: readable signed out, from the auth screen's footer. */
export function LegalPage({ which }: { which: DocKey }) {
  const navigate = useNavigate();
  return (
    <div className="h-full overflow-y-auto bg-ground px-6 pb-24 pt-12 text-ink scrollbar-thin">
      <div className="mx-auto max-w-170">
        <button type="button" onClick={() => (history.length > 1 ? navigate(-1) : navigate('/'))}
                className="mb-6 inline-flex min-h-6 cursor-pointer items-center gap-1.5 text-[14px] font-bold text-ink/72 hover:text-ink">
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
  const L = 'inline-flex min-h-6 items-center cursor-pointer hover:text-white hover:underline';
  return (
    <nav aria-label="Legal" className="flex items-center justify-center gap-2 text-[13px] text-white/50">
      <button type="button" className={L} onClick={() => navigate('/terms')}>Terms</button> ·
      <button type="button" className={L} onClick={() => navigate('/privacy')}>Privacy</button> ·
      <button type="button" className={L} onClick={() => navigate('/credits')}>Credits</button> ·
      <a className={L} href={GITHUB} target="_blank" rel="noopener noreferrer">GitHub</a>
    </nav>
  );
}
