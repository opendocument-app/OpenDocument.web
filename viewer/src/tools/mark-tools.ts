/*
  The marking tools of a pdf. A press does one of three things, and only the
  page can tell which, because only the page can see the selection. The
  annotator's `press` decides: with text selected, the tool marks that
  selection once, and then no tool stays armed. Without a selection, a press
  arms the tool, and a second press disarms it. An armed tool marks every
  selection as it is made. The page reports what is armed.

  A signature goes where the next tap is and never onto a selection, so it is
  armed without `press`.
*/
import type { AnnotationColor, AnnotationTool } from '@opendocument/odr-core/page';
import { keepFocus } from '../common/controls';
import { onLongPress } from './long-press';
import type { Shown } from './shown';
import { createSignaturePad, SIGNATURE_INK, type Strokes } from './signature';
import type { ViewContext } from './view-context';

/** The width of a line the Draw tool makes. */
const INK_WIDTH = 2;

/* `#rrggbb` to the 0..1 rgb triple the annotator takes. */
function rgbOf(hex: string): AnnotationColor {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function createMarkTools({ controls, frame, session }: ViewContext, colourOf: (tool: AnnotationTool) => string) {
  const groups = controls.all('mark');
  const buttons = controls.all<HTMLButtonElement>('tool');
  const toast = controls.need('sign-toast');
  const signature = createSignaturePad(controls, stamp);

  const styleOf = (tool: AnnotationTool) => ({ color: rgbOf(colourOf(tool)), width: INK_WIDTH });

  function stamp(strokes: Strokes) {
    frame.call('annotation.setStamp', { strokes });
    frame.call('annotation.setColor', rgbOf(SIGNATURE_INK.color));
    frame.call('annotation.setWidth', SIGNATURE_INK.width);
    frame.call('annotation.setTool', 'stamp');
  }
  const disarm = () => frame.call('annotation.setTool', null);

  function press(tool: AnnotationTool) {
    if (tool !== 'stamp') return frame.call('annotation.press', tool, styleOf(tool));
    const strokes = signature.current();
    if (!strokes) signature.open();
    else if (session().page.tool === 'stamp') disarm();
    else stamp(strokes);
  }

  keepFocus(...buttons);
  for (const b of buttons) {
    const tool = b.dataset.viewerTool as AnnotationTool;
    // Ahead of the press, which it can take away.
    if (tool === 'stamp') signature.onClose(onLongPress(b, signature.open, signature.isOpen));
    b.addEventListener('click', () => press(tool));
  }

  return {
    paint({ can, page }: Shown) {
      for (const el of groups) el.hidden = !can.mark;
      for (const b of buttons) b.ariaPressed = String(b.dataset.viewerTool === page.tool);
      toast.hidden = page.tool !== 'stamp';
    },
    disarm,
    /* As the document editor's highlight colour does: it marks a selection
       once, and it recolours the tool if the tool is armed. */
    recolour: (tool: AnnotationTool) => frame.call('annotation.recolor', tool, styleOf(tool)),
    closeSignature: signature.close,
  };
}
