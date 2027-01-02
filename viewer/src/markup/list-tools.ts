/*
  The lists and the indents.
*/
import { groupButton } from './group-button';
import { html, type Translate } from './html';
import { icon } from './icons';
import { divider, select, tool } from './styles';

/* What marks the items of a list level, as `format({listLabel})` takes it. */
const labels = {
  ordered: [
    { label: { format: 'decimal' }, name: '1, 2, 3' },
    { label: { format: 'decimal_zero' }, name: '01, 02, 03' },
    { label: { format: 'letter_lower' }, name: 'a, b, c' },
    { label: { format: 'letter_upper' }, name: 'A, B, C' },
    { label: { format: 'roman_lower' }, name: 'i, ii, iii' },
    { label: { format: 'roman_upper' }, name: 'I, II, III' },
  ],
  unordered: ['•', '◦', '▪', '–', '✓'].map((bullet) => ({ label: { bullet }, name: bullet })),
};

export const listTools = (t: Translate) => html`
<!-- The lists. The viewer fills the select with the marks of the kind of
     list the selection is in. -->
${groupButton(t, { group: 'list', label: t('viewer.listsAndIndents'), icon: 'listBullet' })}
<div data-viewer-lists data-viewer-in="list" hidden class="flex shrink-0 items-center gap-0.5">
  <span data-viewer-wide="list" class="${divider}"></span>
  <button data-viewer-style="unorderedList" data-viewer-key="list" type="button" title="${t('viewer.bulletedList')}" aria-label="${t('viewer.bulletedList')}" aria-pressed="false" class="${tool}">
    ${icon('listBullet', 'h-4 w-4')}
  </button>
  <button data-viewer-style="orderedList" data-viewer-key="list" type="button" title="${t('viewer.numberedList')}" aria-label="${t('viewer.numberedList')}" aria-pressed="false" class="${tool}">
    ${icon('listNumber', 'h-4 w-4')}
  </button>
  <button data-viewer-indent="-1" type="button" title="${t('viewer.lessIndent')}" aria-label="${t('viewer.lessIndent')}" class="${tool}">
    ${icon('outdent', 'h-4 w-4')}
  </button>
  <button data-viewer-indent="1" type="button" title="${t('viewer.moreIndent')}" aria-label="${t('viewer.moreIndent')}" class="${tool}">
    ${icon('indent', 'h-4 w-4')}
  </button>
  <select data-viewer-label data-viewer-key="listLabel" data-labels="${JSON.stringify(labels)}" disabled title="${t('viewer.listLabel')}" aria-label="${t('viewer.listLabel')}" class="${`${select} w-20`}"></select>
  <button data-viewer-restart data-viewer-key="listStart" disabled type="button" title="${t('viewer.restartNumbering')}" aria-label="${t('viewer.restartNumbering')}" aria-pressed="false" class="${tool}">
    ${icon('listRestart', 'h-4 w-4')}
  </button>
</div>
`;
