/*
  The strip of tools over a document, with the popups of its tools. It needs
  `editStrip` of the markup, what is known of the document, and a page that
  takes calls. Whoever hears the page tells the strip.
*/
import type { SelectionStyle } from '@opendocument/odr-core/page';
import { keepFocus } from '../common/controls';
import { createColourTools } from './colour-tools';
import { createFormatTools } from './format-tools';
import { createInsertTools } from './insert-tools';
import { createMarkTools } from './mark-tools';
import type { Shown } from './shown';
import { createSlideTools } from './slide-tools';
import { createTableTools } from './table-tools';
import { createToolGroups } from './tool-groups';
import type { ViewContext } from './view-context';

export type EditStrip = ReturnType<typeof createEditStrip>;

export function createEditStrip(context: ViewContext) {
  const { controls, frame, session, paint } = context;
  const strip = controls.need('strip');
  /* In the bar on a phone, at the end of the strip in a wide window. */
  const undoBtns = controls.all<HTMLButtonElement>('undo');
  const redoBtns = controls.all<HTMLButtonElement>('redo');

  const formats = createFormatTools(context);
  const colours = createColourTools(context, {
    markIn: (tool) => marks.recolour(tool),
    drawWithPen: () => inserts.drawWithPen(),
  });
  const tables = createTableTools(context);
  const inserts = createInsertTools(context, colours.penColour);
  const slides = createSlideTools(context);
  const marks = createMarkTools(context, colours.markColour);
  const groups = createToolGroups(controls);

  keepFocus(...undoBtns, ...redoBtns);
  for (const b of undoBtns) {
    b.addEventListener('click', () => frame.call(session().can.mark ? 'annotation.undo' : 'editing.undo'));
  }
  for (const b of redoBtns) {
    b.addEventListener('click', () => frame.call(session().can.mark ? 'annotation.redo' : 'editing.redo'));
  }

  function showSelection(style: SelectionStyle) {
    formats.showSelection(style);
    colours.showSelection(style);
  }

  return {
    paint(now: Shown) {
      const { page } = now;
      if (!page.modeOn) colours.palette.close();
      strip.hidden = !page.modeOn;
      for (const b of undoBtns) b.disabled = !page.canUndo;
      for (const b of redoBtns) b.disabled = !page.canRedo;
      for (const part of [formats, colours, tables, inserts, slides, marks]) part.paint(now);
    },
    /** Last: it measures what everything in the strip shows. */
    layOut: groups.paint,
    /** What the page says the selection has. */
    showSelection(style: SelectionStyle) {
      showSelection(style);
      const { page } = session();
      const inTable = style.table === true;
      if (inTable === page.inTable) return;
      page.inTable = inTable;
      paint();
    },
    /** As it is for another document. */
    reset() {
      marks.closeSignature();
      groups.reset();
      showSelection({});
    },
    /** No tool marks any more. */
    disarm: marks.disarm,
    /** What a press in the page closes. */
    closePopups: () => colours.palette.close(),
    closeSignature: marks.closeSignature,
    /** What Escape closes, the first open one. */
    popups: [colours.palette, inserts.comment],
    /** The layout a new slide starts from. */
    slideLayout: slides.layout,
  };
}
