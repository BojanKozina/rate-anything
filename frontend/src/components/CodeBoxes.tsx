/**
 * Six digit boxes for an emailed code: typing moves on, Backspace and the arrows
 * move back, and pasting the whole code fills every box. Used by sign-up, Forgot
 * password and Settings → Change email.
 */
import { useEffect, useRef } from 'react';
import type { ChangeEvent, ClipboardEvent, KeyboardEvent } from 'react';

export const CODE_LEN = 6;
export const EMPTY_CODE = Array<string>(CODE_LEN).fill('');

export function CodeBoxes({ code, setCode, missing, focusWhen, focusDelay = 0, className = 'h-16 rounded-card bg-sunk text-section' }: {
  code: string[];
  setCode: (c: string[]) => void;
  /** Mark the empty boxes red. */
  missing?: boolean;
  /** The first box takes focus whenever this turns true (after focusDelay ms). */
  focusWhen: boolean;
  focusDelay?: number;
  className?: string;
}) {
  const boxes = useRef<Array<HTMLInputElement | null>>([]);
  const focusBox = (i: number) => {
    const el = boxes.current[i];
    if (el) {
      el.focus();
      el.select();
    }
  };
  useEffect(() => {
    if (!focusWhen) return;
    const t = setTimeout(() => focusBox(0), focusDelay);
    return () => clearTimeout(t);
  }, [focusWhen, focusDelay]);

  function onChange(i: number, e: ChangeEvent<HTMLInputElement>) {
    const v = e.target.value.replace(/\D/g, '').slice(-1);
    const next = [...code];
    next[i] = v;
    setCode(next);
    if (v && i < CODE_LEN - 1) focusBox(i + 1);
  }
  function onKeyDown(i: number, e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace' && !code[i] && i > 0) {
      const next = [...code];
      next[i - 1] = '';
      setCode(next);
      focusBox(i - 1);
      e.preventDefault();
    } else if (e.key === 'ArrowLeft' && i > 0) {
      focusBox(i - 1);
      e.preventDefault();
    } else if (e.key === 'ArrowRight' && i < CODE_LEN - 1) {
      focusBox(i + 1);
      e.preventDefault();
    }
  }
  function onPaste(e: ClipboardEvent<HTMLInputElement>) {
    const digits = (e.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, CODE_LEN).split('');
    if (!digits.length) return;
    e.preventDefault();
    setCode(EMPTY_CODE.map((_, k) => digits[k] || ''));
    focusBox(Math.min(digits.length, CODE_LEN - 1));
  }

  return (
    <div className="flex gap-2.5">
      {code.map((d, i) => (
        <input
          key={i}
          ref={el => { boxes.current[i] = el; }}
          value={d}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={1}
          aria-label={`Digit ${i + 1}`}
          onFocus={e => e.target.select()}
          onChange={e => onChange(i, e)}
          onKeyDown={e => onKeyDown(i, e)}
          onPaste={onPaste}
          className={`min-w-0 flex-1 border text-center font-bold text-white caret-coral outline-none transition-[border-color,box-shadow] duration-150 focus:border-coral focus:shadow-ring ${className} ${
            missing && !d ? 'border-coral-soft' : d ? 'border-ink-faint/45' : 'border-line'
          }`}
        />
      ))}
    </div>
  );
}
