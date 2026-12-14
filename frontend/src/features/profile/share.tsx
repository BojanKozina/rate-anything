/**
 * The share popover.
 *
 * Copies a link rather than offering a QR code or an image: a profile is a URL, and
 * the native share sheet already knows every app the user would send it to.
 */
import { useEffect, useRef, useState } from 'react';
import { Check, ShareVia } from '@/components/icons';
import { Avatar } from './parts';
import type { Header } from './api';

/** shortcut: the public web host, which does not exist yet. One place to change. */
const HOST = 'rateanything.app';

export const profileUrl = (username: string) => `https://${HOST}/@${username}`;

export function SharePanel({
  who, mine, close, trigger
}: {
  who: Header;
  mine: boolean;
  close: () => void;
  trigger: React.RefObject<HTMLButtonElement | null>;
}) {
  const [copied, setCopied] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  const gone = useRef(close);
  gone.current = close;

  // Copy link is the point of the popover, so that is where the keyboard lands;
  // closing hands focus back to the button that opened it.
  useEffect(() => {
    first.current?.focus();
    return () => {
      if (document.activeElement === document.body) trigger.current?.focus();
    };
  }, [trigger]);

  // The trigger is excluded: it closes through its own toggle, and closing here
  // first would let that toggle reopen the popover on the same press.
  useEffect(() => {
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!panel.current?.contains(t) && !trigger.current?.contains(t)) gone.current();
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [trigger]);

  const copy = async () => {
    try {
      await navigator.clipboard?.writeText(profileUrl(who.username));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const send = async () => {
    const url = profileUrl(who.username);
    if (navigator.share) {
      // a refused or dismissed share is not an error worth showing
      await navigator.share({ title: `@${who.username} on RateAnything`, url }).catch(() => {});
      return;
    }
    await copy();
  };

  return (
    <div
      ref={panel}
      role="dialog"
      aria-label="Share profile"
      onKeyDown={e => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        close();
      }}
      className="absolute right-0 top-13 z-[25] flex w-85 flex-col gap-3 rounded-panel border border-white/14 bg-raised p-4 shadow-lifted motion-safe:animate-[pop_.16s_ease-out_both]"
    >
      <div className="flex items-center gap-2.5">
        <Avatar name={who.username} photo={who.photo} colour={who.colour} size={36} />
        <span className="text-body font-extrabold">
          Share {mine ? 'your profile' : `@${who.username}’s profile`}
        </span>
      </div>

      <div className="flex items-center gap-1.5 rounded-card border border-white/12 bg-white/5 p-1 pl-3">
        <span className="min-w-0 flex-1 truncate text-meta text-white/85">{HOST}/@{who.username}</span>
        <button
          ref={first}
          type="button"
          onClick={copy}
          className={`h-8 shrink-0 cursor-pointer rounded-control px-3 text-micro font-extrabold transition-colors ${
            copied ? 'bg-mint/16 text-mint' : 'bg-white text-[#111] hover:bg-[#FFE3E3]'
          }`}
        >
          {copied ? (
            <span className="inline-flex items-center gap-1">
              <Check size={11} />
              Copied
            </span>
          ) : (
            'Copy link'
          )}
        </button>
      </div>

      <button
        type="button"
        onClick={send}
        className="flex h-9 cursor-pointer items-center gap-2 rounded-card border border-white/16 px-3 text-meta font-bold hover:bg-white/6"
      >
        <ShareVia />
        Share via…
      </button>

      {!who.isPublic && (
        <span className="text-micro text-white/55">
          {mine
            ? 'Your profile is private: anyone who is not a friend sees only your name, photo and bio.'
            : 'This profile is private: whoever opens the link sees only the name, photo and bio.'}
        </span>
      )}
    </div>
  );
}
