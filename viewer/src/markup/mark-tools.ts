/*
  The marking tools of a pdf. The three lines share a button where the row is
  narrow.
*/
import { groupButton } from './group-button';
import { html, type Translate } from './html';
import { icon } from './icons';
import { markTool } from './mark-tool';
import { chevron, divider, tool } from './styles';

export const markTools = (t: Translate) => {
  /* The colour of its arrow is named after the tool. */
  const marker = (tool: string, key: string, icon: 'highlighter' | 'underline' | 'strike' | 'squiggle', color: string) => {
    const label = t(`viewer.${key}`);
    const say = ['viewer.markColor', { tool: `@viewer.${key}` }];
    return {
      tool,
      icon,
      label,
      color,
      arrow: { label: t('viewer.markColor', { tool: label }), 'data-t': JSON.stringify({ title: say, 'aria-label': say }) },
    };
  };

  return html`
<!-- Every marking tool is the split button the document's highlight is:
     the tool with a bar in its colour, and the arrow that picks it. -->
<div data-viewer-mark data-viewer-in="quick" hidden class="flex shrink-0 items-center gap-0.5">
  ${markTool(t, { ...marker('highlight', 'highlight', 'highlighter', '#ffe633') })}
</div>
${groupButton(t, { group: 'lines', label: t('viewer.lineTools'), icon: 'lines' })}
<div data-viewer-mark data-viewer-in="lines" hidden class="flex shrink-0 items-center gap-0.5">
  <span data-viewer-wide="lines" class="${divider}"></span>
  ${markTool(t, { ...marker('underline', 'underline', 'underline', '#e53935') })}
  ${markTool(t, { ...marker('strikeOut', 'strikeOut', 'strike', '#e53935') })}
  ${markTool(t, { ...marker('squiggly', 'squiggly', 'squiggle', '#e53935') })}
</div>
<div data-viewer-mark data-viewer-in="quick" hidden class="flex shrink-0 items-center gap-0.5">
  <span data-viewer-wide="lines" class="${divider}"></span>
  ${markTool(t, { tool: 'ink', icon: 'scribble', label: t('viewer.draw'), arrow: { label: t('viewer.penColors') }, color: '#1e88e5' })}
  <!-- Takes each mark it touches whole, also one the file came with. -->
  <button data-viewer-tool="eraser" type="button" title="${t('viewer.eraser')}" aria-label="${t('viewer.eraser')}" aria-pressed="false" class="${tool}">
    ${icon('eraser', 'h-4 w-4')}
  </button>
  <!-- A signature drawn once and placed with a tap. It is ink on the page,
       not a certificate. The arrow, a long press or a right click draws a
       new one. -->
  <span class="flex items-center">
    <button data-viewer-tool="stamp" type="button" title="${t('viewer.placeSignature')}" aria-label="${t('viewer.placeSignature')}" aria-pressed="false" class="${tool}">
      ${icon('signature', 'h-4 w-4')}
    </button>
    <button data-viewer-sign-open type="button" title="${t('viewer.drawNewSignature')}" aria-label="${t('viewer.drawNewSignature')}" aria-haspopup="dialog" class="${chevron}">
      ${icon('chevron', 'h-3 w-3')}
    </button>
  </span>
</div>
`;
};
