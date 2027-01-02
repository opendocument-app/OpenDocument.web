/*
  The strip of tools in one row, every group opened out, where it fits. Where
  it does not, groups close into their buttons, one at a time, until it does;
  on a phone that leaves the quick tools and a button per group. A group button
  swaps the row for that group's tools and a way back.
*/
import { byKeyboard, keepFocus, type Controls } from '../common/controls';

/** The order in which they close. */
const CLOSE_ORDER = ['draw', 'insert', 'list', 'slide', 'table', 'lines', 'text'];

export function createToolGroups({ need, all }: Controls) {
  const row = need('tools');
  const backBtn = need<HTMLButtonElement>('back');
  const groupBtns = all<HTMLButtonElement>('group');
  const grouped = all('in');
  /** What shows beside a group only while it is opened out. */
  const wide = all('wide');
  const strip = need('strip');
  /** The group that has the row to itself. */
  let alone: string | null = null;

  function show(closed: Set<string>, only: string | null) {
    const used = new Set(grouped.filter((el) => !el.closest('[hidden]')).map((el) => el.dataset.viewerIn!));
    const isShown = (group: string) => (only === null ? !closed.has(group) : group === only);
    for (const el of grouped) el.style.display = isShown(el.dataset.viewerIn!) ? '' : 'none';
    for (const el of wide) {
      const group = el.dataset.viewerWide!;
      el.style.display = only === null && used.has(group) && !closed.has(group) ? '' : 'none';
    }
    for (const b of groupBtns) b.hidden = only !== null || !closed.has(b.dataset.viewerGroup!);
    backBtn.hidden = only === null;
    return used;
  }

  function layOut() {
    if (strip.hidden) return;
    const closed = new Set<string>();
    const used = show(closed, null);
    for (const group of CLOSE_ORDER) {
      if (row.scrollWidth <= row.clientWidth + 1) break;
      if (!used.has(group)) continue;
      closed.add(group);
      show(closed, null);
    }
    if (alone !== null && !closed.has(alone)) alone = null;
    if (alone !== null) show(closed, alone);
  }

  function open(group: string | null, focus: boolean) {
    const from = alone;
    alone = group;
    layOut();
    if (focus) (group === null ? groupBtns.find((b) => b.dataset.viewerGroup === from) : backBtn)?.focus();
  }

  /* A closed group shows that its pen or marker is on. */
  function showArmed(tools: HTMLElement[]) {
    const armed = tools.find((b) => b.ariaPressed === 'true');
    const group = armed?.closest<HTMLElement>('[data-viewer-in]')?.dataset.viewerIn;
    for (const b of groupBtns) b.ariaPressed = group && b.dataset.viewerGroup === group ? 'true' : null;
  }

  keepFocus(...groupBtns, backBtn);
  for (const b of groupBtns) b.addEventListener('click', (e) => open(b.dataset.viewerGroup!, byKeyboard(e)));
  backBtn.addEventListener('click', (e) => open(null, byKeyboard(e)));
  new ResizeObserver(layOut).observe(row);
  const toggles = [...all('draw'), ...all('tool')];

  return {
    paint() {
      showArmed(toggles);
      layOut();
    },
    /** Every group back in the row, for another document. */
    reset: () => void (alone = null),
  };
}
