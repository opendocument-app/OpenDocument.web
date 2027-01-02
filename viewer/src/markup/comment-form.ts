/*
  The strip a comment is typed into.
*/
import { html, type Translate } from './html';
import { icon } from './icons';
import { round } from './styles';

export const commentForm = (t: Translate) => html`
<!-- What the comment button opens. The comment goes where the caret is; after
     that its text is edited in the page. -->
<form
  data-viewer-comment
  hidden
  class="flex shrink-0 flex-wrap items-center gap-2 border-b border-outline-variant bg-surface-container px-4 py-1.5"
>
  <input
    data-viewer-comment-text
    required
    aria-label="${t('viewer.comment')}"
    placeholder="${t('viewer.comment')}"
    autocomplete="off"
    class="h-7 min-w-40 flex-1 rounded-full border border-outline bg-surface px-3 text-sm outline-none focus:border-primary"
  />
  <input
    data-viewer-comment-author
    aria-label="${t('viewer.yourName')}"
    placeholder="${t('viewer.yourName')}"
    autocomplete="name"
    class="h-7 w-32 rounded-full border border-outline bg-surface px-3 text-sm outline-none focus:border-primary"
  />
  <button type="submit" class="h-7 rounded-full bg-primary px-3 text-xs font-medium text-on-primary transition-opacity hover:opacity-90">${t('viewer.add')}</button>
  <button data-viewer-comment-close type="button" title="${t('viewer.closeCommentShortcut')}" aria-label="${t('viewer.closeComment')}" class="${round}">
    ${icon('close', 'h-4 w-4')}
  </button>
</form>
`;
