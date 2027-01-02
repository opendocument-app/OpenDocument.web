/*
  Where a save goes. It is a download: there is no file behind the document,
  only the bytes that were dropped on the page. It is written under the name it
  was opened as, so a browser that still has the original puts this one beside
  it - the page cannot overwrite anything, and should not look like it did.

  The installed app is the exception. If the browser gave it a handle to the
  file, a save writes back to that file.
*/
import { sameOrigin, type Files, type Origin, type Place, type Target } from '../document/host';
import { fileRequest, originOf } from '../document/open-request';

/* `Uint8Array<ArrayBuffer>` rather than the plain alias: the engine copies the
   save out of the wasm heap into a buffer of its own, and a `Blob` takes no
   view that might be over a shared one. */
type Bytes = Uint8Array<ArrayBuffer>;

function download(bytes: Uint8Array, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([bytes as Bytes], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // Revoked on the next task rather than this one: Safari reads the url after
  // the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

async function write(bytes: Uint8Array, { name, place, origin }: Target, mime: string): Promise<Origin | null | 'changed'> {
  const handle = place as FileSystemFileHandle | null;
  if (handle) {
    let writable: FileSystemWritableFileStream | null = null;
    try {
      // The browser asks the user for write access on the first save. That can
      // take long, so the file is compared after it.
      writable = await handle.createWritable();
      if (!sameOrigin(origin, originOf(await handle.getFile()))) {
        await writable.abort();
        return 'changed';
      }
      await writable.write(bytes as Bytes);
      await writable.close();
      return await handle.getFile().then(originOf, () => origin);
    } catch {
      // Refused or failed: the download below still gives the user the file.
      // The browser keeps a copy next to the file until the stream ends.
      await writable?.abort().catch(() => {});
    }
  }
  download(bytes, name, mime);
  return origin;
}

let picking = false;

/*
  Asks where to put the file, as a "Save as" does. Call it first in a click,
  because the browser opens its picker only shortly after one. `cancelled` is
  no error: nothing was saved, and the changes stay. Null is any other
  refusal: the save is a download then, as in a browser tab.
*/
async function pick(name: string, mime: string): ReturnType<Files['pick']> {
  if (typeof (window as any).showSaveFilePicker !== 'function') return null;
  if (picking) return 'cancelled';
  picking = true;
  const ext = name.slice(name.lastIndexOf('.'));
  try {
    const handle: FileSystemFileHandle = await (window as any).showSaveFilePicker({
      suggestedName: name,
      types: [{ description: ext.slice(1).toUpperCase(), accept: { [mime]: [ext] } }],
    });
    return { place: handle, name: handle.name };
  } catch (e: any) {
    return e?.name === 'AbortError' ? 'cancelled' : null;
  } finally {
    picking = false;
  }
}

/* The file picker of the browser, which gives handles. An `<input>` does not. */
async function choose(multiple: boolean) {
  let handles: FileSystemFileHandle[];
  try {
    handles = await (window as any).showOpenFilePicker({ multiple });
  } catch (e: any) {
    // A cancelled pick is an `AbortError`.
    return e?.name === 'AbortError' ? [] : null;
  }
  return Promise.all(handles.map(async (handle) => fileRequest(await handle.getFile(), handle)));
}

/* Only Chromium gives the handle of something dropped. */
async function placeOf(item: DataTransferItem): Promise<Place | null> {
  const handle = await (item as any).getAsFileSystemHandle?.().catch(() => null);
  return handle?.kind === 'file' ? handle : null;
}

async function look(place: Place) {
  const handle: any = place;
  try {
    // The click is the gesture the browser needs for its prompt.
    if ((await handle.requestPermission?.({ mode: 'read' })) === 'denied') return null;
    return originOf(await handle.getFile());
  } catch {
    return null;
  }
}

const isSame = (a: Place, b: Place) =>
  (a as FileSystemFileHandle).isSameEntry(b as FileSystemFileHandle).catch(() => false);

/** `saveInPlace`: a save writes back to the file, where the browser gives a
    handle. Otherwise every save is a download. */
export const browserFiles = (saveInPlace: boolean): Files => ({
  choose: saveInPlace && 'showOpenFilePicker' in window ? choose : null,
  placeOf: saveInPlace ? placeOf : async () => null,
  pick: saveInPlace ? pick : async () => null,
  write,
  download,
  look: saveInPlace ? look : async () => null,
  isSame,
});
