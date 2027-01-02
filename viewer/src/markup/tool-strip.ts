/*
  The strip of tools the pen opens. It is the apps' one: the two colours, bold,
  italic and underline, then the groups - the rest of the text tools; the lists;
  the table; the slide; what goes in at the caret; the lines of a pdf - with a
  thin line before each. Where the row does not fit it never wraps: groups
  close, one at a time, into a button that swaps the row for that group. On a
  phone that leaves the quick tools and a button per group. In a wide window
  undo and redo are at the end of the row; on a phone they are in the bar.
*/
import { formatTools } from './format-tools';
import { html, type Translate } from './html';
import { icon } from './icons';
import { insertTools } from './insert-tools';
import { listTools } from './list-tools';
import { markTools } from './mark-tools';
import { slideTools } from './slide-tools';
import { divider, tool } from './styles';
import { tableTools } from './table-tools';

export const toolStrip = (t: Translate) => html`
<!-- What the pen opens. Every group is hidden until the document says it
     applies. 'data-viewer-in' names the group a tool belongs to where the
     strip is narrow; 'data-viewer-wide' is only there where it is wide. The
     pen's tooltip says what to do with the frame below. -->
<div
  data-viewer-strip
  hidden
  class="flex shrink-0 items-center gap-2 border-b border-outline-variant bg-surface-container px-3 py-1.5 sm:px-4"
>
<div data-viewer-tools role="toolbar" aria-label="${t('viewer.tools')}" class="flex min-w-0 flex-1 items-center overflow-x-auto [scrollbar-width:none]">
  <button data-viewer-back hidden type="button" title="${t('viewer.backToTools')}" aria-label="${t('viewer.backToTools')}" class="${tool}">
    ${icon('chevron', 'h-4 w-4 rotate-90')}
  </button>

  ${formatTools(t)}
  ${listTools(t)}
  ${tableTools(t)}
  ${slideTools(t)}
  ${insertTools(t)}
  ${markTools(t)}

  <!-- The pages of a pdf or the slides, each with its changes, in the
       overview beside the document. -->
  <div data-viewer-overview-strip data-viewer-in="quick" hidden class="flex shrink-0 items-center gap-0.5">
    <span data-viewer-overview-line class="${`${divider} max-sm:hidden`}"></span>
    <button data-viewer-overview-open type="button" aria-expanded="false" class="${`${tool} aria-expanded:border-primary aria-expanded:bg-primary aria-expanded:text-on-primary`}">
      ${icon('pages', 'h-4 w-4')}
    </button>
  </div>
</div>
  <!-- Pinned to the end of the row, and there while a group is open. -->
  <span class="hidden shrink-0 items-center gap-0.5 sm:flex">
    <button data-viewer-undo type="button" disabled title="${t('viewer.undoShortcut')}" aria-label="${t('viewer.undo')}" class="${tool}">
      ${icon('undo', 'h-4 w-4')}
    </button>
    <button data-viewer-redo type="button" disabled title="${t('viewer.redoShortcut')}" aria-label="${t('viewer.redo')}" class="${tool}">
      ${icon('redo', 'h-4 w-4')}
    </button>
  </span>
</div>
`;
