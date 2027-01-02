/* The slides of a presentation, and the text box, which a drawing has too. */
import { keepFocus, selectOption } from '../common/controls';
import type { Shown } from './shown';
import type { ViewContext } from './view-context';

export function createSlideTools({ controls: { need, all }, frame }: ViewContext) {
  const group = need('slides');
  const slideOnly = all('slide-only');
  const buttons = all<HTMLButtonElement>('slide-call');
  const layoutSelect = need<HTMLSelectElement>('layout');
  let listed: string[] = [];

  const layout = () => Number(layoutSelect.value) || 0;

  /* The page takes the slide the caret is in, or else the one shown. */
  async function moveSlide(by: number) {
    const [at, count] = await Promise.all([frame.ask('editing.currentSlide'), frame.ask('getPageCount')]);
    // Past either end is no move, and no refusal either.
    if (at !== null && at + by >= 0 && at + by < count) frame.call('editing.moveSlide', { by });
  }

  const calls: Record<string, (step: number) => void> = {
    insertSlide: () => frame.call('editing.insertSlide', { layout: layout() }),
    removeSlide: () => frame.call('editing.removeSlide', {}),
    moveSlide: (step) => frame.inTurn(() => moveSlide(step)),
    insertTextBox: () => frame.call('editing.insertTextBox', {}),
  };
  keepFocus(...buttons);
  for (const b of buttons) {
    b.addEventListener('click', () => calls[b.dataset.viewerSlideCall!](Number(b.dataset.viewerSlideStep) || 0));
  }

  /* In the order `insertSlide` counts them. The one picked stays picked while
     the document is open. */
  function listLayouts(layouts: string[], usual: number) {
    if (layouts === listed) return;
    listed = layouts;
    const picked = layoutSelect.value;
    layoutSelect.replaceChildren(...layouts.map((name, i) => new Option(name, String(i))));
    selectOption(layoutSelect, picked, String(usual));
  }

  return {
    paint({ can, page: { slideLayouts, usualLayout, gestures } }: Shown) {
      listLayouts(slideLayouts, usualLayout);
      const slides = slideLayouts.length > 0;
      group.hidden = !(can.edit && (slides || gestures.includes('insertTextBox')));
      for (const el of slideOnly) el.hidden = !slides;
    },
    /** The layout a new slide starts from. */
    layout,
  };
}
