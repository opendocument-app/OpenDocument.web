export function find<T extends HTMLElement>(selector: string) {
  return document.querySelector<T>(selector);
}
