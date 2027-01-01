/* A picture for a document, as `odr.editing.insertImage` takes it. */
import type { InsertImageRequest } from '@opendocument/odr-core/page';

type PictureType = InsertImageRequest['type'];

const BYTES = 10 * 1024 * 1024;
/** The longest side of a picture drawn anew, in pixels. Safari draws nothing
    on a canvas much larger than this. */
const REDRAWN_SIDE = 4096;

/** The type that the bytes state, whatever the file is called. Null for one that
    the engine does not take: it goes in as a PNG. */
export async function typeOf(file: Blob): Promise<PictureType | null> {
  const start = String.fromCharCode(...new Uint8Array(await file.slice(0, 8).arrayBuffer()));
  if (start === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (start.startsWith('\xff\xd8')) return 'image/jpeg';
  return /^GIF8[79]a/.test(start) ? 'image/gif' : null;
}

/* Whether a JPEG lies on its side with an EXIF note to turn it. The browser
   follows the note, but office suites do not. */
async function isTurned(file: File) {
  const view = new DataView(await file.slice(0, 128 * 1024).arrayBuffer());
  try {
    if (view.getUint16(0) !== 0xffd8) return false;
    // the segments ahead of the picture; EXIF is an APP1
    for (let at = 2; view.getUint8(at) === 0xff && view.getUint8(at + 1) !== 0xda; ) {
      if (view.getUint8(at + 1) === 0xe1 && view.getUint32(at + 4) === 0x45786966) {
        const tiff = at + 10;
        const little = view.getUint16(tiff) === 0x4949;
        const tags = tiff + view.getUint32(tiff + 4, little);
        for (let i = 0; i < view.getUint16(tags, little); i++) {
          const tag = tags + 2 + i * 12;
          if (view.getUint16(tag, little) === 0x0112) return view.getUint16(tag + 8, little) > 1;
        }
      }
      at += 2 + view.getUint16(at + 2);
    }
  } catch {
    // cut short or damaged: whether it is a picture is for the browser to say
  }
  return false;
}

async function redrawn(bitmap: ImageBitmap, type: string): Promise<Blob> {
  const { width, height } = bitmap;
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, REDRAWN_SIDE / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d')!;
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const encoded = (as: string) =>
    new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no picture'))), as, 0.9),
    );
  const blob = await encoded(type);
  if (blob.size <= BYTES || type === 'image/jpeg') return blob;
  // a jpeg has no transparency, so what is clear becomes white
  context.globalCompositeOperation = 'destination-over';
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  return encoded('image/jpeg');
}

async function base64Of(blob: Blob) {
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  return url.slice(url.indexOf(',') + 1);
}

/*
  Base64, without a size: the page gives it the one of the file, as far as that
  fits. A `RangeError` is a picture that is too large; any other error is no picture.
*/
export async function pictureOf(file: File): Promise<InsertImageRequest> {
  const turned = await isTurned(file);
  let type = await typeOf(file);
  const bitmap = await createImageBitmap(file);
  // a gif would lose its animation, so a large one is refused
  const large = file.size > BYTES && type !== 'image/gif';
  let blob: Blob = file;
  if (turned || large || !type) {
    blob = await redrawn(bitmap, turned || type === 'image/jpeg' ? 'image/jpeg' : 'image/png');
    type = blob.type as PictureType;
  }
  bitmap.close();
  if (blob.size > BYTES) throw new RangeError('too large');
  return { data: await base64Of(blob), type };
}
