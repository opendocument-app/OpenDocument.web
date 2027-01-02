/* Stroke icons on a grid of 24. */
import { html, type Html } from './html';

export const icons = {
  lock: 'M5 11V8a7 7 0 0 1 14 0v3M5 11h14a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2Z',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM21 21l-4.35-4.35',
  /* The search glass with a minus or a plus: the zoom of the page, apart
     from the size of its text. */
  zoomOut: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM21 21l-4.35-4.35M8 11h6',
  zoomIn: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM21 21l-4.35-4.35M8 11h6M11 8v6',
  pencil: 'M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5Z',
  /* A floppy disc, which stopped being a thing anyone owns and stayed the
     glyph everything saves with. */
  save: 'M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2ZM17 21v-8H7v8M7 3v5h8',
  printer:
    'M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6v-8Z',
  speaker:
    'M11 5 6 9H2v6h4l5 4V5ZM15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14',
  pause: 'M8 5v14M16 5v14',
  play: 'M7 4v16l13-8L7 4Z',
  expand: 'M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M16 21h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3',
  upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
  plus: 'M12 5v14M5 12h14',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z',
  close: 'M18 6 6 18M6 6l12 12',
  chevron: 'm6 9 6 6 6-6',
  undo: 'M3 7v6h6M21 17a9 9 0 0 0-15-6.7L3 13',
  redo: 'M21 7v6h-6M3 17a9 9 0 0 1 15-6.7L21 13',
  /* A marker pen, for a document that takes marks rather than edits. */
  highlighter: 'm9 11-6 6v3h9l3-3M22 12l-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4l8 8Z',
  /* The marks a pdf takes: a letter over its line, a line through a letter, a
     letter over a wave, and a free stroke. */
  underline: 'M7 3v6a5 5 0 0 0 10 0V3M4 20h16',
  strike: 'M16 4H9a3 3 0 0 0-2.83 4M14 12a4 4 0 0 1 0 8H6M4 12h16',
  squiggle: 'M7 3v6a5 5 0 0 0 10 0V3M3 20c1.5-1.5 3-1.5 4.5 0s3 1.5 4.5 0 3-1.5 4.5 0 3 1.5 4.5 0',
  scribble: 'M3 17c2-4 4.5-9 6.5-8.5S8 16 10.5 16.5 15 10 17 10.5 15 17 21 15',
  /* The four alignments of a paragraph or a cell, and the fill of a cell. */
  alignLeft: 'M21 6H3M15 12H3M17 18H3',
  alignCenter: 'M21 6H3M17 12H7M19 18H5',
  alignRight: 'M21 6H3M21 12H9M21 18H7',
  alignJustify: 'M3 6h18M3 12h18M3 18h18',
  fill: 'm19 11-8-8-8.6 8.6a2 2 0 0 0 0 2.8l5.2 5.2c.8.8 2 .8 2.8 0L19 11ZM5 2l5 5M2 13h15M22 20a2 2 0 1 1-4 0c0-1.6 1.7-2.4 2-4 .3 1.6 2 2.4 2 4Z',
  // A row or a column as a box, with a plus on the side the new one goes, or
  // a cross through the one that goes.
  rowAbove: 'M3 14h18v6H3zM12 3v7M8.5 6.5h7',
  rowBelow: 'M3 4h18v6H3zM12 14v7M8.5 17.5h7',
  rowDelete: 'M3 8h18v8H3zM10 10l4 4M14 10l-4 4',
  columnLeft: 'M14 3h6v18h-6zM3 12h7M6.5 8.5v7',
  columnRight: 'M4 3h6v18H4zM14 12h7M17.5 8.5v7',
  columnDelete: 'M8 3h8v18H8zM10 10l4 4M14 10l-4 4',
  // A slide with a plus, a slide crossed out, and a box with a text caret.
  slideAdd: 'M3 5h14v10H3zM20 15v6M17 18h6',
  slideDelete: 'M3 5h18v12H3zM9 8l6 6M15 8l-6 6',
  textBox: 'M3 5h18v14H3zM8 9h8M12 9v7',
  // A table, and a slide on its stand: the group buttons of a narrow strip.
  table: 'M3 4h18v16H3zM3 10h18M3 15h18M9 4v16',
  slide: 'M3 4h18v12H3zM12 16v4M8 20h8',
  sheetDelete: 'M3 4h18v12H3zM3 8h18M9 4v12M10 10.5l4 4M14 10.5l-4 4',
  tableAdd: 'M3 4h18v7M3 4v16h9M3 10h18M9 4v16M18 14v7M14.5 17.5h7',
  tableDelete: 'M3 4h18v8M3 4v16h9M3 10h18M9 4v16M15 15l6 6M21 15l-6 6',
  // The two lists, a level in and out, and a numbering that starts again.
  listBullet: 'M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01',
  listNumber: 'M10 6h11M10 12h11M10 18h11M4 4l1.5-1v6M3.5 15.5a1.5 1.5 0 1 1 2.6 1L3.5 20H6.5',
  indent: 'M21 5H3M21 12h-9M21 19H3M3 9l4 3-4 3',
  outdent: 'M21 5H3M21 12h-9M21 19H3M7 9l-4 3 4 3',
  listRestart: 'M3 4l1.5-1v6M9 6h12M3 14h14a4 4 0 0 1 0 8h-6M14 19l-3 3 3 3',
  image: 'M3 4h18v16H3zM3 17l5-5 4 4 3-3 6 5M15.5 9h.01',
  comment: 'M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10Z',
  present: 'M3 4h18v12H3zM12 16v4M8 20h8M10 7.5v5l4-2.5-4-2.5Z',
  /* Sign here: the cross, the line, and the pen on it. Not a scribble, which
     is Draw's. */
  eraser: 'M20 20H9l-5.4-5.4a2 2 0 0 1 0-2.8l8.2-8.2a2 2 0 0 1 2.8 0l5.8 5.8a2 2 0 0 1 0 2.8L13 19.6M8 8l8 8',
  lines: 'M6 4v4a4 4 0 0 0 8 0V4M4 14h14M3 20c1.5-1.5 3-1.5 4.5 0s3 1.5 4.5 0 3-1.5 4.5 0 3 1.5 4.5 0',
  signature: 'M3 21h18M4 11l4 4M8 11l-4 4M12 17l1-3 6.5-6.5a1.4 1.4 0 0 1 2 2L15 16l-3 1Z',
  // The pages of a pdf: one turned, one added, one taken out.
  // The overview: pages in rows.
  pages: 'M4 4h6v7H4zM14 4h6v7h-6zM4 14h6v7H4zM14 14h6v7h-6z',
  pageRotate: 'M4 10h10v11H4zM10 4h5a5 5 0 0 1 5 5v3M17 9.5l3 3 3-3',
  pageAdd: 'M13 21H5V3h8l4 4v4M13 3v4h4M18 15v6M15 18h6',
  pageDelete: 'M13 21H5V3h8l4 4v4M13 3v4h4M16 16l5 5M21 16l-5 5',
  // Page by page: an open book.
  book: 'M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2zM22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z',
} as const;

export type IconName = keyof typeof icons;

export const icon = (name: IconName, className = 'h-5 w-5'): Html => html`
<svg viewBox="0 0 24 24" class="${className}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg"><path d="${icons[name]}"></path></svg>
`;
