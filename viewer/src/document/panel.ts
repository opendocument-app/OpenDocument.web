/*
  The panel in the place of a document: what goes on while one opens, the
  password it asks for, and, on a start screen, the ways to open one.
*/
import { t } from '../common/strings';
import type { Controls } from '../common/controls';

export type Panel = ReturnType<typeof createPanel>;

export function createPanel({ need }: Controls) {
  const panel = need('panel');
  const spinner = need('spinner');
  const icon = need('idle-icon');
  const uploadIcon = need('icon-upload');
  const lockIcon = need('icon-lock');
  const status = need('status');
  const hint = need('hint');
  const actions = need('actions');
  const passwordForm = need<HTMLFormElement>('password');
  const passwordInput = need<HTMLInputElement>('password-input');

  /** Settles the open prompt: the password, or null for a cancel. */
  let answer: ((password: string | null) => void) | null = null;

  function settle(password: string | null) {
    const waiting = answer;
    answer = null;
    passwordInput.value = '';
    waiting?.(password);
  }

  type Mode = 'busy' | 'rest' | 'password';
  function show(mode: Mode, message: string, detail = '', isError = false) {
    spinner.hidden = mode !== 'busy';
    icon.hidden = mode === 'busy';
    uploadIcon.hidden = mode === 'password';
    lockIcon.hidden = mode !== 'password';
    actions.hidden = mode !== 'rest';
    passwordForm.hidden = mode !== 'password';
    hint.hidden = mode === 'busy';
    status.textContent = message;
    hint.textContent = detail;
    status.classList.toggle('text-red-600', isError);
    status.classList.toggle('dark:text-red-400', isError);
  }

  passwordForm.addEventListener('submit', (e) => {
    e.preventDefault();
    settle(passwordInput.value);
  });
  passwordInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') settle(null);
  });
  need('password-cancel').addEventListener('click', () => settle(null));

  return {
    setVisible: (on: boolean) => void (panel.hidden = !on),
    busy: (message: string) => show('busy', message),
    /** Nothing opens: what to do, or what went wrong. */
    rest: (message: string, detail: string, isError = false) => show('rest', message, detail, isError),
    /** Null where the visitor cancels, or another document takes over.
        `wrong` after a password that did not decrypt. */
    askPassword(name: string, wrong: boolean, focus: boolean): Promise<string | null> {
      if (wrong) show('password', t('viewer.wrongPassword'), t('viewer.typePasswordAgain', { name }), true);
      else show('password', t('viewer.isEncrypted', { name }), t('viewer.typePassword'));
      passwordInput.value = '';
      if (focus) passwordInput.focus();
      return new Promise((resolve) => (answer = resolve));
    },
    dropPassword: () => settle(null),
  };
}
