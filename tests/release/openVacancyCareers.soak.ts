import "fake-indexeddb/auto";
import { writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { Fixture, GameState, Observation, Player } from "@/engine/core/types";
import type { SeniorScoutingCall } from "@/engine/core/types/seniorIntroduction";
import { currentSeniorCallFixture } from "@/engine/finance/seniorScoutingCalls";
import { ordinaryCoverageEvents, ordinaryFixtureObservers, ordinaryFixtureVisit } from "@/engine/finance/ordinaryFixtureCoverage";
import { seniorIntroductionQuotes, seniorIntroductionRecipients } from "@/engine/reports/seniorIntroductions";
import { getAttendableFixture } from "@/engine/world/fixtures";
import { normalizeCountryKey } from "@/lib/country";
import { IS_YOUTH_EARLY_ACCESS } from "@/lib/demo";
import { knownScoutingIds } from "@/lib/playerResolution";
import { bookDelegateTeamSheet } from "@/stores/actions/bookObservationSchedule";
import { useGameStore } from "@/stores/gameStore";
import { trialEnquiryReceipts } from "@/engine/finance/trialEnquiries";
import { canSubmitVacancyLoan } from "@/engine/finance/vacancyLoanTrial";
import { compareForVacancy, enquireAtVacancy, shortlistAfterEnquiry, type EnquiryPolicy } from "./ordinaryTrialEnquiries";

const store = useGameStore.getState;
const game = () => store().gameState!;
const policies = ["director-solo", "own-solo", "own-associate"] as const;
type Policy = (typeof policies)[number] | EnquiryPolicy;

function fixturesIn(country: string) {
  const state = game();
  return Object.values(state.fixtures).filter(f => getAttendableFixture(state, f.id) && f.simulationDetail !== "abstract"
    && normalizeCountryKey(state.leagues[f.leagueId]?.country) === country)
    .sort((a, b) => a.id.localeCompare(b.id));
}

function playsFor(fixture: Fixture, clubId: string) {
  return fixture.homeClubId === clubId || fixture.awayClubId === clubId;
}

function fits(player: Player, call: SeniorScoutingCall) {
  return player.age >= 18 && !player.onLoan && player.clubId !== call.clubId &&
    (player.position === call.position || player.secondaryPositions?.includes(call.position));
}

interface Watch {
  week: number;
  day: number;
  fixtureId: string;
  playerId: string;
  playerName: string;
  firstSighting: boolean;
  sourceId: string;
  football: string | undefined;
  positive: boolean;
}

function watchFixture(fixture: Fixture, call: SeniorScoutingCall | undefined, wanted: string | undefined, discovery: boolean): Watch[] {
  const before = game();
  const prior = knownScoutingIds(before);
  const link = call?.fixtureIds.includes(fixture.id) && !call.closed && !call.nominationId ? call.id : undefined;
  if (!store().scheduleMatch(fixture.id, link)) return [];
  const day = game().schedule.activities.findIndex(a => a?.targetId === fixture.id);
  store().startMatch(fixture.id, link);
  const match = store().activeMatch;
  if (!match) return [];
  const starters = [...match.homeStarterIds!, ...match.awayStarterIds!].map(id => before.players[id]);
  const eligible = starters.filter(p => p.age >= 18 && !p.onLoan && (!call || fits(p, call)));
  const ordered = [...eligible].sort((a,b) =>
    Number(b.id === wanted) - Number(a.id === wanted) ||
    Number(b.position === call?.position) - Number(a.position === call?.position) ||
    Number(prior.has(a.id)) - Number(prior.has(b.id)) || a.age - b.age || a.id.localeCompare(b.id));
  const chosen = [...new Set([
    ...ordered.filter(p => p.id === wanted || (discovery && p.id !== call?.playerId)).slice(0, 2).map(p => p.id),
    ...starters.filter(p => !prior.has(p.id) && p.age >= 18).slice(0,1).map(p => p.id),
  ])];
  const events = new Map<string,string>();
  for (let phase = 0; phase < match.phases.length; phase++) {
    if (phase) store().advancePhase();
    for (const id of chosen) store().setFocus(id, "general");
    for (const event of match.phases[phase].events) {
      if (chosen.includes(event.playerId) && event.description && !events.has(event.playerId))
        events.set(event.playerId, event.description);
    }
  }
  store().endMatch();
  return Object.values(game().observations).filter(o => o.matchId === fixture.id && o.scoutId === before.scout.id)
    .map(o => ({ week: before.currentWeek, day, fixtureId: fixture.id, playerId: o.playerId,
      playerName: before.players[o.playerId].firstName + " " + before.players[o.playerId].lastName,
      firstSighting: !prior.has(o.playerId), sourceId: o.id,
      positive: o.flaggedMoments.some(m => m.positive) || o.attributeReadings.some(r => r.perceivedValue >= 12),
      football: scoutReading(o, events.get(o.playerId)) }));
}

function scoutReading(o: Observation, commentary?: string): string | undefined {
  const moment = o.flaggedMoments.find(m => m.positive);
  if (moment) return moment.description;
  const best = [...o.attributeReadings].sort((a, b) => b.perceivedValue - a.perceivedValue || b.confidence - a.confidence)[0];
  const estimate = best && "My " + best.attribute + " estimate was " + best.perceivedValue + " out of 20.";
  return [commentary, estimate].filter(Boolean).join(" ") || undefined;
}

function reportForWatch(seen: Watch) {
  const find = () => Object.values(game().reports).find(r => r.playerId === seen.playerId && r.evidenceObservationIds?.includes(seen.sourceId));
  const existing = find();
  if (existing || !seen.football) return existing;
  store().startReport(seen.playerId);
  store().submitReport("recommend", seen.football, [], []);
  return find();
}

async function suggestLoan(call: SeniorScoutingCall, pool: Watch[]) {
  for (const seen of pool) {
    if (!trialEnquiryReceipts(game(), call.id, seen.playerId)
      .some(r => r.topic === "representative" && r.loanInterest === "competeToStart")) continue;
    const report = reportForWatch(seen);
    if (!report || !canSubmitVacancyLoan(game(), call.id, seen.playerId, report.id)) continue;
    const before = game().finances!.balance;
    await store().submitVacancyLoan(call.id, seen.playerId, report.id);
    const recommendation = game().loanRecommendations?.find(r => r.agencyTrial?.callId === call.id && r.playerId === seen.playerId);
    if (!recommendation) continue;
    expect(game().finances!.balance).toBe(before);
    return { callId: call.id, nominee: seen.playerId, report: report.id, citedWatch: seen.sourceId, recommendationId: recommendation.id };
  }
}

function nominate(call: SeniorScoutingCall, pool: Watch[], named: boolean) {
  for (const seen of pool.filter(w => w.positive)) {
    const state = game(), player = state.players[seen.playerId];
    if (!seen.football || !player || !fits(player, call) || named !== (player.id === call.playerId)) continue;
    const report = reportForWatch(seen);
    if (!report) continue;
    const recipient = seniorIntroductionRecipients(game(), player.id, report.id).find(row => row.club.id === call.clubId);
    if (!recipient) continue;
    const quote = seniorIntroductionQuotes(game(), recipient).find(q => q.choice === "guaranteed");
    if (!quote) continue;
    const balance = game().finances!.balance;
    store().sendSeniorIntroduction(player.id, call.clubId, quote.choice, quote.id, report.id);
    const sent = game().seniorIntroductions?.[recipient.introduction.id];
    if (!sent) continue;
    expect(game().finances!.balance).toBe(balance);
    return { callId: call.id, opened: call.opened, directorPlayer: call.playerId, nominee: player.id, receipt: sent.id, sent: sent.sent,
      report: report.id, judgment: report.summary, citedWatch: seen, club: recipient.club.name };
  }
}

function seekSecondWatch(player: Player, fixture: Fixture, day: number) {
  const event = ordinaryCoverageEvents(game()).find(e => e.id === fixture.id);
  if (!event) return;
  const details = ordinaryFixtureVisit(game(), event, day, bookDelegateTeamSheet);
  if (!details?.visit.roster?.includes(player.id)) return;
  const observer = ordinaryFixtureObservers(game(),details.visit).find(o => o.kind === "associate");
  if (!observer) return;
  store().bookOrdinaryFixture(event.id, day, observer.id, player.id);
  return game().finances!.ordinaryFixtureBookings?.find(b => b.eventId === event.id);
}

async function runCareer(opening: GameState, country: string, policy: Policy, activeWeeks: 12 | 24 = 12) {
  store().loadGame(structuredClone(opening));
  const watches: Watch[] = [], nominated: NonNullable<ReturnType<typeof nominate>>[] = [];
  const delegated: { target: string; week: number; ownerFixture: string; staffFixture: string; ownerNewNames: string[];
    staffMember: string; source?: string; question?: string; answer?: string; evidenceId?: string; cost: number }[] = [];
  let outstanding: string | undefined;
  const enquiries: NonNullable<Awaited<ReturnType<typeof enquireAtVacancy>>>[] = [];
  const comparisons: NonNullable<Awaited<ReturnType<typeof compareForVacancy>>>[] = [];
  const loans: NonNullable<Awaited<ReturnType<typeof suggestLoan>>>[] = [];
  const vacancyIds = new Set<string>();
  const interventions: { week: number; callId: string; original: string; replacement?: string; reason: string; waitedForReply: boolean }[] = [];
  const revisits: { week: number; callId: string; subject?: string; originalFixture?: string; chosenFixture: string; personallySeen: string[] }[] = [];
  const enquiryPolicy = policy === "director-first" || policy === "player-first" ? policy : undefined;
  for (let offset = 0; offset < activeWeeks; offset++) {
    const before = game(), week = before.currentWeek, call = before.finances!.seniorScoutingCall;
    const live = call && !call.closed && !call.nominationId && (call.expires.season > before.currentSeason || call.expires.week >= week)
      ? call : undefined;
    const appointments = fixturesIn(country);
    if (live?.kind === "openVacancy") vacancyIds.add(live.id);
    if (live) {
      // A small club can reasonably scout its own division or the division below it.
      const level = before.leagues[before.clubs[live.clubId].leagueId].tier;
      const rank = (f: Fixture) => before.leagues[f.leagueId].tier < level ? 2 : Math.abs(before.leagues[f.leagueId].tier - level);
      appointments.sort((a, b) => rank(a) - rank(b));
    }
    const named = policy === "director-solo" || live?.kind !== "openVacancy";
    const firstChoice = live && currentSeniorCallFixture(before, live);
    const subject = outstanding ? before.players[outstanding] : undefined;
    const followUp = subject ? appointments.find(f => playsFor(f, subject.clubId)) : undefined;
    const newVisit = appointments.find(f => (!followUp || f.id !== followUp.id) &&
      (!live || (!playsFor(f, live.clubId) && !playsFor(f, live.sourceClubId))));
    let owner = (live && named ? firstChoice : undefined) ?? followUp ?? newVisit;
    let covered: ReturnType<typeof seekSecondWatch>;
    if (subject && followUp && newVisit && policy === "own-associate") {
      // League appointments can share a day. Fix the owner's first available slot before looking for cover.
      const day = before.schedule.activities.findIndex(a => !a);
      if (day >= 0) covered = seekSecondWatch(subject, followUp,day);
      if (covered) owner = newVisit;
    }
    let wanted = live && named ? live.playerId : (owner === followUp && subject ? subject.id : undefined);
    const originalFixture = owner?.id;
    const openDesk = !named && live && enquiryPolicy ? live : undefined;
    let redirected = false;
    if (openDesk && enquiryPolicy) {
      const reply = await enquireAtVacancy(openDesk, watches, enquiryPolicy);
      if (reply) enquiries.push(reply);
      const { original, concerns, remaining } = shortlistAfterEnquiry(openDesk, watches);
      if (original && concerns.some(w => w.playerId === original.playerId)) {
        // Spend this week's field trip on the best sourced alternative, or look elsewhere if our book has none.
        const replacement = remaining[0];
        const originalClub = before.players[original.playerId].clubId;
        const fixture = replacement ? appointments.find(f => playsFor(f, before.players[replacement.playerId].clubId))
          : appointments.find(f => !playsFor(f, originalClub) && !playsFor(f, openDesk.clubId) &&
              !watches.some(w => before.players[w.playerId]?.clubId && playsFor(f, before.players[w.playerId].clubId)));
        if (fixture && (fixture.id !== owner?.id || (replacement && replacement.playerId !== wanted))) {
          owner = fixture;
          wanted = replacement?.playerId;
          redirected = true;
        }
      }
    }
    const seen = owner ? watchFixture(owner, live, wanted, !named || !live) : [];
    if (redirected && openDesk && owner && seen.length) revisits.push({ week, callId: openDesk.id, subject: wanted,
      originalFixture, chosenFixture: owner.id, personallySeen: seen.map(w => w.playerId) });
    watches.push(...seen);
    if (live) {
      const earlier = watches.filter(w => w.week < week);
      // The twelve-week independent policies consult their notebook first. The extra two-window cohort
      // reproduces the fresh-watch strategy, where the player seen this week gets first consideration.
      const freshFirst = named || activeWeeks === 24;
      let pool = freshFirst ? [...seen, ...earlier] : [...earlier, ...seen];
      let loanSent = false;
      if (openDesk && enquiryPolicy) {
        if (!enquiries.some(r => r.season === before.currentSeason && r.week === week)) {
          const reply = await enquireAtVacancy(openDesk, pool, enquiryPolicy);
          if (reply) enquiries.push(reply);
        }
        if (enquiryPolicy === "player-first") {
          const loan = await suggestLoan(openDesk, pool);
          if (loan) { loans.push(loan); loanSent = true; }
        }
        if (!loanSent) {
          const { original, concerns, remaining } = shortlistAfterEnquiry(openDesk, pool);
          let waitForReply = false;
          if (original && concerns.some(w => w.playerId === original.playerId)) {
            const response = trialEnquiryReceipts(game(), live.id, original.playerId).find(r => r.signal === "concern")!;
            // An open trial and another week allow the owner to sound out the alternative too.
            const replacement = remaining[0];
            const weeksLeft = live.expires.season > before.currentSeason || live.expires.week > week;
            waitForReply = !!replacement && weeksLeft && !trialEnquiryReceipts(game(), live.id, replacement.playerId).length;
            interventions.push({ week, callId: live.id, original: original.playerId, replacement: replacement?.playerId,
              reason: response.reason, waitedForReply: waitForReply });
            const comparison = await compareForVacancy(live, pool);
            if (comparison) comparisons.push(comparison);
          }
          if (concerns.length) pool = waitForReply ? [] : remaining;
        }
      }
      if (!loanSent) {
        const sent = nominate(live, pool, named);
        if (sent) nominated.push(sent);
      }
    }
    if (subject && followUp && (covered || seen.some(w => w.playerId === subject.id))) outstanding = undefined;
    if (!outstanding) {
      const prospect = seen.find(w => w.firstSighting && w.football && w.playerId !== live?.playerId && w.playerId !== subject?.id);
      if (prospect) {
        outstanding = prospect.playerId;
        if (!game().watchlist.includes(outstanding)) store().toggleWatchlist(outstanding);
        const player = game().players[outstanding];
        store().setFollowUpQuestion(outstanding, player.position === "GK" ? "keeperHandling" : "chanceCreation");
      }
    }
    store().startWeekSimulation();
    await store().fastForwardWeek();
    store().dismissWeekSummary();
    expect(game().currentWeek, "week settlement").toBe(week + 1);
    if (covered && owner) {
      const booking = covered;
      const work = game().finances!.staffWorkProducts.find(w => w.fixtureVisit?.id === booking.id);
      const brief = game().followUpQuestions?.[booking.playerId];
      const reading = brief?.latest?.week === week && brief.latest.observer === booking.observerName ? brief.latest : undefined;
      delegated.push({ target: covered.playerId, week, ownerFixture: owner.id, staffFixture: covered.eventId,
        ownerNewNames: seen.filter(w => w.firstSighting && w.day === covered.day).map(w => w.playerName),
        staffMember: covered.observerName, source: work?.id, question: brief?.question, answer: reading?.detail, evidenceId: reading?.evidenceId,
        cost: -game().finances!.transactions.filter(t => t.referenceId?.includes(covered.id)).reduce((total,t) => total+t.amount,0) });
    }
  }
  const snapshot = (state: GameState) => nominated.map(n => {
    const receipt = state.seniorIntroductions![n.receipt];
    const agreement = state.finances!.agencyPlacementAgreements?.find(a => a.sourceId === receipt.id);
    const registration = agreement?.clauses.find(c => c.kind === "registration");
    const references = new Set(registration?.payments?.map(payment => payment.referenceId));
    const entries = state.finances!.transactions.filter(tx => tx.referenceId && references.has(tx.referenceId));
    const posted = entries.reduce((total, tx) => total + tx.amount, 0);
    expect(posted).toBe(registration?.paidAmount ?? 0);
    if (receipt.status === "registered") expect(state.playerMovementHistory.some(m => m.id === receipt.movementId
      && m.playerId === n.nominee && m.toClubId === receipt.clubId)).toBe(true);
    return { ...n, status: receipt.status, trial: receipt.vacancyTrial?.status, clubDecision: receipt.vacancyTrial?.reason,
      movement: receipt.movementId, registered: agreement?.signed, registrationPaid: posted,
      payments: entries.map(tx => ({ week: tx.week, season: tx.season, amount: tx.amount, reference: tx.referenceId })) };
  });
  const balance = game().finances!.balance;
  const nominations = snapshot(game());
  // No new introductions in the follow-through. Let the original prospects reach the next real transfer window.
  while (game().currentWeek <= 23 && (nominated.some(n => game().seniorIntroductions?.[n.receipt].status === "open") ||
      loans.some(l => game().loanRecommendations?.find(r => r.id === l.recommendationId)?.status === "pending"))) {
    const week = game().currentWeek;
    store().startWeekSimulation();
    await store().fastForwardWeek();
    store().dismissWeekSummary();
    expect(game().currentWeek, "next-window settlement").toBe(week + 1);
  }
  const loanOutcomes = loans.map(loan => {
    const state = game(), receipt = state.loanRecommendations!.find(r => r.id === loan.recommendationId)!;
    const start = state.playerMovementHistory.find(m => m.type === "loanStart" && m.loanDealId === receipt.loanDealId &&
      m.playerId === loan.nominee && m.toClubId === receipt.targetClubId);
    return { ...loan, status: receipt.status, trial: receipt.agencyTrial?.status, clubDecision: receipt.responseReason ?? receipt.agencyTrial?.reason,
      loanDealId: receipt.loanDealId, movementId: start?.id };
  });
  const enquiryEvidence = process.env.VACANCY_COMPARE_ENQUIRIES ? { vacancyIds: [...vacancyIds], enquiries, comparisons, interventions, revisits, loans: loanOutcomes } : {};
  return { policy, activeWeeks, balance, watches, delegated, nominations, ...enquiryEvidence, followThroughWeek: game().currentWeek - 1,
    afterNextWindow: snapshot(game()) };
}

// scripts/run-open-vacancy-careers.mjs gives each matched opening its own process and validates the combined outcomes.
it.skipIf(IS_YOUTH_EARLY_ACCESS || !process.env.VACANCY_WORLD_SEED)("compares three scouting strategies from one real opening", async () => {
  const seed = process.env.VACANCY_WORLD_SEED!, country = process.env.VACANCY_COUNTRY!;
  const weeks = process.env.VACANCY_ACTIVE_WEEKS === "24" ? 24 : 12;
  await store().startNewGame({ scoutFirstName: "Ellis", scoutLastName: "Martin", scoutAge: 30, specialization: "firstTeam",
    difficulty: "normal", selectedCountries: [country], startingCountry: country, worldSeed: seed, openingMode: "desk",
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 } });
  const opening = game(), results = [];
  const cohort: readonly Policy[] = process.env.VACANCY_COMPARE_ENQUIRIES ? ["own-solo", "director-first", "player-first"] : policies;
  for (const policy of cohort) results.push({ country, seed, ...await runCareer(opening, country, policy, weeks) });
  writeFileSync(process.env.VACANCY_RESULTS!, JSON.stringify(results, null, 2));
});
