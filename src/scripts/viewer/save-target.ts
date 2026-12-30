/*
  Where a save goes. It is a download: there is no file behind the document,
  only the bytes that were dropped on the page. It is written under the name it
  was opened as, so a browser that still has the original puts this one beside
  it - the page cannot overwrite anything, and should not look like it did.

  The installed app is the exception. If the browser gave it a handle to the
  file, a save writes back to that file.
*/

/* `Uint8Array<ArrayBuffer>` rather than the plain alias: the engine copies the
   save out of the wasm heap into a buffer of its own, and a `Blob` takes no
   view that might be over a shared one. */
type Bytes = Uint8Array<ArrayBuffer>;

export function download(bytes: Uint8Array, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([bytes as Bytes], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // Revoked on the next task rather than this one: Safari reads the url after
  // the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export async function writeFile(bytes: Uint8Array, to: { name: string; mime: string; handle: FileSystemFileHandle | null }) {
  if (to.handle) {
    try {
      // The browser asks the user for write access on the first save.
      const writable = await to.handle.createWritable();
      await writable.write(bytes as Bytes);
      await writable.close();
      return;
    } catch {
      // Refused or failed: the download below still gives the user the file.
    }
  }
  download(bytes, to.name, to.mime);
}

/** Whether the browser can ask where to put a file. */
export const canPickTarget = () => typeof (window as any).showSaveFilePicker === 'function';

let picking = false;

/*
  Asks where to put the file, as a "Save as" does. Call it first in a click,
  because the browser opens its picker only shortly after one. `cancelled` is
  no error: nothing was saved, and the changes stay. `null` is any other
  refusal: the save is a download then, as in a browser tab.
*/
export async function pickTarget(name: string, mime: string): Promise<FileSystemFileHandle | null | 'cancelled'> {
  if (picking) return 'cancelled';
  picking = true;
  const ext = name.slice(name.lastIndexOf('.'));
  try {
    return await (window as any).showSaveFilePicker({
      suggestedName: name,
      types: [{ description: ext.slice(1).toUpperCase(), accept: { [mime]: [ext] } }],
    });
  } catch (e: any) {
    return e?.name === 'AbortError' ? 'cancelled' : null;
  } finally {
    picking = false;
  }
}
