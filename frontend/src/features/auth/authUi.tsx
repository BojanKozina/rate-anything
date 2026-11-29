import type { ReactNode } from 'react';

export const MODES = ['login', 'signup', 'confirm', 'confirmed', 'forgot', 'code', 'reset'] as const;
export type Mode = (typeof MODES)[number];

export const EMAIL_RE = /^\S+@\S+\.\S+$/;
export const USER_RE = /^[A-Za-z0-9_]{3,20}$/;
export const CODE_LEN = 6;
export const EMPTY_CODE = Array<string>(CODE_LEN).fill('');

export const emailError = (v: string) =>
  !v ? 'Enter your email.' : !EMAIL_RE.test(v) ? 'That doesn’t look like an email.' : '';

export const FIELD =
  'h-12 w-full rounded-[10px] border bg-[#161212] text-[15px] text-white outline-none ' +
  'placeholder:text-[#6F6868] transition-[border-color,box-shadow] duration-150 ' +
  // #FF717138 == rgba(255,113,113,0.22); Tailwind's scanner drops arbitrary values containing rgba() commas.
  'focus:border-[#FF7171] focus:shadow-[0_0_0_3px_#FF717138]';

export const border = (bad: boolean) => (bad ? 'border-[#FF8A8A]' : 'border-[#2E2828]');

export const BTN =
  'mt-1.5 h-12 cursor-pointer rounded-[10px] bg-[#FF7171] text-[15px] font-bold text-[#1A0B0B] ' +
  'transition-colors duration-150 hover:bg-[#FF8585] active:bg-[#F06262] disabled:cursor-default';
export const LINK = 'cursor-pointer text-[#FF7171] hover:text-[#FF9A9A] hover:underline';
export const BACK =
  'mb-1 -ml-1.5 flex h-8 cursor-pointer items-center self-start rounded-md pl-1.5 pr-2.5 ' +
  'text-[13px] font-semibold text-[#A39C9C] hover:bg-white/6 hover:text-white';
export const TOGGLE =
  'absolute right-1.5 top-1.5 h-9 cursor-pointer rounded-md px-2.5 text-[13px] font-semibold ' +
  'text-[#A39C9C] hover:bg-white/6 hover:text-white';
export const LABEL = 'text-[13px] font-semibold text-[#D6D0D0]';

export function Header({ title, sub }: { title: string; sub: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h2 className="text-[30px] font-bold tracking-[-0.01em]">{title}</h2>
      <p className="ra-pretty text-[15px] text-[#A39C9C]">{sub}</p>
    </div>
  );
}

export function Note({ msg, bad }: { msg: string; bad: boolean }) {
  if (!msg) return null;
  return <span className={`text-[13px] ${bad ? 'text-[#FF8A8A]' : 'text-[#8A8383]'}`}>{msg}</span>;
}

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
