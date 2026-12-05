import type { GameState } from "../core/types";
import type { SeniorIntroduction } from "../core/types/seniorIntroduction";
import type { CommercialBlock, ProspectBackingBook, ProspectBackingCase } from "../core/types/prospectBacking";
import { addGameWeeks, gameDateOrdinal } from "../core/gameDate";
import { ALL_POSITIONS } from "../core/types/player";
import { FOLLOW_UP_QUESTIONS } from "../observation/watchQuestionDefinitions";

const budgetRefusals = {
  fee: "The transfer fee and signing payment exceed the club’s cash budget.",
  reserve: "The club can pay the upfront terms but cannot reserve enough cash for the add-ons.",
  wage: "The proposed weekly wage exceeds the club’s remaining payroll budget.",
  feeAndWage: "The upfront transfer package exceeds the cash budget and the weekly wage exceeds the payroll budget.",
  reserveAndWage: "The club can pay the upfront terms, but the add-on reserve and weekly wage exceed its budgets.",
};
export function trialBudgetReason(result: { remainingBudget: number; remainingBudgetAfterReserve: number; remainingWeeklyHeadroom: number }) {
  const wages = result.remainingWeeklyHeadroom < 0;
  if (result.remainingBudget < 0) return wages ? budgetRefusals.feeAndWage : budgetRefusals.fee;
  if (result.remainingBudgetAfterReserve < 0) return wages ? budgetRefusals.reserveAndWage : budgetRefusals.reserve;
  return budgetRefusals.wage;
}
const commercialReasons: Record<string, CommercialBlock> = {
  ...Object.fromEntries(Object.values(budgetRefusals).map(text => [text, "budget" as const])),
  "The coaches backed the trial. The director could not fit the proposed fee and wages into the club's recruitment budget.":
    "budget",
  "The coaches backed the trial. The player declined the proposed role and terms.": "role",
  "The coaches backed the trial. The club could not secure registration clearance for this move.": "registration",
  "The coaches backed the trial. The player's club declined talks because it needs to keep enough players in that position.":
    "ownerDepth",
  "The club decided against offering terms after the session.": "freeTerms",
};
export const commercialBlockForReason = (reason: string) =>
  Object.hasOwn(commercialReasons, reason) ? commercialReasons[reason] : undefined;

export function originalBackingCase(state: GameState, intro: SeniorIntroduction): ProspectBackingCase | undefined {
  const { vacancyTrial: trial, resolved, source } = intro;
  if (
    intro.backingCaseId ||
    !trial?.reason ||
    trial.status !== "passed" ||
    intro.status !== "declined" ||
    !resolved ||
    source.kind !== "report" ||
    intro.scoutId !== state.scout.id ||
    gameDateOrdinal(resolved) < gameDateOrdinal(trial.date) ||
    gameDateOrdinal(resolved) > gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek })
  )
    return;
  const historicalReason = trial.footballDetail && trial.reason.startsWith(trial.footballDetail + " ")
    ? trial.reason.slice(trial.footballDetail.length + 1) : trial.reason;
  const historicalBlock = commercialBlockForReason(historicalReason);
  const blocker = trial.commercialBlock ?? historicalBlock;
  const delivery = state.reportDeliveries?.[intro.id],
    player = state.players[intro.playerId];
  const report = state.reports?.[source.id];
  if (
    !blocker ||
    (historicalBlock && historicalBlock !== blocker) ||
    !player ||
    (report && (report.scoutId !== intro.scoutId || report.playerId !== player.id)) ||
    delivery?.channel !== "seniorIntroduction" ||
    delivery.id !== intro.id ||
    delivery.reportId !== source.id ||
    delivery.clubId !== intro.clubId ||
    delivery.deliveredWeek !== intro.sent.week ||
    delivery.deliveredSeason !== intro.sent.season
  )
    return;
  return {
    id: intro.id,
    playerId: intro.playerId,
    playerName: player.firstName + " " + player.lastName,
    clubId: intro.clubId,
    clubName: state.clubs[intro.clubId]?.name ?? "Original club",
    ownerClubId: intro.ownerClubId,
    reportId: source.id,
    position: trial.position,
    opened: resolved,
    expires: addGameWeeks(state.fixtures ?? {}, resolved, 12),
    blocker,
    originalReason: trial.reason,
    status: "open",
    history: [],
  };
}

export function currentBackingCase(state: GameState, id: string): ProspectBackingCase | undefined {
  const saved = state.prospectBacking?.[id];
  if (saved) return saved;
  const intro = state.seniorIntroductions?.[id];
  return intro && originalBackingCase(state, intro);
}

export function prospectBackingCases(state: GameState, playerId?: string): ProspectBackingCase[] {
  if (state.scout.careerPath !== "independent" || state.scout.currentClubId)
    return Object.values(state.prospectBacking ?? {}).filter((c) => !playerId || c.playerId === playerId);
  const rows = { ...state.prospectBacking };
  const today = gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek });
  for (const intro of Object.values(state.seniorIntroductions ?? {})) {
    if (rows[intro.id] || (playerId && intro.playerId !== playerId)) continue;
    const row = originalBackingCase(state, intro);
    if (row && today <= gameDateOrdinal(row.expires)) rows[row.id] = row;
  }
  return Object.values(rows)
    .filter((c) => !playerId || c.playerId === playerId)
    .sort((a, b) => gameDateOrdinal(b.opened) - gameDateOrdinal(a.opened) || a.id.localeCompare(b.id));
}

export function validProspectBacking(value: unknown): value is ProspectBackingBook {
  const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  const str = (v: unknown) => typeof v === "string" && !!v.trim();
  const opt = (v: unknown) => v === undefined || str(v);
  const date = (v: unknown): v is { week: number; season: number } =>
    record(v) &&
    Number.isSafeInteger(v.season) &&
    Number(v.season) > 0 &&
    Number.isSafeInteger(v.week) &&
    Number(v.week) > 0 &&
    Number(v.week) < 1000;
  const pos = (v: unknown) => ALL_POSITIONS.some((p) => p === v);
  const textFields = (v: Record<string, unknown>, names: string[]) => names.every((k) => str(v[k]));
  if (!record(value)) return false;
  return Object.entries(value).every(([id, c]) => {
    if (
      !record(c) ||
      !str(id) ||
      id !== c.id ||
      !textFields(c, ["playerId", "playerName", "clubId", "clubName", "reportId", "originalReason"]) ||
      !pos(c.position) ||
      !opt(c.referralId) ||
      !opt(c.movementId) ||
      !opt(c.ownerClubId) ||
      !Object.values(commercialReasons).includes(c.blocker as CommercialBlock) ||
      !date(c.opened) ||
      !date(c.expires) ||
      gameDateOrdinal(c.expires) < gameDateOrdinal(c.opened) ||
      !Array.isArray(c.history) ||
      !["open", "revisit", "investigating", "referred", "closed", "expired", "registered"].includes(String(c.status))
    )
      return false;
    const dest = c.destination,
      opened = c.opened,
      from = gameDateOrdinal(opened);
    if (
      dest !== undefined &&
      (!record(dest) ||
        !textFields(dest, ["clubId", "clubName", "contact", "need", "question", "context", "label"]) ||
        dest.clubId === c.clubId ||
        dest.clubId === c.ownerClubId ||
        !pos(dest.position) ||
        !Object.hasOwn(FOLLOW_UP_QUESTIONS, String(dest.question)) ||
        !Number.isSafeInteger(dest.fee) ||
        Number(dest.fee) < 0)
    )
      return false;
    if (
      (c.status === "revisit") !== (c.due !== undefined) ||
      (c.due !== undefined &&
        (!date(c.due) || gameDateOrdinal(c.due) < from || gameDateOrdinal(c.due) > gameDateOrdinal(c.expires))) ||
      (["investigating", "referred", "registered"].includes(String(c.status)) && !dest) ||
      (dest && !c.history.some((h) => record(h) && h.kind === "approach" && h.clubId === dest.clubId)) ||
      (c.referralId &&
        (!dest ||
          !c.history.some(
            (h) => record(h) && h.kind === "refer" && h.clubId === dest.clubId && h.sourceId === c.referralId,
          ))) ||
      (["referred", "registered"].includes(String(c.status)) && !c.referralId) ||
      (c.status === "registered" && !c.movementId)
    )
      return false;
    let last = from;
    const reserve = c.reserve;
    if (reserve !== undefined) {
      if (!record(reserve) || c.status !== "investigating" || !record(dest) || reserve.clubId !== dest.clubId ||
        !textFields(reserve, ["primaryReferralId", "primaryClubId", "primaryClubName", "clubId", "reportId", "quoteId"]) ||
        reserve.primaryReferralId === c.id || reserve.primaryClubId === reserve.clubId ||
        !["guaranteed", "upside"].includes(String(reserve.choice)) ||
        (reserve.acceptUncertainty !== undefined && reserve.acceptUncertainty !== true) || !date(reserve.held) ||
        gameDateOrdinal(reserve.held) < from || gameDateOrdinal(reserve.held) > gameDateOrdinal(c.expires) ||
        (reserve.ready !== undefined && (!date(reserve.ready) || gameDateOrdinal(reserve.ready) < gameDateOrdinal(reserve.held) ||
          gameDateOrdinal(reserve.ready) > gameDateOrdinal(c.expires))) ||
        !c.history.some(h => record(h) && h.kind === "reserve" && h.clubId === reserve.clubId && h.sourceId === reserve.primaryReferralId)) return false;
    }
    if (c.archivedPlayingTime !== undefined) {
      const seasons = new Set<number>();
      if (
        !Array.isArray(c.archivedPlayingTime) ||
        !c.archivedPlayingTime.every((row) => {
          if (
            !record(row) ||
            !date({ season: row.season, week: 1 }) ||
            Number(row.season) < opened.season ||
            seasons.has(Number(row.season)) ||
            !Number.isSafeInteger(row.appearances) ||
            Number(row.appearances) < 1 ||
            !Number.isSafeInteger(row.minutes) ||
            Number(row.minutes) > Number(row.appearances) * 120 ||
            !record(row.last)
          )
            return false;
          const sheet = row.last;
          if (
            !date({ season: row.season, week: sheet.week }) ||
            !textFields(sheet, ["clubId", "clubName"]) ||
            !opt(sheet.fixtureId) ||
            !Number.isSafeInteger(sheet.minutes) ||
            Number(sheet.minutes) < 0 ||
            Number(sheet.minutes) > 120 ||
            Number(row.minutes) < Number(sheet.minutes)
          )
            return false;
          seasons.add(Number(row.season));
          return true;
        })
      )
        return false;
    }
    return c.history.every((h) => {
      if (
        !record(h) ||
        !date(h.date) ||
        gameDateOrdinal(h.date) < last ||
        !str(h.text) ||
        !opt(h.sourceId) ||
        !opt(h.clubId) ||
        (h.kind !== undefined && !["approach", "watch", "refer", "reserve", "review", "outcome", "closedByOwner"].includes(String(h.kind))) ||
        (h.cost !== undefined && (!Number.isSafeInteger(h.cost) || Number(h.cost) < 0)) ||
        (h.kind === "approach" && (!h.clubId || h.cost === undefined || (Number(h.cost) > 0 && !h.sourceId))) ||
        (h.kind === "reserve" && (!h.clubId || !h.sourceId)) ||
        (h.reply !== undefined && (h.kind !== "approach" || !record(h.reply) || !["invite","decline"].includes(String(h.reply.status)) || !str(h.reply.detail)))
      )
        return false;
      last = gameDateOrdinal(h.date);
      return true;
    });
  });
}
