import { initialOf, swatchOf } from '@/features/profile/data';

/** Someone's photo, or their initial on their colour. */
export function Face({ p, size }: { p: { username: string; photo: string | null; colour: string | null }; size: number }) {
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-full font-bold text-[#151213]"
      style={{
        width: size, height: size, fontSize: Math.round(size * 0.42),
        background: p.photo ? `url(${p.photo}) center/cover no-repeat, var(--color-raised)` : swatchOf(p.username, p.colour)[2]
      }}
    >
      {p.photo ? '' : initialOf(p.username)}
    </span>
  );
}
