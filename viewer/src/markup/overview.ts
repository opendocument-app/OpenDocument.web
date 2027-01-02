/*
  The pages of a pdf, the slides of a presentation or the sheets of a workbook,
  beside the document in a wide window and over it on a phone. The document's
  frame goes into the slot. The script is `document/overview.ts`; the viewer
  sets the title and picks the entries of the menu.
*/
import { classes, html, type Translate } from './html';
import { icon } from './icons';
import { menuRow, round } from './styles';

interface Props {
  class?: string;
}

export const overview = (t: Translate, { class: className = 'h-full' }: Props = {}) => html`
<div class="${classes('flex w-full', className)}">
  <aside
    data-viewer-overview
    hidden
    class="fixed inset-0 z-40 flex select-none flex-col bg-surface-container text-on-surface in-data-beside:static in-data-beside:z-auto in-data-beside:w-52 in-data-beside:shrink-0 in-data-beside:border-r in-data-beside:border-outline-variant"
  >
    <div class="flex shrink-0 items-center gap-2 px-4 py-2.5 in-data-beside:px-3 in-data-beside:py-2">
      <h2 data-viewer-overview-title class="min-w-0 flex-1 truncate text-sm font-medium"></h2>
      <!-- The bar with these two is covered on a phone. -->
      <span data-viewer-overview-history hidden class="flex items-center gap-1 in-data-beside:hidden">
        <button data-viewer-undo type="button" disabled title="${t('viewer.undo')}" aria-label="${t('viewer.undo')}" class="${round}">
          ${icon('undo', 'h-4 w-4')}
        </button>
        <button data-viewer-redo type="button" disabled title="${t('viewer.redo')}" aria-label="${t('viewer.redo')}" class="${round}">
          ${icon('redo', 'h-4 w-4')}
        </button>
      </span>
      <button data-viewer-overview-close type="button" title="${t('viewer.closeShort')}" aria-label="${t('viewer.closeShort')}" class="${round}">
        ${icon('close', 'h-4 w-4')}
      </button>
    </div>
    <ol
      data-viewer-overview-list
      class="relative grid min-h-0 flex-1 auto-rows-max grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-2 overflow-y-auto px-3 pb-4 in-data-beside:grid-cols-1 in-data-beside:px-2"
    >
    </ol>
  </aside>
  <div data-viewer-slide-show class="h-full min-w-0 flex-1 bg-surface-container">
    <div data-viewer-frame-host class="h-full"></div>
    <!-- The way out of a slide show where the browser has no full screen for a
         page, as on an iPhone, which has no Escape key either. -->
    <button
      data-viewer-present-stop
      hidden
      type="button"
      title="${t('viewer.endShowShortcut')}"
      aria-label="${t('viewer.endShow')}"
      class="fixed right-3 top-3 z-[60] flex h-9 w-9 items-center justify-center rounded-full bg-black/50 text-white"
    >
      ${icon('close', 'h-5 w-5')}
    </button>
  </div>
</div>

<div
  data-viewer-overview-menu
  hidden
  role="menu"
  class="fixed z-50 w-52 rounded-xl border border-outline-variant bg-surface p-1.5 text-on-surface shadow-lg"
>
  <button data-viewer-part="turn" role="menuitem" type="button" class="${menuRow}">
    ${icon('pageRotate', 'h-4 w-4')}<span></span>
  </button>
  <button data-viewer-part="new" role="menuitem" type="button" class="${menuRow}">
    ${icon('pageAdd', 'h-4 w-4')}<span></span>
  </button>
  <button data-viewer-part="up" role="menuitem" type="button" class="${menuRow}">
    ${icon('chevron', 'h-4 w-4 rotate-180')}<span></span>
  </button>
  <button data-viewer-part="down" role="menuitem" type="button" class="${menuRow}">
    ${icon('chevron', 'h-4 w-4')}<span></span>
  </button>
  <button data-viewer-part="delete" role="menuitem" type="button" class="${menuRow}">
    ${icon('pageDelete', 'h-4 w-4')}<span></span>
  </button>
</div>
`;
