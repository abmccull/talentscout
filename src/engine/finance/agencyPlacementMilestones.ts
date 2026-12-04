import type { ClubFinancialObligation, Fixture, GameDate, GameState, PlayerMatchRating, PlayerMovementEvent } from "@/engine/core/types";
import type { AgencyPlacementAgreement, AgencyPlacementClause } from "@/engine/core/types/agencyPlacement";
import { getWeekFixtureIds } from "@/engine/core/gameDate";
import type { TickResult } from "@/engine/core/weekly/types";
import { getFixtureSeason } from "@/engine/world/fixtures";
import { continentalRegistration } from "@/engine/world/continentalCompetition";
import {
  agencyTeamContributionMinutes, closeAgencyResale, collectAgencyPlacementPayments, expireAgencyPlacementClause,
  recordAgencyClauseEvidence
} from "./agencyPlacementAgreements";

type Events = Pick<TickResult, "fixturesPlayed" | "relegationResult" | "endOfSeasonTriggered">;
type Sheet = { fixture: Fixture; ratings: Record<string, PlayerMatchRating> };
type Receipt = Parameters<typeof recordAgencyClauseEvidence>[3];
type Terms = AgencyPlacementAgreement;
const compare = (a: GameDate, b: GameDate) => a.season - b.season || a.week - b.week;
const clubName = (s: GameState, id?: string) => id && s.clubs[id]?.name || "Club";

/** Before retains manually attended fixtures even when the last week's raw ratings have already been compacted. */
export function officialSheets(before: GameState, tick: Pick<Events,"fixturesPlayed">, wholeSeason: boolean, hosts: ReadonlySet<string>) {
  const byClub = new Map<string, Sheet[]>();
  if (!hosts.size) return byClub;
  const result = new Map<string, Sheet>();
  const accept = (fixture: Fixture, ratings?: Sheet["ratings"]) => {
    if (!hosts.has(fixture.homeClubId) && !hosts.has(fixture.awayClubId)) return;
    if (!fixture.played || getFixtureSeason(fixture) !== before.currentSeason || fixture.week < 1
      || !Number.isInteger(fixture.week) || fixture.week > before.currentWeek || (!wholeSeason && fixture.week !== before.currentWeek)
      || fixture.homeClubId === fixture.awayClubId || !ratings) return;
    const league = before.leagues[fixture.leagueId];
    if (fixture.continentalHostCountry) {
      const cup = before.continentalCompetitions?.find(c => c.id === fixture.leagueId && c.season === before.currentSeason);
      if (!cup?.fixtureIds.includes(fixture.id) || !cup.squads[fixture.homeClubId] || !cup.squads[fixture.awayClubId]) return;
    } else if (!league || league.coverageTier === "contactOnly"
      || !league.clubIds.includes(fixture.homeClubId) || !league.clubIds.includes(fixture.awayClubId)) return;
    result.set(fixture.id, { fixture, ratings });
  };
  const ids = wholeSeason ? Object.keys(before.fixtures) : getWeekFixtureIds(before.fixtures, before.currentSeason, before.currentWeek);
  for (const id of ids) {
    const fixture = before.fixtures[id];
    if (fixture?.id === id) accept(fixture, before.matchRatings?.[id]);
  }
  for (const fixture of tick.fixturesPlayed) {
    // The tick can repair an existing abstract result whose rating sheet was lost.
    accept(fixture, fixture.playerRatings);
  }
  for (const sheet of [...result.values()].sort((a, b) => a.fixture.week - b.fixture.week || a.fixture.id.localeCompare(b.fixture.id))) {
    for (const id of [sheet.fixture.homeClubId, sheet.fixture.awayClubId]) {
      if (!hosts.has(id)) continue;
      const bucket = byClub.get(id);
      if (bucket) bucket.push(sheet);
      else byClub.set(id, [sheet]);
    }
  }
  return byClub;
}

export function hostRating(sheet: Sheet, deal: Pick<Terms,"clubId"|"playerId">) {
  const { fixture, ratings } = sheet;
  const row = ratings[deal.playerId];
  const side = fixture.homeClubId === deal.clubId ? "home" : fixture.awayClubId === deal.clubId ? "away" : undefined;
  if (!side || row?.fixtureSide !== side || row.fixtureId !== fixture.id || row.playerId !== deal.playerId
    || !Number.isInteger(row.minutesPlayed) || row.minutesPlayed! <= 0 || row.minutesPlayed! > 90) return;
  return row;
}

function fixtureClaim(before: GameState, deal: Terms, clause: AgencyPlacementClause, sheet: Sheet): Receipt | undefined {
  const { fixture } = sheet;
  if (fixture.continentalHostCountry && !before.continentalCompetitions?.find(c => c.id === fixture.leagueId)?.squads[deal.clubId]?.includes(deal.playerId)) return;
  const row = hostRating(sheet, deal);
  if (!row) return;
  let increment: number;
  switch (clause.kind) {
    case "debut": case "appearances": increment = 1; break;
    case "starts": if (row.started !== true) return; increment = 1; break;
    case "minutes": increment = row.minutesPlayed!; break;
    case "goals": {
      const goals = row.stats?.goals;
      const teamGoals = row.fixtureSide === "home" ? fixture.homeGoals : fixture.awayGoals;
      if (goals === undefined || !Number.isSafeInteger(goals) || goals <= 0 || teamGoals === undefined || goals > teamGoals) return;
      increment = goals;
      break;
    }
    default: return;
  }
  const match = clubName(before, fixture.homeClubId) + " v " + clubName(before, fixture.awayClubId);
  const label = clause.kind === "goals" ? match + " · " + increment + (increment === 1 ? " goal" : " goals")
    : match + " · " + (row.started === true ? "started, " : "") + row.minutesPlayed + " min";
  return { sourceId: fixture.id, date: { season: before.currentSeason, week: fixture.week }, increment, label };
}

function finalTableClaim(before: GameState, after: GameState, tick: Events, deal: Terms, clause: AgencyPlacementClause,
  sheets: Sheet[], date: GameDate): Receipt | undefined {
  if ((clause.kind !== "promotion" && clause.kind !== "survival") || !tick.endOfSeasonTriggered || tick.relegationResult?.season !== date.season) return;
  const oldClub = before.clubs[deal.clubId], currentClub = after.clubs[deal.clubId], player = after.players[deal.playerId];
  if (!oldClub || !currentClub || player?.clubId !== deal.clubId || player.onLoan || !(
    currentClub.playerIds.includes(player.id) || currentClub.academyPlayerIds?.includes(player.id)
  )) return;
  const league = before.leagues[oldClub.leagueId];
  const history = after.worldHistory?.seasons.find(year => year.season === date.season)?.clubs.find(club => club.clubId === deal.clubId);
  if (!league || league.coverageTier === "contactOnly" || !history?.standing || history.leagueId !== league.id
    || history.standing.played !== (league.clubIds.length - 1) * 2) return;
  const requiredMinutes = clause.contributionMinutes ?? agencyTeamContributionMinutes(league.clubIds.length);
  if (!(requiredMinutes > 0)) return;
  const events = tick.relegationResult.events;
  if (clause.kind === "promotion") {
    if (history.leagueMovement !== "promoted" || !events.some(e => e.type === "promoted" && e.clubId === deal.clubId
      && e.fromLeagueId === league.id && e.toLeagueId === currentClub.leagueId)
      || currentClub.lastLeagueTransitionSeason !== date.season) return;
  } else if (clause.kind === "survival") {
    if (history.leagueMovement !== "stayed" || currentClub.leagueId !== league.id ||
      !events.some(e => e.type === "relegated" && e.fromLeagueId === league.id &&
        after.clubs[e.clubId]?.leagueId === e.toLeagueId && after.clubs[e.clubId]?.lastLeagueTransitionSeason === date.season)) return;
  } else return;
  let minutes = 0;
  let crossing: Sheet | undefined;
  for (const sheet of sheets) {
    if (sheet.fixture.leagueId !== league.id ||
      compare({ season: date.season, week: sheet.fixture.week }, deal.signed) <= 0) continue;
    const row = hostRating(sheet, deal);
    if (!row) continue;
    minutes += row.minutesPlayed!;
    if (minutes >= requiredMinutes && !crossing) crossing = sheet;
  }
  if (!crossing) return;
  const description = clause.kind === "promotion" ? "Promotion" : "Division retained";
  return {
    sourceId: [clause.kind, league.id, date.season, deal.clubId, crossing.fixture.id].join("/"), date,
    label: description + " · " + league.name + " · " + minutes + " qualifying league minutes"
  };
}

function exitsHost(move: PlayerMovementEvent, deal: Terms) {
  if (move.type === "retirement" || move.type === "footballExit") return true;
  return move.fromClubId === deal.clubId && (move.type === "release" || move.type === "permanentTransfer" || move.type === "loanBuyOption");
}

function linkedObligations(state: GameState, sale: PlayerMovementEvent) {
  return (state.clubs[sale.toClubId!]?.financialObligations ?? []).filter(o => o.playerId === sale.playerId
    && o.creditorClubId === sale.fromClubId && o.createdWeek === sale.week && o.createdSeason === sale.season
    && o.type !== "loanWageContribution");
}

function hasUniqueObligationDate(sale: PlayerMovementEvent, moves: PlayerMovementEvent[]) {
  // Club add-ons record parties, player and creation date, but have no transfer movement ID.
  return !moves.some(move => move.id !== sale.id && compare(move, sale) === 0
    && move.fromClubId === sale.fromClubId && move.toClubId === sale.toClubId
    && (move.type === "permanentTransfer" || move.type === "loanBuyOption"));
}

function processedCash(older: ClubFinancialObligation, newer: ClubFinancialObligation | undefined, date: GameDate) {
  if (!newer || older.status !== "active" || newer.status === "expired" || newer.type === "sellOnClause") return 0;
  const wasPaid = newer.lastProcessedSeason === date.season && newer.lastProcessedWeek === date.week
    || newer.triggeredSeason === date.season && newer.triggeredWeek === date.week;
  if (!Number.isSafeInteger(older.amount) || !Number.isSafeInteger(newer.amount) || newer.amount! < 0) return 0;
  const amount = older.amount! - newer.amount!;
  return wasPaid && Number.isSafeInteger(amount) && amount > 0 ? amount : 0;
}

function resaleReceipts(before: GameState, after: GameState, sale: PlayerMovementEvent, moves: PlayerMovementEvent[],
  date: GameDate): Receipt[] {
  const buyerId = sale.toClubId, sellerId = sale.fromClubId;
  if (!buyerId || !sellerId || !after.clubs[buyerId] || !after.clubs[sellerId] || buyerId === sellerId) return [];
  const base = { date, saleMovementId: sale.id };
  const receipts: Receipt[] = [];
  if (compare(sale, date) === 0 && Number.isSafeInteger(sale.fee) && sale.fee! >= 0) {
    const priorShares = (sale.financialSettlements ?? []).reduce((sum, r) => sum + r.amount, 0);
    const upfront = sale.fee! - priorShares;
    if (Number.isSafeInteger(upfront) && upfront >= 0) {
      receipts.push({
        ...base, sourceId: sale.id, transferFee: upfront, label: clubName(after, sellerId) + " to " +
          clubName(after, buyerId) + " · £" + upfront.toLocaleString("en-GB") + " received at registration"
      });
    }
  }
  if (!hasUniqueObligationDate(sale, moves)) return receipts;
  const original = linkedObligations(before, sale);
  if (!original.length) return receipts;
  const updated = new Map(linkedObligations(after, sale).map(o => [o.id, o]));
  for (const obligation of original) {
    const amount = processedCash(obligation, updated.get(obligation.id), date);
    if (amount > 0) receipts.push({
      ...base, sourceId: [sale.id, obligation.id, date.season, date.week].join("/"),
      transferFee: amount, label: clubName(after, buyerId) + " paid £" + amount.toLocaleString("en-GB") + " in transfer add-ons"
    });
  }
  // If the first buyer resells the player, only an actual payment on THEIR original
  // sell-on obligation to our host is relevant. Never take a percentage of that second sale itself.
  const originalRights = new Set(original.filter(o => o.type === "sellOnClause").map(o => o.id));
  for (const move of moves) {
    if (move.fromClubId !== buyerId || compare(move, date) !== 0) continue;
    for (const payment of move.financialSettlements ?? []) {
      if (payment.obligationId && originalRights.has(payment.obligationId) && payment.creditorClubId === sellerId
        && payment.type === "sellOnClause" && Number.isSafeInteger(payment.amount) && payment.amount > 0)
        receipts.push({
          ...base, sourceId: move.id + "/" + payment.obligationId, transferFee: payment.amount,
          label: clubName(after, buyerId) + " paid £" + payment.amount.toLocaleString("en-GB") + " on the original sell-on"
        });
    }
  }
  return receipts;
}

/** Settle a completed career week from football records. Does not affect selection, family choices or fixtures. */
export function settleAgencyPlacementWeek(before: GameState, after: GameState, tick: Events): GameState {
  const agreements = after.finances?.agencyPlacementAgreements ?? [];
  if (!agreements.length) return after;
  const date = { season: before.currentSeason, week: before.currentWeek };
  const actionable = (clause: AgencyPlacementClause) => !clause.saleClosed && (clause.status === "contingent" ||
    (clause.kind === "firstResale" && !!clause.saleMovementId && (clause.earnedAmount ?? 0) < (clause.cap ?? clause.amount)));
  const awaitingAppearance = new Set(agreements.filter(a => a.trackFirstAppearance && !after.placementFollowThrough?.firstAppearances?.[a.id]
    && before.players?.[a.playerId]?.clubId === a.clubId && compare(date, a.signed) > 0).map(a => a.id));
  const active = agreements.filter(a => awaitingAppearance.has(a.id) || a.clauses.some(actionable));
  if (!active.length) return collectAgencyPlacementPayments(after, date);
  const teamFinal = tick.endOfSeasonTriggered && active.some(a => a.clauses.some(c =>
    c.status === "contingent" && (c.kind === "promotion" || c.kind === "survival")));
  const sportingHosts = new Set(active.filter(a => awaitingAppearance.has(a.id) || a.clauses.some(c => {
    if (c.status !== "contingent" || c.kind === "firstResale" || c.kind === "registration" || c.kind === "continentalSquad") return false;
    if (c.kind === "promotion" || c.kind === "survival") return teamFinal;
    return true;
  })).map(a => a.clubId));
  const sheets = officialSheets(before, tick, teamFinal, sportingHosts);
  const ids = new Set(active.map(a => a.playerId));
  const movements = new Map<string, PlayerMovementEvent[]>();
  for (const move of after.playerMovementHistory ?? []) {
    if (!ids.has(move.playerId) || compare(move, date) > 0) continue;
    const entries = movements.get(move.playerId);
    if (entries) entries.push(move);
    else movements.set(move.playerId, [move]);
  }
  let state = after;
  for (const deal of active) {
    if (compare(date, deal.signed) < 0) continue;
    const moves = movements.get(deal.playerId) ?? [];
    const ordered = [...moves].sort(compare);
    const signing = ordered.findIndex(move => move.id === deal.movementId && compare(move, deal.signed) === 0 && move.toClubId === deal.clubId);
    // Movements in one week have a durable ledger order. A dated fixture has no
    // comparable sequence relative to a movement, so the signing week has no eligible games.
    const exit = ordered.find((m, i) => exitsHost(m, deal) && (compare(m, deal.signed) > 0 ||
      compare(m, deal.signed) === 0 && signing >= 0 && i > signing));
    const clubSheets = sheets.get(deal.clubId) ?? [];
    if (!exit && awaitingAppearance.has(deal.id)) {
      for (const sheet of clubSheets) {
        if (sheet.fixture.week !== date.week || (sheet.fixture.continentalHostCountry
          && !before.continentalCompetitions?.find(c => c.id === sheet.fixture.leagueId)?.squads[deal.clubId]?.includes(deal.playerId))) continue;
        const row = hostRating(sheet, deal);
        if (!row) continue;
        const opponentId = sheet.fixture.homeClubId === deal.clubId ? sheet.fixture.awayClubId : sheet.fixture.homeClubId;
        state = { ...state, placementFollowThrough: { ...state.placementFollowThrough, firstAppearances: {
          ...state.placementFollowThrough?.firstAppearances, [deal.id]: {
            fixtureId: sheet.fixture.id, date, opponent: clubName(before, opponentId), minutes: row.minutesPlayed!,
          },
        } } };
        break;
      }
    }
    for (const clause of deal.clauses) {
      if (!actionable(clause) || clause.kind === "registration") continue;
      const endSeason = deal.signed.season + clause.windowSeasons - 1;
      const expire = (why: string) => { state = expireAgencyPlacementClause(state, deal.id, clause.id, why); };
      if (date.season > endSeason && !clause.saleMovementId) { expire("The agreed period ended."); continue; }
      if (clause.kind === "continentalSquad" && !exit && compare(date, deal.signed) > 0) {
        const registration = continentalRegistration(before, deal.clubId, deal.playerId, date.season, date.week);
        if (registration) state = recordAgencyClauseEvidence(state, deal.id, clause.id, registration);
      }
      if (clause.kind === "firstResale" && exit) {
        if ((exit.type !== "permanentTransfer" && exit.type !== "loanBuyOption") || exit.fromClubId !== deal.clubId
          || !exit.toClubId || exit.toClubId === exit.fromClubId || exit.season > endSeason) {
          expire("The player left without a qualifying permanent sale."); continue;
        }
        if (clause.saleMovementId && clause.saleMovementId !== exit.id) continue;
        const laterCash = hasUniqueObligationDate(exit, moves) && linkedObligations(state, exit).some(o => o.status === "active");
        if (exit.fee === 0 && !laterCash && !clause.saleMovementId) { expire("The first sale produced no proceeds."); continue; }
        for (const receipt of resaleReceipts(before, after, exit, moves, date)) {
          state = recordAgencyClauseEvidence(state, deal.id, clause.id, receipt);
        }
        const earned = state.finances?.agencyPlacementAgreements?.find(a => a.id === deal.id)?.clauses.find(c => c.id === clause.id);
        if (!laterCash || (earned?.earnedAmount ?? 0) >= (clause.cap ?? clause.amount)) {
          if (earned?.saleMovementId) state = closeAgencyResale(state, deal.id, clause.id);
          else expire("The first sale closed without a verified payment record.");
        }
        continue;
      }
      if (compare(date, deal.signed) > 0 && (!exit || compare(exit, date) === 0)) {
        for (const sheet of clubSheets) {
          if (sheet.fixture.week !== date.week) continue;
          const claim = fixtureClaim(before, deal, clause, sheet);
          if (claim) state = recordAgencyClauseEvidence(state, deal.id, clause.id, claim);
        }
        if (!exit && (clause.kind === "promotion" || clause.kind === "survival")) {
          const claim = finalTableClaim(before, after, tick, deal, clause, clubSheets, date);
          if (claim) state = recordAgencyClauseEvidence(state, deal.id, clause.id, claim);
        }
      }
      if (exit) expire("The player permanently left the signing club.");
      else if (date.season === endSeason && tick.endOfSeasonTriggered) expire("The agreed period ended.");
    }
  }
  return collectAgencyPlacementPayments(state, date);
}
