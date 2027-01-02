/*
  The start screen: a drop, a pick, the samples, new documents, and the
  checkpoints that were never saved. It opens nothing itself. What the user
  asks for goes to an `Opener`.
*/
import type { Checkpoint, Platform } from '../document/host';
import { shortTime } from '../common/files';
import { t } from '../common/strings';
import { actionButton } from '../tools/alert';
import type { Controls } from '../common/controls';
import { takeDrops } from './file-drop';
import { blankRequest, fileRequest, sampleRequest, type OpenRequest } from '../document/open-request';
import type { Panel } from '../document/panel';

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
  platform: Platform;
}

export type StartScreen = ReturnType<typeof createStartScreen>;

export function createStartScreen(options: StartScreenOptions) {
  const { controls, panel, opener, title, hint, multiple = false } = options;
  const { files, checkpoints } = options.platform;
  const { find, need, all } = controls;
  const fileInput = need<HTMLInputElement>('file');
  const keptList = find('kept');

  async function pick() {
    const chosen = files.choose ? await files.choose(multiple) : null;
    if (!chosen) return fileInput.click();
    for (const request of chosen) opener.open(request);
  }

  async function paintKept() {
    if (!keptList || !checkpoints) return;
    const kept = await checkpoints.list();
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
      actionButton([t('viewer.discard'), () => void checkpoints!.discard(kept.id).then(paintKept)]),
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
  takeDrops({ zone: need('zone'), multiple, placeOf: files.placeOf, open: opener.open });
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
