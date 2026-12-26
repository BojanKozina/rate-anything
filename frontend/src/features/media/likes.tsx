/** A thumb under a review: everyone sees how many, only its writer hears who. */
import { useEffect, useRef, useState } from 'react';
import { usePulse } from '@/components/pulse';
import { errText } from '@/features/library/api';
import { supabase } from '@/lib/supabaseClient';

type Count = { likes: number; mine: boolean };

export function useLikes(ids: readonly number[]) {
  const [counts, setCounts] = useState<ReadonlyMap<number, Count>>(new Map());
  const [error, setError] = useState<{ id: number; text: string } | null>(null);
  const busy = useRef(new Set<number>());
  const key = [...ids].sort((a, b) => a - b).join();
  useEffect(() => {
    if (!key) return;
    let live = true;
    void supabase.rpc('review_likes_for', { p_reviews: key.split(',').map(Number) }).then(({ data, error }) => {
      // without the numbers the reviews still read fine
      if (error) return console.error('[RateAnything] likes', error);
      if (live) setCounts(new Map((data as ({ review_id: number } & Count)[]).map(r => [r.review_id, { likes: r.likes, mine: r.mine }])));
    });
    return () => { live = false; };
  }, [key]);

  const toggle = async (id: number) => {
    // one press at a time, so a quick second one can't arrive first
    if (busy.current.has(id)) return;
    busy.current.add(id);
    const was = counts.get(id) ?? { likes: 0, mine: false };
    const show = (c: Count) => setCounts(m => new Map(m).set(id, c));
    show({ likes: was.likes + (was.mine ? -1 : 1), mine: !was.mine });
    setError(null);
    const { error } = await supabase.rpc('like_review', { p_review: id, p_on: !was.mine });
    if (error) {
      show(was);
      setError({ id, text: errText(error, 'Could not save that. Try again.') });
    }
    busy.current.delete(id);
  };
  /** What goes under one review. */
  return (id: number, own: boolean) => (
    <Like {...(counts.get(id) ?? { likes: 0, mine: false })} own={own} error={error?.id === id ? error.text : ''} onToggle={() => void toggle(id)} />
  );
}

const Thumb = ({ on }: { on?: boolean }) => (
  <svg aria-hidden viewBox="0 0 24 24" fill={on ? 'currentColor' : 'none'} stroke={on ? 'var(--color-ground)' : 'currentColor'} strokeWidth={on ? 1.2 : 1.9} strokeLinejoin="round" strokeLinecap="round" className="size-5">
    <path d="M7.5 10.5V20H4.2V10.5zM7.5 10.8L11.6 3.6c1.5 0 2.5 1.1 2.3 2.6l-.7 3.6h5c1.3 0 2.2 1.2 1.9 2.4l-1.5 6.1c-.3 1-1.1 1.7-2.2 1.7H7.5z" />
  </svg>
);

function Like({ likes, mine, own, error, onToggle }: Count & { own: boolean; error: string; onToggle: () => void }) {
  const thumb = usePulse(mine);
  /** The number before the press: it rolls over to the new one as the thumb turns. */
  const [from, setFrom] = useState<number | null>(null);
  const count = thumb.turning && from !== null ? from : likes;
  if (own && !likes) return null;
  const look = 'inline-flex h-8.5 items-center gap-2 text-[15px] font-bold tabular-nums';
  return (
    <span className="mt-3 flex items-center gap-3">
      {own ? <span className={`${look} text-ink/66`}><Thumb />{likes} {likes === 1 ? 'like' : 'likes'}</span> : (
        <button type="button" aria-pressed={mine} aria-label={`${mine ? 'Take back your like' : 'Like this review'}${likes ? `. ${likes} so far` : ''}`} onClick={() => { setFrom(likes); thumb.beat(); onToggle(); }}
                className={`${look} -ml-[9px] cursor-pointer rounded-control pl-[9px] pr-[11px] transition-colors hover:bg-ink/9 hover:text-ink ${mine ? 'text-ink' : 'text-ink/66'}`}>
          <span ref={thumb.ref} className="inline-block"><Thumb on={thumb.shown} /></span>
          <span className="overflow-hidden"><span key={count} className={`block ${from !== null && !thumb.turning ? `motion-safe:animate-[likeRoll_.35s_cubic-bezier(.23,1,.32,1)] ${from > likes ? '[--roll:-1em]' : '[--roll:1em]'}` : ''}`}>{count || 'Like'}</span></span>
        </button>
      )}
      {error && <span role="alert" className="text-[14px] text-coral-soft">{error}</span>}
    </span>
  );
}
