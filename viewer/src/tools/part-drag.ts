/*
  The drag that moves a part of the overview. A mouse picks a part up as it
  moves, a finger by a longer press, since a finger that moves at once scrolls.
  A line shows the gap.
*/
export interface PartDragOptions {
  /** What the parts are in, and what scrolls. */
  list: HTMLElement;
  items(): HTMLElement[];
  onStart(): void;
  onDrop(from: number, to: number): void;
}

/** The press that picks a part up on a touch screen, in milliseconds. */
const HOLD = 450;

export function createPartDrag({ list, items, onStart, onDrop }: PartDragOptions) {
  let drag: { from: number; gap: number; pointer: number; line: HTMLElement } | null = null;
  let dropped = false;
  /** Lets go of the press before, which is no drag yet. */
  let letGo = () => {};

  function pick(from: number, down: PointerEvent) {
    dropped = false;
    const item = items()[from];
    if (!item || drag || down.button !== 0) return;
    letGo();
    const { clientX: x, clientY: y, pointerId } = down;
    const touch = down.pointerType === 'touch';
    let at = { x, y };
    let frame = 0;

    const start = () => {
      // The parts can be others since the press.
      const from = items().indexOf(item);
      if (from < 0) return stop();
      const line = document.createElement('span');
      line.className = 'pointer-events-none absolute z-10 rounded-full bg-primary';
      list.append(line);
      drag = { from, gap: from, pointer: pointerId, line };
      item.classList.add('opacity-50');
      onStart();
      roll();
    };
    const timer = touch ? window.setTimeout(start, HOLD) : 0;

    /* Near an edge the list scrolls along. */
    const roll = () => {
      if (!drag) return;
      const box = list.getBoundingClientRect();
      const edge = 48;
      const by = at.y < box.top + edge ? at.y - box.top - edge : at.y > box.bottom - edge ? at.y - box.bottom + edge : 0;
      if (by) list.scrollTop += Math.max(-edge, Math.min(edge, by)) / 4;
      aim(at.x, at.y);
      frame = requestAnimationFrame(roll);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      at = { x: e.clientX, y: e.clientY };
      const far = Math.hypot(at.x - x, at.y - y) > 6;
      if (!drag && far) {
        if (touch) stop();
        else start();
      }
    };
    const hold = (e: TouchEvent) => {
      if (drag) e.preventDefault();
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      const done = drag;
      stop();
      if (!done) return;
      dropped = true;
      setTimeout(() => (dropped = false));
      const to = done.gap > done.from ? done.gap - 1 : done.gap;
      if (to !== done.from) onDrop(done.from, to);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !drag) return;
      e.stopPropagation();
      stop();
    };
    const stop = () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', stop);
      window.removeEventListener('keydown', key, true);
      list.removeEventListener('touchmove', hold);
      drag?.line.remove();
      drag = null;
      item.classList.remove('opacity-50');
    };
    letGo = stop;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', stop);
    window.addEventListener('keydown', key, true);
    list.addEventListener('touchmove', hold, { passive: false });
    if (!touch) down.preventDefault();
    item.querySelector('button')?.focus({ preventScroll: true });
  }

  /* The gap nearest to the pointer: beside a part where they stand in rows,
     and else above or below it. */
  function aim(x: number, y: number) {
    const boxes = items().map((item) => item.getBoundingClientRect());
    if (!drag || !boxes.length) return;
    const rows = boxes.length > 1 && Math.abs(boxes[0].top - boxes[1].top) < 2;
    let best = 0;
    let nearest = Infinity;
    boxes.forEach((b, i) => {
      const dx = Math.max(b.left - x, 0, x - b.right);
      const dy = Math.max(b.top - y, 0, y - b.bottom);
      const away = dx * dx + dy * dy;
      if (away < nearest) {
        nearest = away;
        best = i;
      }
    });
    const b = boxes[best];
    const rtl = getComputedStyle(list).direction === 'rtl';
    const after = rows ? (x > (b.left + b.right) / 2) !== rtl : y > (b.top + b.bottom) / 2;
    drag.gap = best + (after ? 1 : 0);
    const box = list.getBoundingClientRect();
    const left = b.left - box.left + list.scrollLeft;
    const top = b.top - box.top + list.scrollTop;
    const style = drag.line.style;
    if (rows) {
      const right = after !== rtl;
      style.left = `${left + (right ? b.width + 4 : -7)}px`;
      style.top = `${top}px`;
      style.width = '3px';
      style.height = `${b.height}px`;
    } else {
      style.left = `${left}px`;
      style.top = `${top + (after ? b.height + 2 : -5)}px`;
      style.width = `${b.width}px`;
      style.height = '3px';
    }
  }

  return {
    /** A press on the part at `from`, which may become a drag. */
    pick,
    isRunning: () => drag !== null,
    /** True for the click that ends a drag. */
    justDropped: () => dropped,
  };
}
