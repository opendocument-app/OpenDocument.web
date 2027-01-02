/*
  The frame a document is rendered in, and the only way to it.

  It runs the renderer's own scripts and nothing of ours but `frame-bridge.js`,
  which goes into the markup before it mounts. It is sandboxed without
  `allow-same-origin`, so this side never touches its dom: every command goes
  over `postMessage`, and every answer comes back the same way.

  The renderer posts JSON strings of `{type, detail}`, the answer to an `ask`
  or one of its `odr.on*` callbacks. The bridge posts objects, for what the
  renderer does not tell a host.
*/
import type {
  AnnotationChangeDetail,
  AnnotationToolChangeDetail,
  CellsStaleDetail,
  DrawingToolChangeDetail,
  EditChangeDetail,
  EditModeChangeDetail,
  EditRefusedDetail,
  LinkPressDetail,
  Odr as Page,
  OdrAnnotation,
  OdrEditing,
  OdrPresentation,
  OdrReadAloud,
  PageCapabilities,
  PageChangeDetail,
  PresentationChangeDetail,
  SearchChangeDetail,
  SelectionStyle,
  Utterance,
} from '@opendocument/odr-core/page';
import { operationsOf } from './apply-log';
import bridgeSource from './frame-bridge.js?raw';
import { t } from '../common/strings';

/* The calls of the page by their path, `setPage` or `editing.insertTable`. */
type Method = (...args: any[]) => unknown;
type CallsOf<T, Path extends string> = {
  [K in keyof T & string as NonNullable<T[K]> extends Method ? `${Path}${K}` : never]: Extract<NonNullable<T[K]>, Method>;
};
type PageCalls = CallsOf<Page, ''> &
  CallsOf<OdrEditing, 'editing.'> &
  CallsOf<OdrAnnotation, 'annotation.'> &
  CallsOf<OdrPresentation, 'presentation.'> &
  CallsOf<OdrReadAloud, 'readAloud.'>;
type Args<K extends keyof PageCalls> = Parameters<PageCalls[K]>;
export type Answer<K extends keyof PageCalls> = Awaited<ReturnType<PageCalls[K]>>;

/** What the renderer reports. */
export interface PageEvents {
  ready: PageCapabilities;
  zoomChange: { zoom: number };
  textScaleChange: number;
  pageChange: PageChangeDetail;
  editModeChange: EditModeChangeDetail;
  editChange: EditChangeDetail;
  editRefused: EditRefusedDetail;
  cellsStale: CellsStaleDetail;
  selectionChange: SelectionStyle;
  searchChange: SearchChangeDetail;
  readAloud: Utterance | null;
  presentationChange: PresentationChangeDetail;
  annotationChange: AnnotationChangeDetail;
  annotationRefused: unknown;
  annotationToolChange: AnnotationToolChangeDetail;
  drawingToolChange: DrawingToolChangeDetail;
  /** A link out of the document, or an entry of an archive. */
  linkPress: LinkPressDetail;
  error: { code: number; message: string };
}

/** What the bridge reports. */
export interface BridgeEvents {
  focus: object;
  press: object;
  escape: object;
  find: object;
  /** Ctrl+Tab, and back with Shift. */
  next: { step: 1 | -1 };
  print: object;
  printed: object;
  zoomKey: { what: 'in' | 'out' | 'fit'; text: boolean };
}

type Handlers<Events> = { [K in keyof Events]: (detail: Events[K]) => void };
export type PageHandlers = Partial<Handlers<PageEvents>>;
/** Who takes none of an event leaves it out. */
export type BridgeHandlers = Partial<Handlers<BridgeEvents>>;

/** How long a frame may take to answer. */
const PATIENCE = 5000;

/*
  The bridge goes in just before `</body>`: after the renderer's own scripts,
  which are written at the end of the body, so everything it wires exists by
  the time it runs. A view without a body - there is none today - gets it at
  the end, where it still runs.
*/
function withBridge(html: string) {
  const script = `<script>${bridgeSource}</script>`;
  const end = html.lastIndexOf('</body>');
  return end < 0 ? html + script : html.slice(0, end) + script + html.slice(end);
}

export type DocumentFrame = ReturnType<typeof createFrame>;

/** `onLog` gets the log that `takeLog` asks for. */
export function createFrame(host: HTMLElement, signal: AbortSignal, onLog: (log: string) => void) {
  let current: HTMLIFrameElement | null = null;
  let onPage: PageHandlers = {};
  let onBridge: BridgeHandlers = {};

  /** Answers the frame owes, by the id of the question. */
  const owed = new Map<unknown, (answer: { value?: unknown; error?: string }) => void>();
  let nextId = 1;
  /** The questions whose answer is the log of the page. */
  const logs = new Set<unknown>();

  /* `*` because the frame has no origin to name. */
  const post = (message: object) => current?.contentWindow?.postMessage(message, '*');

  /** Closes the cell that is typed in, which makes it a change or says why not. */
  const closeCell = () => post({ odrViewer: true, type: 'closeCell' });

  /* A frame that never answers - torn down meanwhile - fails the question
     rather than hanging the button that waits on it. */
  function question(message: object, id = nextId++): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        owed.delete(id);
        reject(new Error(t('viewer.noAnswer')));
      }, PATIENCE);
      owed.set(id, ({ value, error }) => {
        window.clearTimeout(timer);
        if (error === undefined) resolve(value);
        else reject(new Error(error));
      });
      post({ ...message, id });
    });
  }

  function settle(answer: { id: unknown; value?: unknown; error?: string }) {
    // Not left to who asked: the question can be over by now, and the page does
    // not have the log any more.
    if (logs.delete(answer?.id) && answer.error === undefined) onLog(answer.value as string);
    const waiting = owed.get(answer?.id);
    owed.delete(answer?.id);
    waiting?.(answer);
  }

  function hearPage(message: string) {
    let type: keyof PageEvents | 'answer';
    let detail: any;
    try {
      ({ type, detail } = JSON.parse(message));
    } catch {
      return;
    }
    if (type === 'answer') settle(detail);
    else if (Object.hasOwn(onPage, type)) onPage[type]?.(detail as never);
  }

  function hearBridge(message: any) {
    const type: keyof BridgeEvents | 'background' = message.type;
    if (type === 'background') wear(message.color);
    else if (Object.hasOwn(onBridge, type)) onBridge[type]?.(message as never);
  }

  /*
    The renderer paints its canvas on the document's `body` - white behind
    reflowing text, #525659 behind paginated pages - and that is what a
    rubber-band scroll past either end should paint, not the host's own colour
    behind a transparent root. On the element rather than in the document, so
    what is shown stays exactly as the renderer wrote it.
  */
  function wear(colour: unknown) {
    if (typeof colour !== 'string' || /^rgba\(0, 0, 0, 0\)$|^transparent$/.test(colour)) return;
    current!.style.background = colour;
  }

  // A message from a frame that was torn down, or from anything else on the
  // page, is not ours.
  window.addEventListener('message', ({ source, data }) => {
    if (!current || source !== current.contentWindow) return;
    if (typeof data === 'string') hearPage(data);
    else if (data?.odrViewer === true) hearBridge(data);
  }, { signal });

  /*
    A fresh iframe per document, appended to a container that is already
    visible. Reusing one long-lived frame looks tidier but races the layout:
    assigning content to a frame the browser has not laid out yet - because it
    was `display:none` a moment ago, or because wasm instantiation hogged the
    main thread through the intervening frames - loads the document and never
    paints it.

    The markup goes in through `srcdoc` rather than a `blob:` URL. Both are
    equivalent on Chrome and Firefox, but iOS Safari does not reliably render a
    `blob:` document inside an iframe - it shows an empty frame. `srcdoc` also
    has no object URL to revoke.

    The images are embedded and the fonts inlined, so the frame reaches no
    origin at all.
  */
  function mount(html: string) {
    const frame = document.createElement('iframe');
    frame.title = t('viewer.renderedDocument');
    // `allow-scripts` without `allow-same-origin`: the renderer's own scripts
    // run - they are the editor, the cell overlay, the annotator and the zoom
    // - and the document gets an opaque origin, so a `javascript:` link in it
    // runs there and nowhere else. Granting both would be no sandbox at all.
    // `allow-modals`: without it the browser ignores the frame's `print`.
    frame.setAttribute('sandbox', 'allow-scripts allow-modals');
    // No background of our own: a rendered document paints its own canvas, and
    // forcing white here is what shows through when a phone rubber-bands past
    // the content.
    frame.className = 'h-full w-full border-0';
    host.replaceChildren(frame);
    current = frame;
    frame.srcdoc = withBridge(html);
  }

  function unmount() {
    for (const waiting of owed.values()) waiting({ error: t('viewer.documentClosed') });
    owed.clear();
    logs.clear();
    host.replaceChildren();
    current = null;
  }

  /* One step at a time, so that a second press asks the page where it is
     after the first one moved. */
  let turn: Promise<void> = Promise.resolve();
  function inTurn(step: () => Promise<void>) {
    const frame = current;
    turn = turn.then(() => (frame === current ? step() : undefined)).catch((e) => console.warn(e));
  }

  return {
    mount,
    unmount,
    /** The mounted frame, which tells whether it is still the same one. */
    current: () => current,
    focus: () => current?.focus(),
    /** Who hears the frame. */
    listen(page: PageHandlers, bridge: BridgeHandlers) {
      onPage = page;
      onBridge = bridge;
    },
    /** Calls `odr.<name>` in the page, without an answer. */
    call<K extends keyof PageCalls>(name: K, ...args: Args<K>) {
      post({ call: name, args });
    },
    /** A call with an answer. */
    ask: <K extends keyof PageCalls>(name: K, ...args: Args<K>) =>
      question({ call: name, args }) as Promise<Answer<K>>,
    closeCell,
    /** Has the page hand its log over and start a new one. */
    async takeLog() {
      const id = nextId++;
      logs.add(id);
      closeCell();
      await question({ call: 'editing.takeOperations', args: [] }, id);
    },
    /** Whether the page has edits that it did not hand over, also in a cell that
        is still open. True without an answer. */
    async hasEdits() {
      closeCell();
      const log = await question({ call: 'editing.getOperations', args: [] }).catch(() => null);
      return log === null || operationsOf(log as string).length > 0;
    },
    print: () => void post({ odrViewer: true, type: 'print' }),
    inTurn,
  };
}
