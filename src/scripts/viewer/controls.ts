/* The controls of a viewer. The markup names each by a `data-viewer-*`
   attribute, and a viewer finds its own inside its root element. */
export function controlsOf(root: HTMLElement) {
  const find = <T extends HTMLElement = HTMLElement>(name: string) =>
    root.querySelector<T>(`[data-viewer-${name}]`);
  const need = <T extends HTMLElement = HTMLElement>(name: string) => {
    const el = find<T>(name);
    if (!el) throw new Error(`viewer: no [data-viewer-${name}] inside the root`);
    return el;
  };
  const all = <T extends HTMLElement = HTMLElement>(name: string) => [
    ...root.querySelectorAll<T>(`[data-viewer-${name}]`),
  ];
  return { find, need, all };
}

export type Controls = ReturnType<typeof controlsOf>;

/*
  A press on these leaves the focus in the document: the selection a tool acts
  on lives there, and typing after a press would land nowhere. Cancelling the
  mousedown keeps the caret where it is - on touch too, through the mouse
  events a tap synthesises.
*/
export function keepFocus(...controls: HTMLElement[]) {
  for (const el of controls) el.addEventListener('mousedown', (e) => e.preventDefault());
}

/** Whether a click came from the keyboard, which then needs the focus moved. */
export const byKeyboard = (e: MouseEvent) => e.detail === 0;

/** Shows the option with this value, or `fallback` where there is none. */
export function selectOption(select: HTMLSelectElement, value: string, fallback = '') {
  select.value = [...select.options].some((o) => o.value === value) ? value : fallback;
}
