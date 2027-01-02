/* Dropping anywhere on the page works; the zone is what lights up. */
import type { Files } from '../document/host';
import { fileRequest, type OpenRequest } from '../document/open-request';

const ACTIVE = ['border-primary', 'bg-primary-container/30'];

export interface FileDropOptions {
  zone: HTMLElement;
  /** Takes all the files of a drop, not only the first. */
  multiple: boolean;
  placeOf: Files['placeOf'];
  open(request: OpenRequest): void;
}

/** A touch screen cannot drop a file, so its words do not say so. */
export const canDrop = () => window.matchMedia('(hover: hover) and (pointer: fine)').matches;

export function takeDrops({ zone, multiple, placeOf, open }: FileDropOptions) {
  /* A counter, because dragleave also fires when the pointer crosses a child
     element. */
  let depth = 0;
  const hasFiles = (e: DragEvent) => Boolean(e.dataTransfer?.types.includes('Files'));

  function lightUp(on: boolean) {
    zone.classList.toggle('border-dashed', !on);
    for (const c of ACTIVE) zone.classList.toggle(c, on);
  }

  /* `placeOf` is called during the event: the data of the drop is gone after it. */
  async function openDropped(file: File, item: DataTransferItem | undefined) {
    open(fileRequest(file, item ? await placeOf(item) : null));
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
