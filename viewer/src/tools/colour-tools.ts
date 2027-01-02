/*
  The colour tools: the text colour, the highlight and the fill of a document,
  its pen, and the marking tools of a pdf. Each has a bar in the colour it
  uses, and an arrow that opens the palette.

  A press puts the colour of the bar on the selection, or the word at the
  caret; the highlight and the fill take theirs off again where the selection
  has them. Where the text colour would show no change its press opens the
  palette: before one is picked, as the bar starts near black, and on text that
  has it.
*/
import type { AnnotationTool, SelectionStyle } from '@opendocument/odr-core/page';
import { t } from '../common/strings';
import { byKeyboard, keepFocus } from '../common/controls';
import { createPalette, rememberColour } from './palette';
import type { Shown } from './shown';
import type { ViewContext } from './view-context';

type FormatColour = 'color' | 'highlight' | 'fill';

interface ColourTool {
  /** Keeps the colour, and is the picker of the browser. */
  input: HTMLInputElement;
  bar: HTMLElement;
  /** What taking the colour off is called, where the tool can do that. */
  none?: string;
  apply(hex: string | null): void;
}

export interface ColourHost {
  /** A colour was picked for a marking tool, or for the pen of a document. */
  markIn(tool: AnnotationTool): void;
  drawWithPen(): void;
}

export function createColourTools({ controls: { need, all }, frame, session, signal }: ViewContext, host: ColourHost) {
  const textBtn = need<HTMLButtonElement>('text-color');
  const highlightBtn = need<HTMLButtonElement>('highlight');
  const fillBtn = need<HTMLButtonElement>('fill');
  const arrows = all<HTMLButtonElement>('palette-open');
  const palette = createPalette({
    box: need('palette'),
    openers: [textBtn, ...arrows],
    pageColours: async () => (session().can.edit ? frame.ask('editing.documentColors') : []),
    signal,
  });

  const formatTool = (key: FormatColour, input: string, bar: string, none: string): ColourTool => ({
    input: need<HTMLInputElement>(input),
    bar: need(bar),
    none: t(none),
    apply: (hex) => frame.call('editing.format', { [key]: hex }),
  });
  const text = formatTool('color', 'color', 'color-bar', 'viewer.automatic');
  const highlight = formatTool('highlight', 'highlight-color', 'highlight-bar', 'viewer.noHighlight');
  const fill = formatTool('fill', 'fill-color', 'fill-bar', 'viewer.noFill');
  // The pen takes the colour at once, and a colour picked for it arms it.
  const pen: ColourTool = {
    input: need<HTMLInputElement>('pen-color'),
    bar: need('pen-bar'),
    apply: host.drawWithPen,
  };
  // A mark of a pdf always has a colour.
  const marks = new Map<string, ColourTool>();
  for (const bar of all('tool-bar')) {
    const name = bar.dataset.viewerToolBar!;
    const input = need<HTMLInputElement>(`tool-color="${name}"`);
    marks.set(name, { input, bar, apply: () => host.markIn(name as AnnotationTool) });
  }
  const tools = [text, highlight, fill, pen, ...marks.values()];

  /** The tool an arrow is for: a pdf has a highlight of its own. */
  function toolOf(arrow: HTMLElement): ColourTool {
    const name = arrow.dataset.viewerPaletteOpen!;
    if (arrow.closest('[data-viewer-mark]')) return marks.get(name)!;
    return { color: text, highlight, fill, pen }[name]!;
  }
  const arrowOf = (tool: ColourTool) => arrows.find((arrow) => toolOf(arrow) === tool)!;

  /** The text colour of the selection, null where it has several. */
  let selectedColour: string | null = null;
  let textColourPicked = false;

  const paintBars = () => {
    for (const { input, bar } of tools) bar.style.background = input.value;
  };
  paintBars();

  function apply(tool: ColourTool, hex: string | null) {
    if (hex) {
      tool.input.value = hex;
      rememberColour(hex);
      paintBars();
      if (tool === text) textColourPicked = true;
    }
    tool.apply(hex);
  }

  function openPalette(tool: ColourTool, focus: boolean) {
    const { input, none } = tool;
    palette.open(
      arrowOf(tool),
      {
        none,
        pick: (hex) => apply(tool, hex),
        other: () => (typeof input.showPicker === 'function' ? input.showPicker() : input.click()),
      },
      focus,
    );
  }

  /* A sheet's fill takes the highlight's place. */
  function paint({ page: { sheet } }: Shown) {
    highlightBtn.hidden = arrowOf(highlight).hidden = sheet;
    fillBtn.hidden = arrowOf(fill).hidden = !sheet;
  }

  /* The bars keep the colour picked last, which a press applies, as in the
     apps. */
  function showSelection(style: SelectionStyle) {
    selectedColour = style.color ?? null;
    highlightBtn.ariaPressed = String(typeof style.highlight === 'string');
    fillBtn.ariaPressed = String(typeof style.fill === 'string');
  }

  keepFocus(textBtn, highlightBtn, fillBtn, ...arrows);
  textBtn.addEventListener('click', (e) => {
    const hex = text.input.value;
    if (!textColourPicked || hex === selectedColour) return openPalette(text, byKeyboard(e));
    palette.close();
    apply(text, hex);
  });
  for (const [button, tool] of [[highlightBtn, highlight], [fillBtn, fill]] as const) {
    button.addEventListener('click', () => apply(tool, button.ariaPressed === 'true' ? null : tool.input.value));
  }
  for (const tool of tools) tool.input.addEventListener('change', () => apply(tool, tool.input.value));
  for (const arrow of arrows) arrow.addEventListener('click', (e) => openPalette(toolOf(arrow), byKeyboard(e)));

  return {
    paint,
    showSelection,
    palette,
    penColour: () => pen.input.value,
    markColour: (tool: AnnotationTool) => marks.get(tool)?.input.value ?? '#000000',
  };
}
