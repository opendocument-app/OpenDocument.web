/*
  What a refused edit says here. The page reports a reason and an English
  message meant for a console; the wording a visitor sees is the host's, and
  this is the host.
*/
import type { EditRefusedReason } from '@opendocument/odr-core/page';
import { t } from '../common/strings';

const REFUSALS: Partial<Record<EditRefusedReason, string>> = {
  formula: 'viewer.refusedFormula',
  formulaInput: 'viewer.refusedFormulaInput',
  formulaInvalid: 'viewer.refusedFormulaInvalid',
  array: 'viewer.refusedArray',
  rich: 'viewer.refusedRich',
  readOnly: 'viewer.refusedReadOnly',
  unsupportedEdit: 'viewer.refusedUnsupported',
  range: 'viewer.refusedRange',
  outOfScope: 'viewer.refusedOutOfScope',
  sheetCut: 'viewer.refusedSheetCut',
  lastPage: 'viewer.refusedLastSlide',
};

export const refusalOf = (reason: EditRefusedReason, message: string) => {
  const key = REFUSALS[reason];
  return key ? t(key) : message || t('viewer.refused');
};
