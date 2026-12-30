/*
  Several documents in one window. Every document has a viewer of its own, with
  its own bar, frame and state, in a pane of the grid; the start screen is a
  pane too. A pane never moves in the page, because a frame that moves loads
  again. The bar of the pane last touched shows, with the tabs in the place of
  the name. A document out of sight stays laid out, so it keeps its place.
*/
import { ago, toneOf } from './files';
import { t } from './strings';
import { listCheckpoints, originOf, type Checkpoint, type Origin } from './checkpoints';
import type { Viewer } from './viewer';

/** Room for tabs and for two documents beside each other. */
const WIDE = window.matchMedia('(min-width: 800px)');
const TAB = 120;
/** On a phone, a document nobody saw for this long closes itself. */
const UNSEEN = 24 * 60 * 60 * 1000;

interface Doc {
  root: HTMLElement;
  viewer: Viewer;
  name: string;
  dirty: boolean;
  seen: number;
  /** What it opens from, until the viewer can say it. */
  from: Place | null;
  loading: boolean;
  /** The checkpoint it was made for. */
  kept: string | null;
}

/** What tells a file from another: its handle, or its name, size and time. */
interface Place {
  name: string;
  handle: FileSystemFileHandle | null;
  origin: Origin | null;
}

export interface FileOf {
  file: File;
  handle: FileSystemFileHandle | null;
}

export interface PaneEvents {
  onDocument(doc: { name: string; handle: FileSystemFileHandle | null } | null): void;
  onDirty(dirty: boolean): void;
  onTouch(): void;
  onClose(): void;
  onFailed(message?: string, detail?: string): void;
  /** The document is on the screen, or went from it. */
  onShown(): void;
  isActive(): boolean;
  /** It is about to save to that file. */
  onPlaced(handle: FileSystemFileHandle): Promise<void>;
  /** It says something while its bar does not show. */
  onAlert(message: string): void;
}

export interface ShellOptions {
  /** The grid. Its one pane is the start screen. */
  stage: HTMLElement;
  /** The viewer of the start screen; what it opens goes to `elsewhere`. */
  home(root: HTMLElement, elsewhere: Pick<Shell, 'open' | 'restore'>): Viewer;
  mount(root: HTMLElement, events: PaneEvents): Viewer;
  /** The document that shows now, or null for the start screen. */
  shown(name: string | null): void;
  opened(handle: FileSystemFileHandle): void;
}

export interface Shell {
  open(job: (viewer: Viewer) => Promise<void>, name: string, from?: FileOf): Promise<void>;
  /** Opens a checkpoint, in the tab of its file where that is open. */
  restore(kept: Checkpoint): Promise<void>;
  openFile(file: File, handle?: FileSystemFileHandle | null): Promise<void>;
  wouldDiscard(): boolean;
}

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

export function startShell({ stage, home: mountHome, mount, shown, opened }: ShellOptions): Shell {
  const homeRoot = stage.querySelector<HTMLElement>('[data-pane]')!;
  const blueprint = paneOf(homeRoot);
  /** What the bar has at its end whatever it shows. */
  const end = homeRoot.querySelector('[data-shell-end]');
  const docs: Doc[] = [];
  /** The document last touched; null while the start screen shows. */
  let active: Doc | null = null;
  /** The left and the right document, while two show. */
  let pair: [Doc, Doc] | null = null;
  const inPair = (doc: Doc | null) => pair !== null && doc !== null && pair.includes(doc);
  const two = () => WIDE.matches && inPair(active);

  /* What stands where the name was. */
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

  const home = mountHome(homeRoot, { open, restore });

  function dot() {
    const el = element('span', 'h-2 w-2 shrink-0 rounded-full bg-primary');
    el.setAttribute('role', 'img');
    el.title = el.ariaLabel = t('viewer.notSaved');
    return el;
  }

  function closer(doc: Doc, className: string) {
    const button = iconButton('close', `${t('viewer.closeShort')}: ${doc.name}`, className);
    button.addEventListener('click', (e) => {
      e.stopPropagation();
      close(doc);
    });
    return button;
  }

  function tabOf(doc: Doc) {
    const on = doc === active;
    const tab = element(
      'div',
      `group relative flex h-7 min-w-0 max-w-56 flex-1 items-center overflow-hidden rounded-lg transition-colors ${on ? 'bg-surface' : inPair(doc) && two() ? 'bg-surface/60' : 'hover:bg-surface/60'}`,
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
    button.addEventListener('click', () => show(doc));
    tab.addEventListener('auxclick', (e) => {
      if (e.button === 1) close(doc);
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
      if (waiting) paintTabs();
    });
  };
  for (const type of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(type, up);
  window.addEventListener('pointermove', (e) => {
    if (!e.buttons) up();
  });

  function paintTabs() {
    waiting = pressed;
    if (pressed) return;
    const many = docs.length > (active ? 1 : 0);
    const wide = WIDE.matches;
    tabs.hidden = !(wide && many);
    splitBtn.hidden = !(wide && active && docs.length > 1);
    splitBtn.setAttribute('aria-pressed', String(two()));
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

  function paint() {
    stage.toggleAttribute('data-split', two());
    for (const pane of [null, ...docs]) {
      // On the screen until now, also as the other half.
      if (pane && pane.root.dataset.pane !== 'away') pane.seen = Date.now();
      const root = pane?.root ?? homeRoot;
      const on = pane === active;
      const seen = on || (two() && inPair(pane));
      root.dataset.pane = !seen ? 'away' : two() && pane === pair![1] ? 'right' : 'left';
      root.toggleAttribute('data-active', on);
      root.toggleAttribute('data-tabs', WIDE.matches && docs.length > 1);
      root.querySelector<HTMLElement>('[data-pane-main]')!.inert = !seen;
    }
    // The bar of a document that still opens, or asks for its password, is not
    // there yet.
    const root = active?.root ?? homeRoot;
    const opened = root.querySelector('[data-viewer-open]:not([hidden])') !== null;
    const at = root.querySelector(opened ? '[data-viewer-tabs]' : '[data-shell-tabs]');
    // The bar loses the focus as it moves, and the tabs as they are made again.
    const focused = bar.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
    if (at && bar.parentElement !== at) {
      at.append(bar);
      if (end) at.closest('[data-pane-head]')!.firstElementChild!.append(end);
    }
    paintTabs();
    if (focused && !bar.contains(document.activeElement)) {
      const tab = tabs.querySelector<HTMLElement>('[aria-selected=true], [role=tab]');
      const next = tabs.contains(focused) || !bar.contains(focused) || focused.hidden ? (tab ?? count) : focused;
      next.focus();
    }
    shown(active?.name ?? null);
  }

  /** Brings a document to the front, in the half last touched where two show. */
  function show(doc: Doc | null) {
    warned.clear();
    bring(doc);
  }

  /** The documents that said their changes would be lost, since the last tab. */
  const warned = new Set<Doc>();

  function bring(doc: Doc | null) {
    showList(false);
    const before = active;
    if (before !== doc) before?.viewer.leave();
    if (before) before.seen = Date.now();
    if (doc) {
      doc.seen = Date.now();
      if (pair && !inPair(doc) && inPair(before)) pair[pair.indexOf(before!)] = doc;
    } else {
      home.refresh();
    }
    active = doc;
    paint();
  }

  const lately = (but: (Doc | null)[]) =>
    docs.filter((d) => !but.includes(d)).sort((a, b) => b.seen - a.seen)[0] ?? null;

  function close(doc: Doc) {
    if (doc.viewer.wouldDiscard()) {
      // The question is in the bar, and the list would cover it.
      if (doc !== active) show(doc);
      else showList(false);
      return;
    }
    remove(doc);
  }

  function remove(doc: Doc) {
    if (!docs.includes(doc)) return;
    docs.splice(docs.indexOf(doc), 1);
    const rest = pair?.find((d) => d !== doc) ?? null;
    const paired = inPair(doc);
    if (paired) pair = null;
    if (doc === active) {
      active = null;
      show((paired && rest) || lately([]));
    } else {
      paint();
    }
    doc.viewer.dispose();
    doc.root.remove();
    if (!list.hidden) showList(docs.length > 0);
  }

  splitBtn.addEventListener('click', () => {
    if (two()) pair = null;
    else {
      const other = lately([active]);
      if (!active || !other) return;
      pair = docs.indexOf(active) < docs.indexOf(other) ? [active, other] : [other, active];
    }
    paint();
  });
  addBtn.addEventListener('click', () => show(null));

  function rowOf(doc: Doc) {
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
    button.addEventListener('click', () => show(doc));
    row.append(
      button,
      closer(doc, 'mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-surface'),
    );
    return row;
  }

  function showList(on: boolean) {
    const focused = list.contains(document.activeElement);
    list.hidden = !on;
    count.setAttribute('aria-expanded', String(on));
    if (!on) {
      if (focused) count.focus();
      return;
    }
    const title = element('p', 'px-2 pb-1 pt-1.5 text-xs font-medium text-on-surface-variant');
    title.textContent = t('viewer.openDocuments');
    const add = element(
      'button',
      'mt-1 flex w-full items-center gap-2.5 rounded-lg px-2 py-2.5 text-left text-sm font-medium transition-colors hover:bg-surface-container',
    );
    add.innerHTML = svg(ICONS.add);
    add.append(t('viewer.openAFile'));
    add.addEventListener('click', () => {
      showList(false);
      home.pick();
    });
    // The one shown, then the last seen. The tabs keep the order they opened in.
    const seen = (doc: Doc) => (doc === active ? Infinity : doc.seen);
    const rows = [...docs].sort((a, b) => seen(b) - seen(a) || 0);
    list.replaceChildren(title, ...rows.map(rowOf), add);
    const box = count.getBoundingClientRect();
    list.style.top = `${box.bottom + 6}px`;
    list.style.left = `${Math.max(8, Math.min(box.right - list.offsetWidth, window.innerWidth - list.offsetWidth - 8))}px`;
    list.querySelector('button')?.focus();
  }

  count.addEventListener('click', () => showList(list.hidden === true));
  document.addEventListener('mousedown', (e) => {
    const target = e.target as Node;
    if (!list.hidden && !list.contains(target) && !count.contains(target)) showList(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !list.hidden) showList(false);
  });

  /* A press on a half, outside of its document, which reports its own. */
  function touched(doc: Doc) {
    if (!list.hidden) showList(false);
    if (doc !== active && two() && inPair(doc)) show(doc);
  }

  /* The document of that file. A handle is asked only of a handle. */
  async function sameAs(place: Place) {
    for (const doc of docs) {
      const has = doc.loading ? doc.from : { name: doc.name, ...doc.viewer.state() };
      if (!has) continue;
      if (place.handle && has.handle) {
        if (await place.handle.isSameEntry(has.handle).catch(() => false)) return doc;
      } else if (!place.handle && !has.handle && place.origin && has.origin && place.name === has.name) {
        if (place.origin.size === has.origin.size && place.origin.modified === has.origin.modified) return doc;
      }
    }
    return null;
  }

  type Job = (viewer: Viewer) => Promise<void>;

  // One at a time, so the same file twice in a drop is found open.
  let turn: Promise<void> = Promise.resolve();
  function next(step: () => Promise<void>) {
    const done = turn.then(step);
    turn = done.catch((e) => console.error(e));
    return done;
  }

  function open(job: Job, name: string, from?: FileOf) {
    return next(async () => {
      const place = from ? { name, handle: from.handle, origin: originOf(from.file) } : null;
      const same = place && (await sameAs(place));
      if (!same) return add(job, name, place);
      show(same);
      if (from && !same.loading) void same.viewer.lookAgain(from.file);
    });
  }

  function restore(kept: Checkpoint) {
    return next(async () => {
      const mine = docs.find((d) => d.kept === kept.id || d.viewer.state().kept === kept.id);
      if (mine) return show(mine);
      // Another window has it, or it is gone.
      if (!(await listCheckpoints()).some((c) => c.id === kept.id)) return home.refresh();
      const same = await sameAs(kept);
      const job: Job = (v) => v.restore(kept);
      if (!same) return add(job, kept.name, kept, kept.id);
      show(same);
      // Changes there stay, and the checkpoint stays in the list.
      if (same.dirty || same.loading) return;
      same.kept = kept.id;
      run(same, job);
    });
  }

  /* The file opens on its own time: a password can take long. */
  function run(doc: Doc, job: Job) {
    doc.loading = true;
    job(doc.viewer)
      .catch((e) => failed(doc, t('viewer.couldNotOpen', { name: doc.name }), String(e?.message ?? e)))
      .finally(() => {
        doc.loading = false;
        doc.kept = null;
      });
  }

  function failed(doc: Doc, message?: string, detail = '') {
    // Closed while it was opening.
    if (!docs.includes(doc)) return;
    const inUse = doc !== active ? active : null;
    remove(doc);
    if (!message) return;
    if (inUse?.viewer.warn(`${message} ${detail}`.trim())) return;
    show(null);
    home.fail(message, detail);
  }

  function add(job: Job, name: string, from: Place | null, kept: string | null = null) {
    const root = blueprint.cloneNode(true) as HTMLElement;
    stage.append(root);
    const doc: Doc = { root, viewer: null!, name, dirty: false, seen: Date.now(), from, loading: false, kept };
    doc.viewer = mount(root, {
      onDocument(about) {
        if (!about) return;
        doc.name = about.name;
        if (about.handle) opened(about.handle);
        paint();
      },
      onDirty(dirty) {
        doc.dirty = dirty;
        warned.delete(doc);
        paintTabs();
      },
      onTouch: () => touched(doc),
      onClose: () => close(doc),
      onFailed: (message, detail) => failed(doc, message, detail),
      onShown: () => {
        if (doc === active) paint();
      },
      isActive: () => doc === active,
      async onPlaced(handle) {
        // Another tab has that file: what is there stays, and belongs to no file.
        for (const other of docs) {
          const has = other === doc ? null : other.viewer.state().handle;
          if (has && (await handle.isSameEntry(has).catch(() => false))) other.viewer.detach();
        }
      },
      onAlert: (message) => {
        active?.viewer.warn(message.includes(doc.name) ? message : `${doc.name}: ${message}`);
      },
    });
    root.querySelector('[data-pane-main]')!.addEventListener('pointerdown', () => touched(doc));
    root.querySelector('[data-pane-foot]')!.addEventListener('pointerdown', () => touched(doc));
    docs.push(doc);
    show(doc);
    run(doc, job);
  }

  /* A document without changes that nobody saw for a day. Without a handle it stays, because the
     recent files do not have it. */
  function tidy() {
    if (WIDE.matches) return;
    for (const doc of [...docs]) {
      const isUnseen = doc !== active && Date.now() - doc.seen > UNSEEN;
      if (isUnseen && !doc.dirty && !doc.loading && doc.viewer.state().handle) remove(doc);
    }
  }
  window.setInterval(tidy, 60 * 60 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) tidy();
  });

  WIDE.addEventListener('change', paint);
  let width = 0;
  new ResizeObserver(() => {
    if (bar.clientWidth === width) return;
    width = bar.clientWidth;
    showList(false);
    paintTabs();
  }).observe(bar);
  paint();

  return {
    open,
    restore,
    openFile: (file, handle = null) => open((v) => v.openFile(file, handle), file.name, { file, handle }),
    wouldDiscard() {
      // Each says so once. Going to the next one keeps what was said.
      const doc = docs.find((d) => !warned.has(d) && d.viewer.wouldDiscard());
      if (!doc) return false;
      warned.add(doc);
      if (doc !== active) bring(doc);
      return true;
    },
  };
}

/* The pane of a document: that of the start screen without what is only there. */
function paneOf(home: HTMLElement) {
  const pane = home.cloneNode(true) as HTMLElement;
  for (const el of pane.querySelectorAll('[data-shell-only], [data-shell-end]')) el.remove();
  for (const el of pane.querySelectorAll('[id]')) el.removeAttribute('id');
  const pick = pane.querySelector('[data-viewer-pick]')!;
  pane.querySelector('[data-viewer-actions]')!.replaceChildren(pick);
  return pane;
}
