/*
  The size of the text for reading, 1 being what the document states. The same
  ten steps in every app. The size picked last is kept in this browser, and the
  next text document opens at it.
*/
import type { Controls } from '../common/controls';
import type { DocumentFrame } from '../page/frame';
import { createPopup } from '../common/popup';
import { readStored, store } from '../common/stored';

const STEPS = [0.75, 0.85, 1, 1.15, 1.3, 1.5, 1.75, 2, 2.5, 3];
const KEY = 'odr-text-scale';

/** The size the next text document opens at. */
export function keptScale(): number {
  const kept = Number(readStored(KEY));
  return STEPS.includes(kept) ? kept : 1;
}

/* The next step that way, or undefined past the last one. A size between two
   steps goes to the nearer one in that direction. */
const nextStep = (scale: number, direction: number) =>
  direction < 0 ? STEPS.findLast((s) => s < scale - 0.001) : STEPS.find((s) => s > scale + 0.001);

export type TextSize = ReturnType<typeof createTextSize>;

export function createTextSize({ need, all }: Controls, frame: DocumentFrame, signal: AbortSignal) {
  const openBtn = need<HTMLButtonElement>('scale-open');
  const level = need<HTMLButtonElement>('scale-level');
  const stepBtns = all<HTMLButtonElement>('scale-step');
  const popup = createPopup({
    box: need('scale'),
    openers: () => [openBtn],
    align: 'end',
    closeOnScroll: true,
    signal,
  });
  /** Null where the document has no text size. */
  let scale: number | null = null;

  function show(to: number | null) {
    scale = to;
    const shown = to ?? 1;
    level.textContent = `${Math.round(shown * 100)}%`;
    for (const b of stepBtns) b.disabled = nextStep(shown, Number(b.dataset.viewerScaleStep)) === undefined;
  }

  /* Shown at once, so quick presses each take a step; the page's
     `textScaleChange` confirms it. */
  function pick(to: number) {
    show(to);
    frame.call('setTextScale', to);
    store(KEY, to === 1 ? null : String(to));
  }

  function step(direction: number) {
    const next = nextStep(scale ?? 1, direction);
    if (next !== undefined) pick(next);
  }

  openBtn.addEventListener('click', () => (popup.isOpen() ? popup.close() : popup.open(openBtn)));
  for (const b of stepBtns) b.addEventListener('click', () => step(Number(b.dataset.viewerScaleStep)));
  level.addEventListener('click', () => pick(1));

  return { show, step, reset: () => pick(1), scale: () => scale, close: popup.close, isOpen: popup.isOpen };
}
