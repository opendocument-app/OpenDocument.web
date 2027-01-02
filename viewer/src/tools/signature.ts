/*
  The signature: strokes drawn once on the pad, as `odr.annotation.setStamp`
  takes them. It stays in this page, and in this browser's storage only where
  the visitor ticks the box. Without the tick it is used in this document only,
  and a kept one goes. A drawing replaces the one before: there is one
  signature, not a list.
*/
import type { Controls } from '../common/controls';
import { readStoredJson, store } from '../common/stored';

const KEY = 'odr-signature';

/* Thinner than a drawing, and the blue of a ballpoint, so it looks signed on a
   printout and not printed. The apps use the same ink. */
export const SIGNATURE_INK = { color: '#0d3773', width: 1.5 };
/** The line on the pad, which is larger than the signature on a page. */
const PAD_WIDTH = 2.5;

/** The strokes, each `x, y, x, y, …`. */
export type Strokes = number[][];

function keptSignature(): Strokes | null {
  const kept = readStoredJson(KEY);
  const valid =
    Array.isArray(kept) &&
    kept.length > 0 &&
    kept.every((s) => Array.isArray(s) && s.length >= 2 && s.length % 2 === 0 && s.every(Number.isFinite));
  return valid ? kept : null;
}

/** `onDrawn` hears of each new signature. */
export function createSignaturePad({ need }: Controls, onDrawn: (strokes: Strokes) => void) {
  const dialog = need<HTMLDialogElement>('sign');
  const pad = need<HTMLCanvasElement>('sign-pad');
  const keep = need<HTMLInputElement>('sign-keep');
  const doneBtn = need<HTMLButtonElement>('sign-done');
  let signature = keptSignature();
  let drawn: Strokes = [];

  function paint() {
    const ratio = window.devicePixelRatio || 1;
    pad.width = pad.clientWidth * ratio;
    pad.height = pad.clientHeight * ratio;
    const pen = pad.getContext('2d')!;
    pen.scale(ratio, ratio);
    pen.strokeStyle = SIGNATURE_INK.color;
    pen.lineWidth = PAD_WIDTH;
    pen.lineCap = pen.lineJoin = 'round';
    for (const stroke of drawn) {
      pen.beginPath();
      pen.moveTo(stroke[0], stroke[1]);
      for (let i = 2; i < stroke.length; i += 2) pen.lineTo(stroke[i], stroke[i + 1]);
      // a dot has no line to draw
      if (stroke.length === 2) pen.lineTo(stroke[0], stroke[1] + 0.01);
      pen.stroke();
    }
    doneBtn.disabled = drawn.length === 0;
  }

  function open() {
    drawn = signature?.map((s) => [...s]) ?? [];
    keep.checked = keptSignature() !== null;
    dialog.showModal();
    paint();
  }

  function done() {
    signature = drawn;
    store(KEY, keep.checked ? JSON.stringify(signature) : null);
    dialog.close();
    onDrawn(signature);
  }

  need('sign-open').addEventListener('click', open);
  need('sign-cancel').addEventListener('click', () => dialog.close());
  need('sign-clear').addEventListener('click', () => {
    drawn = [];
    paint();
  });
  doneBtn.addEventListener('click', done);

  let drawing = false;
  pad.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    drawing = true;
    pad.setPointerCapture(e.pointerId);
    drawn.push([e.offsetX, e.offsetY]);
    paint();
  });
  pad.addEventListener('pointermove', (e) => {
    if (!drawing || !e.isPrimary) return;
    drawn.at(-1)?.push(e.offsetX, e.offsetY);
    paint();
  });
  for (const type of ['pointerup', 'pointercancel'] as const) {
    pad.addEventListener(type, () => (drawing = false));
  }

  return {
    /** The signature to stamp. Another document may have kept one since. */
    current: () => (signature ??= keptSignature()),
    open,
    close: () => dialog.close(),
    isOpen: () => dialog.open,
    onClose: (listener: () => void) => dialog.addEventListener('close', listener),
  };
}
