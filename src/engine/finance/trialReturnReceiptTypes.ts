import type { GameDate } from "../core/types/player";

interface TrialCandidateName {
  id: string;
  name: string;
}

/** What the file showed at disclosure, independent of the scout's stated reason. */
export interface TrialReturnReceipt {
  nominee: TrialCandidateName;
  compared?: TrialCandidateName[];
  before?: TrialCandidateName;
  after?: TrialCandidateName;
  evidence: Array<GameDate & {
    playerId: string;
    playerName: string;
    sourceId: string;
    observer: string;
    detail: string;
  }>;
}

export function isTrialReturnReceipt(value: unknown, playerId: unknown): value is TrialReturnReceipt {
  const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  const text = (v: unknown) => typeof v === "string" && v.trim().length > 0;
  const named = (v: unknown): v is TrialCandidateName => object(v) && text(v.id) && text(v.name);
  if (!object(value) || !named(value.nominee) || value.nominee.id !== playerId) return false;
  if (value.before !== undefined && !named(value.before) || value.after !== undefined && !named(value.after)) return false;
  const leads = [value.nominee, value.before, value.after].filter(named);
  if (value.compared !== undefined && (!Array.isArray(value.compared) || !value.compared.length
    || value.compared.length > 3 || !value.compared.every(named))) return false;
  const compared = (value.compared ?? leads) as TrialCandidateName[];
  const names = new Map(compared.map(person => [person.id, person.name]));
  if (value.compared && names.size !== compared.length || leads.some(person => names.get(person.id) !== person.name)) return false;
  return Array.isArray(value.evidence) && value.evidence.length > 0 && value.evidence.every(r => object(r)
      && Number.isSafeInteger(r.season) && Number(r.season) > 0 && Number.isSafeInteger(r.week) && Number(r.week) > 0
      && typeof r.playerId === "string" && text(r.playerName) && names.get(r.playerId) === r.playerName && text(r.sourceId) && text(r.observer) && text(r.detail));
}
