/*
  The recent files: the handles of the files that were opened or saved, kept
  in IndexedDB. A handle survives a restart of the browser, but the access to
  the file does not, so a click asks the browser for access again. Only
  Chromium gives handles. In every other browser the list stays empty and
  hidden.
*/
import { ago, t, toneOf } from '@opendocument/viewer/strings';
import { type Shell } from '@opendocument/viewer/shell';
import { fileRequest } from '@opendocument/viewer/document';
import { find } from './find';
const RECENT_MAX = 12;

interface RecentEntry {
  handle: FileSystemFileHandle;
  name: string;
  opened: number;
}

function openStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('odr-web', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('state');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function loadRecent(): Promise<RecentEntry[]> {
  try {
    const db = await openStore();
    return await new Promise((resolve) => {
      const request = db.transaction('state').objectStore('state').get('recent');
      request.onsuccess = () => resolve(request.result ?? []);
      request.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

async function saveRecent(entries: RecentEntry[]) {
  try {
    const db = await openStore();
    await new Promise<void>((resolve) => {
      const tx = db.transaction('state', 'readwrite');
      tx.objectStore('state').put(entries, 'recent');
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Without storage, the app works without the list.
  }
}

export function startRecent() {
  const section = find('[data-web-recent]');
  const list = find('[data-web-recent-list]');
  const note = find('[data-web-recent-note]');
  let shell: Shell | null = null;
  // A queue, so that two changes never read and write the list at once.
  let chain: Promise<unknown> = Promise.resolve();
  const queue = <T>(job: () => Promise<T>) => {
    const next = chain.then(job, job);
    chain = next.catch(() => {});
    return next;
  };

  async function paint() {
    if (!section || !list) return;
    const entries = await loadRecent();
    section.hidden = entries.length === 0;
    list.replaceChildren(...entries.map(row));
  }

  function row(entry: RecentEntry) {
    const dot = entry.name.lastIndexOf('.');
    const ext = dot < 0 ? '' : entry.name.slice(dot + 1);
    const li = document.createElement('li');
    li.className = 'group flex items-center bg-surface transition-colors hover:bg-surface-container';

    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'flex min-w-0 flex-1 items-center gap-4 px-4 py-3 text-left';
    open.title = t('web.openName', { name: entry.name });
    const badge = document.createElement('span');
    badge.className = `flex h-10 w-8 shrink-0 items-center justify-center rounded-md border border-current/40 bg-current/10 text-[9px] font-bold uppercase tracking-wide ${toneOf(entry.name)}`;
    badge.textContent = ext.slice(0, 4);
    const text = document.createElement('span');
    text.className = 'min-w-0 flex-1';
    const nameEl = document.createElement('span');
    nameEl.className = 'block truncate text-sm font-medium';
    nameEl.textContent = entry.name;
    const whenEl = document.createElement('span');
    whenEl.className = 'block text-xs text-on-surface-variant';
    whenEl.textContent = t('web.opened', { when: ago(entry.opened) });
    text.append(nameEl, whenEl);
    open.append(badge, text);
    open.addEventListener('click', () => void reopen(entry));

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className =
      'mr-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-on-surface-variant opacity-0 transition hover:bg-surface group-hover:opacity-100 focus-visible:opacity-100';
    remove.title = t('web.removeFromList');
    remove.setAttribute('aria-label', t('web.removeNameFromList', { name: entry.name }));
    remove.innerHTML =
      '<svg viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
    remove.addEventListener('click', () => void forget(entry.handle));

    li.append(open, remove);
    return li;
  }

  function say(text: string | null) {
    if (!note) return;
    note.hidden = !text;
    note.textContent = text ?? '';
  }

  async function reopen(entry: RecentEntry) {
    say(null);
    const handle: any = entry.handle;
    try {
      // The click is the user gesture that the browser needs for its prompt.
      if ((await handle.queryPermission({ mode: 'read' })) !== 'granted') {
        if ((await handle.requestPermission({ mode: 'read' })) !== 'granted') return;
      }
      const file = await entry.handle.getFile();
      await shell?.open(fileRequest(file, entry.handle));
    } catch (e: any) {
      if (e?.name === 'NotFoundError') {
        say(t('web.goneFromList', { name: entry.name }));
        await forget(entry.handle);
      } else {
        say(t('web.couldNotOpen', { name: entry.name, detail: e?.message ?? '' }).trim());
      }
    }
  }

  async function without(entries: RecentEntry[], handle: FileSystemFileHandle) {
    const keep: RecentEntry[] = [];
    for (const e of entries) {
      if (!(await e.handle.isSameEntry(handle))) keep.push(e);
    }
    return keep;
  }

  const forget = (handle: FileSystemFileHandle) =>
    queue(async () => {
      await saveRecent(await without(await loadRecent(), handle));
      await paint();
    });

  const add = (handle: FileSystemFileHandle) =>
    queue(async () => {
      const rest = await without(await loadRecent(), handle);
      const entry = { handle, name: handle.name, opened: Date.now() };
      await saveRecent([entry, ...rest].slice(0, RECENT_MAX));
      await paint();
    });

  return {
    add,
    attach(s: Shell) {
      shell = s;
      void queue(paint);
    },
  };
}
