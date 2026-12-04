import "fake-indexeddb/auto";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";
import type { Fixture, GameState } from "@/engine/core/types";
import type { SeniorScoutingCall } from "@/engine/core/types/seniorIntroduction";
import { getSeasonLength } from "@/engine/core/gameDate";
import { currentSeniorCallFixture } from "@/engine/finance/seniorScoutingCalls";
import { IS_YOUTH_EARLY_ACCESS } from "@/lib/demo";
import { controlDecision, game, store, type CaseTrace } from "./backingSeasonControl";
import { fixturesIn, nominate, playsFor, reportForWatch, watchFixture, type Watch } from "./openVacancyFieldwork";

function recordEligibleCases(book: Map<string, CaseTrace>, state: GameState) {
  for (const intro of Object.values(state.seniorIntroductions ?? {})) {
    if (book.has(intro.id) || intro.status !== "declined" || intro.vacancyTrial?.status !== "passed" || !intro.resolved) continue;
    const p = state.players[intro.playerId];
    if (!p || !intro.vacancyTrial.reason) continue;
    book.set(intro.id, { id: intro.id, playerId: p.id, playerName: p.firstName + " " + p.lastName, clubId: intro.clubId,
      originalClub: state.clubs[intro.clubId].name, reason: intro.vacancyTrial.reason, opened: intro.resolved.week, attempts: [] });
  }
}

function routineVisit(state: GameState, fixtures: Fixture[], call: SeniorScoutingCall | undefined, outstanding?: string) {
  if (call) {
    const level = state.leagues[state.clubs[call.clubId].leagueId].tier;
    const rank = (f: Fixture) => state.leagues[f.leagueId].tier < level ? 2 : Math.abs(state.leagues[f.leagueId].tier - level);
    fixtures.sort((a,b) => rank(a) - rank(b));
  }
  const named = call?.kind !== "openVacancy";
  const person = outstanding && state.players[outstanding];
  const follow = person ? fixtures.find(f => playsFor(f,person.clubId)) : undefined;
  const discovery = fixtures.find(f => f.id !== follow?.id && (!call || (!playsFor(f,call.clubId) && !playsFor(f,call.sourceClubId))));
  const fixture = (call && named ? currentSeniorCallFixture(state,call) : undefined) ?? follow ?? discovery;
  return { fixture, wanted: call && named ? call.playerId : fixture === follow ? outstanding : undefined, named };
}

function registrations(state: GameState, cases: CaseTrace[]) {
  return Object.values(state.seniorIntroductions ?? {}).map(intro => {
    const agreement = state.finances!.agencyPlacementAgreements?.find(a => a.sourceId === intro.id);
    const registration = agreement?.clauses.find(c => c.kind === "registration");
    const references = new Set(registration?.payments?.map(p => p.referenceId));
    const payments = state.finances!.transactions.filter(tx => tx.referenceId && references.has(tx.referenceId));
    const cash = payments.reduce((n,tx) => n + tx.amount, 0);
    expect(cash).toBe(registration?.paidAmount ?? 0);
    const move = state.playerMovementHistory.find(m => m.id === intro.movementId && m.playerId === intro.playerId && m.toClubId === intro.clubId);
    if (intro.status === "registered") expect(move).toBeDefined();
    return { id: intro.id, caseId: cases.find(c => c.receiptId === intro.id)?.id, playerId: intro.playerId,
      playerName: [state.players[intro.playerId]?.firstName,state.players[intro.playerId]?.lastName].filter(Boolean).join(" "),
      clubId: intro.clubId, clubName: state.clubs[intro.clubId]?.name, sent: intro.sent, source: intro.source.id, status: intro.status,
      trial: intro.vacancyTrial?.status, reason: intro.vacancyTrial?.reason, movement: move?.id,
      registered: agreement?.signed, cash, payments };
  });
}

it.skipIf(IS_YOUTH_EARLY_ACCESS || !process.env.BACKING_WORLD_SEED)("runs one independent scouting agency to the end of its first season", async () => {
  const seed = process.env.BACKING_WORLD_SEED!, country = process.env.BACKING_COUNTRY!, policy = process.env.BACKING_ARM!;
  expect(["control","backing"]).toContain(policy);
  const module = policy === "backing" ? await import("./backingSeasonTreatment") : undefined;
  const treatment = module?.backingDecision;
  const marketChecks: ReturnType<NonNullable<typeof module>["openReferralChecks"]> = [];
  await store().startNewGame({ scoutFirstName: "Ellis", scoutLastName: "Martin", scoutAge: 30, specialization: "firstTeam",
    difficulty: "normal", selectedCountries: [country], startingCountry: country, worldSeed: seed, openingMode: "desk",
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 } });
  const initial = game(), season = initial.currentSeason, openingCash = initial.finances!.balance;
  const weeks = getSeasonLength(initial.fixtures,season), openingLedgerCount = initial.finances!.transactions.length;
  const cases = new Map<string,CaseTrace>(), visits: { week: number; routine?: string; actual?: string; caseId?: string; watches: Watch[] }[] = [];
  const watches: Watch[] = [];
  let outstanding: string | undefined;
  while (game().currentSeason === season && game().finances?.agencySolvency?.status !== "bankrupt") {
    const before = game(), week = before.currentWeek, call = before.finances!.seniorScoutingCall;
    expect(visits.length).toBeLessThan(weeks + 1);
    const live = call && !call.closed && !call.nominationId && (call.expires.season > season || call.expires.week >= week) ? call : undefined;
    const fixtures = fixturesIn(country);
    const routine = routineVisit(before,fixtures,live,outstanding);
    recordEligibleCases(cases,before);
    if (!treatment) for (const item of cases.values()) if (!item.closed && week - item.opened >= 6) item.closed = "six-week case horizon";
    const active = [...cases.values()].find(c => !c.closed);
    const special = active ? await (treatment ?? controlDecision)(active,fixtures) : undefined;
    const fixture = special?.fixture ?? routine.fixture;
    store().setScreen("calendar");
    const wanted = special?.playerId ?? routine.wanted;
    // A return appointment takes this week's sole owner field trip. The booking can already exist on the calendar.
    const seen = fixture ? watchFixture(fixture, special ? undefined : live, wanted, !routine.named || !live, !!special?.booked) : [];
    visits.push({ week, routine: routine.fixture?.id, actual: seen.length ? fixture?.id : undefined, caseId: special && active?.id, watches: seen });
    const earlier = [...watches]; watches.push(...seen);
    if (special && active) {
      const sighting = seen.find(w => w.playerId === active.playerId);
      active.watch = { week, fixture: special.fixture.id, seen: !!sighting, source: sighting?.sourceId };
      if (sighting?.positive) reportForWatch(sighting);
    }
    if (live) nominate(live, routine.named ? [...seen,...earlier] : [...earlier,...seen],routine.named);
    if (outstanding && seen.some(w => w.playerId === outstanding)) outstanding = undefined;
    if (!outstanding) {
      const prospect = seen.find(w => w.firstSighting && w.football && w.playerId !== live?.playerId && w.playerId !== wanted);
      if (prospect) {
        outstanding = prospect.playerId;
        if (!game().watchlist.includes(outstanding)) store().toggleWatchlist(outstanding);
        store().setFollowUpQuestion(outstanding, game().players[outstanding].position === "GK" ? "keeperHandling":"chanceCreation");
      }
    }
    const beforeSettlement = game();
    if (module) marketChecks.push(...module.openReferralChecks(beforeSettlement,[...cases.values()]));
    store().startWeekSimulation(); await store().fastForwardWeek(); store().dismissWeekSummary();
    expect(game().currentWeek !== week || game().currentSeason !== season || game().finances?.agencySolvency?.status === "bankrupt").toBe(true);
    const exportDir = policy === "backing" && process.env.BACKING_EXAMPLES;
    if (exportDir) {
      const registered = [...cases.values()].some(c => c.closed === "backing referral sent" && c.receiptId &&
        game().seniorIntroductions?.[c.receiptId]?.status === "registered" && beforeSettlement.seniorIntroductions?.[c.receiptId]?.status !== "registered");
      const path = join(exportDir,registered ? "first-backing-registration.json" : "first-backing-watch.json");
      if ((registered || (special?.booked && active?.watch?.seen)) && !existsSync(path)) {
        try {
          writeFileSync(path, JSON.stringify(game()), { flag: "wx" });
          if (registered) writeFileSync(join(exportDir,"before-first-backing-registration.json"),JSON.stringify(beforeSettlement),{flag:"wx"});
        }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
      }
    }
  }
  const final = game(); recordEligibleCases(cases,final);
  const ledger = final.finances!.transactions.slice(openingLedgerCount);
  const net = ledger.reduce((n,tx) => n + tx.amount,0);
  expect(final.finances!.balance - openingCash).toBe(net);
  const sourceCommit = execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim();
  const casePlayers = new Set([...cases.values()].map(c=>c.playerId));
  const publicMoves = final.playerMovementHistory.filter(m => casePlayers.has(m.playerId)).map(m => ({
    id:m.id,season:m.season,week:m.week,playerId:m.playerId,type:m.type,fromClubId:m.fromClubId,toClubId:m.toClubId }));
  const recordedCases = policy === "backing" ? Object.values(final.prospectBacking ?? {}).map(c => ({
    id:c.id,playerId:c.playerId,status:c.status,referralId:c.referralId,movementId:c.movementId,history:c.history })) : [];
  const result = { seed, country, policy, sourceCommit, season, scheduledWeeks: weeks, completedWeeks: visits.length, endingDate: { season: final.currentSeason, week: final.currentWeek },
    bankrupt: final.finances?.agencySolvency?.status === "bankrupt", openingCash, endingCash: final.finances!.balance, net, ledger,
    cases: [...cases.values()], visits, publicMoves, recordedCases, marketChecks, introductions: registrations(final,[...cases.values()]) };
  writeFileSync(process.env.BACKING_RESULT!,JSON.stringify(result));
});
