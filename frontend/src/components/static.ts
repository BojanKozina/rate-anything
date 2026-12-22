/** A burst of TV static, painted small and scaled up by CSS. It fades to `rest`. */
export function burst(canvas: HTMLCanvasElement | null, ms: number, rest = 0) {
  const x = canvas?.getContext('2d');
  if (!canvas || !x) return;
  const { width: w, height: h } = canvas;
  const im = x.createImageData(w, h);
  const run = String(performance.now());
  canvas.dataset.run = run; // a newer burst on the same canvas takes over
  let t0 = 0;
  const frame = (now: number) => {
    if (canvas.dataset.run !== run || !canvas.isConnected) return;
    t0 ||= now;
    const p = Math.min(1, (now - t0) / ms);
    const bar = ((p * 1.6) % 1) * h;
    for (let i = 0; i < w * h; i++) {
      const near = Math.abs(Math.floor(i / w) - bar) < h * 0.1;
      im.data.fill(Math.random() ** 1.7 * (near ? 255 : 170), i * 4, i * 4 + 3);
      im.data[i * 4 + 3] = 255;
    }
    x.putImageData(im, 0, 0);
    canvas.style.opacity = String(Math.max(rest, p < 0.35 ? 1 : (1 - p) / 0.65));
    if (p < 1) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/** The picture slipping before it holds, after a channel change. */
export function lock(el: HTMLElement | null) {
  el?.animate?.(
    [
      { transform: 'translateY(-34%) skewX(-3deg)' },
      { transform: 'translateY(16%) skewX(2deg)', offset: 0.38 },
      { transform: 'translateY(-4%) skewX(-.6deg)', offset: 0.68 },
      { transform: 'none' }
    ],
    { duration: 440, easing: 'cubic-bezier(.3,.7,.3,1)' }
  );
}
