/* The rows and columns: those of a sheet at the selected cells, and those of
   the table of a text that the caret is in. */
import type { InsertTableLinesRequest } from '@opendocument/odr-core/page';
import { keepFocus } from './controls';
import type { Session } from './session';
import type { ViewContext } from './view-context';

export function createTableTools({ controls: { need, all }, frame, session }: ViewContext) {
  const group = need('structure');
  const buttons = all<HTMLButtonElement>('structure-call');

  const inSheet: Record<string, (where?: string) => void> = {
    insertRows: (where) => frame.call('editing.insertRows', where as 'above' | 'below'),
    deleteRows: () => frame.call('editing.deleteRows'),
    insertColumns: (where) => frame.call('editing.insertColumns', where as 'left' | 'right'),
    deleteColumns: () => frame.call('editing.deleteColumns'),
  };
  const inText: Record<string, (request: InsertTableLinesRequest) => void> = {
    insertRows: (request) => frame.call('editing.insertTableRow', request),
    deleteRows: () => frame.call('editing.removeTableRow'),
    insertColumns: (request) => frame.call('editing.insertTableColumn', request),
    deleteColumns: () => frame.call('editing.removeTableColumn'),
    removeTable: () => frame.call('editing.removeTable'),
  };

  keepFocus(...buttons);
  for (const b of buttons) {
    b.addEventListener('click', () => {
      const { viewerStructureCall: edit = '', viewerStructureWhere: where } = b.dataset;
      if (session().page.sheet) inSheet[edit](where);
      else inText[edit]({ after: where === 'below' || where === 'right' });
    });
  }

  return {
    paint({ can, page: { sheet, gestures, inTable } }: Session) {
      group.hidden = !(can.edit && (sheet ? gestures.includes('insertRows') : inTable));
      for (const b of buttons) if (b.dataset.viewerStructureCall === 'removeTable') b.hidden = sheet;
    },
  };
}
