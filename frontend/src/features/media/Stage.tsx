import { useEffect, useRef, useState } from 'react';
import { Play } from '@/components/icons';
import { useReducedMotion } from '@/components/motion';
import { burst } from '@/components/static';
import type { Asset, MediaType } from '@/features/library/api';
import { sharpShot } from '@/features/library/labels';
import { HEAD } from './parts';

/** A frame grabbed from the thing itself, whatever the thing is. */
const SHOT: Record<MediaType, string> = { game: 'Screenshot', movie: 'Still', book: 'Image' };

/** A watch URL carries only the id; IGDB supplies the name, stored on the asset. */
const ytId = (url: string) => {
  try {
    return new URL(url).searchParams.get('v') ?? '';
  } catch {
    return '';
  }
};
/** maxresdefault.jpg is 1280x720 and exists far more reliably than the webp copies —
 *  measured across this library's own trailers, webp was a 120x90 grey placeholder for
 *  three of five while every jpg size was real. A sub-720p upload has no maxres at all,
 *  and YouTube signals that two different ways (a clean 404, or that same placeholder at
 *  HTTP 200), so both are handled. The ref matters because a cached image can finish
 *  before React attaches onLoad, which is why the featured slot stayed grey. */
function Thumb({ url, big, className }: { url: string; big?: boolean; className?: string }) {
  const id = ytId(url);
  const [fallen, setFallen] = useState(false);
  useEffect(() => setFallen(false), [id]);

  const verify = (img: HTMLImageElement | null) => {
    if (img && !fallen && img.complete && img.naturalWidth > 0 && img.naturalWidth <= 120) {
      setFallen(true);
    }
  };

  return (
    <img
      ref={verify}
      src={
        fallen
          ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
          : `https://i.ytimg.com/vi/${id}/${big ? 'maxresdefault' : 'mqdefault'}.jpg`
      }
      alt=""
      loading="lazy"
      className={className}
      onError={() => setFallen(true)}
      onLoad={e => verify(e.currentTarget)}
    />
  );
}
/** The sharp copy, over the one the strip below already loaded until it is there. */
function Shot({ path }: { path: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="block h-full bg-cover bg-center" style={{ backgroundImage: `url("${path}")` }}>
      {!failed && <img src={sharpShot(path)} alt="" onError={() => setFailed(true)} className="h-full w-full object-cover" />}
    </span>
  );
}
const trailerName = (t: Asset, i: number) => t.name || `Trailer ${i + 1}`;

/** One big picture that shows whichever trailer or still is picked; trailers play in it. */
export function Stage({ type, trailers, shots }: { type: MediaType; trailers: Asset[]; shots: Asset[] }) {
  // a trailer whose URL carries no YouTube id would play an empty black box
  const videos = trailers.filter(t => ytId(t.path));
  const all = [...videos, ...shots];
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const snow = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  const now = all[at];
  if (!now) return null;

  const isVideo = at < videos.length;
  const word = SHOT[type];
  const pick = (i: number) => {
    setAt(i);
    setPlaying(false);
  };
  const title = videos.length ? `Trailers${shots.length ? ` and ${word.toLowerCase()}s` : ''}` : `${word}s`;

  return (
    <section>
      <h2 className={`${HEAD} mb-5`}>{title}</h2>
      <div className={videos.length > 1 ? 'grid gap-7 min-[1181px]:grid-cols-[minmax(0,1fr)_380px]' : ''}>
        <div className={`relative aspect-video overflow-hidden rounded-panel bg-[#090708] ${videos.length > 1 ? '' : 'max-w-[932px]'}`}>
          {playing ? (
            <iframe
              title={trailerName(now, at)}
              src={`https://www.youtube-nocookie.com/embed/${ytId(now.path)}?autoplay=1&rel=0`}
              className="h-full w-full"
              allow="autoplay; encrypted-media; picture-in-picture"
              allowFullScreen
            />
          ) : (
            <>
              <span key={now.id} className="block h-full motion-safe:animate-[stageIn_.38s_cubic-bezier(.2,.8,.2,1)_both]">
                {isVideo
                  ? <Thumb url={now.path} big className="h-full w-full object-cover" />
                  : <Shot path={now.path} />}
              </span>
              {isVideo && (
                <button
                  type="button"
                  aria-label={`Play ${trailerName(now, at)}`}
                  onClick={() => {
                    setPlaying(true);
                    if (!reduced) burst(snow.current, 900);
                  }}
                  className="absolute left-1/2 top-1/2 -m-[46px] flex h-23 w-23 cursor-pointer items-center justify-center rounded-full bg-coral transition-transform hover:scale-108"
                >
                  <Play size={34} className="ml-1 text-ink-inverse" />
                </button>
              )}
              <span className="absolute bottom-0 left-0 max-w-full truncate rounded-tr-card bg-ground px-[18px] py-3 text-[16px] font-bold">
                {isVideo ? trailerName(now, at) : `${word} ${at - videos.length + 1}`}
              </span>
            </>
          )}
          <canvas ref={snow} width={192} height={108} aria-hidden className="tv-static" />
        </div>

        {videos.length > 1 && (
          // absolute on a wide window, so a long list scrolls beside the picture instead of outgrowing it
          <div className="relative">
            <div className="flex flex-col gap-1.5 overflow-y-auto max-[1180px]:max-h-75 min-[1181px]:absolute min-[1181px]:inset-0">
              {videos.map((t, i) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={i === at}
                  onClick={() => pick(i)}
                  className={`grid shrink-0 cursor-pointer grid-cols-[148px_minmax(0,1fr)] items-center gap-4 rounded-card p-[7px] text-left hover:bg-ink/8 ${i === at ? 'bg-ink/8' : ''}`}
                >
                  <Thumb url={t.path} className="aspect-video w-full rounded-md object-cover" />
                  <span className="line-clamp-3 text-[16px] font-bold leading-tight">{trailerName(t, i)}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {shots.length > 0 && (
        <div className="-mx-1 mt-3 grid auto-cols-[calc((100%-56px)/5)] grid-flow-col gap-3.5 overflow-x-auto p-1">
          {shots.map((sc, i) => (
            <button
              key={sc.id}
              type="button"
              aria-pressed={videos.length + i === at}
              aria-label={`${word} ${i + 1}`}
              onClick={() => pick(videos.length + i)}
              className={`cursor-pointer overflow-hidden rounded-control ring-2 transition-shadow ${videos.length + i === at ? 'ring-ink' : 'ring-transparent'}`}
            >
              <img src={sc.path} alt="" loading="lazy" className="aspect-video w-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
