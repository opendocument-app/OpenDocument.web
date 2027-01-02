/*
  When a checkpoint of the changes is made: a moment after the last one, at
  least every half minute while they go on, and at once when the page goes to
  the background. What a checkpoint is and where it goes is the host's part.
*/

/** Quiet time after the last change. */
const QUIET = 5000;
/** The longest a change waits while more follow. */
const LONGEST = 30000;
/** A checkpoint may take a tenth of the time, so nine parts rest. */
const REST = 9;
/** Between two tries while a stroke or a composition runs. */
const AGAIN = 1000;

export interface AutosaveHost<T> {
  /** True during a stroke or a composition. */
  busy(): Promise<boolean>;
  /** The changes as they are now, or null where they are in flux. */
  read(): Promise<T | null>;
  /** Decodes, applies and stores. The checkpoint before stays until this is
      done. False where the engine refused some of the changes. */
  keep(id: string, changes: T, time: number): Promise<boolean>;
  drop(id: string): void;
  /** Says that this window has the checkpoint, until the answer is called. */
  hold(id: string): () => void;
  /** Said once until one works again: the changes since then are not kept. */
  failed(since: number): void;
  /** One works again, after `failed`. */
  works(): void;
}

const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

export function createAutosave<T>(host: AutosaveHost<T>) {
  /** The checkpoint of the open document. */
  let mine: { id: string; gone: boolean; free: () => void } | null = null;
  /** The first change that no checkpoint has yet, or 0. */
  let since = 0;
  let last = 0;
  let version = 0;
  /** No checkpoint before this. */
  let rest = 0;
  let running = false;
  let told = false;
  let timer: number | undefined;

  function own(id: string, free = host.hold(id)) {
    mine = { id, gone: false, free };
    return mine;
  }

  function plan(at = Math.max(Math.min(last + QUIET, since + LONGEST), rest)) {
    window.clearTimeout(timer);
    if (since && !running) timer = window.setTimeout(() => void run(), Math.max(0, at - Date.now()));
  }

  function tell(from: number) {
    if (told) return;
    told = true;
    host.failed(from);
  }

  /* `leaving`: the page may not come back, so nothing holds it up. */
  async function run(leaving = false) {
    window.clearTimeout(timer);
    if (running || !since) return;
    running = true;
    const to = mine ?? own(newId());
    const from = since;
    const at = version;
    let retry = false;
    try {
      // A keyboard can leave a composition open for as long as nobody types a space.
      const waits = !leaving && Date.now() < from + LONGEST;
      const changes = waits && (await host.busy()) ? null : await host.read();
      if (to.gone) return;
      if (!changes) {
        retry = true;
        return;
      }
      const began = Date.now();
      const whole = await host.keep(to.id, changes, began);
      rest = Date.now() + (Date.now() - began) * REST;
      if (to === mine) {
        since = version === at ? 0 : began;
        if (!whole) tell(from);
        else if (told) {
          told = false;
          host.works();
        }
      }
    } catch (e) {
      console.warn(e);
      rest = Date.now() + LONGEST;
      if (to === mine) tell(from);
    } finally {
      running = false;
      // Saved or closed meanwhile.
      if (to.gone) host.drop(to.id);
      if (retry) plan(Date.now() + AGAIN);
      else plan();
    }
  }

  /** The document has no changes any more. */
  function forget() {
    since = 0;
    window.clearTimeout(timer);
    if (!mine) return;
    mine.gone = true;
    mine.free();
    host.drop(mine.id);
    mine = null;
  }

  return {
    changed() {
      last = Date.now();
      since ||= last;
      version++;
      plan();
    },
    /** Now, for a page that goes to the background. */
    now: () => void run(true),
    forget,
    /** The document goes, and what is kept stays for the next start. */
    leave() {
      since = 0;
      window.clearTimeout(timer);
      mine?.free();
      mine = null;
    },
    /** The open document is this checkpoint, held already. */
    adopt: (id: string, free: () => void) => void own(id, free),
    /** Whether there are changes that no checkpoint has. */
    pending: () => since !== 0 || running,
    opened() {
      told = false;
      rest = 0;
    },
  };
}
