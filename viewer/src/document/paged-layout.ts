/*
  One page at a time, turned sideways like a book, for a pdf and for a text
  document. The two are kept apart, because a book reads well this way and a
  form does not. Off until the reader turns it on, and then kept in this
  browser, so the next pdf or text document opens the same way.
*/
import type { FileTypeInfo, HtmlConfig } from '@opendocument/odr-core';
import type { Types } from './engine';
import type { PagedKind } from '../tools/shown';
import { readStored, store } from '../common/stored';

const KEYS: Record<PagedKind, string> = {
  pdf: 'odr-pdf-page-by-page',
  text: 'odr-text-page-by-page',
};

export const keptPaged = (kind: PagedKind) => readStored(KEYS[kind]) === 'true';
export const keepPaged = (kind: PagedKind, on: boolean) => store(KEYS[kind], on ? 'true' : null);

/* Which of the two a file is: a pdf, or a document of text such as odt, docx,
   doc or rtf. Plain text and markdown have no pages; neither does the rest. */
export function pagedKindOf({ enums }: Types, info: FileTypeInfo): PagedKind | null {
  if (info.extensions.includes('pdf')) return 'pdf';
  const isText = info.documentType === enums.DocumentType.text && info.category === enums.FileCategory.document;
  return isText ? 'text' : null;
}

/* One page at a time fills the view, without the column's gaps and shadows.
   A text document shows as pages for it. The page fits the width of the
   frame, as the column does: the automatic fit leaves a text page at 100%. */
export const pagedLayout = ({ enums }: Types): HtmlConfig => ({
  pageLayout: enums.HtmlPageLayout.single,
  pageBorders: false,
  textDocumentMargin: true,
  textDocumentPagination: true,
  textDocumentPageBorders: false,
  viewportMode: enums.HtmlViewportMode.fit_width_by_view,
});
