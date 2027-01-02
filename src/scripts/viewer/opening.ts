/*
  How a document gets into a view: from a file, from an archive and back, and
  from a checkpoint. Each open is a session of its own, so one that is
  overtaken by the next sees that and stops.
*/
import {
  checkpointBytes,
  discardCheckpoint,
  listCheckpoints,
  originOf,
  sameOrigin,
  takeCheckpoint,
  type Checkpoint,
  type Origin,
} from '../checkpoints';
import type { View } from '@opendocument/odr-core';
import type { ReadingPosition } from '@opendocument/odr-core/page';
import { shortTime } from '../files';
import { t } from '../strings';
import { entryName, readEntry } from './archive';
import type { HeldCheckpoint } from './checkpointing';
import { detectedType, loadEngine } from './engine';
import { explain, openDocument, OpenFailure } from './open-document';
import type { OpenRequest } from './open-request';
import type { Panel } from './panel';
import { download } from './save-target';
import { newSession, type ArchiveStep, type Session } from './session';
import type { ViewContext } from './view-context';

/** What the view itself opens knows more than a request of the user. */
interface Load extends OpenRequest {
  parents?: ArchiveStep[];
  kept?: HeldCheckpoint;
  /** Where the reader was, or the entry they came from. */
  position?: ReadingPosition | null;
  entry?: string;
}

export interface OpeningHost {
  /** Takes the place of the document before, which goes. */
  begin(next: Session, kept?: HeldCheckpoint): void;
  /** Shows the panel in the place of the document. */
  showPanel(): void;
  /** The session has its document, and this is how it looks. */
  show(html: string, views: View[]): void;
  /** Nothing opened. Without a failure, the user gave up. */
  onFailed(failure?: OpenFailure): void;
  /** False where the document has changes that the user wants to keep. */
  mayGo(): Promise<boolean>;
  /** Stops the input of a page without changes; false where it has some. */
  holdStill(): Promise<boolean>;
  saveCopy(): void;
}

export interface OpeningOptions {
  /** A save writes back to the file, where the browser gives a handle. */
  saveInPlace: boolean;
  /** Changes nobody saved are kept, and offered with their file. */
  offersKept: boolean;
}

export function createOpening({ frame, session, alert, isActive }: ViewContext, panel: Panel, options: OpeningOptions, host: OpeningHost) {
  async function load(request: Load) {
    const { name, file, kept, parents = [] } = request;
    const now = newSession({
      name,
      parents,
      handle: options.saveInPlace ? (request.handle ?? null) : null,
      origin: kept?.origin ?? (file ? originOf(file) : null),
      checkpoint: kept?.id ?? null,
      restoring: Boolean(kept),
      next: { edit: false, position: request.position ?? kept?.position ?? null, entry: request.entry ?? null },
    });
    host.begin(now, kept);
    const isWanted = () => session() === now;
    try {
      panel.busy(request.waiting ?? t('viewer.loadingRenderer'));
      const bytes = await request.read();
      if (!isWanted()) return;
      panel.busy(t('viewer.loadingRenderer'));
      const odr = await loadEngine().catch((e) => {
        const detail = [e?.name, e?.message].filter(Boolean).join(': ');
        throw new OpenFailure(t('viewer.rendererFailed'), detail || t('viewer.checkConnection'));
      });
      const result = await openDocument({
        odr,
        bytes,
        name,
        keptKind: kept?.kind,
        askPassword(wrong) {
          // An archive entry asks while the archive's page is still up.
          host.showPanel();
          return panel.askPassword(name, wrong, isActive());
        },
        progress: (message) => isWanted() && panel.busy(message),
        isWanted,
      });
      if (!isWanted()) return void result?.opened.engine.close();
      if (!result) return await failed(now);
      Object.assign(now, result);
      // A blank page is there to be typed into.
      now.next.edit = bytes === null;

      panel.busy(t('viewer.rendering', { name }));
      const { engine } = result.opened;
      // View 0 is the document itself, the ones after it its sheets.
      const [{ html }, views] = await Promise.all([engine.render(0), engine.listViews()]);
      if (!isWanted()) return;
      now.restoring = false;
      now.changes.restored = Boolean(kept);
      host.show(html, views);
      if (options.offersKept && file) void offerKept(now);
    } catch (e) {
      if (isWanted()) await failed(now, explain(e, name));
    }
  }

  /* One from an archive goes back to the archive and says it there. */
  async function failed(now: Session, failure?: OpenFailure) {
    if (now.parents.length) {
      return backToArchive(now, failure && `${failure.message} — ${failure.detail}`);
    }
    if (failure && now.restoring) {
      // The file of the user is not what is broken.
      console.warn(failure);
      failure = new OpenFailure(t('viewer.changesNotRestored'));
    }
    host.onFailed(failure);
  }

  /* Opens the archive the document came from again, with the focus on the
     entry, and says `error` there. */
  async function backToArchive({ parents }: Session, error?: string) {
    const { bytes, name, handle, entry } = parents.at(-1)!;
    await load({ name, handle, entry, parents: parents.slice(0, -1), read: async () => bytes });
    if (error && session().opened?.latest === bytes) alert.show({ message: error });
  }

  /*
    An entry of the open archive, by its path in the archive: opened as the
    file itself, with the archive one step back, or saved as a download. An
    entry the engine cannot show stays in the list, so the error panel does
    not take the way back.
  */
  async function openEntry(path: string, save: boolean, label: string) {
    const now = session();
    const { opened, kind, parents, handle } = now;
    if (!opened?.latest || !kind.archive) return;
    const name = entryName(path, label);
    let entry: Awaited<ReturnType<typeof readEntry>>;
    try {
      entry = await readEntry(opened.engine, path);
    } catch (e: any) {
      if (session() !== now) return;
      const detail = e?.message || e?.name || t('viewer.unknownError');
      alert.show({ message: t('viewer.couldNotReadEntry', { name, archive: now.name, detail }) });
      return;
    }
    const { bytes, mimeType } = entry;
    if (save) return download(bytes, name, mimeType || 'application/octet-stream');
    if (!(await detectedType(await loadEngine(), bytes, name))?.capabilities.translateHtml) {
      return alert.warn(t('viewer.cannotShowEntry', { name }));
    }
    if (session() !== now) return;
    const step = { bytes: opened.latest, name: now.name, handle, entry: path };
    await load({ name, parents: [...parents, step], read: async () => bytes });
  }

  /* Opens a checkpoint as the document: not saved yet, and a save goes to the
     original. If the original changed since, a save asks for another place.
     `original` is what is known of it. */
  async function restore(kept: Checkpoint, original: Origin | null = null) {
    const before = session();
    const isTaken = () => before.checkpoint === kept.id;
    // A second press can come while the page is asked.
    if (isTaken() || !(await host.mayGo()) || isTaken()) return;
    before.checkpoint = kept.id;
    /* A document that is open stays as it is. */
    const giveUp = (message?: string) => {
      before.checkpoint = null;
      if (!before.opened) host.onFailed(message ? new OpenFailure(message) : undefined);
      else if (message) alert.show({ message });
    };
    let handle: any = options.saveInPlace ? kept.handle : null;
    if (handle) {
      try {
        // The click is the gesture the browser needs for its prompt.
        if ((await handle.requestPermission?.({ mode: 'read' })) === 'denied') handle = null;
        else original = originOf(await handle.getFile());
      } catch {
        handle = null;
      }
    }
    // Another window can have it, since the list was painted.
    const free = await takeCheckpoint(kept.id);
    if (!free) return session() === before ? giveUp() : undefined;
    const bytes = await checkpointBytes(kept.id);
    if (!bytes || session() !== before) {
      free();
      if (session() === before) giveUp(t('viewer.changesNotRestored'));
      return;
    }
    const changed = !sameOrigin(kept.origin, original);
    await load({ name: kept.name, handle: changed ? null : handle, kept: { ...kept, free }, read: async () => bytes });
    if (changed && session().changes.restored) sayChanged();
  }

  /* The file that just opened has a checkpoint: with a handle, of the same
     file, and without one, of a file with this name. */
  async function offerKept(now: Session) {
    const { name, handle } = now;
    for (const kept of await listCheckpoints()) {
      const same =
        handle && kept.handle ? await handle.isSameEntry(kept.handle).catch(() => false) : kept.name === name;
      if (!same || !kept.origin || session() !== now || now.changes.dirty) continue;
      const discard = () => {
        void discardCheckpoint(kept.id);
        alert.clear();
      };
      alert.show({
        message: t('viewer.changesKept', { time: shortTime(kept.time) }),
        tone: 'warn',
        actions: [
          [t('viewer.restore'), () => void restore(kept, now.origin)],
          [t('viewer.discard'), discard],
        ],
      });
      return;
    }
  }

  /*
    The file was opened again. If it changed on the disk, it loads again. With
    changes here too, they stay, and a save asks for another place.
  */
  async function lookAgain(file: File) {
    const now = session();
    const { handle, parents } = now;
    if (!now.opened || !handle || sameOrigin(now.origin, originOf(file))) return;
    const bytes = await file.arrayBuffer().catch(() => null);
    const position = await frame.ask('getPosition').catch(() => null);
    const isStill = () => session() === now && now.handle === handle;
    if (!bytes || !isStill()) return;
    const isFree = !now.changes.dirty && (!now.can.edit || (await host.holdStill()));
    if (!isStill()) return;
    if (!isFree) return detach();
    await load({ name: file.name, file, handle, parents, position, read: async () => new Uint8Array(bytes) });
  }

  /** Another document has the file: a save asks for another place. */
  function detach() {
    const now = session();
    // An entry has no file of its own, but its archive has.
    for (const up of now.parents) up.handle = null;
    if (!now.handle) return;
    now.handle = null;
    sayChanged();
  }

  function sayChanged() {
    alert.show({
      message: t('viewer.originalChanged', { name: session().name }),
      tone: 'warn',
      actions: [[t('viewer.saveCopy'), host.saveCopy]],
    });
  }

  return {
    open(request: OpenRequest) {
      host.showPanel();
      return load(request);
    },
    restore,
    openEntry,
    /** Back to the archive the open document came from. */
    async up() {
      const now = session();
      if (now.parents.length && (await host.mayGo())) void backToArchive(now);
    },
    lookAgain,
    detach,
  };
}
