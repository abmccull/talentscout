export type TrialEnquiryTopic = "director" | "availability" | "representative";

export interface TrialEnquiryReceipt {
  id: string;
  vacancyId: string;
  clubId: string;
  playerId: string;
  topic: TrialEnquiryTopic;
  source: string;
  season: number;
  week: number;
  detail: string;
  signal: "concern" | "encouraging" | "unconfirmed";
  reason: "budget" | "seller" | "role" | "clearance" | "family" | "availability" | "unknown";
  cost: number;
  loanInterest?: "competeToStart";
  loanOwnerClubId?: string;
}

export type TrialEnquiryBook = Record<string, TrialEnquiryReceipt>;

export function validTrialEnquiries(value: unknown): value is TrialEnquiryBook {
  const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  const text = (v: unknown): v is string => typeof v === "string" && !!v.trim();
  const dates = new Set<string>();
  if (!object(value)) return false;
  for (const [id, row] of Object.entries(value)) {
    if (!object(row) || row.id !== id || !text(id) || !text(row.vacancyId) || !text(row.clubId) || !text(row.playerId)
      || !text(row.source) || !text(row.detail) || !Number.isSafeInteger(row.week) || Number(row.week) < 1
      || !Number.isSafeInteger(row.season) || Number(row.season) < 1 || !Number.isSafeInteger(row.cost) || Number(row.cost) < 0
      || !["director","availability","representative"].includes(String(row.topic))
      || !["concern","encouraging","unconfirmed"].includes(String(row.signal))
      || !["budget","seller","role","clearance","family","availability","unknown"].includes(String(row.reason))) return false;
    if (row.loanInterest !== undefined && (row.loanInterest !== "competeToStart" || row.topic !== "representative"
      || row.reason !== "role" || row.signal === "unconfirmed" || !text(row.loanOwnerClubId))) return false;
    if (row.loanOwnerClubId !== undefined && row.loanInterest === undefined) return false;
    const date = row.season + "/" + row.week;
    if (dates.has(date)) return false;
    dates.add(date);
  }
  return true;
}
