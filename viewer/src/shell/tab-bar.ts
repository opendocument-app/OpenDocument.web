/*
  What stands in the bar where the name of the one document was: a tab for each
  open document in a wide window, and a button with their number and a list of
  them where the tabs do not fit.
*/
import { ago, toneOf } from '../common/files';
import { t } from '../common/strings';
import { createPopup } from '../common/popup';

/** A document as its tab shows it. */
export interface Tab {
  name: string;
  dirty: boolean;
  /** When it was last on the screen. */
  seen: number;
}

export interface TabBarOptions<T extends Tab> {
  /** `active` is null on the start screen, `split` the two shown side by side. */
  state(): { docs: readonly T[]; active: T | null; split: readonly T[] | null };
  /** Null for the start screen. */
  onShow(doc: T | null): void;
  onClose(doc: T): void;
  onSplit(): void;
  /** Opens the file picker. */
  onPick(): void;
}

/** Room for tabs and for two documents beside each other. */
export const WIDE = window.matchMedia('(min-width: 800px)');
/** The least width of a tab. */
const TAB = 120;

const ICONS = {
  close: 'M18 6 6 18M6 6l12 12',
  add: 'M12 5v14M5 12h14',
  split: 'M4 5h16v14H4zM12 5v14',
};
const svg = (d: string) =>
  `<svg viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string) {
  const el = document.createElement(tag);
  el.className = className;
  if (el instanceof HTMLButtonElement) el.type = 'button';
  return el;
}

function iconButton(icon: keyof typeof ICONS, label: string, className: string) {
  const button = element('button', className);
  button.innerHTML = svg(ICONS[icon]);
  button.title = button.ariaLabel = label;
  return button;
}

const ROUND =
  'flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-outline transition-colors hover:bg-surface aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-on-primary';

export function createTabBar<T extends Tab>({ state, onShow, onClose, onSplit, onPick }: TabBarOptions<T>) {
  const bar = element('div', 'flex min-w-0 flex-1 items-center justify-end gap-1');
  const tabs = element('div', 'flex min-w-0 flex-1 items-center gap-1 overflow-hidden');
  tabs.setAttribute('role', 'tablist');
  tabs.ariaLabel = t('viewer.openDocuments');
  const count = element(
    'button',
    'flex h-7 min-w-7 shrink-0 items-center justify-center rounded-lg border border-outline px-1.5 text-xs font-semibold tabular-nums transition-colors hover:bg-surface aria-expanded:bg-surface',
  );
  count.title = t('viewer.openDocuments');
  count.setAttribute('aria-haspopup', 'dialog');
  count.ariaExpanded = 'false';
  const splitBtn = iconButton('split', t('viewer.sideBySide'), ROUND);
  const addBtn = iconButton('add', t('viewer.openAnother'), ROUND);
  bar.append(tabs, count, splitBtn, addBtn);

  const list = element(
    'div',
    'fixed z-50 max-h-[70dvh] w-[min(20rem,calc(100vw-1rem))] overflow-y-auto rounded-xl border border-outline-variant bg-surface p-1.5 shadow-lg',
  );
  list.hidden = true;
  list.setAttribute('role', 'dialog');
  list.ariaLabel = t('viewer.openDocuments');
  document.body.append(list);
  const listPopup = createPopup({ box: list, openers: () => [count], align: 'end' });

  function dot() {
    const el = element('span', 'h-2 w-2 shrink-0 rounded-full bg-primary');
    el.setAttribute('role', 'img');
    el.title = el.ariaLabel = t('viewer.notSaved');
    return el;
  }

  function closer(doc: T, className: string) {
    const button = iconButton('close', `${t('viewer.closeShort')}: ${doc.name}`, className);
    button.addEventListener('click', (e) => {
      e.stopPropagation();
      onClose(doc);
    });
    return button;
  }

  function tabOf(doc: T) {
    const { active, split } = state();
    const on = doc === active;
    const tab = element(
      'div',
      `group relative flex h-7 min-w-0 max-w-56 flex-1 items-center overflow-hidden rounded-lg transition-colors ${on ? 'bg-surface' : split?.includes(doc) ? 'bg-surface/60' : 'hover:bg-surface/60'}`,
    );
    const band = element('span', `absolute inset-x-0 top-0 h-0.5 bg-current ${toneOf(doc.name)}`);
    const button = element('button', 'flex h-full min-w-0 flex-1 items-center gap-1.5 pl-3 pr-1 text-left text-sm font-medium');
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', String(on));
    button.title = doc.name;
    const name = element('span', 'min-w-0 truncate');
    name.textContent = doc.name;
    button.append(name);
    if (doc.dirty) button.append(dot());
    button.addEventListener('click', () => onShow(doc));
    tab.addEventListener('auxclick', (e) => {
      if (e.button === 1) onClose(doc);
    });
    const cross = closer(
      doc,
      `mr-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition ${on ? 'hover:bg-surface-container' : 'pointer-events-none absolute right-0 bg-surface opacity-0 focus-visible:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100'}`,
    );
    tab.append(band, button, cross);
    return tab;
  }

  /* New tabs under a pressed pointer would take the click away. So they wait
     until it is up. */
  let pressed = false;
  let waiting = false;
  tabs.addEventListener('pointerdown', () => (pressed = true));
  const up = () => {
    if (!pressed) return;
    // The click comes after it.
    window.setTimeout(() => {
      pressed = false;
      if (waiting) paint();
    });
  };
  for (const type of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(type, up);
  window.addEventListener('pointermove', (e) => {
    if (!e.buttons) up();
  });

  function paint() {
    waiting = pressed;
    if (pressed) return;
    const { docs, active, split } = state();
    const many = docs.length > (active ? 1 : 0);
    const wide = WIDE.matches;
    tabs.hidden = !(wide && many);
    splitBtn.hidden = !(wide && active && docs.length > 1);
    splitBtn.setAttribute('aria-pressed', String(split !== null));
    addBtn.hidden = !active;
    count.textContent = String(docs.length);
    count.hidden = !many;
    if (tabs.hidden) {
      tabs.replaceChildren();
      return;
    }
    const focused = tabs.contains(document.activeElement);
    const room = () => Math.max(1, Math.floor((tabs.clientWidth + 4) / (TAB + 4)));
    count.hidden = docs.length <= room();
    const fits = room();
    const some = docs.slice(0, fits);
    if (active && !some.includes(active)) some[some.length - 1] = active;
    tabs.replaceChildren(...some.map(tabOf));
    if (focused) tabs.querySelector<HTMLElement>('[aria-selected=true]')?.focus();
  }

  function rowOf(doc: T) {
    const { active } = state();
    const row = element('div', 'flex items-center rounded-lg transition-colors hover:bg-surface-container');
    const button = element('button', 'flex min-w-0 flex-1 items-center gap-2.5 px-2 py-2 text-left');
    const band = element('span', `h-8 w-1 shrink-0 rounded-full bg-current ${toneOf(doc.name)}`);
    const text = element('span', 'min-w-0 flex-1');
    const name = element('span', 'block truncate text-sm font-medium');
    name.textContent = doc.name;
    const when = element('span', 'block text-xs text-on-surface-variant');
    when.textContent = doc === active ? t('viewer.now') : ago(doc.seen);
    text.append(name, when);
    button.append(band, text);
    if (doc.dirty) button.append(dot());
    if (doc === active) button.setAttribute('aria-current', 'true');
    button.addEventListener('click', () => onShow(doc));
    row.append(
      button,
      closer(doc, 'mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-surface'),
    );
    return row;
  }

  function showList() {
    const { docs, active } = state();
    const title = element('p', 'px-2 pb-1 pt-1.5 text-xs font-medium text-on-surface-variant');
    title.textContent = t('viewer.openDocuments');
    const add = element(
      'button',
      'mt-1 flex w-full items-center gap-2.5 rounded-lg px-2 py-2.5 text-left text-sm font-medium transition-colors hover:bg-surface-container',
    );
    add.innerHTML = svg(ICONS.add);
    add.append(t('viewer.openAFile'));
    add.addEventListener('click', () => {
      listPopup.close();
      onPick();
    });
    // The one shown, then the last seen. The tabs keep the order they opened in.
    const seen = (doc: T) => (doc === active ? Infinity : doc.seen);
    const rows = [...docs].sort((a, b) => seen(b) - seen(a) || 0);
    list.replaceChildren(title, ...rows.map(rowOf), add);
    listPopup.open(count, { focus: true });
  }

  count.addEventListener('click', () => (listPopup.isOpen() ? listPopup.close() : showList()));
  splitBtn.addEventListener('click', onSplit);
  addBtn.addEventListener('click', () => onShow(null));

  /** Runs what moves the bar or makes the tabs again, which loses the focus. */
  function keepFocus(change: () => void) {
    const focused = bar.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
    change();
    if (!focused || bar.contains(document.activeElement)) return;
    const tab = tabs.querySelector<HTMLElement>('[aria-selected=true], [role=tab]');
    const next = tabs.contains(focused) || !bar.contains(focused) || focused.hidden ? (tab ?? count) : focused;
    next.focus();
  }

  let width = 0;
  new ResizeObserver(() => {
    if (bar.clientWidth === width) return;
    width = bar.clientWidth;
    listPopup.close();
    paint();
  }).observe(bar);

  return {
    bar,
    paint,
    keepFocus,
    closeList: listPopup.close,
    /** After a document closed. */
    refreshList() {
      if (!listPopup.isOpen()) return;
      if (state().docs.length) showList();
      else listPopup.close();
    },
  };
}
