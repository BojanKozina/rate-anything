import { useState } from 'react';
import { useNavigate } from 'react-router';
import { QUIET_LINK } from '@/features/library/NextPart';
import { answerLeft, choices, openLeave, useFriends, useLeft } from '@/features/left/data';
import { Face, useSay } from '@/features/left/parts';
import { titled } from '@/features/library/menuTag';
import { Acts, Aside, Cover, EmptyState, Pad, Poster, SMALL, Title } from './shell';
import type { WidgetProps } from './widgets';

/** The newest title a friend left you, with their note and an answer. */
export function LeftForYou({ w, h }: WidgetProps) {
  const navigate = useNavigate();
  const { inbox, waiting, mineOf, failed, retry } = useLeft();
  const friends = useFriends(waiting.length === 0);
  const { say, toast } = useSay();
  /** One picked from "Also waiting", ahead of its turn. */
  const [front, setFront] = useState(0);
  const z = waiting.find(x => x.id === front) ?? waiting[0];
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
  const asItem = (x: typeof z) => ({ mediaId: x.media.id, title: x.media.title, type: x.media.type, cover: x.media.cover });
  const also = w < 7 ? [] : waiting.filter(x => x !== z).slice(0, w === 8 && h > 1 ? 2 : 1);
  const seeAll = (
    <button type="button" onClick={() => navigate('/left')} className={`${QUIET_LINK} ml-auto whitespace-nowrap`}>
      {waiting.length > 1 ? `See all ${waiting.length}` : 'See all'}
    </button>
  );
  const besides = also.map((x, n) => (
    // keyed by place, so the keyboard stays put when a click swaps the titles
    <button
      key={n}
      type="button"
      {...titled(asItem(x))}
      onClick={() => setFront(x.id)}
      aria-label={`Show ${x.media.title}, from ${x.friend.username}`}
      className={`group/also no-drag flex cursor-pointer text-left ${h === 1 ? 'w-49 items-end gap-3' : 'w-30 flex-col gap-2.25'}`}
    >
      <Cover src={x.media.cover} alt="" className={`shrink-0 overflow-hidden rounded-[5px] ring-1 ring-ink/13 transition-transform motion-safe:group-hover/also:-translate-y-0.75 ${h === 1 ? 'h-28 w-21' : 'h-40 w-30'}`} />
      <span className={`flex min-w-0 flex-col gap-0.5 ${h === 1 ? 'flex-1' : 'max-w-full'}`}>
        <b className={`text-body leading-[1.2] ${h === 1 ? 'line-clamp-3' : 'line-clamp-2'}`}>{x.media.title}</b>
        <span className="truncate text-meta text-ink/66">from {x.friend.username}</span>
      </span>
    </button>
  ));
  const tab = `${SMALL} ${h === 1 && w === 4 ? '!px-2.5' : ''}`; // both have to fit at the narrowest
  const acts = (
    <Acts className={h > 1 ? 'flex-wrap' : w === 4 ? '!gap-1.5' : ''}>
      <button type="button" onClick={() => void answerLeft(z, c.yes, say)} className={tab}>{c.label}</button>
      <button type="button" onClick={() => void answerLeft(z, 'no', say)} className={tab}>{c.no}</button>
    </Acts>
  );
  const small = h > 1 && w === 4;
  return (
    <>
      <Poster
        item={asItem(z)}
        w={w}
        h={h}
        head={
          <div className="flex min-h-7 items-center gap-1.5">
            <Title>{z.friend.username} left you</Title>
            {(h > 1 || !also.length) && seeAll}
          </div>
        }
        size={small ? 'h-52 w-39' : w === 5 && h > 1 ? 'h-62 w-46.5' : w === 4 ? 'w-30.5' : undefined}
        under={small && <div className="mt-2">{acts}</div>}
        aside={also.length > 0 && (h === 1
          ? <Aside label="Also waiting" menu={seeAll}>{besides}</Aside>
          : (
            <div className="ml-3 mr-1.5 flex shrink-0 flex-col gap-1.5">
              <span className="text-meta text-ink/66">Also waiting</span>
              <div className="flex gap-3.5">{besides}</div>
            </div>
          ))}
      >
        {z.note && (h === 1
          ? // the clamp cuts at the box, and the hooks on Č and Š stand above the line
            <span className="handwritten -mt-1 line-clamp-2 shrink-0 pt-1 text-[15px] leading-[1.35] text-ink/66">“{z.note}”</span>
          : <p className={`mb-1 mt-2.5 w-fit max-w-85 -rotate-[1.2deg] rounded-[3px] bg-ink handwritten text-[#1c1716] [overflow-wrap:anywhere] ${w > 5 ? 'px-4.25 py-3.25 text-[20px] leading-[1.32]' : 'px-[13px] py-2.5 text-[15px] leading-[1.35]'}`}><span className="line-clamp-4">“{z.note}”</span></p>)}
        {!small && acts}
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
