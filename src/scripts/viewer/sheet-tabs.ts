/*
  The tabs of a workbook. The page shows one sheet at a time
  (`pageLayout: single`) and turns to a tab on `setPage`; what it reports back
  as `pageChange` is what the tabs show as pressed, so a sheet that a search or
  a link turned to is pressed too. A csv has one sheet and no tab.
*/
import { byKeyboard, keepFocus } from './controls';
import { createPopup } from './popup';
import { canChangeSheets, type Session } from './session';
import type { ViewContext } from './view-context';

export function createSheetTabs({ controls: { need, all }, frame, session, signal }: ViewContext) {
  const bar = need('sheets');
  const list = need('sheet-list');
  const newBtn = need<HTMLButtonElement>('sheet-new');
  const moreBtn = need<HTMLButtonElement>('sheet-more');
  const moveBtns = all<HTMLButtonElement>('sheet-move');
  const deleteBtn = need<HTMLButtonElement>('sheet-delete');
  const menu = createPopup({ box: need('sheet-menu'), openers: () => [moreBtn], side: 'above', signal });

  function paint(now: Session) {
    const { page, sheetNames } = now;
    const changing = canChangeSheets(now) && page.modeOn;
    bar.hidden = !(page.sheet && (sheetNames.length > 1 || changing));
    newBtn.hidden = moreBtn.hidden = !changing;
    if (!changing) menu.close();
    if (bar.hidden) return;
    if (list.childElementCount !== sheetNames.length) list.replaceChildren(...sheetNames.map((_, i) => tabFor(i)));
    [...list.children].forEach((tab, i) => {
      tab.textContent = sheetNames[i];
      if (i === page.index && tab.ariaSelected !== 'true') reveal(tab);
      tab.ariaSelected = String(i === page.index);
    });
  }

  function tabFor(index: number) {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.setAttribute('role', 'tab');
    tab.className =
      'shrink-0 rounded-md border border-transparent px-2.5 py-0.5 text-xs font-medium text-on-surface-variant transition-colors hover:bg-surface aria-selected:border-outline-variant aria-selected:bg-surface aria-selected:text-on-surface';
    keepFocus(tab);
    tab.addEventListener('click', () => turnTo(index));
    // A long press on a touch screen comes as this too.
    tab.addEventListener('contextmenu', (e) => {
      if (moreBtn.hidden) return;
      e.preventDefault();
      turnTo(index);
      openMenu(index, tab);
    });
    return tab;
  }

  /* A cell still open is taken first: its editor would stay over the other sheet. */
  function turnTo(index: number) {
    frame.tellBridge({ type: 'closeCell' });
    frame.call('setPage', index);
  }

  /* Only the row of tabs moves. `scrollIntoView` could move the page around it too. */
  function reveal(tab: Element) {
    const row = list.getBoundingClientRect();
    const at = tab.getBoundingClientRect();
    if (at.left < row.left) list.scrollLeft -= row.left - at.left;
    else if (at.right > row.right) list.scrollLeft += at.right - row.right;
  }

  /* What moves or deletes a sheet, above its tab or the arrow. The calls wait
     for the page to have turned to it. */
  function openMenu(index: number, at: HTMLElement, focus = false) {
    const count = session().sheetNames.length;
    for (const b of moveBtns) {
      const to = index + Number(b.dataset.viewerSheetMove);
      b.disabled = to < 0 || to >= count;
    }
    deleteBtn.disabled = count < 2;
    menu.open(moreBtn, { at, focus });
  }

  async function moveSheet(step: number) {
    const to = ((await frame.ask('getPage')) ?? 0) + step;
    if (to >= 0 && to < session().sheetNames.length) frame.call('editing.moveSheet', { index: to });
  }

  keepFocus(newBtn, moreBtn, ...moveBtns, deleteBtn);
  newBtn.addEventListener('click', () => frame.call('editing.insertSheet', {}));
  moreBtn.addEventListener('click', (e) => {
    if (menu.isOpen()) menu.close();
    else openMenu(session().page.index, moreBtn, byKeyboard(e));
  });
  for (const b of moveBtns) {
    b.addEventListener('click', () => {
      menu.close();
      frame.inTurn(() => moveSheet(Number(b.dataset.viewerSheetMove)));
    });
  }
  deleteBtn.addEventListener('click', () => {
    menu.close();
    frame.call('editing.removeSheet', {});
  });

  return { paint, menu };
}
