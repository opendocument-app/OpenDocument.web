/*
  A box over the page, next to the button that opens it: the palette, the text
  size, the menus. A press outside closes it, and so do Escape and a resize. A
  press inside the document is the frame's, so its owner calls `close` then.
*/
export interface PopupOptions {
  box: HTMLElement;
  /** The buttons that open it. A press on one is not a press outside. */
  openers: () => Iterable<HTMLElement>;
  side?: 'below' | 'above';
  /** The edge of the button that the box lines up with. */
  align?: 'start' | 'end';
  /** A scroll takes the button away from under the box. */
  closeOnScroll?: boolean;
  onClose?(): void;
  signal?: AbortSignal;
}

const GAP = 4;
const MARGIN = 8;

export type Popup = ReturnType<typeof createPopup>;

export function createPopup({
  box,
  openers,
  side = 'below',
  align = 'start',
  closeOnScroll = false,
  onClose,
  signal,
}: PopupOptions) {
  let opener: HTMLElement | null = null;

  function place(at: DOMRect) {
    const left = align === 'end' ? at.right - box.offsetWidth : at.left;
    box.style.left = `${Math.max(MARGIN, Math.min(left, window.innerWidth - box.offsetWidth - MARGIN))}px`;
    const above = at.top - GAP - box.offsetHeight;
    const fits = at.bottom + GAP + box.offsetHeight <= window.innerHeight;
    if (side === 'above') box.style.bottom = `${window.innerHeight - at.top + GAP}px`;
    else box.style.top = `${fits || above < MARGIN ? at.bottom + GAP : above}px`;
  }

  /** `at` is what it stands next to, where that is not its button. */
  function open(from: HTMLElement, { at = from, focus = false }: { at?: HTMLElement; focus?: boolean } = {}) {
    opener = from;
    box.hidden = false;
    place(at.getBoundingClientRect());
    for (const el of openers()) if (el.ariaExpanded !== null) el.ariaExpanded = String(el === from);
    if (focus) box.querySelector<HTMLElement>('button:enabled:not([hidden])')?.focus();
  }

  function close() {
    if (box.hidden) return;
    const hadFocus = box.contains(document.activeElement);
    box.hidden = true;
    for (const el of openers()) if (el.ariaExpanded !== null) el.ariaExpanded = 'false';
    if (hadFocus) opener?.focus();
    onClose?.();
  }

  document.addEventListener('mousedown', (e) => {
    const target = e.target as Node;
    if (!box.hidden && !box.contains(target) && ![...openers()].some((el) => el.contains(target))) close();
  }, { signal });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || box.hidden) return;
    e.preventDefault();
    close();
    opener?.focus();
  }, { signal });
  window.addEventListener('resize', close, { signal });
  if (closeOnScroll) window.addEventListener('scroll', close, { capture: true, passive: true, signal });

  return { open, close, isOpen: () => !box.hidden };
}
