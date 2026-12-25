import { useNavigate } from 'react-router';
import { HiddenRail } from '@/components/HiddenRail';
import { HEAD } from '@/features/media/parts';
import { getPreviousRoute } from '@/lib/lastRoute';
import type { Installed } from './store';
import { BADGE, WithAddon, reaches } from './parts';

export default function AboutPage() {
  return <WithAddon>{row => <About {...row} />}</WithAddon>;
}

/** The author's own words, except for the first part, which is ours to say. */
function About({ addon, badge }: Installed) {
  const navigate = useNavigate();
  const parts = [['Credits', addon.credits], ['Privacy', addon.privacy]].filter(([, text]) => text);
  return (
    <div className="min-h-full bg-ground text-ink">
      <HiddenRail label="Back" onBack={() => (getPreviousRoute() ? navigate(-1) : navigate(`/addons/${addon.id}`))} />
      <div className="mx-auto flex max-w-[760px] flex-col gap-9 px-12 pb-15 pt-6.5 min-[1180px]:pt-11">
        <header>
          <h1 className="text-[40px] font-bold leading-[1.05] tracking-[-0.035em] min-[1180px]:text-[54px]">About {addon.name}</h1>
          <p className="mt-3 text-lead text-ink/72">{addon.about}</p>
        </header>
        <section>
          <h2 className={`${HEAD} mb-2.5`}>What it can reach</h2>
          <p className="text-[16px] leading-[1.6] text-ink/82">
            {reaches(addon)}.{addon.hosts.length > 0 && ' Those websites can see your IP address and what you search for here. The app stops it from reaching any other.'} It never sees your account, your library or your ratings.
          </p>
          <p className="mt-2 text-[16px] leading-[1.6] text-ink/82">{BADGE[badge][1]}.</p>
        </section>
        {parts.map(([title, text]) => (
          <section key={title}>
            <h2 className={`${HEAD} mb-2.5`}>{title}</h2>
            <p className="whitespace-pre-line text-[16px] leading-[1.6] text-ink/82 [overflow-wrap:anywhere]">{text}</p>
          </section>
        ))}
        {addon.contact && (
          <section>
            <h2 className={`${HEAD} mb-2.5`}>Contact the author</h2>
            <a href={addon.contact.includes('@') && !addon.contact.startsWith('https:') ? `mailto:${addon.contact}?subject=${encodeURIComponent(`${addon.name} add-on`)}` : addon.contact} target="_blank" rel="noopener noreferrer"
               className="text-[16px] font-bold underline underline-offset-4 hover:text-coral-soft [overflow-wrap:anywhere]">{addon.contact.replace(/^https:\/\//, '')}</a>
          </section>
        )}
      </div>
    </div>
  );
}
