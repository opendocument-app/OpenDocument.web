/*
  The start screen of the web app at `/web`, in place of the drop zone that
  the demo and `/tryit` show. It is laid out as the start screen of an office
  app: new documents first, then a way to open a file, then the recent files.
  There are no samples, because the app is for the user's own files.

  It carries the same `data-viewer-*` elements as `panel.ts`, because the
  viewer finds its idle, busy, error and password states by those attributes.
  The recent files are not the viewer's business: `web/app.ts` fills
  `data-web-recent` from the handles it keeps.
*/
import { classes, html, type Translate } from './html';
import { icon } from './icons';
import { passwordForm } from './password-form';

/* The key of each type's tooltip. */
const newKey = {
  textDocument: 'newTextDocument',
  spreadsheet: 'newSpreadsheet',
  presentation: 'newPresentation',
  drawing: 'newDrawing',
} as const;

/* A drawing has no colour of its own in the brand, and the samples draw the
   odg in the text colour. Here it sits beside the text tile, so it is grey. */
const band = {
  text: 'bg-brand-text',
  sheet: 'bg-brand-sheet',
  slide: 'bg-brand-slide',
  draw: 'bg-on-surface-variant',
} as const;
const ink = {
  text: 'text-brand-text',
  sheet: 'text-brand-sheet',
  slide: 'text-brand-slide',
  draw: 'text-on-surface-variant',
} as const;

export const appHome = (t: Translate) => {
  /*
    The new documents, by type. Each type has the formats `odr.create` can make
    for it, the OpenDocument format first. The page of a type makes the first
    format; the chips under it choose. The viewer checks each format against
    the capability `create` of the engine on a click.

    Core 7.9.0 creates all four: a presentation starts with one title slide on
    a 16:9 page and six slide layouts to add slides from, and a drawing is one
    blank A4 page that takes text boxes.
  */
  const types = [
    {
      kind: 'text',
      say: 'textDocument',
      label: t('shell.textDocument'),
      formats: [
        { ext: 'odt', app: 'OpenDocument' },
        { ext: 'docx', app: 'Word' },
      ],
    },
    {
      kind: 'sheet',
      say: 'spreadsheet',
      label: t('shell.spreadsheet'),
      formats: [
        { ext: 'ods', app: 'OpenDocument' },
        { ext: 'xlsx', app: 'Excel' },
      ],
    },
    {
      kind: 'slide',
      say: 'presentation',
      label: t('shell.presentation'),
      formats: [
        { ext: 'odp', app: 'OpenDocument' },
        { ext: 'pptx', app: 'PowerPoint' },
      ],
    },
    {
      kind: 'draw',
      say: 'drawing',
      label: t('shell.drawing'),
      formats: [{ ext: 'odg', app: 'OpenDocument' }],
    },
  ] as const;

  return html`
<div data-viewer-panel class="h-full">
  <!-- The whole screen takes a drop. The border is transparent until a file
       is dragged over the window; the viewer then colours it. -->
  <div data-viewer-zone class="h-full overflow-y-auto border-2 border-transparent transition-colors">
    <div class="mx-auto max-w-4xl px-5 py-8 sm:px-8 sm:py-12">
      <div class="flex items-center">
        <div
          data-viewer-spinner
          hidden
          class="mr-4 h-8 w-8 shrink-0 animate-spin rounded-full border-[3px] border-outline-variant border-t-primary"
        >
        </div>
        <!-- The idle state needs no icon here, so the upload icon stays
             hidden by its class. The lock shows for an encrypted document. -->
        <div data-viewer-idle-icon class="shrink-0">
          <span data-viewer-icon-upload class="hidden"></span>
          <span
            data-viewer-icon-lock
            hidden
            class="mr-4 flex h-10 w-10 items-center justify-center rounded-full bg-primary-container text-on-primary-container"
          >
            ${icon('lock', 'h-5 w-5')}
          </span>
        </div>
        <div class="min-w-0">
          <h1 data-viewer-status class="text-2xl font-semibold tracking-tight">${t('shell.start')}</h1>
          <p data-viewer-hint class="mt-1 text-sm text-on-surface-variant"></p>
        </div>
      </div>

      ${passwordForm(t)}

      <div data-viewer-actions class="mt-10 flex flex-col gap-10">
        <!-- Changes nobody saved, from before a crash. The viewer fills it. -->
        <ul
          data-viewer-kept
          hidden
          class="divide-y divide-outline-variant rounded-2xl border border-outline-variant bg-surface-container/50"
        ></ul>
        <section aria-labelledby="home-new">
          <h2 id="home-new" class="mb-4 text-sm font-medium text-on-surface-variant">${t('shell.new')}</h2>
          <div class="grid max-w-2xl grid-cols-2 gap-4 sm:grid-cols-4 sm:gap-5">
            ${types.map((ty) => html`<div class="flex flex-col gap-2.5">
              <button
                data-viewer-blank="${ty.formats[0].ext}"
                type="button"
                title="${t(`shell.${newKey[ty.say]}`, { ext: ty.formats[0].ext.toUpperCase() })}"
                data-t="${JSON.stringify({ title: [`shell.${newKey[ty.say]}`, { ext: ty.formats[0].ext.toUpperCase() }] })}"
                class="group rounded-xl text-left outline-offset-4"
              >
                <span class="relative block aspect-[4/5] w-full overflow-hidden rounded-xl border border-outline-variant bg-surface shadow-sm transition group-hover:-translate-y-0.5 group-hover:border-primary group-hover:shadow-md motion-reduce:group-hover:translate-y-0">
                  <span class="${classes('block h-1.5 w-full', band[ty.kind])}"></span>
                  ${ty.kind === 'text' && html`<span class="flex flex-col gap-2 p-[14%]">
                    <span class="h-2 w-1/2 rounded bg-surface-variant"></span>
                    <span class="mt-1 h-1.5 w-full rounded bg-surface-variant/70"></span>
                    <span class="h-1.5 w-full rounded bg-surface-variant/70"></span>
                    <span class="h-1.5 w-4/5 rounded bg-surface-variant/70"></span>
                  </span>`}
                  ${ty.kind === 'sheet' && html`<span class="grid grid-cols-3 gap-px p-[14%]">
                    ${Array.from({ length: 12 }).map((_, i) => html`<span
                  class="${classes('h-3 rounded-[2px]',
                    i < 3 ? 'bg-brand-sheet/25' : 'bg-surface-variant/70')}"></span>`)}
                  </span>`}
                  ${ty.kind === 'slide' && html`<span class="flex flex-col gap-2 p-[14%]">
                    <span class="flex aspect-video w-full flex-col items-center justify-center gap-1.5 rounded-[3px] border border-outline-variant">
                      <span class="h-1.5 w-1/2 rounded bg-brand-slide/40"></span>
                      <span class="h-1 w-1/3 rounded bg-surface-variant"></span>
                    </span>
                    <span class="aspect-video w-full rounded-[3px] border border-outline-variant/60"></span>
                  </span>`}
                  ${ty.kind === 'draw' && html`<span class="flex flex-col items-center gap-2 p-[14%]">
                    <svg viewBox="0 0 40 32" class="mt-2 w-4/5 text-surface-variant" aria-hidden="true">
                      <circle cx="12" cy="12" r="8" fill="currentColor" />
                      <rect x="18" y="14" width="18" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="2" />
                    </svg>
                    <span class="h-1.5 w-1/2 rounded bg-surface-variant/70"></span>
                  </span>`}
                  <span class="absolute bottom-3 right-3 flex h-8 w-8 items-center justify-center rounded-full bg-primary text-on-primary opacity-0 shadow transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                    ${icon('plus', 'h-4 w-4')}
                  </span>
                </span>
              </button>
              <div class="px-0.5">
                <p class="text-sm font-medium">${ty.label}</p>
                <div class="mt-1.5 flex flex-wrap gap-1.5">
                  ${ty.formats.map((f) => html`<button
                    data-viewer-blank="${f.ext}"
                    type="button"
                    title="${t(`shell.${newKey[ty.say]}For`, { app: f.app, ext: f.ext.toUpperCase() })}"
                    data-t="${JSON.stringify({ title: [`shell.${newKey[ty.say]}For`, { app: f.app, ext: f.ext.toUpperCase() }] })}"
                    class="${classes('rounded-full border border-outline-variant px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide transition-colors hover:border-current hover:bg-surface-container',
                      ink[ty.kind])}"
                  >
                    ${f.ext}
                  </button>`)}
                </div>
              </div>
            </div>`)}
          </div>
        </section>

        <section aria-labelledby="home-open">
          <h2 id="home-open" class="mb-4 text-sm font-medium text-on-surface-variant">${t('shell.open')}</h2>
          <div
            class="flex flex-col items-start gap-4 rounded-2xl border border-outline-variant bg-surface-container/50 p-5 sm:flex-row sm:items-center"
          >
            <button
              data-viewer-pick
              type="button"
              class="flex shrink-0 items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-medium text-on-primary transition-opacity hover:opacity-90"
            >
              ${icon('folder', 'h-4 w-4')}
              ${t('shell.openFile')}
            </button>
            <p data-web-open-hint class="text-sm leading-relaxed text-on-surface-variant">
              ${t('shell.openHint')}
            </p>
          </div>
        </section>

        <!-- Filled by 'web/app.ts'. Shown only where the browser can keep a
             handle to a file, which is Chromium. -->
        <section data-web-recent hidden aria-labelledby="home-recent">
          <h2 id="home-recent" class="mb-4 text-sm font-medium text-on-surface-variant">${t('shell.recent')}</h2>
          <p data-web-recent-note hidden class="mb-3 text-sm text-on-surface-variant"></p>
          <ul
            data-web-recent-list
            class="divide-y divide-outline-variant overflow-hidden rounded-2xl border border-outline-variant"
          >
          </ul>
        </section>
      </div>

      <input data-viewer-file type="file" class="sr-only" />
    </div>
  </div>
</div>
`;
};
