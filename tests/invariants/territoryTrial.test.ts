import "fake-indexeddb/auto";
import { beforeAll, expect, it } from "vitest";
import { useGameStore } from "@/stores/gameStore";
import type { AgencyEmployee, ClubDecision, DiscoveryRecord, GameState, ReflectionJournalEntry } from "@/engine/core/types";
import { createTrainingFilm } from "@/engine/observation/eyeTestPossessions";
import { createWeekSchedule } from "@/engine/core/calendar";
import { availableAccreditations, startTerritoryTrial, territoryContacts, territoryResults, type TerritoryTrial } from "@/engine/finance/territoryTrials";
import { askForFilmOpinion, buyTouchlineCamera, ownsRecordingKit, recordedMarks } from "@/engine/finance/colleagueFilm";

const store = useGameStore.getState;
let opening: GameState;
beforeAll(async () => {
  await store().startNewGame({ scoutFirstName: "Kim", scoutLastName: "Marsh", scoutAge: 32, specialization: "youth",
    difficulty: "normal", startingCountry: "england", selectedCountries: ["england"], worldSeed: "territory-invitation",
    openingMode: "desk", skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 } });
  const initial = store().gameState!;
  opening = { ...initial, schedule: createWeekSchedule(1, 1), scout: { ...initial.scout, careerPath: "independent" },
    finances: { ...initial.finances!, careerPath: "independent" } };
});

it("a local contact opens two dated editions, with an actual team sheet and a charged-once introduction", async () => {
  useGameStore.setState({ gameState: opening, weekSimulation: null });
  const h = territoryContacts(opening)[0];
  expect(h).toBeTruthy();
  store().startTerritoryTrial(h.contact.id);
  const bought = store().gameState!;
  expect(bought.finances!.balance).toBe(opening.finances!.balance - 120);
  const trial = bought.finances!.territoryTrials![0];
  expect(trial.contactId).toBe(h.contact.id);
  expect(trial.visits.map(v => v.week)).toEqual([1, 3]);
  expect(startTerritoryTrial(bought, h.contact.id)).toBe(bought);
  const choices = store().getAvailableCalendarActivities();
  const visit = choices.find(a => a.targetId === trial.visits[0].id)!;
  expect(visit.observationGround?.country).toBe("england");
  expect(choices.find(a => a.targetId === trial.visits[1].id)).toBeUndefined();
  store().scheduleActivity(visit, 2);
  const booked = store().gameState!.schedule.activities[2]!;
  expect(booked.targetId).toBe(visit.targetId);
  expect(booked.groundRoster!.length).toBeGreaterThan(2);
  store().withdrawTerritoryTrial(trial.id);
  expect(store().gameState!.finances!.territoryTrials![0].withdrawn).toBeUndefined();
  store().unscheduleActivity(2);
  store().withdrawTerritoryTrial(trial.id);
  expect(store().getAvailableCalendarActivities().some(a => a.targetId === visit.targetId)).toBe(false);
  store().scheduleActivity(visit, 2);
  expect(store().gameState!.schedule.activities[2]).toBeNull();
  expect(store().gameState!.finances!.balance).toBe(bought.finances!.balance);
  useGameStore.setState({ gameState: bought, weekSimulation: null });
  store().scheduleActivity(visit, 2);
  const attendees = new Set(store().gameState!.schedule.activities.filter(a => a?.targetId === visit.targetId).flatMap(a => a!.groundRoster ?? []));
  store().startWeekSimulation();
  for (let day = 0; day < 8 && store().weekSimulation; day++) await store().advanceDay();
  const advanced = store().gameState!;
  expect(advanced.currentWeek).toBe(2);
  expect(advanced.finances!.territoryTrials![0].visits[0].attended).toBe(true);
  const actual = territoryResults(advanced, advanced.finances!.territoryTrials![0]);
  expect(actual.costs).toBe(120);
  expect(actual.discoveries.length).toBeGreaterThan(0);
  expect(actual.discoveries.filter(d => !attendees.has(d.playerId))).toEqual([]);
}, 60000);

it("gives an accredited owner the named edition at its actual dates without selling existing access", () => {
  useGameStore.setState({ gameState: opening, weekSimulation: null });
  const edition = availableAccreditations(opening)[0];
  expect(edition).toBeTruthy();
  store().buyTournamentAccreditation(edition.id);
  const paid = store().gameState!;
  expect(paid.finances!.balance).toBe(opening.finances!.balance - 85);
  store().buyTournamentAccreditation(edition.id);
  expect(store().gameState).toBe(paid);
  const due = { ...paid, currentWeek: edition.startWeek, schedule: createWeekSchedule(edition.startWeek, edition.season) };
  useGameStore.setState({ gameState: due });
  const visit = store().getAvailableCalendarActivities().find(a => a.targetId === edition.id);
  expect(visit?.observationGround?.country).toBe("england");
  expect(visit?.type).toBe("youthFestival");
  const elsewhere = { ...due, scout: { ...due.scout, homeCountry: "brazil" } };
  const alreadyEligible = { ...opening, scout: { ...opening.scout, careerTier: 3 as const }, youthTournaments: { ...opening.youthTournaments, [edition.id]: { ...edition, discovered: true } } };
  expect(availableAccreditations(alreadyEligible).some(t => t.id === edition.id)).toBe(false);
  useGameStore.setState({ gameState: elsewhere });
  expect(store().getAvailableCalendarActivities().some(a => a.targetId === edition.id)).toBe(false);
  store().scheduleActivity(visit!, 0);
  expect(store().gameState!.schedule.activities[0]).toBeNull();
});

it("reports actual callbacks and paid clauses for first discoveries only, separating trial receipts from later royalties", () => {
  const trial: TerritoryTrial = { id: "t", contactId: "c", contactName: "Local contact", country: "england",
    started: { season: 1, week: 1 }, throughWeek: 4, visits: [{ id: "match", name: "Cup", week: 2, attended: true }], accreditationIds: [] };
  const discover = { playerId: "first", tournamentId: "match", discoveredWeek: 2, discoveredSeason: 1 } as DiscoveryRecord;
  const decision = { id: "response", caseId: "case", clubId: "club", outcome: "trial", decidedWeek: 4, decidedSeason: 1 } as ClubDecision;
  const state = { ...opening, discoveryRecords: [discover, { ...discover, playerId: "prior", tournamentId: undefined }],
    clubDecisions: { a: decision, b: { ...decision, clubId: "later", decidedWeek: 7 }, c: { ...decision, clubId: "silent", outcome: "rejected" } },
    scoutingCases: { case: { playerId: "first" } }, finances: { ...opening.finances, agencyPlacementAgreements: [
      { playerId: "first", clauses: [{ earnedAmount: 20000, payments: [
        { amount: 1500, date: { season: 1, week: 4 } }, { amount: 450, date: { season: 2, week: 1 } }] }] },
      { playerId: "prior", clauses: [{ payments: [{ amount: 600, date: { season: 1, week: 2 } }] }] }],
      transactions: [{ territoryEventId: "match", amount: -120, week: 1, season: 1 }, { amount: -2400, week: 3, season: 1 }] } } as unknown as GameState;
  expect(territoryResults(state, trial)).toEqual({ discoveries: [discover], callbacks: ["club"], costs: 120, receipts: 1500, lifetimeReceipts: 1950 });
});

it("a camera preserves only footage captured with the kit; colleagues can agree, dispute or withhold on the same marked frame", () => {
  const clip = createTrainingFilm("territory-second-view", 1);
  const employee = (role: AgencyEmployee["role"], quality: number) => ({ id: role, name: role, quality, role } as AgencyEmployee);
  const mark = { id: "mark", clipId: clip.id, playerId: clip.actors[0].id, atSeconds: 2.35, interpretation: "technicalExecution",
    supported: ["technicalExecution", "decisionMaking"], confidence: "tentative" };
  const entry = { id: "session", eyeTestMarks: [mark], eyeTestClips: [clip], week: 1, season: 1 } as unknown as ReflectionJournalEntry;
  const bought = buyTouchlineCamera(opening);
  expect(buyTouchlineCamera(bought)).toBe(bought);
  expect(ownsRecordingKit(bought)).toBe(true);
  const state = { ...bought, reflectionJournal: { session: entry }, finances: { ...bought.finances!, employees: [
    employee("mentee", 4), employee("analyst", 14), employee("scout", 15)] } };
  expect(recordedMarks(state)).toHaveLength(0);
  const captured = { ...state, reflectionJournal: { session: { ...entry, recordedForStaff: true } } };
  const sourceId="school-visit";
  const actor={alias:3,label:"Sam Day",playerId:mark.playerId};
  const fact={sourceId,phaseIndex:1,minute:29,factId:"touch",text:"The keeper stepped around a screen.",subject:actor,problemId:"gk-stopper-screened-shot",vantage:"actor" as const};
  const fieldMark={...entry.eyeTestMarks![0],clipId:"field:"+sourceId+":1",factId:fact.factId};
  const field={...state,reflectionJournal:{session:{...entry,recordedForStaff:true,eyeTestClips:[],eyeTestMarks:[fieldMark],fieldAccounts:[fact]}}};
  expect(recordedMarks(field)).toHaveLength(1);
  const second=askForFilmOpinion(field,mark.id,"analyst");
  expect(second.reflectionJournal.session.filmOpinions?.[0]).toMatchObject({watchSourceId:sourceId,playerId:mark.playerId,employeeId:"analyst"});
  expect(second.reflectionJournal.session.filmOpinions?.[0].nextWatch.length).toBeGreaterThan(10);
  expect(second.observations).toBe(field.observations);
  expect(askForFilmOpinion(second,mark.id,"scout")).toBe(second);
  expect(recordedMarks({...field,reflectionJournal:{session:{...field.reflectionJournal.session,fieldAccounts:[{...fact,subject:{...actor,playerId:"another-player"}}]}}})).toEqual([]);
  for (const [role, expected] of [["mentee", "noConclusion"], ["analyst", "decisionMaking"], ["scout", "technicalExecution"]]) {
    const reviewed = askForFilmOpinion(captured, "mark", role);
    expect(reviewed.reflectionJournal.session.filmOpinions?.[0]).toMatchObject({ markId: "mark", employeeId: role, clipId: clip.id, reading: expected });
    expect(askForFilmOpinion(reviewed, "mark", role)).toBe(reviewed);
    expect(reviewed.reflectionJournal.session.eyeTestMarks).toEqual(entry.eyeTestMarks);
    expect(reviewed.observations).toBe(captured.observations);
  }
});
