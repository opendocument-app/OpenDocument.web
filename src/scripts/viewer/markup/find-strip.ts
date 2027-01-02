/*
  The strip that searches a document.
*/
import { html, type Translate } from './html';
import { icon } from './icons';
import { round } from './styles';

export const findStrip = (t: Translate) => html`
<!-- What the search button opens. Enter goes to the next hit, Shift+Enter to
     the one before, Escape closes the strip. The count comes from the page. -->
<div
  data-viewer-find
  hidden
  class="flex shrink-0 items-center gap-2 border-b border-outline-variant bg-surface-container px-4 py-1.5"
>
  ${icon('search', 'h-4 w-4 shrink-0 text-on-surface-variant')}
  <input
    data-viewer-find-text
    type="search"
    aria-label="${t('viewer.searchFor')}"
    placeholder="${t('viewer.searchPlaceholder')}"
    autocomplete="off"
    spellcheck="false"
    class="h-7 min-w-0 flex-1 rounded-full border border-outline bg-surface px-3 text-sm outline-none focus:border-primary"
  />
  <p data-viewer-find-count aria-live="polite" class="shrink-0 text-xs tabular-nums text-on-surface-variant"></p>
  <button data-viewer-find-previous type="button" disabled title="${t('viewer.previousHitShortcut')}" aria-label="${t('viewer.previousHit')}" class="${round}">
    ${icon('chevron', 'h-4 w-4 rotate-180')}
  </button>
  <button data-viewer-find-next type="button" disabled title="${t('viewer.nextHitShortcut')}" aria-label="${t('viewer.nextHit')}" class="${round}">
    ${icon('chevron', 'h-4 w-4')}
  </button>
  <button data-viewer-find-close type="button" title="${t('viewer.closeSearchShortcut')}" aria-label="${t('viewer.closeSearch')}" class="${round}">
    ${icon('close', 'h-4 w-4')}
  </button>
</div>
`;
