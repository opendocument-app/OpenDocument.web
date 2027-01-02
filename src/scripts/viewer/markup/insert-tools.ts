/*
  What goes in at the caret, and the pen that draws on a document.
*/
import { groupButton } from './group-button';
import { html, type Translate } from './html';
import { icon } from './icons';
import { chevron, divider, tool } from './styles';

export const insertTools = (t: Translate) => html`
<!-- What goes in at the caret. The viewer hides what the file cannot hold. -->
${groupButton(t, { group: 'insert', label: t('viewer.insert'), icon: 'plus' })}
<div data-viewer-inserts data-viewer-in="insert" hidden class="flex shrink-0 items-center gap-0.5">
  <span data-viewer-wide="insert" class="${divider}"></span>
  <button data-viewer-insert="picture" type="button" title="${t('viewer.picture')}" aria-label="${t('viewer.picture')}" class="${tool}">
    ${icon('image', 'h-4 w-4')}
  </button>
  <button data-viewer-insert="table" type="button" title="${t('viewer.table')}" aria-label="${t('viewer.table')}" class="${tool}">
    ${icon('tableAdd', 'h-4 w-4')}
  </button>
  <button data-viewer-insert="comment" type="button" title="${t('viewer.comment')}" aria-label="${t('viewer.comment')}" class="${tool}">
    ${icon('comment', 'h-4 w-4')}
  </button>
  <input data-viewer-image type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif,image/bmp" class="hidden" tabindex="-1" aria-hidden="true" />
</div>

<!-- The last tools of the group; a sheet inserts nothing else, so there
     they are a group of their own, Draw. The pen stays on until it is
     pressed again, and the eraser takes each line it touches whole. -->
${groupButton(t, { group: 'draw', label: t('viewer.draw'), icon: 'scribble' })}
<div data-viewer-drawing data-viewer-in="insert" hidden class="flex shrink-0 items-center gap-0.5">
  <span data-viewer-wide="draw" class="${divider}"></span>
  <span class="flex items-center">
    <button data-viewer-draw="pen" type="button" title="${t('viewer.draw')}" aria-label="${t('viewer.draw')}" aria-pressed="false" class="${tool}">
      <span aria-hidden="true" class="flex flex-col items-center">
        ${icon('scribble', 'h-3.5 w-3.5')}
        <span data-viewer-pen-bar class="mt-0.5 h-1 w-4 rounded-sm"></span>
      </span>
    </button>
    <button data-viewer-palette-open="pen" type="button" title="${t('viewer.penColors')}" aria-label="${t('viewer.penColors')}" aria-haspopup="dialog" class="${chevron}">
      ${icon('chevron', 'h-3 w-3')}
    </button>
    <input data-viewer-pen-color type="color" value="#1e88e5" tabindex="-1" aria-hidden="true" class="sr-only" />
  </span>
  <button data-viewer-draw="eraser" type="button" title="${t('viewer.eraser')}" aria-label="${t('viewer.eraser')}" aria-pressed="false" class="${tool}">
    ${icon('eraser', 'h-4 w-4')}
  </button>
</div>
`;
