import type { GameDate, GameState } from "../core/types";
import type { ProspectBackingCase } from "../core/types/prospectBacking";
import { gameDateOrdinal } from "../core/gameDate";
import { getFixtureSeason } from "../world/fixtures";

const stamp = (season: number, week: number): GameDate => ({ season, week });
const count = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

/** Facts available to the scout. Match sheets and case-specific agency payments have independent provenance. */
export function prospectBackingSummary(state: GameState, item: ProspectBackingCase) {
  const today = gameDateOrdinal(stamp(state.currentSeason, state.currentWeek));
  const opened = gameDateOrdinal(item.opened);
  let minutes = 0, appearances = 0;
  let lastAppearance: { season: number; week: number; club: string; minutes: number } | undefined;
  for (const [fixtureId, ratings] of Object.entries(state.matchRatings ?? {})) {
    const rating = ratings[item.playerId];
    if (!rating || rating.playerId !== item.playerId || rating.fixtureId !== fixtureId || !count(rating.minutesPlayed)
      || rating.minutesPlayed === 0 || rating.minutesPlayed > 120 || !["home","away"].includes(rating.fixtureSide ?? "")) continue;
    const fixture = state.fixtures?.[fixtureId];
    const season = fixture && getFixtureSeason(fixture);
    if (!season || !fixture.played || fixture.id !== fixtureId) continue;
    const date = stamp(season,fixture.week), at = gameDateOrdinal(date);
    // Historic same-week fixtures cannot establish whether the match followed the club's decision.
    if (at <= opened || at > today) continue;
    const clubId = rating.fixtureSide === "home" ? fixture.homeClubId : fixture.awayClubId;
    appearances++;
    minutes += rating.minutesPlayed;
    if (!lastAppearance || gameDateOrdinal(lastAppearance) < at) {
      lastAppearance = { ...date, minutes: rating.minutesPlayed, club: state.clubs[clubId]?.name ?? "Unidentified club" };
    }
  }
  const arch = state.worldHistory?.seasons ?? [];
  const archived = arch.filter(year => year.season > item.opened.season && year.season < state.currentSeason)
    .map(year => ({ season: year.season, stats: year.players?.find(p => p.playerId === item.playerId)?.performance }))
    .filter(year => count(year.stats?.minutesPlayed)).sort((a,b) => b.season - a.season)[0];
  const agreement = item.referralId && item.movementId ? state.finances?.agencyPlacementAgreements?.find(a =>
    a.sourceId === item.referralId && a.movementId === item.movementId && a.playerId === item.playerId
    && a.clubId === item.destination?.clubId && gameDateOrdinal(a.signed) >= opened && gameDateOrdinal(a.signed) <= today) : undefined;
  // The dated payment history survives bank-ledger compaction. A retained bank entry must agree.
  const ledger = new Map((state.finances?.transactions ?? []).map(tx => [tx.referenceId,tx]));
  const receipts = new Map<string,{ referenceId: string; date: GameDate; amount: number }>();
  for (const clause of agreement?.clauses ?? []) {
    const prefix = `agency-payment:${agreement!.movementId}:${clause.id}:`;
    for (const p of clause.payments ?? []) {
      const bank = ledger.get(p.referenceId);
      if (!p.referenceId?.startsWith(prefix) || !/^[1-9]\d*$/.test(p.referenceId.slice(prefix.length)) || !count(p.amount) || !p.amount
        || gameDateOrdinal(p.date) < gameDateOrdinal(agreement!.signed) || gameDateOrdinal(p.date) > today
        || bank && (bank.amount !== p.amount || bank.counterpartyId !== agreement!.clubId || bank.category !== "placement"
          || gameDateOrdinal(bank) !== gameDateOrdinal(p.date))) continue;
      receipts.set(p.referenceId,p);
    }
  }
  const payments = [...receipts.values()].sort((a,b) => gameDateOrdinal(b.date) - gameDateOrdinal(a.date));
  const totalPaid = payments.reduce((sum,p) => sum+p.amount,0);
  const payment = payments[0];
  const source = state.placementFollowThrough?.recommendations?.[item.id];
  const memo = source?.playerId === item.playerId && source.clubId === item.clubId ? source : undefined;
  const report = state.reports?.[item.reportId];
  const original = report?.id === item.reportId && report.playerId === item.playerId && report.scoutId === state.scout.id
    && gameDateOrdinal(stamp(report.submittedSeason,report.submittedWeek)) <= opened ? report : undefined;
  const judgment = memo?.judgment ?? (original?.summary ? { date: stamp(original.submittedSeason,original.submittedWeek), reason: original.summary } : undefined);
  return { minutes, appearances, lastAppearance, archived, totalPaid, payment, witness: memo?.witness, judgment, report: original };
}
