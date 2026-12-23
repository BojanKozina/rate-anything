import type { ReactNode } from 'react';
import { ChevronLeft } from '@/components/icons';

export const MODES = ['login', 'signup', 'confirm', 'confirmed', 'forgot', 'code', 'reset'] as const;
export type Mode = (typeof MODES)[number];

export const EMAIL_RE = /^\S+@\S+\.\S+$/;
export const CODE_LEN = 6;
export const EMPTY_CODE = Array<string>(CODE_LEN).fill('');

export const emailError = (v: string) =>
  !v ? 'Enter your email.' : !EMAIL_RE.test(v) ? 'That doesn’t look like an email.' : '';

export const FIELD =
  'h-12 w-full rounded-card border bg-sunk text-body text-ink outline-none ' +
  'placeholder:text-ink-faint transition-[border-color,box-shadow] duration-150 ' +
  'focus:border-coral focus:shadow-ring';

export const border = (bad: boolean) => (bad ? 'border-coral-soft' : 'border-line');

export const BTN =
  'mt-1.5 h-11 cursor-pointer rounded-control bg-coral text-body font-bold text-ink-inverse ' +
  'transition-colors duration-150 hover:bg-coral-hover active:bg-coral disabled:cursor-default';
export const LINK = 'cursor-pointer text-coral hover:text-coral-hover hover:underline';
export const BACK =
  'mb-1 -ml-1.5 flex h-8 cursor-pointer items-center gap-1 self-start rounded-control pl-1 pr-2.5 ' +
  'text-meta font-semibold text-ink-muted hover:bg-white/6 hover:text-ink';
export const TOGGLE =
  'absolute right-1.5 top-1.5 h-9 cursor-pointer rounded-control px-2.5 text-meta font-semibold ' +
  'text-ink-muted hover:bg-white/6 hover:text-ink';
export const LABEL = 'text-meta font-semibold text-ink-muted';

/** The arrow belongs to the icon set, not to the label string. */
export function Back({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={BACK}>
      <ChevronLeft size={16} />
      {children}
    </button>
  );
}

export function Header({ title, sub }: { title: string; sub: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h1 className="text-section font-bold">{title}</h1>
      <p className="ra-pretty text-body text-ink-muted">{sub}</p>
    </div>
  );
}

/** `alert` is for what the server said; a field's own message is read with its field. */
export function Note({ msg, bad, alert, id }: { msg: string; bad: boolean; alert?: boolean; id?: string }) {
  if (!msg) return null;
  return <span id={id} role={alert ? 'alert' : undefined} className={`text-meta ${bad ? 'text-coral-soft' : 'text-ink-faint'}`}>{msg}</span>;
}

/** Takes the keyboard, and a screen reader with it, to the first field that is wrong. */
export const focusBad = (form: HTMLElement) =>
  requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());

// m-auto, not items-center: auto margins centre a short form but collapse to 0 when it
// overflows, so it spills downward only and the pane can actually scroll to the button.
// items-center would push it past both edges with scrollHeight never growing.
export function Pane({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <div
      inert={!active}
      style={{ width: `${100 / MODES.length}%` }}
      className={`overflow-y-auto overflow-x-hidden transition-opacity duration-400 ${active ? 'opacity-100' : 'opacity-0'}`}
    >
      <div className="flex min-h-full px-6 py-8">
        <div className="m-auto w-full max-w-85">{children}</div>
      </div>
    </div>
  );
}
