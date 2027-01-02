/*
  The rows and columns of a sheet, or of the table the caret is in.
*/
import { groupButton } from './group-button';
import { html, type Translate } from './html';
import { icon } from './icons';
import { divider, tool } from './styles';

export const tableTools = (t: Translate) => {
  /* The row and column edits of a sheet, in the names `odr.editing` takes:
     the call, and where it puts the new rows or columns. The viewer gives them
     to the table the caret is in where the document is a text. */
  const structure = [
    { call: 'insertRows', where: 'above', label: t('viewer.insertRowsAbove'), icon: 'rowAbove' },
    { call: 'insertRows', where: 'below', label: t('viewer.insertRowsBelow'), icon: 'rowBelow' },
    { call: 'deleteRows', where: '', label: t('viewer.deleteRows'), icon: 'rowDelete' },
    { call: 'insertColumns', where: 'left', label: t('viewer.insertColumnsLeft'), icon: 'columnLeft' },
    { call: 'insertColumns', where: 'right', label: t('viewer.insertColumnsRight'), icon: 'columnRight' },
    { call: 'deleteColumns', where: '', label: t('viewer.deleteColumns'), icon: 'columnDelete' },
  ] as const;

  return html`
${groupButton(t, { group: 'table', label: t('viewer.table'), icon: 'table' })}

<!-- Rows and columns. In a sheet as many as the selection spans, and a
     header click selects a whole row or column for them. In a text, those of
     the caret's cell, so the group is there while the caret is in a table. Each
     button is one undo step. -->
<div data-viewer-structure data-viewer-in="table" hidden class="flex shrink-0 items-center gap-0.5">
  <span data-viewer-wide="table" class="${divider}"></span>
  ${structure.map((s) => html`<button
    data-viewer-structure-call="${s.call}"
    data-viewer-structure-where="${s.where}"
    type="button"
    title="${s.label}"
    aria-label="${s.label}"
    class="${tool}"
  >
    ${icon(s.icon, 'h-4 w-4')}
  </button>`)}
  <button data-viewer-structure-call="removeTable" type="button" title="${t('viewer.deleteTable')}" aria-label="${t('viewer.deleteTable')}" class="${tool}">
    ${icon('tableDelete', 'h-4 w-4')}
  </button>
</div>
`;
};
