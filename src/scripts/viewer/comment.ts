/* The strip a comment is typed into. A comment carries a name, which is asked
   here and kept in this browser. */
import type { Controls } from './controls';
import type { DocumentFrame } from './frame';
import { readStored, store } from './stored';

const AUTHOR_KEY = 'odr-comment-author';

export function createCommentForm({ need }: Controls, frame: DocumentFrame) {
  const form = need<HTMLFormElement>('comment');
  const text = need<HTMLInputElement>('comment-text');
  const author = need<HTMLInputElement>('comment-author');

  function open() {
    form.hidden = false;
    author.value ||= readStored(AUTHOR_KEY) ?? '';
    text.value = '';
    text.focus();
  }
  const close = () => void (form.hidden = true);

  async function insert() {
    // a comment holds no tab
    const typed = text.value.trim().replace(/\t/g, ' ');
    if (!typed) return;
    const name = author.value.trim();
    store(AUTHOR_KEY, name);
    const shown = frame.current();
    const taken = await frame.ask('editing.insertComment', { text: typed, author: name }).catch(() => false);
    // Where the page refused, the alert says why and the text stays.
    if (!taken || frame.current() !== shown) return;
    close();
    frame.focus();
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    void insert();
  });
  form.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    close();
    frame.focus();
  });
  need('comment-close').addEventListener('click', close);

  return { open, close, isOpen: () => !form.hidden };
}
