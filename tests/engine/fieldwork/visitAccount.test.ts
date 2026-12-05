import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildFieldVisit,
  fileFieldFact,
  revealFieldVisit,
  type FieldVisitPlayer,
} from "@/engine/fieldwork/account";
import { isFieldVisitAccount } from "@/engine/fieldwork/visitValidation";
import { resolveGroundBooking } from "@/engine/world/observationGrounds";
import { localStaffFixture } from "@/engine/finance/fixtureWitness";
import { bookDelegateTeamSheet } from "@/stores/actions/bookObservationSchedule";
import type { Activity, GameState, Position } from "@/engine/core/types";
import { reviewEyeTestFollowUp } from "@/engine/observation/eyeTestRetest";
import { getInteractiveActivityCompletionKey } from "@/lib/activityCompletion";
import { ACTIVITY_MODE_MAP } from "@/engine/observation/types";
import type { ObservationSession } from "@/engine/observation/types";
import { useGameStore } from "@/stores/gameStore";
import { resetGameplayAutosaveWatermark } from "@/stores/actions/persistGameplayAutosave";
import { loadGame, saveGame } from "@/lib/db";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }),
  isSupabaseCloudSaveActive: async () => false,
}));
const store = useGameStore.getState;
const roster: FieldVisitPlayer[] = [
  { id: "wing", name: "A. Gray", position: "LW" },
  { id: "back", position: "RB" },
  { id: "six", name: "N. Gray", position: "CDM" },
  { id: "nine", position: "ST" },
  { id: "wide", position: "RW" },
  { id: "keeper", position: "GK" },
  { id: "cover", position: "CB" },
];
afterEach(() => {
  resetGameplayAutosaveWatermark();
});
describe("field visit witness", () => {
  it("keeps the booked catalogue shared by owner and associate across upgrades and resolved visits", () => {
    const newGround=resolveGroundBooking({country:"england",setting:"academy",format:"elevenAside",seed:"shared-booking",season:1,week:2,day:0});
    expect(newGround.fieldworkCatalogueVersion).toBe(3);
    const oldGround={...newGround};
    delete oldGround.fieldworkCatalogueVersion;
    const slots:Position[]=["GK","RB","CB","CB","LB","CDM","CM","CM","RW","LW","ST"];
    const teams=["home","away"].flatMap(clubId=>slots.map((position,i)=>({id:clubId+i,name:clubId+i,clubId,position})));
    const players=Object.fromEntries(teams.map(p=>[p.id,p]));
    const activity:Activity={type:"academyVisit",slots:1,description:"A booked match",groundRoster:teams.map(p=>p.id),observationGround:oldGround};
    const state={players,clubs:{},unsignedYouth:{},schedule:{activities:[activity]}} as unknown as GameState;
    expect(bookDelegateTeamSheet(state,activity,0)).toBe(activity);
    let sawNewProblem=false;
    for(let i=0;i<120;i++){
      const sourceId="saved-far-post-"+i;
      for(const ground of [newGround,oldGround]) {
        const owner=buildFieldVisit({sourceId,roster:teams,periods:[1],ground});
        const associate=localStaffFixture(state,{...activity,observationGround:ground},sourceId)!;
        expect(owner.catalogueVersion).toBe(ground.fieldworkCatalogueVersion ?? 1);
        expect(associate.spells).toEqual(owner.spells);
        const newProblem=owner.spells[0].incidents.some(incident=>incident.problemId.startsWith("rb-back-post-"));
        if(ground===oldGround) expect(newProblem).toBe(false);
        else if(newProblem) sawNewProblem=true;
      }
      if(sawNewProblem) break;
    }
    expect(sawNewProblem).toBe(true);
    const sourceId="materialized-before-upgrade";
    const recorded=buildFieldVisit({sourceId,roster:teams,periods:[14],ground:oldGround});
    const current={...state,activeObservationSession:{fieldAccount:recorded} as ObservationSession};
    expect(localStaffFixture(current,{...activity,observationGround:newGround},sourceId)?.spells).toBe(recorded.spells);
    const futureGround=JSON.parse(JSON.stringify({...newGround,fieldworkCatalogueVersion:99}));
    const unavailable=buildFieldVisit({sourceId,roster:teams,periods:[14],ground:futureGround});
    expect(unavailable.spells[0].incidents).toEqual([]);
    expect(revealFieldVisit({fieldAccount:unavailable,state:"active",currentPhaseIndex:0} as ObservationSession).fieldAccount?.witnessed[0].facts[0].text).toMatch(/newer version/);
    expect(isFieldVisitAccount({...recorded,catalogueVersion:99})).toBe(true);
    expect(isFieldVisitAccount({...recorded,catalogueVersion:0})).toBe(false);
  });
  it("freezes the source apart from attention, locks the viewpoint and rejects future facts", () => {
    const visit = buildFieldVisit({ sourceId: "source", roster, periods: [10, 32, 58] });
    expect(buildFieldVisit({ sourceId: "source", roster: [...roster].reverse(), periods: [10, 32, 58] })).toEqual(
      visit,
    );
    expect(visit.witnessed).toEqual([]);
    const session = {
      fieldAccount: visit,
      state: "active",
      currentPhaseIndex: 0,
      fieldwork: {},
      eyeTestMarks: [],
    } as unknown as ObservationSession;
    const first = revealFieldVisit(session);
    const account = first.fieldAccount!;
    expect(isFieldVisitAccount(account)).toBe(true);
    const f = account.witnessed[0].facts[0];
    expect(f.subject).toBeDefined();
    const other = { ...first, fieldAccount: { ...account, nextFocus: account.participants.at(-1)!.alias } };
    expect(revealFieldVisit(other)).toBe(other);
    expect(fileFieldFact(first, "field:source:2:invented")).toBe(first);
    const marked = fileFieldFact(first, f.factId);
    expect(marked.eyeTestMarks).toHaveLength(1);
    expect(fileFieldFact(marked, f.factId)).toBe(marked);
    const later = revealFieldVisit({ ...other, currentPhaseIndex: 1 });
    expect(later.fieldAccount!.witnessed[1].focus).toBe(other.fieldAccount.nextFocus);
    expect(isFieldVisitAccount({ ...account, witnessed: [{ ...account.witnessed[0], focus: 999 }] })).toBe(false);
  });
  it("leaves a quiet visit free of discoveries and denies marks without an observable action", () => {
    const fieldAccount = buildFieldVisit({ sourceId: "quiet", roster: [], periods: [16] });
    const s = revealFieldVisit({ fieldAccount, state: "active", currentPhaseIndex: 0 } as ObservationSession);
    const fact = s.fieldAccount!.witnessed[0].facts[0];
    expect(fact.subject).toBeUndefined();
    expect(fileFieldFact(s, fact.factId)).toBe(s);
  });
  it("compares an archived prediction with the corresponding witnessed return, including insufficient evidence", () => {
    const visit = buildFieldVisit({sourceId:"new-ground", roster, periods:[35]});
    const subject = visit.participants.find(p => p.playerId === "six")!;
    const otherSide = visit.participants.find(p => p.side !== subject.side)!;
    const partner = visit.participants.find(p => p.side === subject.side && p.alias !== subject.alias)!;
    visit.nextFocus = subject.alias;
    visit.spells[0].incidents = [{version:1, problemId:"cdm-winner-loose-control", actorId:String(subject.alias),
      partnerId:String(partner.alias), opponentId:String(otherSide.alias), resolution:0}];
    const watch = revealFieldVisit({fieldAccount:visit, state:"active", currentPhaseIndex:0, eyeTestMarks:[],
      eyeTestFollowUp:{playerId:"six", originalSource:"old-ground", condition:"open", hypothesis:{question:"looseTouch",
        prediction:"They give the receiver a second chance to reach the ball."}}} as unknown as ObservationSession);
    const fact = watch.fieldAccount!.witnessed[0].facts[0];
    const marked = fileFieldFact(watch, fact.factId);
    expect(reviewEyeTestFollowUp(marked)?.outcome).toBe("untested");
    const compared = {...marked, eyeTestMarks:marked.eyeTestMarks!.map(mark => ({...mark, comparedPrediction:"changed" as const}))};
    expect(reviewEyeTestFollowUp(compared)?.outcome).toBe("revised");
    expect(reviewEyeTestFollowUp({...compared, eyeTestFollowUp:{...watch.eyeTestFollowUp!,
      hypothesis:{question:"keeperRelease", prediction:"They go long."}}})?.outcome).toBe("untested");
    expect(reviewEyeTestFollowUp({...compared, eyeTestFollowUp:{...watch.eyeTestFollowUp!, originalSource:"new-ground"}})?.outcome).toBe("untested");
  });
  it("files an opening visit and reloads a named source, without unseen claims or extra receipts", async () => {
    await store().startNewGame({
      scoutFirstName: "Sam",
      scoutLastName: "North",
      scoutAge: 27,
      specialization: "youth",
      worldSeed: "notebook-fieldwork",
      selectedCountries: ["england"],
      startingCountry: "england",
      nationality: "English",
      difficulty: "normal",
      originId: "academy-apprentice",
      flawId: "fragile-network",
      doctrineIds: ["evidence-first"],
      skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
      openingMode: "tutorial",
      guideFirstHour: true,
    });
    const started = store().activeSession!;
    expect(started.fieldAccount?.version).toBe(1);
    expect(started.recordedFilm).toBeUndefined();
    store().beginSession();
    const first = store().activeSession!.fieldAccount!.witnessed[0].facts[0];
    expect(first.subject?.playerId).toBeTruthy();
    expect(store().fileFieldFact(first.factId)).toBe(true);
    expect(store().fileFieldFact(first.factId)).toBe(false);
    expect(store().undoFieldMark(first.factId)).toBe(true);
    expect(store().activeSession?.cueReadings).toEqual([]);
    expect(store().activeSession?.fieldAccount?.witnessed[0].facts[0]).toEqual(first);
    expect(store().fileFieldFact(first.factId)).toBe(true);
    store().startObservationSession(started.activityType,started.players,undefined,{activityInstanceId:started.activityInstanceId});
    expect(store().activeSession!.fieldAccount!.witnessed[0].facts).toEqual([first]);
    expect(store().activeSession!.eyeTestMarks).toHaveLength(1);
    const laterSpell = store().activeSession!.fieldAccount!.spells[1];
    const supported = laterSpell.incidents.find(
      (i) => store().activeSession!.fieldAccount!.participants[Number(i.actorId) - 1].playerId,
    );
    expect(supported).toBeDefined();
    store().chooseFieldFocus(Number(supported!.actorId));
    store().advanceSessionPhase();
    const second = store().activeSession!.fieldAccount!.witnessed[1].facts[0];
    expect(second.vantage).toBe("actor");
    expect(store().fileFieldFact(second.factId)).toBe(true);
    const reading = {
      reaction: "promising" as const,
      interpretation: "decisionMaking" as const,
      note: "The second player gave them the outlet.",
      nextTest: "Can they do it with the partner marked?",
    };
    store().draftFieldReading(second.factId, reading);
    await saveGame(2, "At the touchline", store().gameState!);
    store().loadGame((await loadGame(2))!);
    expect(store().activeSession?.fieldAccount?.witnessed[0].facts).toEqual([first]);
    expect(store().activeSession?.fieldReadingDraft?.reading).toEqual(reading);
    expect(store().addFieldReading(second.factId, reading)).toBe(true);
    expect(store().finishFieldwork(first.subject!.playerId)).toBe(true);
    expect(store().finishFieldwork(first.subject!.playerId)).toBe(false);
    const saved = store().gameState!,
      journal = saved.reflectionJournal[started.id];
    expect(journal.fieldAccounts).toEqual([first, second]);
    expect(journal.eyeTestMarks?.map((m) => m.factId)).toEqual([first.factId, second.factId]);
    expect(journal.evidenceCards?.find((c) => c.eyeTestMark?.factId === second.factId)).toMatchObject({
      classification: "decisionMaking",
      direction: "positive",
    });
    expect(journal.evidenceCards?.find((c) => c.eyeTestMark?.factId === first.factId)?.classification).toBe(
      "noConclusion",
    );
    expect(journal.fieldworkRoster).toEqual([...new Set([first.subject!.playerId, second.subject!.playerId])]);
    expect(saved.openingCase?.playerId).toBe(first.subject!.playerId);
    expect(Object.values(saved.observations).filter((o) => o.sourceSessionId === started.id)).toHaveLength(
      new Set([first.subject!.playerId, second.subject!.playerId]).size,
    );
    // Once the owner has attended, a real repeat booking opens directly to the first account.
    useGameStore.setState({gameState:{...saved,currentWeek:saved.currentWeek+2,activeObservationSession:null},activeSession:null});
    const available = store().getAvailableCalendarActivities().find(a => a.type === "schoolMatch")!;
    store().scheduleActivity(available,2);
    const repeat = store().gameState!.schedule.activities[2]!;
    store().startObservationSession(repeat.type, started.players, undefined, {activityInstanceId:getInteractiveActivityCompletionKey(repeat,2)});
    expect(store().activeSession?.state).toBe("active");
    expect(store().activeSession?.fieldAccount?.witnessed).toHaveLength(1);
    const opened = store().activeSession!.fieldAccount;
    store().beginSession();
    expect(store().activeSession?.fieldAccount).toEqual(opened);
    // All dispatchers use the same reader and can close with a quiet account as well.
    const fieldModes = Object.entries(ACTIVITY_MODE_MAP).filter(([,mode])=>mode==="fullObservation");
    expect(fieldModes).toHaveLength(12);
    for (const [activity] of fieldModes) {
      useGameStore.setState({gameState:{...saved,currentWeek:saved.currentWeek+3,activeObservationSession:null},activeSession:null});
      store().startObservationSession(activity,started.players,undefined,{activityInstanceId:"field-coverage-"+activity});
      const booked=store().activeSession!;
      expect(booked.fieldAccount?.witnessed,activity).toEqual([]);
      store().beginSession();
      expect(store().activeSession?.fieldAccount?.witnessed.length,activity).toBe(1);
      expect(store().finishFieldwork(null),activity).toBe(true);
      expect(store().gameState!.reflectionJournal[booked.id]?.fieldAccounts,activity).toHaveLength(1);
    }
  }, 60000);
});
