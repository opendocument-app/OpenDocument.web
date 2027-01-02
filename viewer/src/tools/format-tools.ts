/* The tools for the look of the selection: its styles, font, size, alignment
   and lists. They show what the selection has, as the page reports it: a key
   per property the selected runs or cells agree on, and none where they
   differ. */
import type { Alignment, FormatKey, FormatStyle, ListLabel, SelectionStyle, ToggleProperty } from '@opendocument/odr-core/page';
import { keepFocus, selectOption } from '../common/controls';
import { canFormat, type Shown } from './shown';
import type { ViewContext } from './view-context';

export function createFormatTools({ controls: { need, all }, frame, session }: ViewContext) {
  const group = need('format');
  const listGroup = need('lists');
  /** Controls for the properties that not every document has. */
  const keyed = all('key');
  const styleBtns = all<HTMLButtonElement>('style');
  const alignBtns = all<HTMLButtonElement>('align');
  const fontSelect = need<HTMLSelectElement>('font');
  const sizeSelect = need<HTMLSelectElement>('size');
  const sizeStepBtns = all<HTMLButtonElement>('size-step');
  const indentBtns = all<HTMLButtonElement>('indent');
  const labelSelect = need<HTMLSelectElement>('label');
  const restartBtn = need<HTMLButtonElement>('restart');
  const LABELS: Record<string, { label: ListLabel; name: string }[]> = JSON.parse(labelSelect.dataset.labels ?? '{}');

  /** The size the selection has, in points; null where its runs differ. */
  let size: number | null = null;
  /** The kind of list the labels are for. */
  let list: string | null = null;

  const format = (style: FormatStyle) => frame.call('editing.format', style);

  function paint(now: Shown) {
    const { formats, gestures, sheet } = now.page;
    const on = canFormat(now);
    group.hidden = !on;
    for (const el of keyed) {
      const keys = (el.dataset.viewerKey ?? '').split(' ') as FormatKey[];
      el.hidden = !keys.some((key) => formats.includes(key));
    }
    const shifts = gestures.includes('shiftIndent');
    listGroup.hidden = !(on && (formats.includes('list') || shifts));
    for (const b of indentBtns) b.hidden = !shifts;
    for (const b of alignBtns) b.hidden = sheet && b.dataset.viewerAlign === 'justify';
  }

  function showSelection(style: SelectionStyle) {
    const pressed: Record<ToggleProperty, boolean> = {
      bold: style.bold === true,
      italic: style.italic === true,
      underline: style.underline === true,
      strikethrough: style.strikethrough === true,
      superscript: style.position === 'super',
      subscript: style.position === 'sub',
      orderedList: style.list === 'ordered',
      unorderedList: style.list === 'unordered',
    };
    for (const b of styleBtns) b.ariaPressed = String(pressed[b.dataset.viewerStyle as ToggleProperty]);
    for (const b of alignBtns) b.ariaPressed = String(style.align === b.dataset.viewerAlign);
    showFont(style.font ?? '');
    showSize(style.size ?? '');
    showList(style);
  }

  /* The select has the families most computers have, and the one the
     selection is in. */
  function showFont(font: string) {
    fontSelect.querySelector('[data-own]')?.remove();
    if (font && ![...fontSelect.options].some((o) => o.value === font)) {
      const option = new Option(font, font);
      option.dataset.own = '';
      fontSelect.add(option, 1);
    }
    fontSelect.value = font;
  }

  function showSize(shown: string) {
    selectOption(sizeSelect, shown);
    size = parseFloat(shown) || null;
    for (const b of sizeStepBtns) b.disabled = nextSize(Number(b.dataset.viewerSizeStep)) === undefined;
  }

  /** The next of the select's sizes above or below the selection's. */
  function nextSize(step: number) {
    const from = size;
    if (from === null) return undefined;
    const sizes = [...sizeSelect.options].map((o) => parseFloat(o.value)).filter((n) => n > 0);
    return step > 0 ? sizes.find((n) => n > from) : sizes.findLast((n) => n < from);
  }

  /* A slide's list counts through, so it takes no start of its own. */
  function showList(style: SelectionStyle) {
    const kind = style.list ?? null;
    if (kind !== list || !labelSelect.options.length) {
      labelSelect.replaceChildren(
        new Option('–', ''),
        ...(LABELS[kind ?? ''] ?? []).map(({ label, name }) => new Option(name, JSON.stringify(label))),
      );
    }
    list = kind;
    selectOption(labelSelect, style.listLabel ? JSON.stringify(style.listLabel) : '');
    labelSelect.disabled = list === null;
    restartBtn.disabled = !('listStart' in style) || session().page.slideLayouts.length > 0;
    restartBtn.ariaPressed = String(typeof style.listStart === 'number');
  }

  keepFocus(...styleBtns, ...alignBtns, ...sizeStepBtns, ...indentBtns, restartBtn);
  for (const b of styleBtns) {
    b.addEventListener('click', () => frame.call('editing.toggle', b.dataset.viewerStyle as ToggleProperty));
  }
  // On a sheet, a second press sets the cells back to the alignment of their
  // value: text to the start, a number or a date to the right.
  for (const b of alignBtns) {
    b.addEventListener('click', () => {
      const off = session().page.sheet && b.ariaPressed === 'true';
      format({ align: off ? null : (b.dataset.viewerAlign as Alignment) });
    });
  }
  fontSelect.addEventListener('change', () => {
    if (fontSelect.value) format({ font: fontSelect.value });
  });
  sizeSelect.addEventListener('change', () => {
    if (sizeSelect.value) format({ size: sizeSelect.value });
  });
  for (const b of sizeStepBtns) {
    b.addEventListener('click', () => {
      const next = nextSize(Number(b.dataset.viewerSizeStep));
      if (next) format({ size: `${next}pt` });
    });
  }
  // An item of a list moves by a level, any other paragraph by half an inch.
  for (const b of indentBtns) {
    b.addEventListener('click', () => frame.call('editing.shiftIndent', Number(b.dataset.viewerIndent) < 0));
  }
  labelSelect.addEventListener('change', () => {
    if (labelSelect.value) format({ listLabel: JSON.parse(labelSelect.value) });
  });
  // A second press lets the item count on from the list before it.
  restartBtn.addEventListener('click', () => format({ listStart: restartBtn.ariaPressed === 'true' ? null : 1 }));

  return { paint, showSelection };
}
