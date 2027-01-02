/*
  The strip that reads a document aloud.
*/
import { html, type Translate } from './html';
import { icon } from './icons';
import { round } from './styles';

export const readStrip = (t: Translate) => html`
<!-- What the speaker button opens, for as long as the document is read. The
     viewer fills the select with the voices that run on the device. -->
<div
  data-viewer-read
  hidden
  class="flex shrink-0 items-center gap-2 border-b border-outline-variant bg-surface-container px-3 py-1.5 sm:px-4"
>
  <button data-viewer-read-previous type="button" title="${t('viewer.previousParagraph')}" aria-label="${t('viewer.previousParagraph')}" class="${round}">
    ${icon('chevron', 'h-4 w-4 rotate-90')}
  </button>
  <button data-viewer-read-toggle type="button" title="${t('viewer.pause')}" aria-label="${t('viewer.pause')}" class="${round}">
    <span data-viewer-read-pause class="flex">${icon('pause', 'h-4 w-4')}</span>
    <span data-viewer-read-play hidden class="flex">${icon('play', 'h-4 w-4')}</span>
  </button>
  <button data-viewer-read-next type="button" title="${t('viewer.nextParagraph')}" aria-label="${t('viewer.nextParagraph')}" class="${round}">
    ${icon('chevron', 'h-4 w-4 -rotate-90')}
  </button>
  <select
    data-viewer-read-voice
    title="${t('viewer.voice')}"
    aria-label="${t('viewer.voice')}"
    class="h-7 min-w-0 max-w-[16rem] flex-1 cursor-pointer rounded-md border border-transparent bg-transparent py-0 pl-1.5 pr-1 text-xs text-on-surface-variant transition-colors hover:bg-surface"
  >
  </select>
  <button data-viewer-read-close type="button" title="${t('viewer.stopReadingShortcut')}" aria-label="${t('viewer.stopReading')}" class="${`${round} ml-auto`}">
    ${icon('close', 'h-4 w-4')}
  </button>
</div>
`;
