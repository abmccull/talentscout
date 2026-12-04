import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { seniorIntroductionQuotes, seniorIntroductionRecipients } from "@/engine/reports/seniorIntroductions";
import { seniorCallbackSources } from "@/engine/finance/seniorCallbacks";
import { currentSeniorCallFixture, seniorCallEvidence } from "@/engine/finance/seniorScoutingCalls";
import { useGameStore } from "@/stores/gameStore";
import { IS_YOUTH_EARLY_ACCESS } from "@/lib/demo";

it.skipIf(IS_YOUTH_EARLY_ACCESS)("takes a first-team club's call through an official match, owner's report and funded introduction", async () => {
  const store = useGameStore.getState;
  const checked: string[] = [];
  for (const seed of ["mandate-firstTeam", "mandate-regional", "mandate-data", "senior-saturday"]) {
    await store().startNewGame({ scoutFirstName: "Sam", scoutLastName: "Wong", scoutAge: 30, specialization: "firstTeam",
      difficulty: "normal", worldSeed: seed, startingCountry: "germany", selectedCountries: ["germany"], openingMode: "desk",
      skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 } });
    let state = store().gameState!;
    for (let i = 0; !state.finances!.seniorScoutingCall && i < 4; i++) {
      store().startWeekSimulation();
      await store().fastForwardWeek();
      state = store().gameState!;
    }
    const call = state.finances!.seniorScoutingCall;
    if (!call) { checked.push(seed + " no call through W" + state.currentWeek); continue; }
    const fixture = currentSeniorCallFixture(state, call)!;
    expect(seniorIntroductionRecipients(state, call.playerId)).toEqual([]);
    expect(state.players[call.playerId].clubId).toBe(call.sourceClubId);
    expect(store().scheduleMatch(fixture.id, call.id)).toBe(true);
    store().startMatch(fixture.id);
    const active = store().activeMatch!;
    const started = [...active.homeStarterIds!, ...active.awayStarterIds!].includes(call.playerId);
    expect(active.focusSelections.some(f => f.playerId === call.playerId)).toBe(started);
    for (let i = 1; i < active.phases.length; i++) store().advancePhase();
    store().endMatch();
    state = store().gameState!;
    if (!started) {
      expect(seniorCallEvidence(state, call)).toBeUndefined();
      checked.push(seed + " reserve in W" + state.currentWeek);
      continue;
    }
    const watch = seniorCallEvidence(state, call)!;
    expect(watch).toMatchObject({ playerId: call.playerId, matchId: fixture.id, context: "liveMatch" });
    store().selectPlayer(call.playerId);
    const beforeReport = state;
    store().submitReport("recommend", "The player kept his passing options open under pressure in the league match.", [], []);
    state = store().gameState!;
    const report = Object.values(state.reports).find(r => r.playerId === call.playerId)!;
    expect(report).toBeDefined();
    const unlinked = { ...state, contacts: {}, finances: { ...state.finances!, clientRelationships: [], retainerContracts: [], clientFieldwork: [] },
      reports: { ...state.reports, [report.id]: { ...report, evidenceObservationIds: [] } } };
    expect(seniorIntroductionRecipients(unlinked, call.playerId, report.id).some(row => row.club.id === call.clubId)).toBe(false);
    const recipient = seniorIntroductionRecipients(state, call.playerId, report.id).find(row => row.club.id === call.clubId)!;
    expect(recipient).toBeDefined();
    const quote = seniorIntroductionQuotes(state, recipient).find(q => q.choice === "guaranteed")!;
    expect(quote).toBeDefined();
    store().sendSeniorIntroduction(call.playerId, call.clubId, quote.choice, quote.id, report.id);
    expect(store().gameState!.seniorIntroductions?.[recipient.introduction.id]).toMatchObject({
      status: "open", pathway: "transfer", source: { kind: "report", id: report.id }, playerId: call.playerId, clubId: call.clubId });
    expect(store().gameState!.finances!.balance).toBe(state.finances!.balance);
    useGameStore.setState({ gameState: beforeReport });
    store().selectPlayer(call.playerId);
    store().submitReport("note", "I would pass after seeing him lose his runner twice.", [], [], undefined, undefined, "pass");
    const pass = Object.values(store().gameState!.reports).find(r => r.playerId === call.playerId)!;
    expect(pass).toMatchObject({ recommendedAction: "pass", conviction: "note", evidenceObservationIds: expect.arrayContaining([watch.id]) });
    store().closeSeniorScoutingCall(call.id, pass.id);
    const advised = store().gameState!;
    expect(advised.finances!.seniorScoutingCall).toMatchObject({ passReportId: pass.id });
    expect(advised.finances!.seniorScoutingCall!.closed).toBeUndefined();
    expect(advised.finances!.balance).toBe(beforeReport.finances!.balance);
    expect(seniorCallbackSources(advised).get(call.clubId)).toBeUndefined();
    const later = { ...advised, currentWeek: advised.currentWeek + 2 };
    const earned = seniorCallbackSources(later).get(call.clubId)!;
    expect(earned).toMatchObject({ kind: "pass", playerId: call.playerId, week: advised.currentWeek, sourceId: call.id + "/supported-pass" });
    const used = { ...later, finances: { ...later.finances!, seniorCallbackHistory: [{ ...earned, clubId: call.clubId }] } };
    expect(seniorCallbackSources(used).get(call.clubId)).toBeUndefined();
    return;
  }
  throw new Error("No called prospect could be watched: " + checked.join(", "));
});
