import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { useGameStore } from "@/stores/gameStore";
import { ordinaryCoverageEvents, ordinaryFixtureObservers, ordinaryFixtureVisit } from "@/engine/finance/ordinaryFixtureCoverage";
import { bookDelegateTeamSheet } from "@/stores/actions/bookObservationSchedule";
import { trialRoleQuestion } from "@/engine/observation/trialRoleQuestions";
import { rolePassageAnswers, describeRolePassage } from "@/engine/match/rolePassages";
import { questionReadings, recordFollowUpReading, setFollowUpQuestion } from "@/engine/observation/followUpQuestions";
import { ownerReturnFixtureDay } from "@/engine/observation/returnWatchDecision";
import { migrateSaveState } from "@/lib/localSaveCodec";
import { IS_YOUTH_EARLY_ACCESS } from "@/lib/demo";

const desk = useGameStore.getState;
const game = () => desk().gameState!;

it.skipIf(IS_YOUTH_EARLY_ACCESS)("lets the owner and a delegate witness the same concern, and preserves an inconclusive early exit", async () => {
  await desk().startNewGame({ scoutFirstName: "Ellis", scoutLastName: "Young", scoutAge: 34, specialization: "firstTeam",
    difficulty: "normal", startingCountry: "england", selectedCountries: ["england"], worldSeed: "timed-position-brighton-42",
    openingMode: "desk", skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 } });
  const opening = game();
  const fixture = ordinaryCoverageEvents(opening).find(e => e.type === "attendMatch" && e.country.toLowerCase() === "england"
    && ownerReturnFixtureDay(opening, e.id) !== undefined)!;
  const visit = ordinaryFixtureVisit(opening, fixture, 5, bookDelegateTeamSheet)!.visit;
  const associate = ordinaryFixtureObservers(opening, visit).find(o => o.kind === "associate")!;
  // Select a known later event from this real fixture to test the exact same football through three routes.
  desk().startMatch(fixture.id);
  const reference = desk().activeMatch!;
  const actors = Object.values(reference.officialResult!.playerRatings).filter(r => r.started &&
    r.fixturePosition === opening.players[r.playerId]?.position && visit.roster!.includes(r.playerId));
  const negative = actors.find(r => r.rolePassage && !r.rolePassage.completed && r.rolePassage.minute > reference.phases[0].endMinute!)!;
  const positive = actors.find(r => r.rolePassage?.completed)!;
  const quiet = actors.find(r => !r.rolePassage && (!r.fieldworkPassage || !rolePassageAnswers(r.fieldworkPassage, trialRoleQuestion(r.fixturePosition!))))!;
  expect(negative?.rolePassage).toBeDefined();
  expect(positive?.rolePassage).toBeDefined();
  expect(quiet).toBeDefined();
  function prepare(id: string) {
    desk().loadGame(opening);
    if (!game().watchlist.includes(id)) desk().toggleWatchlist(id);
    desk().setFollowUpQuestion(id, trialRoleQuestion(opening.players[id].position));
    expect(game().followUpQuestions![id]).toBeDefined();
  }
  function watch(id: string, full = true) {
    prepare(id);
    expect(desk().scheduleMatch(fixture.id, undefined, id)).toBe(true);
    desk().startMatch(fixture.id);
    const live = desk().activeMatch!;
    if (full) for (let i=1; i<live.phases.length; i++) desk().advancePhase();
    desk().endMatch();
    return game().followUpQuestions![id].latest!;
  }
  const id = negative.playerId;
  const early = watch(id, false);
  expect(early.evidenceId).toBeUndefined();
  expect(early.direction).toBeUndefined();
  const complete = watch(id);
  expect(complete).toMatchObject({footballSourceId:fixture.id, direction:"concerns", rolePassage:negative.rolePassage});
  expect(complete.detail).toContain(describeRolePassage(negative.rolePassage!));
  expect(game().observations[complete.evidenceId!].rolePassage).toEqual(negative.rolePassage);
  expect(migrateSaveState(JSON.parse(JSON.stringify(game()))).followUpQuestions![id].latest).toEqual(complete);
  expect(watch(positive.playerId).direction).toBe("supports");
  expect(watch(quiet.playerId).direction).toBeUndefined();
  prepare(id);
  desk().bookOrdinaryFixture(fixture.id, 5, associate.id, id);
  expect(game().finances!.ordinaryFixtureBookings![0].playerId).toBe(id);
  desk().startWeekSimulation();
  await desk().fastForwardWeek();
  const after = game();
  const delegated = after.followUpQuestions![id].latest!;
  expect(delegated).toMatchObject({observer:associate.name, rolePassage:negative.rolePassage,
    direction:"concerns", detail:complete.detail, footballSourceId:fixture.id});
  expect(after.finances!.staffWorkProducts.some(work => work.id === delegated.evidenceId)).toBe(true);
  const question = trialRoleQuestion(negative.fixturePosition!);
  const reopened = setFollowUpQuestion(after,id,question);
  expect(recordFollowUpReading(reopened,id,question,complete)).toBe(reopened);
  expect(questionReadings(reopened,id,question)).toHaveLength(1);
}, 60000);

it("recognizes the same wide remit across flanks without treating a GK cross as a shot", () => {
  const action = {minute:51,route:0 as const,completed:false,position:"RB" as const};
  expect(rolePassageAnswers(action, "trial-LB")).toBe(true);
  expect(rolePassageAnswers({...action,position:"LW"}, "trial-RW")).toBe(true);
  expect(rolePassageAnswers({...action,position:"GK"}, "keeperHandling")).toBe(false);
  expect(rolePassageAnswers({...action,position:"CM"}, "chanceCreation")).toBe(false);
  expect(rolePassageAnswers({...action,position:"CM",route:1}, "chanceCreation")).toBe(true);
});