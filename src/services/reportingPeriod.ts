// The workbook is the actuals ledger up to the September workflow cutover.
export const UPLOAD_WORKFLOW_START = '2026-09-01';
export const WORKBOOK_ACTUALS_END = '2026-08-31';
export function reportingPeriod(startDate: string, endDate: string) {
  const valid = !startDate || !endDate || startDate <= endDate;
  return {
    history: valid && (!startDate || startDate <= WORKBOOK_ACTUALS_END),
    uploads: valid && (!endDate || endDate >= UPLOAD_WORKFLOW_START),
    historyEnd: endDate && endDate < WORKBOOK_ACTUALS_END ? endDate : WORKBOOK_ACTUALS_END,
    uploadsStart: startDate && startDate > UPLOAD_WORKFLOW_START ? startDate : UPLOAD_WORKFLOW_START,
  };
}
