import { isTrialReturnReceipt } from "./trialReturnReceiptTypes";

type Row = Record<string, unknown>;
const record = (v: unknown): v is Row => typeof v === "object" && v !== null && !Array.isArray(v);
const string = (v: unknown) => typeof v === "string" && v.length > 0;
const integer = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const dated = (v: unknown) => record(v) && integer(v.week) && integer(v.season);
const minutes = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 120;
function entries(v: unknown, check: (item: Row, key: string) => boolean) {
  return v === undefined || (record(v) && Object.entries(v).every(([key,item]) => record(item) && check(item,key)));
}
export function isPlacementFollowThroughBook(v: unknown): boolean {
  if (!record(v)) return false;
  return entries(v.recommendations, (row,key) => row.id === key && string(row.playerId) && string(row.clubId) && dated(row.sent)
    && (row.lastTrialWeek === undefined || integer(row.lastTrialWeek)) && (row.reportId === undefined || string(row.reportId))
    && (row.returnEvidence === undefined || isTrialReturnReceipt(row.returnEvidence, row.playerId))
    && (row.judgment === undefined || (record(row.judgment) && dated(row.judgment.date) && string(row.judgment.reason)
      && (row.judgment.fromComparison === undefined || typeof row.judgment.fromComparison === "boolean")))
    && (row.witness === undefined || (record(row.witness) && dated(row.witness.date) && string(row.witness.name)
      && string(row.witness.sourceId) && (row.witness.detail === undefined || typeof row.witness.detail === "string"))))
    && entries(v.firstAppearances, row => string(row.fixtureId) && dated(row.date) && string(row.opponent) && minutes(row.minutes) && row.minutes !== 0)
    && entries(v.loans, (row,key) => row.loanDealId === key && string(row.recommendationId) && string(row.playerId) && string(row.clubId)
      && string(row.parentClubId) && row.parentClubId !== row.clubId && string(row.reportId) && string(row.movementId) && dated(row.signed)
      && dated(row.plannedReturn) && (row.clubLoanFee === undefined || typeof row.clubLoanFee === "number" && Number.isFinite(row.clubLoanFee) && row.clubLoanFee >= 0)
      && (row.role === undefined || ["key","regular","rotation","prospect"].includes(String(row.role))))
    && entries(v.minutesCalls, (row,key) => string(row.playerId) && string(row.clubId) && key === JSON.stringify([row.playerId,row.clubId])
      && dated(row.date) && string(row.speaker) && string(row.detail) && Array.isArray(row.fixtures)
      && (row.knownThisWeek === undefined || (Array.isArray(row.knownThisWeek) && row.knownThisWeek.every(string)))
      && row.fixtures.length > 0 && row.fixtures.length <= 3 && row.fixtures.every(f => record(f) && dated(f)
        && string(f.id) && minutes(f.minutes) && string(f.opponent))
      && (row.update === undefined || (record(row.update) && dated(row.update.date) && string(row.update.sourceId) && string(row.update.detail))));
}
