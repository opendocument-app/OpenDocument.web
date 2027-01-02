/*
  The slides of a presentation.
*/
import { groupButton } from './group-button';
import { html, type Translate } from './html';
import { icon } from './icons';
import { divider, tool } from './styles';

export const slideTools = (t: Translate) => html`
${groupButton(t, { group: 'slide', label: t('viewer.slides'), icon: 'slide' })}


<!-- A presentation: a new slide from the layout picked beside it, after the
     slide the caret is in; a text box on that slide; and that slide
     removed or moved. A drawing has only the text box. The layouts are the
     document's own, so the viewer fills the select from the page. -->
<div data-viewer-slides data-viewer-in="slide" hidden class="flex shrink-0 items-center gap-0.5">
  <span data-viewer-wide="slide" class="${divider}"></span>
  <span data-viewer-slide-only class="flex items-center gap-0.5">
    <button data-viewer-slide-call="insertSlide" type="button" title="${t('viewer.newSlide')}" aria-label="${t('viewer.newSlide')}" class="${tool}">
      ${icon('slideAdd', 'h-4 w-4')}
    </button>
    <select
      data-viewer-layout
      title="${t('viewer.slideLayout')}"
      aria-label="${t('viewer.slideLayout')}"
      class="mr-1 h-6 max-w-[9rem] cursor-pointer rounded-md border border-transparent bg-transparent py-0 pl-1.5 pr-1 text-xs text-on-surface-variant transition-colors hover:bg-surface"
    >
    </select>
  </span>
  <button data-viewer-slide-call="insertTextBox" type="button" title="${t('viewer.newTextBox')}" aria-label="${t('viewer.newTextBox')}" class="${tool}">
    ${icon('textBox', 'h-4 w-4')}
  </button>
  <span data-viewer-slide-only class="flex items-center gap-0.5">
    <button data-viewer-slide-call="moveSlide" data-viewer-slide-step="-1" type="button" title="${t('viewer.moveSlideUp')}" aria-label="${t('viewer.moveSlideUp')}" class="${tool}">
      ${icon('chevron', 'h-4 w-4 rotate-180')}
    </button>
    <button data-viewer-slide-call="moveSlide" data-viewer-slide-step="1" type="button" title="${t('viewer.moveSlideDown')}" aria-label="${t('viewer.moveSlideDown')}" class="${tool}">
      ${icon('chevron', 'h-4 w-4')}
    </button>
    <button data-viewer-slide-call="removeSlide" type="button" title="${t('viewer.deleteSlide')}" aria-label="${t('viewer.deleteSlide')}" class="${tool}">
      ${icon('slideDelete', 'h-4 w-4')}
    </button>
  </span>
</div>
`;
