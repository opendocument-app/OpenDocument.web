/* The entries of an open archive. */
import type { Content, Document } from '@opendocument/odr-core';
import { t } from '../strings';

/*
  An entry the listing carries inline, as a base64 `data:` url. The listing
  does so for an entry whose path has no place beside it, such as one that
  climbs out with `..`.
*/
function inlineEntry(url: string): Content {
  const match = /^data:([^;,]*)[^,]*;base64,(.*)$/s.exec(url);
  if (!match) throw new Error(t('viewer.entryUnreadable'));
  return { bytes: Uint8Array.from(atob(match[2]), (c) => c.charCodeAt(0)), mimeType: match[1] };
}

const isInline = (path: string) => path.startsWith('data:');

/** `label` names an inline entry, whose path does not. */
export const entryName = (path: string, label: string) =>
  isInline(path) ? label || 'download' : path.slice(path.lastIndexOf('/') + 1) || path;

export const readEntry = (engine: Document, path: string): Content =>
  isInline(path) ? inlineEntry(path) : engine.read(path);
