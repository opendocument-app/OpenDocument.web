/* The bar over a document: its name, the pen, and a button for each thing that
   can be done with it. */
import { toneOf } from '../common/files';
import { t } from '../common/strings';
import { keepFocus } from '../common/controls';
import { canFormat } from '../tools/shown';
import type { Session } from './session';
import type { DocumentContext } from './context';

export interface BarState {
  hasVoices: boolean;
  hasTextSize: boolean;
  isPrinting: boolean;
}

export interface BarHost {
  state(): BarState;
  toggleMode(): void;
  save(): void;
  print(): void;
  /** Back to the archive it came from. */
  up(): void;
  close(): void;
}

export function createBar({ controls: { need, all }, frame, session }: DocumentContext, host: BarHost) {
  const name = need('filename');
  const kindDot = need('kind');
  const upBtn = need<HTMLButtonElement>('up');
  const penBtn = need<HTMLButtonElement>('pen');
  const penIcon = need('pen-icon');
  const penDone = need('pen-done');
  const penEdit = need('pen-edit');
  const penMark = need('pen-mark');
  const saveBtn = need<HTMLButtonElement>('save');
  const printBtn = need<HTMLButtonElement>('print');
  const presentBtn = need<HTMLButtonElement>('present');
  const textSizeBtn = need<HTMLButtonElement>('scale-open');
  const findBtn = need<HTMLButtonElement>('find-open');
  const readBtn = need<HTMLButtonElement>('read-open');
  const strip = need('strip');
  const history = need('history');
  /* In the bar on a phone, at the end of the strip in a wide window. */
  const undoBtns = all<HTMLButtonElement>('undo');
  const redoBtns = all<HTMLButtonElement>('redo');

  function paint(now: Session) {
    const { can, page, changes, parents } = now;
    const { hasVoices, hasTextSize, isPrinting } = host.state();
    name.textContent = now.name;
    kindDot.className = `${kindDot.dataset.viewerKind} ${toneOf(now.name)}`;
    const up = parents.at(-1);
    upBtn.hidden = !up;
    if (up) upBtn.title = upBtn.ariaLabel = t('viewer.backTo', { name: up.name });

    paintPen(now);
    saveBtn.hidden = penBtn.hidden || !(page.modeOn || changes.dirty);
    saveBtn.disabled = !changes.dirty;
    saveBtn.title = now.place
      ? t('viewer.saveTo', { name: now.name })
      : can.mark
        ? t('viewer.savePdf')
        : t('viewer.saveDocument');

    findBtn.hidden = !page.search;
    readBtn.hidden = !(page.readAloud && hasVoices);
    printBtn.hidden = !(page.ready && can.print);
    printBtn.disabled = isPrinting;
    presentBtn.hidden = !can.present;
    textSizeBtn.hidden = !hasTextSize;
    // A phone's bar has no room for them beside undo and redo.
    for (const b of [presentBtn, textSizeBtn, readBtn]) b.classList.toggle('max-sm:hidden', page.modeOn);
    // Nor for Print beside Save.
    printBtn.classList.toggle('max-sm:hidden', !saveBtn.hidden);

    strip.hidden = history.hidden = !page.modeOn;
    for (const b of undoBtns) b.disabled = !page.canUndo;
    for (const b of redoBtns) b.disabled = !page.canRedo;
  }

  function paintPen(now: Session) {
    const { can, page: { modeOn } } = now;
    penBtn.hidden = !(can.edit || can.mark);
    penEdit.hidden = can.mark;
    penMark.hidden = !can.mark;
    const label = modeOn
      ? t('viewer.done')
      : can.arrange
        ? t('viewer.markOrArrange')
        : can.mark
          ? t('viewer.markUp')
          : t('viewer.edit');
    // what to do with the frame, where the strip has no room to say it
    penBtn.title = modeOn ? `${label}. ${t(hintOf(now))}` : label;
    penBtn.ariaLabel = label;
    penBtn.ariaPressed = String(modeOn);
    /* Filled while it is a mode rather than a way into one: the frame below is
       taking typing or marks, and the bar should say so without a word. */
    penIcon.classList.toggle('sm:hidden', modeOn);
    penDone.hidden = !modeOn;
    for (const c of ['sm:px-3', 'bg-primary', 'text-on-primary', 'border-transparent']) penBtn.classList.toggle(c, modeOn);
    for (const c of ['border-outline', 'hover:bg-surface']) penBtn.classList.toggle(c, !modeOn);
  }

  keepFocus(saveBtn, ...undoBtns, ...redoBtns);
  penBtn.addEventListener('click', host.toggleMode);
  saveBtn.addEventListener('click', host.save);
  printBtn.addEventListener('click', host.print);
  upBtn.addEventListener('click', host.up);
  need('reset').addEventListener('click', host.close);
  for (const b of undoBtns) {
    b.addEventListener('click', () => frame.call(session().can.mark ? 'annotation.undo' : 'editing.undo'));
  }
  for (const b of redoBtns) {
    b.addEventListener('click', () => frame.call(session().can.mark ? 'annotation.redo' : 'editing.redo'));
  }

  return { paint };
}

/* What to do with the frame below while the pen is down. */
function hintOf(now: Session) {
  const { can, page } = now;
  const formats = canFormat(now);
  if (can.mark) return 'viewer.hintMark';
  if (page.sheet) return formats ? 'viewer.hintSheetFormat' : 'viewer.hintSheetPlain';
  if (page.slideLayouts.length) return 'viewer.hintSlides';
  if (page.gestures.includes('insertTextBox')) return 'viewer.hintTextBoxes';
  if (!formats) return 'viewer.hintPlain';
  return page.formats.includes('underline') ? 'viewer.hintTextUnderline' : 'viewer.hintText';
}
