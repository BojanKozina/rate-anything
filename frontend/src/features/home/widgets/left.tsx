import { useState } from 'react';
import { useNavigate } from 'react-router';
import { QUIET_LINK } from '@/features/library/NextPart';
import { answerLeft, choices, openLeave, useFriends, useLeft } from '@/features/left/data';
import { Face, useSay } from '@/features/left/parts';
import { Acts, EmptyState, Pad, Poster, SMALL, Title } from './shell';
import type { WidgetProps } from './widgets';

/** The newest title a friend left you, with their note and an answer. */
export function LeftForYou({ w, h }: WidgetProps) {
  const navigate = useNavigate();
  const { inbox, waiting, mineOf, failed, retry } = useLeft();
  const friends = useFriends(waiting.length === 0);
  const { say, toast } = useSay();
  const z = waiting[0];
  const findFriends = () => navigate('/profile', { state: { friends: true, from: 'home' } });

  if (!z)
    return (
      <Pad>
        <div className="flex min-h-7 shrink-0 items-center"><Title>Left for you</Title></div>
        {failed ? (
          <EmptyState title="Couldn’t load this" action={{ label: 'Try again', onClick: () => void retry() }}>Something went wrong on our side.</EmptyState>
        ) : !inbox ? (
          <div aria-busy="true" aria-label="Loading" className="flex-1" />
        ) : friends?.length === 0 ? (
          <EmptyState title="Nobody here yet" action={{ label: 'Find friends', onClick: findFriends }}>Friends can leave you titles here.</EmptyState>
        ) : (
          <EmptyState title="Nothing waiting" action={{ label: 'Leave one for a friend', onClick: () => openLeave() }}>Titles friends leave you turn up here.</EmptyState>
        )}
        {toast}
      </Pad>
    );

  const c = choices(z, mineOf(z.media.id));
  return (
    <>
      <Poster
        item={{ mediaId: z.media.id, title: z.media.title, type: z.media.type, cover: z.media.cover }}
        w={w}
        h={h}
        head={
          <div className="flex min-h-7 items-center gap-1.5">
            <Title>{z.friend.username} left you</Title>
            <button type="button" onClick={() => navigate('/left')} className={`${QUIET_LINK} ml-auto whitespace-nowrap`}>
              {waiting.length > 1 ? `See all ${waiting.length}` : 'See all'}
            </button>
          </div>
        }
      >
        {z.note && (h === 1
          ? // the clamp cuts at the box, and the hooks on Č and Š stand above the line
            <span className="handwritten -mt-1 line-clamp-2 shrink-0 pt-1 text-[15px] leading-[1.35] text-ink/66">“{z.note}”</span>
          : <p className="mb-1 mt-2.5 line-clamp-4 w-fit -rotate-[1.2deg] rounded-[3px] bg-ink px-[13px] py-2.5 handwritten text-[15px] leading-[1.35] text-[#1c1716] [overflow-wrap:anywhere]">“{z.note}”</p>)}
        <Acts>
          <button type="button" onClick={() => void answerLeft(z, c.yes, say)} className={SMALL}>{c.label}</button>
          <button type="button" onClick={() => void answerLeft(z, 'no', say)} className={SMALL}>{c.no}</button>
        </Acts>
      </Poster>
      {toast}
    </>
  );
}

/** Friends are there, but nobody has logged anything: something to start them off with. */
export function QuietFriends({ h }: { h: number }) {
  const navigate = useNavigate();
  const [failed, setFailed] = useState(false);
  const friends = useFriends(true, setFailed);
  if (!friends && failed)
    return (
      <EmptyState title="Couldn’t load this" action={{ label: 'Try again', onClick: () => window.dispatchEvent(new Event('ra-friends-changed')) }}>
        Something went wrong on our side.
      </EmptyState>
    );
  if (!friends) return <div aria-busy="true" aria-label="Loading your friends" className="flex-1" />;
  if (!friends.length)
    return (
      <>
        <EmptyState title="No friends yet" action={{ label: 'Find friends', onClick: () => navigate('/profile', { state: { friends: true, from: 'home' } }) }}>
          Follow someone and what they log turns up here.
        </EmptyState>
        {h > 1 && (
          <span aria-hidden className="flex flex-col gap-3.5">
            {[0, 1, 2].map(i => <span key={i} className="h-9.5 rounded-full bg-ink/5" />)}
          </span>
        )}
      </>
    );
  return (
    <>
      <EmptyState title="Quiet so far">Your friends haven’t logged anything yet. Leave them something to start with.</EmptyState>
      <div className="-mb-1 flex shrink-0 flex-col">
        {friends.slice(0, h > 2 ? 5 : 3).map(p => (
          <div key={p.id} className="flex items-center gap-3 border-t border-ink/8 py-[9px]">
            <Face p={p} size={34} />
            <b className="min-w-0 flex-1 truncate text-[15px]">{p.username}</b>
            <button type="button" aria-label={`Leave something for ${p.username}`} onClick={() => openLeave({ friend: p })} className={SMALL}>Leave something</button>
          </div>
        ))}
      </div>
    </>
  );
}
