/*
  The search is the page's: `odr.search` marks every hit, also in the parts
  that the page has not laid out, and scrolls to the selected one. The strip
  only sends the text and the steps, and shows the count that comes back.
  Closing the strip takes the marks away.
*/
import type { SearchChangeDetail } from '@opendocument/odr-core/page';
import { num, t } from '../common/strings';
import type { Controls } from '../common/controls';
import type { DocumentFrame } from '../page/frame';

/** A search per pause in the typing, not per key. */
const PAUSE = 200;

export function createSearch({ need }: Controls, frame: DocumentFrame) {
  const openBtn = need<HTMLButtonElement>('find-open');
  const strip = need('find');
  const text = need<HTMLInputElement>('find-text');
  const count = need('find-count');
  const previousBtn = need<HTMLButtonElement>('find-previous');
  const nextBtn = need<HTMLButtonElement>('find-next');
  let timer: number | undefined;

  function open() {
    strip.hidden = false;
    openBtn.ariaExpanded = 'true';
    text.focus();
    text.select();
  }

  function close() {
    window.clearTimeout(timer);
    strip.hidden = true;
    openBtn.ariaExpanded = 'false';
    if (text.value) frame.call('resetSearch');
    text.value = '';
    show({});
  }

  /* `current` is the place of the selected hit, from 0. While `complete` is
     false, the parts that have not loaded can still add hits. */
  function show({ count: hits = 0, current = 0, complete = true }: Partial<SearchChangeDetail>) {
    previousBtn.disabled = nextBtn.disabled = hits === 0;
    if (!text.value) count.textContent = '';
    else if (hits === 0) count.textContent = complete ? t('viewer.noHits') : t('viewer.searching');
    else {
      const at = t('viewer.hitOf', { current: num(current + 1), count: num(hits) });
      count.textContent = complete ? at : `${at}…`;
    }
  }

  function run(call: 'search' | 'searchNext' | 'searchPrevious' = 'search') {
    window.clearTimeout(timer);
    if (text.value) frame.call(call, text.value);
    else frame.call('resetSearch');
  }

  openBtn.addEventListener('click', () => (strip.hidden ? open() : close()));
  need('find-close').addEventListener('click', close);
  previousBtn.addEventListener('click', () => run('searchPrevious'));
  nextBtn.addEventListener('click', () => run('searchNext'));
  text.addEventListener('input', () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(run, PAUSE);
  });
  text.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== 'Escape') return;
    e.preventDefault();
    if (e.key === 'Enter') run(e.shiftKey ? 'searchPrevious' : 'searchNext');
    else {
      close();
      frame.focus();
    }
  });

  return {
    open,
    close,
    show,
    step: (direction: number) => run(direction < 0 ? 'searchPrevious' : 'searchNext'),
    isOpen: () => !strip.hidden,
    /** A page rendered again has lost the hits. */
    again() {
      if (!strip.hidden && text.value) run();
    },
  };
}
