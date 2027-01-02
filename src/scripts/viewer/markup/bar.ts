/*
  The bar over a document: what is open, the zoom, the pen and the disc, and
  the way out. On `/tryit` and `/web` it is the page's only bar, where the mark
  on the left has to stay put and everything about the document has to come and
  go, so that half carries `data-viewer-open`.
*/
import { classes, html, type Html, type Translate } from './html';
import { icon } from './icons';
import { pill, round } from './styles';

interface Props {
  class: string;
  end?: Html;
  lead?: Html;
  trailing?: Html;
}

export const bar = (t: Translate, { class: className, end, lead, trailing }: Props) => html`
<div class="${classes('flex items-center gap-3', className)}">
  ${lead}

  <!-- On a phone the buttons leave the name no room, so it has its own row. -->
  <div data-viewer-open hidden class="flex min-w-0 flex-1 flex-wrap items-center gap-x-1 gap-y-1.5 sm:flex-nowrap sm:gap-3">
    <span
      data-viewer-kind="hidden h-2.5 w-2.5 shrink-0 rounded-full bg-current [[data-tabs]_&]:!hidden sm:block"
      class="hidden h-2.5 w-2.5 shrink-0 rounded-full bg-current sm:block"></span>
    <div class="flex min-w-0 flex-1 basis-full items-center gap-2 sm:basis-0">
      <!-- Shown for a file opened from an archive: back to the archive's list. -->
      <button data-viewer-up hidden type="button" class="${round}">
        ${icon('chevron', 'h-4 w-4 rotate-90')}
      </button>
      <p data-viewer-filename class="min-w-0 flex-1 truncate text-sm font-medium [[data-tabs]_&]:hidden"></p>
      <!-- Where a page shows several documents, the tabs come here. -->
      <div data-viewer-tabs class="flex min-w-0 empty:hidden [[data-tabs]_&]:flex-1"></div>
    </div>

    <!-- Opens the search strip. The page lays out only what is near the
         viewport, so the find of the browser misses the rest; 'odr.search'
         does not. See 'viewer/search.ts'. -->
    <button
      data-viewer-find-open
      hidden
      type="button"
      title="${t('viewer.searchShortcut')}"
      aria-label="${t('viewer.search')}"
      aria-expanded="false"
      class="${round}"
    >
      ${icon('search', 'h-4 w-4')}
    </button>

    <!-- The pages, slides or sheets beside the document. While the pen is
         down, the strip has this. A wide window has the tabs of a workbook. -->
    <button
      data-viewer-overview-open
      hidden
      type="button"
      aria-expanded="false"
      class="${`${round} aria-expanded:border-primary aria-expanded:bg-primary aria-expanded:text-on-primary`}"
    >
      ${icon('pages', 'h-4 w-4')}
    </button>

    <!-- Reads the document aloud, where the browser has a voice on the device.
         Opens the strip that pauses and steps. -->
    <button
      data-viewer-read-open
      hidden
      type="button"
      title="${t('viewer.readAloud')}"
      aria-label="${t('viewer.readAloud')}"
      aria-expanded="false"
      class="${round}"
    >
      ${icon('speaker', 'h-4 w-4')}
    </button>

    <!-- Shows the slides one at a time, with their transitions and builds. -->
    <button data-viewer-present hidden type="button" title="${t('viewer.present')}" aria-label="${t('viewer.present')}" class="${round}">
      ${icon('present', 'h-4 w-4')}
    </button>

    <!-- Larger text that wraps anew, where the zoom makes a page wider than a
         phone. Only a text document has it. Pressed while its popup is open. -->
    <button
      data-viewer-scale-open
      hidden
      type="button"
      title="${t('viewer.textScale')}"
      aria-label="${t('viewer.textScale')}"
      aria-expanded="false"
      aria-haspopup="dialog"
      class="${`${round} aria-expanded:border-primary aria-expanded:bg-primary aria-expanded:text-on-primary`}"
    >
      <span aria-hidden="true" class="text-xs font-semibold leading-none">A<span class="text-[0.6rem]">A</span></span>
    </button>

    <!-- One page at a time, turned sideways like a book: a pdf, or a text
         document. Pressed while it is on. Rendering again would drop an edit,
         so it is not there while the pen is down. -->
    <button
      data-viewer-paged
      hidden
      type="button"
      title="${t('viewer.pageByPage')}"
      aria-label="${t('viewer.pageByPage')}"
      aria-pressed="false"
      class="${`${round} aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-on-primary`}"
    >
      ${icon('book', 'h-4 w-4')}
    </button>

    <!-- The page shown and the way to the next, while one page shows at a
         time. In the document, the arrow keys, PageUp, PageDown, Home and End
         turn pages too, and on a touch screen a swipe sideways. -->
    <div data-viewer-page-turn hidden class="flex shrink-0 items-center gap-0.5">
      <button data-viewer-page-step="-1" type="button" title="${t('viewer.previousPage')}" aria-label="${t('viewer.previousPage')}" class="${round}">
        ${icon('chevron', 'h-4 w-4 rotate-90')}
      </button>
      <span data-viewer-page-number class="min-w-[2.5rem] px-1 text-center sm:min-w-[3.25rem] text-xs font-medium tabular-nums"></span>
      <button data-viewer-page-step="1" type="button" title="${t('viewer.nextPage')}" aria-label="${t('viewer.nextPage')}" class="${round}">
        ${icon('chevron', 'h-4 w-4 -rotate-90')}
      </button>
    </div>

    <!-- The renderer's own viewport script zooms the document and reports the
         factor back; these buttons only ask. A phone cannot pinch an iframe,
         which is why they exist at all. The magnifier tells this zoom of the
         page from the size of the text, which has letters. In the document,
         Ctrl or Cmd with + - 0, and Ctrl with the wheel or a pinch, zoom too. -->
    <div data-viewer-zoom hidden class="flex shrink-0 items-center gap-0.5">
      <button data-viewer-zoom-out type="button" title="${t('viewer.zoomOutShortcut')}" aria-label="${t('viewer.zoomOut')}" class="${round}">
        ${icon('zoomOut', 'h-4 w-4')}
      </button>
      <button
        data-viewer-zoom-level
        type="button"
        title="${t('viewer.zoomFitShortcut')}"
        class="min-w-[3.25rem] rounded-full px-1 py-1 text-xs font-medium tabular-nums transition-colors hover:bg-surface"
      >100%</button>
      <button data-viewer-zoom-in type="button" title="${t('viewer.zoomInShortcut')}" aria-label="${t('viewer.zoomIn')}" class="${round}">
        ${icon('zoomIn', 'h-4 w-4')}
      </button>
    </div>

    <!-- Prints the document and not the page around it, with the changes not
         saved yet. Not there for a pdf that refuses a print. -->
    <button
      data-viewer-print
      hidden
      type="button"
      title="${t('viewer.printShortcut')}"
      aria-label="${t('viewer.print')}"
      class="${round}"
    >
      ${icon('printer', 'h-4 w-4')}
    </button>

    <!-- Hidden until a document that can be changed *and* written back out is
         open. The pen opens the document to typing, or to marking where it is
         a pdf, and is Done while it is down; Save hands the changes to the
         engine and downloads the file it writes. See 'viewer/saving.ts'. -->
    <!-- A phone's strip has no room for them. A wide one has its own. -->
    <span data-viewer-history hidden class="flex shrink-0 items-center gap-0.5 sm:hidden">
      <button data-viewer-undo type="button" disabled title="${t('viewer.undoShortcut')}" aria-label="${t('viewer.undo')}" class="${round}">
        ${icon('undo', 'h-4 w-4')}
      </button>
      <button data-viewer-redo type="button" disabled title="${t('viewer.redoShortcut')}" aria-label="${t('viewer.redo')}" class="${round}">
        ${icon('redo', 'h-4 w-4')}
      </button>
    </span>
    <button data-viewer-save hidden disabled type="button" title="${t('viewer.saveDocument')}" class="${`${pill} sm:px-3`}">
      ${icon('save', 'h-4 w-4 sm:hidden')}
      <span class="sr-only sm:not-sr-only">${t('viewer.save')}</span>
    </button>
    <button data-viewer-pen hidden type="button" aria-pressed="false" class="${pill}">
      <span data-viewer-pen-icon class="flex">
        <span data-viewer-pen-edit class="flex">${icon('pencil', 'h-4 w-4')}</span>
        <span data-viewer-pen-mark hidden class="flex">${icon('highlighter', 'h-4 w-4')}</span>
      </span>
      <span data-viewer-pen-done hidden class="sr-only sm:not-sr-only">${t('viewer.done')}</span>
    </button>

    ${trailing}

    <!-- Sized with the zoom buttons it sits beside, and named for what it
         does rather than what it looks like. -->
    <button
      data-viewer-reset
      type="button"
      aria-label="${t('viewer.close')}"
      title="${t('viewer.close')}"
      class="${round}"
    >
      ${icon('close', 'h-4 w-4')}
    </button>
  </div>

  <!-- Outside the document half, so it shows also when no document is open:
       '/web' puts its install button here. -->
  ${end}
</div>
`;
