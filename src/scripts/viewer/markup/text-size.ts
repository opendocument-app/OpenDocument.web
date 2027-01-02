/*
  The popup for the size of the text.
*/
import { html, type Translate } from './html';
import { round } from './styles';

export const textSize = (t: Translate) => html`
<!-- What the text size button opens, under it, as the palette opens under
     its arrow: a popup rather than a bar, so the page keeps its room. It
     changes what is shown here, never the sizes in the file. Ten steps from
     75% to 300%, as in the apps; the size is kept in this browser for the
     next text document. A press elsewhere, Escape or the button closes it. -->
<div
  data-viewer-scale
  hidden
  role="dialog"
  aria-label="${t('viewer.textSize')}"
  class="fixed z-50 w-64 rounded-xl border border-outline-variant bg-surface p-3 text-on-surface shadow-lg"
>
  <div class="flex items-center gap-1">
    <p class="flex-1 text-sm font-medium">${t('viewer.textSize')}</p>
    <button data-viewer-scale-step="-1" type="button" title="${t('viewer.smallerTextShortcut')}" aria-label="${t('viewer.smallerText')}" class="${round}">
      <span aria-hidden="true" class="text-[0.65rem] font-semibold leading-none">A</span>
    </button>
    <button
      data-viewer-scale-level
      type="button"
      title="${t('viewer.resetTextSize')}"
      class="min-w-[3.25rem] rounded-full px-1 py-1 text-xs font-medium tabular-nums transition-colors hover:bg-surface-container"
    >100%</button>
    <button data-viewer-scale-step="1" type="button" title="${t('viewer.largerTextShortcut')}" aria-label="${t('viewer.largerText')}" class="${round}">
      <span aria-hidden="true" class="text-base font-semibold leading-none">A</span>
    </button>
  </div>
  <p class="mt-2 text-xs text-on-surface-variant">${t('viewer.scaleNote')}</p>
</div>
`;
