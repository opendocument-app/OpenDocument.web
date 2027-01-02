/* The looks that the controls of the viewer share. */

/** A round button of a bar. */
export const round =
  'flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-outline transition-colors hover:bg-surface disabled:opacity-40 disabled:hover:bg-transparent';
/** Round on a phone, and with its word in a wide window. */
export const pill =
  'flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full border border-outline text-xs font-medium transition-colors hover:bg-surface disabled:opacity-40 disabled:hover:bg-transparent';
/** A button of the strip, filled while it is on. */
export const tool =
  'flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full border border-transparent px-1.5 text-sm leading-none transition-colors hover:bg-surface aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-on-primary disabled:opacity-40';
/** The arrow beside a tool. */
export const chevron =
  'relative -ml-0.5 flex h-7 w-4 shrink-0 items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface';
export const divider = 'mx-0.5 sm:mx-1.5 h-5 w-px shrink-0 bg-outline-variant';
export const select =
  'h-6 cursor-pointer rounded-md border border-transparent bg-transparent py-0 pl-1.5 pr-1 text-xs text-on-surface-variant transition-colors hover:bg-surface disabled:opacity-40';
/** An entry of a menu. */
export const menuRow =
  'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-surface-container disabled:opacity-40 disabled:hover:bg-transparent';
