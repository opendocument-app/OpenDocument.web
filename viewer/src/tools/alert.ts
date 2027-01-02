/*
  The line over a document: what went wrong with an edit, and the one warning
  before unsaved changes are thrown away. A warning is news for a moment and
  then in the way, so it clears itself; one with a choice stays until the
  choice is made.
*/
import type { Controls } from '../common/controls';

export type Action = [label: string, run: () => void];
/** What an alert is about, for a part that takes its own back later. */
export type Topic = 'unsaved' | 'notKept';

export interface Said {
  message: string;
  tone?: 'error' | 'warn';
  actions?: Action[];
  topic?: Topic;
  /** It went, answered or not. */
  onGone?: () => void;
}

const TONES = {
  error: ['bg-red-50', 'text-red-700', 'dark:bg-red-950/40', 'dark:text-red-300'],
  warn: ['bg-amber-50', 'text-amber-800', 'dark:bg-amber-950/40', 'dark:text-amber-200'],
};
const SHOWN_MS = 6000;

export function actionButton([label, run]: Action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'mr-3 font-semibold underline underline-offset-2 hover:no-underline';
  button.textContent = label;
  button.addEventListener('click', run);
  return button;
}

export type Alert = ReturnType<typeof createAlert>;

/** `onSaid` hears of every alert that shows. */
export function createAlert({ need }: Controls, onSaid: (said: Said) => void) {
  const note = need('alert');
  let current: Said | null = null;
  let timer: number | undefined;

  function clear() {
    window.clearTimeout(timer);
    const gone = current;
    current = null;
    note.hidden = true;
    note.textContent = '';
    gone?.onGone?.();
  }

  function show(said: Said) {
    const { message, tone = 'error', actions = [] } = said;
    clear();
    current = said;
    note.textContent = message;
    if (actions.length) note.append(' ', ...actions.map(actionButton));
    for (const classes of Object.values(TONES)) note.classList.remove(...classes);
    note.classList.add(...TONES[tone]);
    note.hidden = false;
    if (tone === 'warn' && !actions.length) timer = window.setTimeout(clear, SHOWN_MS);
    onSaid(said);
  }

  return {
    show,
    warn: (message: string) => show({ message, tone: 'warn' }),
    clear,
    /** Takes back what was said about `topic`, if it still shows. */
    clearTopic(topic: Topic) {
      if (current?.topic === topic) clear();
    },
    /** It waits for an answer, which another message must not take away. */
    asks: () => Boolean(current?.actions?.length),
  };
}
