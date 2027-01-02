/* The rows and columns: those of a sheet at the selected cells, and those of
   the table of a text that the caret is in. */
import { keepFocus } from '../common/controls';
import type { Shown } from './shown';
import type { ViewContext } from './view-context';

export function createTableTools({ controls: { need, all }, frame }: ViewContext) {
  const group = need('structure');
  const buttons = all<HTMLButtonElement>('structure-call');

  const calls: Record<string, (where?: string) => void> = {
    insertRows: (where) => frame.call('editing.insertRows', where as 'above' | 'below'),
    deleteRows: () => frame.call('editing.deleteRows'),
    insertColumns: (where) => frame.call('editing.insertColumns', where as 'left' | 'right'),
    deleteColumns: () => frame.call('editing.deleteColumns'),
    removeTable: () => frame.call('editing.removeTable'),
  };

  keepFocus(...buttons);
  for (const b of buttons) {
    b.addEventListener('click', () => {
      calls[b.dataset.viewerStructureCall!](b.dataset.viewerStructureWhere);
    });
  }

  return {
    paint({ can, page: { sheet, gestures, inTable } }: Shown) {
      group.hidden = !(can.edit && (sheet ? gestures.includes('insertRows') : inTable));
      for (const b of buttons) if (b.dataset.viewerStructureCall === 'removeTable') b.hidden = sheet;
    },
  };
}
