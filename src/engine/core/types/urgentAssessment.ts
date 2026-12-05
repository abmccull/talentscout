export interface CareerUrgentAssessment {
  id: string;
  ownerId: string;
  clubId: string;
  playerId: string;
  season: number;
  week: number;
  dueWeek: number;
  status: "open" | "delivered" | "expired";
  reportId?: string;
}

export function validUrgentAssessment(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const r = value as Partial<CareerUrgentAssessment>;
  return [r.id, r.ownerId, r.clubId, r.playerId].every(x => typeof x === "string" && x.length > 0)
    && [r.season,r.week,r.dueWeek].every(x => Number.isSafeInteger(x) && Number(x) >= 1)
    && Number(r.dueWeek) >= Number(r.week) && Number(r.dueWeek) <= Number(r.week) + 1
    && (r.status === "delivered" ? typeof r.reportId === "string" && r.reportId.length > 0
      : (r.status === "open" || r.status === "expired") && r.reportId === undefined);
}
