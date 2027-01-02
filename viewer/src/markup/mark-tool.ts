/*
  A tool with a colour: a press uses the colour of its bar, and the arrow opens
  the palette. The input is the browser's own picker, which the palette's Other
  color... opens.
*/
import { attribute, html, type Translate } from './html';
import { icon as draw, type IconName } from './icons';
import { chevron, tool as look } from './styles';

interface Props {
  /** The annotator's name for it. */
  tool: string;
  icon: IconName;
  label: string;
  /** What the arrow is called; `data-t` where that has values in it. */
  arrow: { label: string; 'data-t'?: string };
  /** The colour it starts with. */
  color: string;
}

export const markTool = (_: Translate, { tool, icon, label, arrow, color }: Props) => html`
<span class="flex items-center">
  <button data-viewer-tool="${tool}" type="button" title="${label}" aria-label="${label}" aria-pressed="false" class="${look}">
    <span aria-hidden="true" class="flex flex-col items-center">
      ${draw(icon, 'h-3.5 w-3.5')}
      <span data-viewer-tool-bar="${tool}" class="mt-0.5 h-1 w-4 rounded-sm"></span>
    </span>
  </button>
  <button
    data-viewer-palette-open="${tool}"
    type="button"
    title="${arrow.label}"
    aria-label="${arrow.label}"
    ${attribute('data-t', arrow['data-t'])}
    aria-haspopup="dialog"
    class="${chevron}"
  >
    ${draw('chevron', 'h-3 w-3')}
  </button>
  <input data-viewer-tool-color="${tool}" type="color" value="${color}" tabindex="-1" aria-hidden="true" class="sr-only" />
</span>
`;
