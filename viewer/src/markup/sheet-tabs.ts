/*
  The sheets of a workbook under the document, one shown at a time. The viewer
  fills the row and marks the sheet the page shows. While the pen is down, the
  row also takes a new sheet, and the arrow at the tab shown opens the menu
  that moves or deletes that sheet, as a right click or a long press does.
*/
import { html, type Translate } from './html';
import { icon } from './icons';
import { menuRow } from './styles';

export const sheetTabs = (t: Translate) => html`
<div
  data-viewer-sheets
  hidden
  class="flex shrink-0 items-center gap-1 border-t border-outline-variant bg-surface-container px-3 py-1 sm:px-4"
>
  <div data-viewer-sheet-list role="tablist" aria-label="${t('viewer.sheets')}" class="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]"></div>
  <button
    data-viewer-sheet-more
    hidden
    type="button"
    title="${t('viewer.sheetMenu')}"
    aria-label="${t('viewer.sheetMenu')}"
    aria-haspopup="menu"
    aria-expanded="false"
    class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface"
  >
    ${icon('chevron', 'h-3.5 w-3.5 rotate-180')}
  </button>
  <button
    data-viewer-sheet-new
    hidden
    type="button"
    title="${t('viewer.newSheet')}"
    aria-label="${t('viewer.newSheet')}"
    class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface"
  >
    ${icon('plus', 'h-4 w-4')}
  </button>
</div>

<div
  data-viewer-sheet-menu
  hidden
  role="menu"
  aria-label="${t('viewer.sheetMenu')}"
  class="fixed z-50 w-52 rounded-xl border border-outline-variant bg-surface p-1.5 text-on-surface shadow-lg"
>
  <button data-viewer-sheet-move="-1" role="menuitem" type="button" class="${menuRow}">
    ${icon('chevron', 'h-4 w-4 rotate-90')}${t('viewer.moveSheetLeft')}
  </button>
  <button data-viewer-sheet-move="1" role="menuitem" type="button" class="${menuRow}">
    ${icon('chevron', 'h-4 w-4 -rotate-90')}${t('viewer.moveSheetRight')}
  </button>
  <button data-viewer-sheet-delete role="menuitem" type="button" class="${menuRow}">
    ${icon('sheetDelete', 'h-4 w-4')}${t('viewer.deleteSheet')}
  </button>
</div>
`;
