/* What the user asked to open: a file, a sample, or a new
   document. */
import { t } from '../common/strings';
import type { ReadingPosition } from '@opendocument/odr-core/page';
import type { Origin, Place } from './host';
import { OpenFailure } from './open-document';

export interface OpenRequest {
  name: string;
  /** Says what goes on while it is read. */
  waiting?: string;
  /** The bytes, or null for a blank document of the type that `name` says. */
  read(): Promise<Uint8Array | null>;
  /** The file it is; a sample and a new document have none. */
  origin?: Origin;
  /** Lets a save write back to the file. */
  place?: Place | null;
  /** Where the reader was. */
  position?: ReadingPosition | null;
}

export const originOf = (file: File): Origin => ({ size: file.size, modified: file.lastModified });

export const fileRequest = (file: File, place: Place | null = null): OpenRequest => ({
  name: file.name,
  waiting: t('viewer.reading', { name: file.name }),
  origin: originOf(file),
  place,
  async read() {
    try {
      return new Uint8Array(await file.arrayBuffer());
    } catch (e: any) {
      // A folder, which a drop hands over as a file, or a file that is gone.
      throw new OpenFailure(t('viewer.couldNotRead', { name: file.name }), e?.message);
    }
  },
});

export function sampleRequest(path: string): OpenRequest {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return {
    name,
    waiting: t('viewer.fetching', { name }),
    async read() {
      try {
        const response = await fetch(path);
        if (!response.ok) throw new Error(String(response.status));
        return new Uint8Array(await response.arrayBuffer());
      } catch {
        throw new OpenFailure(t('viewer.sampleFailed'), t('viewer.checkConnection'));
      }
    },
  };
}

/** A new document, named for the download a save gives. */
export const blankRequest = (extension: string): OpenRequest => ({
  name: `${t('viewer.untitled')}.${extension}`,
  read: async () => null,
});
