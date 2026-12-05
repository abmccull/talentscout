import { expect } from "vitest";
import type { Fixture, Observation, Player } from "@/engine/core/types";
import type { SeniorScoutingCall } from "@/engine/core/types/seniorIntroduction";
import { seniorIntroductionQuotes, seniorIntroductionRecipients } from "@/engine/reports/seniorIntroductions";
import { getAttendableFixture } from "@/engine/world/fixtures";
import { normalizeCountryKey } from "@/lib/country";
import { knownScoutingIds } from "@/lib/playerResolution";
import { useGameStore } from "@/stores/gameStore";

const store = useGameStore.getState;
const game = () => store().gameState!;

export function fixturesIn(country: string) {
  const state = game();
  return Object.values(state.fixtures).filter(f => getAttendableFixture(state, f.id) && f.simulationDetail !== "abstract"
    && normalizeCountryKey(state.leagues[f.leagueId]?.country) === country)
    .sort((a, b) => a.id.localeCompare(b.id));
}

export function playsFor(fixture: Fixture, clubId: string) {
  return fixture.homeClubId === clubId || fixture.awayClubId === clubId;
}

function fits(player: Player, call: SeniorScoutingCall) {
  return player.age >= 18 && !player.onLoan && player.clubId !== call.clubId &&
    (player.position === call.position || player.secondaryPositions?.includes(call.position));
}

export interface Watch {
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

export function watchFixture(fixture: Fixture, call: SeniorScoutingCall | undefined, wanted: string | undefined, discovery: boolean, alreadyBooked = false): Watch[] {
  const before = game();
  const prior = knownScoutingIds(before);
  const link = call?.fixtureIds.includes(fixture.id) && !call.closed && !call.nominationId ? call.id : undefined;
  if (!alreadyBooked && !store().scheduleMatch(fixture.id, link)) return [];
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

export function reportForWatch(seen: Watch) {
  const find = () => Object.values(game().reports).find(r => r.playerId === seen.playerId && r.evidenceObservationIds?.includes(seen.sourceId));
  const existing = find();
  if (existing || !seen.football) return existing;
  store().startReport(seen.playerId);
  store().submitReport("recommend", seen.football, [], []);
  return find();
}

export function nominate(call: SeniorScoutingCall, pool: Watch[], named: boolean) {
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
