/*
  The zoom is the renderer's: it fits the document to the frame, refits on a
  rotation, and reports every change. These buttons only ask, and show.
*/
import type { Controls } from '../common/controls';
import type { DocumentFrame } from '../page/frame';

const MIN = 0.25;
const MAX = 4;
const STEP = 1.25;

export function createZoom({ need }: Controls, frame: DocumentFrame) {
  const bar = need('zoom');
  const outBtn = need<HTMLButtonElement>('zoom-out');
  const inBtn = need<HTMLButtonElement>('zoom-in');
  const level = need<HTMLButtonElement>('zoom-level');
  /** 1 is actual size. */
  let zoom = 1;

  function show(to: number) {
    zoom = to;
    level.textContent = `${Math.round(to * 100)}%`;
    outBtn.disabled = to <= MIN;
    inBtn.disabled = to >= MAX;
    bar.hidden = false;
  }

  /* Shown at once, so quick presses each take a step; the page's `zoomChange`
     confirms it. */
  function step(direction: number) {
    show(Math.min(MAX, Math.max(MIN, direction > 0 ? zoom * STEP : zoom / STEP)));
    frame.call('setZoom', zoom);
  }
  const fit = () => frame.call('resetZoom');

  inBtn.addEventListener('click', () => step(1));
  outBtn.addEventListener('click', () => step(-1));
  level.addEventListener('click', fit);

  return {
    show,
    step,
    fit,
    hide: () => void (bar.hidden = true),
    /** A phone's bar has no room for it beside the page number. */
    makeRoom: (on: boolean) => void bar.classList.toggle('max-sm:hidden', on),
  };
}
