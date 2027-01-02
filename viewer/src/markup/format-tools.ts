/*
  The look of the selected text or cells.
*/
import { groupButton } from './group-button';
import { html, type Translate } from './html';
import { icon } from './icons';
import { chevron, divider, select, tool } from './styles';

/* Point sizes a document commonly uses, as plain numbers; the select shows the
   selection's own size where it is one of these and a dash where it is not.
   The stepper goes to the next of them. */
const sizes = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48];

/* Families that are on most computers or have a stand-in of the same widths.
   The viewer adds the one the selection has. */
const fonts = [
  'Arial', 'Calibri', 'Cambria', 'Courier New', 'Georgia',
  'Liberation Sans', 'Liberation Serif', 'Times New Roman', 'Verdana',
];

export const formatTools = (t: Translate) => {
  /* The alignments in the names `odr.editing.format({align})` takes. */
  const aligns = [
    { align: 'left', label: t('viewer.alignLeft'), icon: 'alignLeft' },
    { align: 'center', label: t('viewer.center'), icon: 'alignCenter' },
    { align: 'right', label: t('viewer.alignRight'), icon: 'alignRight' },
    { align: 'justify', label: t('viewer.justify'), icon: 'alignJustify' },
  ] as const;

  return html`
<div data-viewer-format hidden class="flex shrink-0 items-center gap-0.5">
  <!-- The highlight, or a sheet's fill in its place, then the text's
       colour: each the colour of its bar on a press, and the arrow beside it
       opens the palette. The input is the browser's own picker, which the
       palette's Other color... opens. -->
  <span data-viewer-in="quick" data-viewer-key="highlight fill" class="flex items-center">
    <button data-viewer-highlight type="button" title="${t('viewer.highlight')}" aria-label="${t('viewer.highlight')}" aria-pressed="false" class="${tool}">
      <span aria-hidden="true" class="flex flex-col items-center">
        ${icon('highlighter', 'h-3.5 w-3.5')}
        <span data-viewer-highlight-bar class="mt-0.5 h-1 w-4 rounded-sm"></span>
      </span>
    </button>
    <button data-viewer-fill type="button" title="${t('viewer.fill')}" aria-label="${t('viewer.fill')}" aria-pressed="false" class="${tool}">
      <span aria-hidden="true" class="flex flex-col items-center">
        ${icon('fill', 'h-3.5 w-3.5')}
        <span data-viewer-fill-bar class="mt-0.5 h-1 w-4 rounded-sm"></span>
      </span>
    </button>
    <button data-viewer-palette-open="highlight" type="button" title="${t('viewer.highlightColors')}" aria-label="${t('viewer.highlightColors')}" aria-haspopup="dialog" class="${chevron}">
      ${icon('chevron', 'h-3 w-3')}
    </button>
    <button data-viewer-palette-open="fill" type="button" title="${t('viewer.fillColors')}" aria-label="${t('viewer.fillColors')}" aria-haspopup="dialog" class="${chevron}">
      ${icon('chevron', 'h-3 w-3')}
    </button>
    <input data-viewer-highlight-color type="color" value="#fff59d" tabindex="-1" aria-hidden="true" class="sr-only" />
    <input data-viewer-fill-color type="color" value="#c8e6c9" tabindex="-1" aria-hidden="true" class="sr-only" />
  </span>
  <span data-viewer-in="quick" data-viewer-key="color" class="flex items-center">
    <button data-viewer-text-color type="button" title="${t('viewer.textColor')}" aria-label="${t('viewer.textColor')}" class="${tool}">
      <span aria-hidden="true" class="flex flex-col items-center text-sm font-semibold leading-none">
        A<span data-viewer-color-bar class="mt-0.5 h-1 w-4 rounded-sm ring-1 ring-outline-variant"></span>
      </span>
    </button>
    <button data-viewer-palette-open="color" type="button" title="${t('viewer.textColors')}" aria-label="${t('viewer.textColors')}" aria-haspopup="dialog" class="${chevron}">
      ${icon('chevron', 'h-3 w-3')}
    </button>
    <input data-viewer-color type="color" value="#191c1e" tabindex="-1" aria-hidden="true" class="sr-only" />
  </span>
  <button data-viewer-in="quick" data-viewer-style="bold" type="button" title="${t('viewer.boldShortcut')}" aria-label="${t('viewer.boldShortcut')}" aria-pressed="false" class="${tool}"
    ><span class="font-bold">B</span></button
  >
  <button data-viewer-in="quick" data-viewer-style="italic" type="button" title="${t('viewer.italicShortcut')}" aria-label="${t('viewer.italicShortcut')}" aria-pressed="false" class="${tool}"
    ><span class="italic">I</span></button
  >
  <button data-viewer-in="quick" data-viewer-style="underline" data-viewer-key="underline" type="button" title="${t('viewer.underlineShortcut')}" aria-label="${t('viewer.underlineShortcut')}" aria-pressed="false" class="${tool}"
    ><span class="underline">U</span></button
  >
  ${groupButton(t, { group: 'text', label: t('viewer.moreTextTools'), content: html`<span aria-hidden="true">Aa</span>` })}
  <span data-viewer-wide="text" class="${divider}"></span>
  <button data-viewer-in="text" data-viewer-style="strikethrough" type="button" title="${t('viewer.strikethrough')}" aria-label="${t('viewer.strikethrough')}" aria-pressed="false" class="${tool}"
    ><span class="line-through">S</span></button
  >
  <button data-viewer-in="text" data-viewer-style="superscript" data-viewer-key="position" type="button" title="${t('viewer.superscript')}" aria-label="${t('viewer.superscript')}" aria-pressed="false" class="${tool}"
    ><span aria-hidden="true">x<sup class="text-[0.6rem]">2</sup></span></button
  >
  <button data-viewer-in="text" data-viewer-style="subscript" data-viewer-key="position" type="button" title="${t('viewer.subscript')}" aria-label="${t('viewer.subscript')}" aria-pressed="false" class="${tool}"
    ><span aria-hidden="true">x<sub class="text-[0.6rem]">2</sub></span></button
  >
  <select data-viewer-font data-viewer-in="text" data-viewer-key="font" title="${t('viewer.font')}" aria-label="${t('viewer.font')}" class="${`${select} w-28`}">
    <option value="">&ndash;</option>
    ${fonts.map((f) => html`<option value="${f}">${f}</option>`)}
  </select>
  <span data-viewer-in="text" data-viewer-key="size" class="ml-1 flex items-center">
    <button data-viewer-wide="text" data-viewer-size-step="-1" disabled type="button" title="${t('viewer.smallerText')}" aria-label="${t('viewer.smallerText')}" class="${tool}">&minus;</button>
    <select
      data-viewer-size
      title="${t('viewer.textSize')}"
      aria-label="${t('viewer.textSize')}"
      class="${`${select} tabular-nums`}"
    >
      <option value="">&ndash;</option>
      ${sizes.map((s) => html`<option value="${`${s}pt`}" aria-label="${`${s} pt`}">${s}</option>`)}
    </select>
    <button data-viewer-wide="text" data-viewer-size-step="1" disabled type="button" title="${t('viewer.largerText')}" aria-label="${t('viewer.largerText')}" class="${tool}">+</button>
  </span>
  <!-- The alignment of the paragraphs or the cells the selection reaches.
       A cell takes no justify, so the viewer hides that one for a sheet,
       and a second press sets a cell back to the alignment of its value. -->
  <span data-viewer-in="text" data-viewer-key="align" class="ml-1 flex items-center gap-0.5">
    ${aligns.map((a) => html`<button data-viewer-align="${a.align}" type="button" title="${a.label}" aria-label="${a.label}" aria-pressed="false" class="${tool}">
      ${icon(a.icon, 'h-3.5 w-3.5')}
    </button>`)}
  </span>
</div>
`;
};
