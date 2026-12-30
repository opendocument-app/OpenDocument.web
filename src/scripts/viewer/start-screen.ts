/*
  The start screen: a drop, a pick, the samples, new documents, and the
  checkpoints that were never saved. It opens nothing itself. What the user
  asks for goes to an `Opener`.
*/
import { discardCheckpoint, listCheckpoints, type Checkpoint } from '../checkpoints';
import { shortTime } from '../files';
import { t } from '../strings';
import { actionButton } from './alert';
import type { Controls } from './controls';
import { takeDrops } from './file-drop';
import { blankRequest, fileRequest, sampleRequest, type OpenRequest } from './open-request';
import type { Panel } from './panel';

export interface Opener {
  open(request: OpenRequest): void;
  restore(kept: Checkpoint): void;
}

export interface StartScreenOptions {
  controls: Controls;
  panel: Panel;
  opener: Opener;
  /** The words of the panel while nothing opens. */
  title: string;
  hint: string;
  /** Several files open at a time. */
  multiple?: boolean;
  /** Asks the browser for files that a save can write back to. */
  saveInPlace?: boolean;
  /** Offers the checkpoints of this browser. */
  offersKept?: boolean;
}

export type StartScreen = ReturnType<typeof createStartScreen>;

export function createStartScreen(options: StartScreenOptions) {
  const { controls, panel, opener, title, hint, multiple = false, saveInPlace = false, offersKept = false } = options;
  const { find, need, all } = controls;
  const fileInput = need<HTMLInputElement>('file');
  const keptList = find('kept');

  /* With `saveInPlace`, the pick uses the file picker of the browser where one
     exists, because only that picker gives a handle that a save can write to.
     The `<input>` stays the fallback for every other browser. */
  const openPicker = saveInPlace ? (window as any).showOpenFilePicker : undefined;
  async function pick() {
    if (!openPicker) return fileInput.click();
    let handles: FileSystemFileHandle[];
    try {
      handles = await openPicker.call(window, { multiple });
    } catch (e: any) {
      // A cancelled pick is an `AbortError` and needs no message.
      if (e?.name !== 'AbortError') fileInput.click();
      return;
    }
    for (const handle of handles) opener.open(fileRequest(await handle.getFile(), handle));
  }

  async function paintKept() {
    if (!keptList || !offersKept) return;
    const kept = await listCheckpoints();
    keptList.hidden = !kept.length;
    keptList.replaceChildren(...kept.map(keptRow));
  }

  function keptRow(kept: Checkpoint) {
    const row = document.createElement('li');
    row.className = 'flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-3 text-left text-sm';
    const text = document.createElement('span');
    text.className = 'min-w-0 flex-1 basis-56';
    const name = document.createElement('span');
    name.className = 'block truncate font-medium';
    name.textContent = kept.name;
    const when = document.createElement('span');
    when.className = 'block text-xs text-on-surface-variant';
    when.textContent = t('viewer.changesKept', { time: shortTime(kept.time) });
    text.append(name, when);
    row.append(
      text,
      actionButton([t('viewer.restore'), () => opener.restore(kept)]),
      actionButton([t('viewer.discard'), () => void discardCheckpoint(kept.id).then(paintKept)]),
    );
    return row;
  }

  /** As it is while nothing opens. What did not open is old news. */
  function rest() {
    panel.rest(title, hint);
    void paintKept();
  }

  need('pick').addEventListener('click', () => void pick());
  fileInput.multiple = multiple;
  fileInput.addEventListener('change', () => {
    for (const file of [...(fileInput.files ?? [])]) opener.open(fileRequest(file));
    fileInput.value = '';
  });
  for (const b of all('sample')) b.addEventListener('click', () => opener.open(sampleRequest(b.dataset.viewerSample!)));
  for (const b of all('blank')) b.addEventListener('click', () => opener.open(blankRequest(b.dataset.viewerBlank!)));
  takeDrops({ zone: need('zone'), multiple, handles: saveInPlace, open: opener.open });
  // The markup has the words of the demo; a page can ask for its own.
  rest();

  return {
    rest,
    /** Says what did not open. */
    fail(message: string, detail: string) {
      panel.rest(message, detail, true);
      void paintKept();
    },
    /** Asks for a file. Call it in a click. */
    pick: () => void pick(),
  };
}
