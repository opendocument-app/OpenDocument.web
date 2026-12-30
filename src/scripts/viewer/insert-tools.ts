/* What goes in at the caret - a picture, a table, a comment - and the pen that
   draws on a document. */
import type { DrawingTool, EditGesture } from '@opendocument/odr-core/page';
import { t } from '../strings';
import { createCommentForm } from './comment';
import { keepFocus } from './controls';
import { pictureOf } from './pictures';
import type { Session } from './session';
import type { ViewContext } from './view-context';

/** The width of a line the pen draws. */
const PEN_WIDTH = '2pt';

type Insert = 'picture' | 'table' | 'comment';
/* The call that puts it there. A text takes all three, a slide only the
   picture. */
const GESTURES: Record<Insert, EditGesture> = {
  picture: 'insertImage',
  table: 'insertTable',
  comment: 'insertComment',
};

export function createInsertTools(context: ViewContext, penColour: () => string) {
  const { controls, frame, session, alert, paint: repaint, isActive } = context;
  const { need, all } = controls;
  const group = need('inserts');
  const buttons = all<HTMLButtonElement>('insert');
  const imageInput = need<HTMLInputElement>('image');
  const drawGroup = need('drawing');
  const drawBtns = all<HTMLButtonElement>('draw');
  const comment = createCommentForm(controls, frame);

  const takes = ({ page }: Session, what: string | undefined) => page.gestures.includes(GESTURES[what as Insert]);

  function paint(now: Session) {
    const { can, page } = now;
    for (const b of buttons) b.hidden = !takes(now, b.dataset.viewerInsert);
    group.hidden = !can.edit || buttons.every((b) => b.hidden);
    drawGroup.hidden = !(can.edit && page.gestures.includes('setTool'));
    drawGroup.dataset.viewerIn = page.sheet ? 'draw' : 'insert';
    for (const b of drawBtns) b.ariaPressed = String(b.dataset.viewerDraw === page.drawing);
    if (!page.modeOn) comment.close();
  }

  /* The pen stays on until it is pressed again. The page does not say which
     tool is armed, so it is asked after each press. */
  async function arm(tool: DrawingTool | null) {
    const { page } = session();
    if (tool === 'pen') frame.call('editing.setPen', { color: penColour(), width: PEN_WIDTH });
    frame.call('editing.setTool', tool);
    page.drawing = await frame.ask('editing.getTool').catch(() => null);
    repaint();
  }

  /* Without a caret there is no place to put something. The pen takes it away,
     so it goes down, and a message asks for one. A slide and a drawing take a
     picture without a caret. */
  async function hasPlace(what: Insert) {
    const { kind, page } = session();
    if (page.gestures.includes('insertSlide') || (kind.drawing && what === 'picture')) return true;
    if (await frame.askBridge('hasCaret')) return true;
    if (page.drawing) await arm(null);
    alert.warn(t('viewer.insertNeedsCursor'));
    return false;
  }

  const insert: Record<Insert, () => void> = {
    picture: () => imageInput.click(),
    comment: () => comment.open(),
    table: () => frame.call('editing.insertTable', { rows: 3, columns: 3 }),
  };

  async function insertPicture(file: File) {
    const mounted = frame.current();
    try {
      const picture = await pictureOf(file);
      if (frame.current() !== mounted) return;
      frame.call('editing.insertImage', picture);
      if (isActive()) frame.focus();
    } catch (e) {
      const why = e instanceof RangeError ? 'viewer.pictureTooLarge' : 'viewer.notAPicture';
      alert.warn(t(why, { name: file.name }));
    }
  }

  keepFocus(...buttons, ...drawBtns);
  for (const b of buttons) {
    const what = b.dataset.viewerInsert as Insert;
    b.addEventListener('click', () => {
      if (what === 'comment' && comment.isOpen()) return comment.close();
      frame.inTurn(async () => {
        if (await hasPlace(what)) insert[what]();
      });
    });
  }
  imageInput.addEventListener('change', () => {
    const file = imageInput.files?.[0];
    imageInput.value = '';
    if (file) void insertPicture(file);
  });
  for (const b of drawBtns) {
    const tool = b.dataset.viewerDraw as DrawingTool;
    b.addEventListener('click', () => frame.inTurn(() => arm(session().page.drawing === tool ? null : tool)));
  }

  return { paint, comment, drawWithPen: () => frame.inTurn(() => arm('pen')) };
}
