/*
  Several documents in one window. Every document has a view of its own, with
  its own bar, frame and state, in a pane of the grid; the start screen is a
  pane too. A pane never moves in the page, because a frame that moves loads
  again. The bar of the pane last touched shows, with the tabs in the place of
  the name. A document out of sight stays laid out, so it keeps its place.
*/
import { t } from '../common/strings';
import { sameOrigin, type Checkpoint, type Origin, type Place, type Platform } from '../document/host';
import { controlsOf } from '../common/controls';
import { createDocumentView, type DocumentHost, type DocumentView } from '../document/document-view';
import type { OpenRequest } from '../document/open-request';
import { createPanel } from '../document/panel';
import { canDrop } from './file-drop';
import { createStartScreen } from './start-screen';
import { createTabBar, WIDE, type Tab } from './tab-bar';

/** On a phone, a document nobody saw for this long closes itself. */
const UNSEEN = 24 * 60 * 60 * 1000;

interface Doc extends Tab {
  root: HTMLElement;
  view: DocumentView;
  /** What it opens from, until the view can say it. */
  from: From | null;
  loading: boolean;
  /** The checkpoint it was made for. */
  kept: string | null;
}

/** What tells a file from another: its place, or its name, size and time. */
interface From {
  name: string;
  place: Place | null;
  origin: Origin | null;
}

export interface ShellOptions {
  /** The grid of `shellPage`. Its one pane is the start screen. */
  stage: HTMLElement;
  /** The document that shows now, or null for the start screen. */
  shown(name: string | null): void;
  opened(place: Place): void;
  platform: Platform;
}

export interface Shell {
  /** Opens it in a tab of its own, or goes to the one that has the file. */
  open(request: OpenRequest): Promise<void>;
  /** Whether every document may go, after a question for each with changes. */
  mayGo(): Promise<boolean>;
}

export function startShell({ stage, shown, opened, platform }: ShellOptions): Shell {
  const { files, checkpoints } = platform;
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

  const partsOf = (root: HTMLElement) => {
    const controls = controlsOf(root);
    return { controls, panel: createPanel(controls), platform };
  };
  const home = createStartScreen({
    ...partsOf(homeRoot),
    opener: { open, restore },
    title: t('shell.start'),
    hint: canDrop() ? t('shell.hintDrop') : t('shell.hint'),
    multiple: true,
  });
  const tabs = createTabBar<Doc>({
    state: () => ({ docs, active, split: two() ? pair : null }),
    onShow: show,
    onClose: close,
    onSplit: split,
    onPick: home.pick,
  });
  const { bar } = tabs;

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
    tabs.keepFocus(() => {
      if (at && bar.parentElement !== at) {
        at.append(bar);
        if (end) at.closest('[data-pane-head]')!.firstElementChild!.append(end);
      }
      tabs.paint();
    });
    shown(active?.name ?? null);
  }

  /** Brings a document to the front, in the half last touched where two show. */
  function show(doc: Doc | null) {
    tabs.closeList();
    const before = active;
    if (before !== doc) before?.view.leave();
    if (before) before.seen = Date.now();
    if (doc) {
      doc.seen = Date.now();
      if (pair && !inPair(doc) && inPair(before)) pair[pair.indexOf(before!)] = doc;
    } else {
      home.rest();
    }
    active = doc;
    paint();
  }

  const lately = (but: (Doc | null)[]) =>
    docs.filter((d) => !but.includes(d)).sort((a, b) => b.seen - a.seen)[0] ?? null;

  async function close(doc: Doc) {
    if (await doc.view.mayGo()) remove(doc);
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
    doc.view.dispose();
    doc.root.remove();
    tabs.refreshList();
  }

  /** Shows the document last seen beside the active one, or ends that. */
  function split() {
    if (two()) pair = null;
    else {
      const other = lately([active]);
      if (!active || !other) return;
      pair = docs.indexOf(active) < docs.indexOf(other) ? [active, other] : [other, active];
    }
    paint();
  }

  /* A press on a half, outside of its document, which reports its own. */
  function touched(doc: Doc) {
    tabs.closeList();
    if (doc !== active && two() && inPair(doc)) show(doc);
  }

  /* The document of that file. A place is compared only with a place. */
  async function sameAs(from: From) {
    for (const doc of docs) {
      const has = doc.loading ? doc.from : { name: doc.name, ...doc.view.state() };
      if (!has) continue;
      if (from.place && has.place) {
        if (await files.isSame(from.place, has.place)) return doc;
      } else if (!from.place && !has.place && from.origin && has.origin && from.name === has.name) {
        if (sameOrigin(from.origin, has.origin)) return doc;
      }
    }
    return null;
  }

  type Job = (view: DocumentView) => Promise<void>;

  // One at a time, so the same file twice in a drop is found open.
  let turn: Promise<void> = Promise.resolve();
  function next(step: () => Promise<void>) {
    const done = turn.then(step);
    turn = done.catch((e) => console.error(e));
    return done;
  }

  function open(request: OpenRequest) {
    return next(async () => {
      const { name, origin, place = null } = request;
      const from = origin ? { name, place, origin } : null;
      const same = from && (await sameAs(from));
      if (!same) return add((view) => view.open(request), name, from);
      show(same);
      if (!same.loading) void same.view.lookAgain(request);
    });
  }

  function restore(kept: Checkpoint) {
    return next(async () => {
      const mine = docs.find((d) => d.kept === kept.id || d.view.state().kept === kept.id);
      if (mine) return show(mine);
      // Another window has it, or it is gone.
      if (!(await checkpoints?.list())?.some((c) => c.id === kept.id)) return home.rest();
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
    job(doc.view)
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
    if (inUse?.view.warn(`${message} ${detail}`.trim())) return;
    show(null);
    home.fail(message, detail);
  }

  function add(job: Job, name: string, from: From | null, kept: string | null = null) {
    const root = blueprint.cloneNode(true) as HTMLElement;
    stage.append(root);
    const host: DocumentHost = {
      onDocument(about) {
        if (!about) return;
        doc.name = about.name;
        if (about.place) opened(about.place);
        paint();
      },
      onDirty(dirty) {
        doc.dirty = dirty;
        tabs.paint();
      },
      onTouch: () => touched(doc),
      onClose: () => close(doc),
      onFailed: (message, detail) => failed(doc, message, detail),
      onShown: () => {
        if (doc === active) paint();
      },
      isActive: () => doc === active,
      async onPlaced(place) {
        // Another tab has that file: what is there stays, and belongs to no file.
        for (const other of docs) {
          const has = other === doc ? null : other.view.state().place;
          if (has && (await files.isSame(place, has))) other.view.detach();
        }
      },
      onAsk() {
        // The question is in the bar, and the list would cover it.
        if (doc !== active) show(doc);
        else tabs.closeList();
      },
      onAlert: (message) => {
        active?.view.warn(message.includes(doc.name) ? message : `${doc.name}: ${message}`);
      },
    };
    const view = createDocumentView({ ...partsOf(root), host, takesPrintKey: true });
    const doc: Doc = { root, view, name, dirty: false, seen: Date.now(), from, loading: false, kept };
    root.querySelector('[data-pane-main]')!.addEventListener('pointerdown', () => touched(doc));
    root.querySelector('[data-pane-foot]')!.addEventListener('pointerdown', () => touched(doc));
    docs.push(doc);
    show(doc);
    run(doc, job);
  }

  /* A document without changes that nobody saw for a day. Without a place it stays:
     the recent files do not have it. */
  function tidy() {
    if (WIDE.matches) return;
    for (const doc of [...docs]) {
      const isUnseen = doc !== active && Date.now() - doc.seen > UNSEEN;
      if (isUnseen && !doc.dirty && !doc.loading && doc.view.state().place) remove(doc);
    }
  }
  window.setInterval(tidy, 60 * 60 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) tidy();
  });

  WIDE.addEventListener('change', paint);
  paint();

  return {
    open,
    async mayGo() {
      for (const doc of [...docs]) {
        if (docs.includes(doc) && !(await doc.view.mayGo())) return false;
      }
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
