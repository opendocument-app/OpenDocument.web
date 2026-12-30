/* The two lines about a sheet: that it is cut short, and that some of its
   formulas have an old result. */
import type { Recalculation, SheetCut } from '@opendocument/odr-core';
import { num, t } from '../strings';
import type { Controls } from './controls';

/*
  A sheet bigger than the budget is written short, and `sheetCut` is the only
  thing that says so - the `<table>` just ends. Saying which way it was cut
  beats a vague "some rows are missing", and the apps have no such budget, so
  the honest sentence is also the one that sells them.
*/
function cutText(cut: SheetCut) {
  const rows = cut.renderedRows < cut.contentRows;
  const columns = cut.renderedColumns < cut.contentColumns;
  if (rows && columns) {
    return t('viewer.cutBoth', {
      rowsShown: num(cut.renderedRows),
      rowsTotal: num(cut.contentRows),
      columnsShown: num(cut.renderedColumns),
      columnsTotal: num(cut.contentColumns),
    });
  }
  if (rows) return t('viewer.cutRows', { shown: num(cut.renderedRows), total: num(cut.contentRows) });
  if (columns) return t('viewer.cutColumns', { shown: num(cut.renderedColumns), total: num(cut.contentColumns) });
  return null;
}

export function createSheetNotes({ need }: Controls) {
  const cutNote = need('cut');
  const staleNote = need('stale');
  const say = (note: HTMLElement, text: string | null) => {
    note.hidden = !text;
    note.textContent = text ?? '';
  };

  return {
    showCut: (cut?: SheetCut) => say(cutNote, cut ? cutText(cut) : null),
    /*
      The page computes the formula cells of a sheet as the visitor edits. It
      marks a formula cell as stale only if the evaluator has no answer for
      it. The engine tries again: a save calls `recalculate()`, and the sheet
      is rendered again with the new results.
    */
    showStale: (count: number) =>
      say(staleNote, count ? t('viewer.staleAfterEdit', { count: num(count) }) : null),
    /** What `recalculate()` could not do: a formula with a function that the
        evaluator does not know, or a cycle in a document that does not
        iterate. */
    showUncomputed({ unevaluated, circular }: Recalculation) {
      const count = unevaluated.length + circular.length;
      if (count) say(staleNote, t('viewer.staleOnOpen', { count: num(count) }));
    },
    clear() {
      say(cutNote, null);
      say(staleNote, null);
    },
  };
}
