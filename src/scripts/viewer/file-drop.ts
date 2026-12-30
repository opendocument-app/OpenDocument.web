/* Dropping anywhere on the page works; the zone is what lights up. */
import { fileRequest, type OpenRequest } from './open-request';

const ACTIVE = ['border-primary', 'bg-primary-container/30'];

export interface FileDropOptions {
  zone: HTMLElement;
  /** Takes all the files of a drop, not only the first. */
  multiple: boolean;
  /** Asks for handles, which a save can write to. */
  handles: boolean;
  open(request: OpenRequest): void;
}

export function takeDrops({ zone, multiple, handles, open }: FileDropOptions) {
  /* A counter, because dragleave also fires when the pointer crosses a child
     element. */
  let depth = 0;
  const hasFiles = (e: DragEvent) => Boolean(e.dataTransfer?.types.includes('Files'));

  function lightUp(on: boolean) {
    zone.classList.toggle('border-dashed', !on);
    for (const c of ACTIVE) zone.classList.toggle(c, on);
  }

  /* A drop can give a handle too, in Chromium. The call must happen during the
     event, because the data of the drop is gone after it. */
  async function openDropped(file: File, item: DataTransferItem | undefined) {
    const asked: Promise<FileSystemHandle | null> | undefined = handles
      ? (item as any)?.getAsFileSystemHandle?.()
      : undefined;
    const handle = await asked?.catch(() => null);
    open(fileRequest(file, handle?.kind === 'file' ? (handle as FileSystemFileHandle) : null));
  }

  window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (++depth === 1) lightUp(true);
  });
  window.addEventListener('dragover', (e) => {
    if (hasFiles(e)) e.preventDefault();
  });
  window.addEventListener('dragleave', () => {
    if (--depth > 0) return;
    depth = 0;
    lightUp(false);
  });
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    lightUp(false);
    const { files, items } = e.dataTransfer!;
    const fileItems = [...items].filter((item) => item.kind === 'file');
    [...files].slice(0, multiple ? files.length : 1).forEach((file, i) => void openDropped(file, fileItems[i]));
  });
}
