/*
  The password of an encrypted document. The engine decrypts it here, in the
  wasm, so the password goes nowhere. The form is not submitted: the viewer
  takes the submit event and reads the field.
*/
import { classes, html, type Translate } from './html';

interface Props {
  class?: string;
}

export const passwordForm = (t: Translate, { class: className }: Props = {}) => html`
<form data-viewer-password hidden class="${classes('mt-6 flex w-full max-w-sm flex-col gap-3', className)}">
  <input
    data-viewer-password-input
    aria-label="${t('viewer.password')}"
    type="password"
    autocomplete="off"
    spellcheck="false"
    placeholder="${t('viewer.password')}"
    class="w-full rounded-full border border-outline-variant bg-surface px-4 py-2.5 text-sm outline-none focus:border-primary"
  />
  <div class="flex items-center gap-3">
    <button
      type="submit"
      class="rounded-full bg-primary px-5 py-2.5 text-sm font-medium text-on-primary transition-opacity hover:opacity-90"
    >
      ${t('viewer.open')}
    </button>
    <button
      data-viewer-password-cancel
      type="button"
      class="rounded-full border border-outline-variant px-5 py-2.5 text-sm font-medium transition-colors hover:bg-surface-container"
    >
      ${t('viewer.cancel')}
    </button>
  </div>
</form>
`;
