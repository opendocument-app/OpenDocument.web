/* Opens a file in the engine: the options for its format, its password, and
   what the document takes. */
import type { Document, FileTypeInfo, Odr, OpenOptions } from '@opendocument/odr-core';
import { t } from '../strings';
import { blankType, detectedType, sameKind, typeInfo, typeNamed } from './engine';
import { keptPaged, pagedKindOf, pagedLayout } from './paged-layout';
import type { Abilities, Kind, OpenedDocument } from './session';
import { keptScale } from './text-size';

/*
  A sheet is written into `srcdoc` as one string, so its markup is this page's
  memory rather than a file the browser streams, and the frame parses all of
  it before anything paints. Core's own budget is 500k cells, which a styled
  ods spends at ~226 bytes each: ~108 MB for one sheet.

  50k is not a byte figure - a cell ranges from ~44 bytes in a csv to ~226 in
  a styled ods - but it is where the two cases we have both land well. An
  ordinary 40k-cell xlsx stays uncut and opens in under a second, and the
  worst sheet in the test corpus (66523x21, the business register) comes out
  at 10.8 MB and ~14s in a browser instead of 108 MB and probably never.
  Lowering it to 20k would halve that wait and start cutting the ordinary
  xlsx, which is the wrong trade for a demo. `sheetCut` is what tells the
  visitor the rest of the sheet is still there.
*/
const SHEET_CELL_BUDGET = 50000;

/** Why a document did not open, in words for the user. */
export class OpenFailure extends Error {
  constructor(
    message: string,
    readonly detail = '',
  ) {
    super(message);
  }
}

/** The same for whatever was thrown while `name` was opened. */
export function explain(e: any, name: string): OpenFailure {
  if (e instanceof OpenFailure) return e;
  switch (e?.name) {
    case 'UnsupportedFileType':
    case 'UnknownFileType':
      return new OpenFailure(t('viewer.notAFormat', { name }), t('viewer.tryFormats'));
    case 'FileEncrypted':
      return new OpenFailure(t('viewer.isEncrypted', { name }), t('viewer.openAgainWithPassword'));
    case 'FileNotFound':
    case 'NoDocumentFile':
      return new OpenFailure(t('viewer.couldNotRead', { name }), t('viewer.emptyOrTruncated'));
    default:
      return new OpenFailure(t('viewer.couldNotOpen', { name }), e?.message ? String(e.message) : t('viewer.unknownError'));
  }
}

export interface OpenTask {
  odr: Odr;
  /** Null makes a blank document of the type that `name` says. */
  bytes: Uint8Array | null;
  name: string;
  /** The mime type a checkpoint was made of. */
  keptKind?: string;
  /** Null gives up. `wrong` after one that did not decrypt. */
  askPassword(wrong: boolean): Promise<string | null>;
  /** Says what goes on, and answers once that shows. */
  progress(message: string): Promise<void>;
  /** False once another document took the place of this one. */
  isWanted(): boolean;
}

export interface OpenResult {
  opened: OpenedDocument;
  kind: Kind;
  can: Abilities;
  paged: boolean;
}

/** Null where the user gave up, or opened something else meanwhile. */
export async function openDocument(task: OpenTask): Promise<OpenResult | null> {
  const { odr, bytes, name } = task;
  await task.progress(t('viewer.opening', { name }));
  if (!task.isWanted()) return null;

  let info = bytes ? detectedType(odr, bytes, name) : blankType(odr, name);
  if (!bytes && !info) throw new OpenFailure(t('viewer.couldNotOpen', { name }), t('viewer.cannotCreate'));
  // An encrypted Office file does not say what is inside, so its name does
  // until the password opens it.
  if (info?.capabilities.decrypt && !info.capabilities.translateHtml) info = typeNamed(odr, name) ?? info;

  const start = () => {
    const layout = layoutOf(odr, info, bytes ? name : undefined);
    const options = layout.paged ? { ...layout.options, ...pagedLayout(odr) } : layout.options;
    return { layout, engine: bytes ? odr.open(bytes, options) : odr.create(info!.fileType, options) };
  };
  let { layout, engine } = start();
  try {
    let password: string | null = null;
    if (engine.isPasswordEncrypted()) {
      password = await decrypt(engine, task);
      if (password === null) {
        engine.close();
        return null;
      }
      // The name said something else than what is inside, so the file opens
      // again with the options for that.
      if (engine.fileType !== info?.fileType) {
        info = typeInfo(odr, engine.fileType);
        engine.close();
        ({ layout, engine } = start());
        engine.decrypt(password);
      }
    }
    if (!sameKind(odr, task.keptKind, info)) throw new OpenFailure(t('viewer.changesNotRestored'));
    return {
      opened: {
        engine,
        base: bytes,
        latest: bytes,
        blank: bytes ? undefined : info?.fileType,
        options: layout.options,
        mime: info?.mimeTypes[0] ?? 'application/octet-stream',
        password,
      },
      kind: layout.kind,
      can: abilitiesOf(odr, engine, info, password !== null),
      paged: layout.paged,
    };
  } catch (e) {
    engine.close();
    throw e;
  }
}

/*
  Core decrypts ODF, Office (agile and standard encryption), the old binary
  Office formats and iWork. A wrong password throws `WrongPassword`, and the
  same document takes the next attempt.
*/
async function decrypt(engine: Document, task: OpenTask): Promise<string | null> {
  for (let wrong = false; ; wrong = true) {
    const password = await task.askPassword(wrong);
    if (password === null || !task.isWanted()) return null;
    await task.progress(t('viewer.decrypting', { name: task.name }));
    if (!task.isWanted()) return null;
    try {
      engine.decrypt(password);
      return password;
    } catch (e: any) {
      if (e?.name !== 'WrongPassword') throw e;
    }
  }
}

/*
  How a file of this type is rendered.

  No width: the renderer's viewport script measures the frame it lands in and
  refits on a resize, which a width guessed here could not follow.

  `editable`: that output carries an address on every run and the editor's
  script, which is markup nobody can use where the format cannot be written
  back out. The mode still starts off: the pen is what turns it on, and only in
  the frame, so a phone does not raise its keyboard over a document being read.

  `pdfAnnotationMarkOnSelection`: an armed tool marks each selection as it is
  made, which is what a touch screen needs, because there is no button to press
  while a selection stands. `pdfEnforcePermissions`: a pdf that refuses a copy
  refuses it here too.

  `textDocumentPagination`: the page breaks a text document into pages as a
  word processor does, near the viewport as the reader scrolls, and keeps them
  while they edit. `textDocumentMargin` is what shows while pagination steps
  aside, for a search or a print: pages too.

  `lazyLayout`: the browser lays out only the lines, rows, pages and slides
  near the viewport, so a long document shows its first frame early. It is the
  default, but it is stated here because the search strip exists for it: the
  find of the browser misses the rest.
*/
function layoutOf(odr: Odr, info: FileTypeInfo | undefined, name: string | undefined) {
  const { DocumentType, FileCategory, HtmlPageLayout } = odr.enums;
  const isSheet = info?.documentType === DocumentType.spreadsheet;
  const isSlides = info?.documentType === DocumentType.presentation;
  // A text document opens at the size the reader picked last, so it is laid out
  // once. Other formats have no text size and ignore it.
  const textScale = keptScale();
  const options: OpenOptions = {
    lazyLayout: true,
    editable: Boolean(info?.capabilities.edit && info.capabilities.save),
    spreadsheetCellLimit: SHEET_CELL_BUDGET,
    textDocumentMargin: true,
    textDocumentPagination: true,
    hostOrigin: location.origin,
    pdfAnnotationMarkOnSelection: true,
    pdfEnforcePermissions: true,
    ...(textScale !== 1 && { textScale }),
    ...(name !== undefined && { name }),
    // A workbook shows one sheet at a time, under the tabs, as a spreadsheet
    // app does, rather than every sheet one below the other.
    ...(isSheet && { pageLayout: HtmlPageLayout.single }),
  };
  const kind: Kind = {
    part: info?.capabilities.annotate ? 'page' : isSlides ? 'slide' : isSheet ? 'sheet' : null,
    paged: info ? pagedKindOf(odr, info) : null,
    archive: info?.category === FileCategory.archive,
    drawing: info?.documentType === DocumentType.drawing,
  };
  return { options, kind, paged: kind.paged !== null && keptPaged(kind.paged) };
}

/*
  The type answers for the format, the document for itself: a pdf whose
  cross-reference table had to be rebuilt takes no marks, and neither does a
  pdf whose permissions refuse a change to its annotations.
*/
function abilitiesOf(odr: Odr, engine: Document, info: FileTypeInfo | undefined, encrypted: boolean): Abilities {
  const { edit, save, annotate } = info?.capabilities ?? {};
  const allowed = annotate ? answerOf(() => engine.permissions()) : null;
  const mark = Boolean(annotate && answerOf(() => engine.isAnnotatable()) && allowed?.modifyAnnotations !== false);
  return {
    // `isSavable(true)` asks for a save with the password. A format that has
    // none stays read only, so no save writes the document in the clear.
    edit: Boolean(edit && save && answerOf(() => engine.isEditable() && engine.isSavable(encrypted))),
    mark,
    // Either permission lets a reader rearrange the pages.
    arrange: mark && (!allowed || allowed.assemble || allowed.modifyContents),
    present: info?.documentType === odr.enums.DocumentType.presentation,
    print: !allowed || allowed.print || allowed.printHighQuality,
  };
}

/* Asking in a net turns a question that throws into the same honest thing as
   a no: no pen. */
function answerOf<T>(question: () => T): T | null {
  try {
    return question();
  } catch {
    return null;
  }
}
