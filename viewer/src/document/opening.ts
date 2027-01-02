/*
  How a document gets into a view: from a file, from an archive and back, and
  from a checkpoint. Each open is a session of its own, so one that is
  overtaken by the next sees that and stops.
*/
import type { View } from '@opendocument/odr-core';
import { shortTime } from '../common/files';
import { t } from '../common/strings';
import { entryName, readEntry } from './archive';
import type { HeldCheckpoint } from './checkpointing';
import { detectedType } from './engine';
import { sameOrigin, type Checkpoint, type Origin } from './host';
import { explain, openDocument, OpenFailure } from './open-document';
import type { OpenRequest } from './open-request';
import type { Panel } from './panel';
import { newSession, type ArchiveStep, type Session } from './session';
import type { DocumentContext } from './context';

/** What the view itself opens knows more than a request of the user. */
interface Load extends OpenRequest {
  parents?: ArchiveStep[];
  kept?: HeldCheckpoint;
  /** The entry the reader came from. */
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

export function createOpening(context: DocumentContext, panel: Panel, host: OpeningHost) {
  const { frame, session, alert, isActive, platform: { loadEngine, files, checkpoints, display } } = context;

  async function load(request: Load) {
    const { name, origin = null, kept, parents = [] } = request;
    const now = newSession({
      name,
      parents,
      place: request.place ?? null,
      origin: kept?.origin ?? origin,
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
        display,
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
      if (origin) void offerKept(now);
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
    const { bytes, name, place, entry } = parents.at(-1)!;
    await load({ name, place, entry, parents: parents.slice(0, -1), read: async () => bytes });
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
    const { opened, kind, parents, place } = now;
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
    if (save) {
      try {
        await files.download(bytes, name, mimeType || 'application/octet-stream');
      } catch (e: any) {
        alert.show({ message: t('viewer.couldNotSave', { name, detail: e?.message || t('viewer.unknownError') }) });
      }
      return;
    }
    if (!(await detectedType(await loadEngine(), bytes, name))?.capabilities.translateHtml) {
      return alert.warn(t('viewer.cannotShowEntry', { name }));
    }
    if (session() !== now) return;
    const step = { bytes: opened.latest, name: now.name, place, entry: path };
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
    let { place } = kept;
    const found = place && (await files.look(place));
    if (found) original = found;
    else place = null;
    // Another window can have it, since the list was painted.
    const free = await checkpoints!.take(kept.id);
    if (!free) return session() === before ? giveUp() : undefined;
    const bytes = await checkpoints!.bytes(kept.id);
    if (!bytes || session() !== before) {
      free();
      if (session() === before) giveUp(t('viewer.changesNotRestored'));
      return;
    }
    const changed = !sameOrigin(kept.origin, original);
    await load({ name: kept.name, place: changed ? null : place, kept: { ...kept, free }, read: async () => bytes });
    if (changed && session().changes.restored) sayChanged();
  }

  /* The file that just opened has a checkpoint: of the same place, or where
     that is not known, of a file with this name. */
  async function offerKept(now: Session) {
    const { name, place } = now;
    for (const kept of (await checkpoints?.list()) ?? []) {
      const same = place && kept.place ? await files.isSame(place, kept.place) : kept.name === name;
      if (!same || !kept.origin || session() !== now || now.changes.dirty) continue;
      const discard = () => {
        void checkpoints?.discard(kept.id);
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
  async function lookAgain(request: OpenRequest) {
    const now = session();
    const { place, parents } = now;
    if (!now.opened || !place || sameOrigin(now.origin, request.origin ?? null)) return;
    const bytes = await request.read().catch(() => null);
    const position = await frame.ask('getPosition').catch(() => null);
    const isStill = () => session() === now && now.place === place;
    if (!bytes || !isStill()) return;
    const isFree = !now.changes.dirty && (!now.can.edit || (await host.holdStill()));
    if (!isStill()) return;
    if (!isFree) return detach();
    await load({ ...request, place, parents, position, read: async () => bytes });
  }

  /** Another document has the file: a save asks for another place. */
  function detach() {
    const now = session();
    // An entry has no file of its own, but its archive has.
    for (const up of now.parents) up.place = null;
    if (!now.place) return;
    now.place = null;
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
