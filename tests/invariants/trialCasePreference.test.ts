import { describe, expect, it } from "vitest";
import type { GameState, Observation } from "@/engine/core/types";
import { assessTrialCandidateCases, orderTrialCandidates, trialReturnCitationId } from "@/engine/finance/trialCasePreference";
import { trialComparisonEvidence } from "@/engine/finance/trialComparisonEvidence";
import type { FollowUpQuestionId, FollowUpReading } from "@/engine/observation/watchQuestionDefinitions";

const pair = [{ id: "ash", name: "Ash" }, { id: "blair", name: "Blair" }];
function watch(playerId: string, range: [number,number], fixture = playerId + "/first"): Observation {
  return { id: playerId + "/" + fixture, matchId: fixture, playerId, scoutId: "me", season: 1, week: 1, context: "liveMatch",
    notes: [], flaggedMoments: [], attributeReadings: [{ attribute: "marking", perceivedValue: 12, confidence: .6,
      observationCount: 1, rangeLow: range[0], rangeHigh: range[1] }] };
}
function state(...observations: Observation[]): GameState {
  return { currentSeason: 1, currentWeek: 5, scout: { id: "me", firstName: "Dorothy", lastName: "Reid" },
    observations: Object.fromEntries(observations.map(o => [o.id,o])), fixtures: {}, reflectionJournal: {}, reports: {} } as GameState;
}
function reading(polarity?: FollowUpReading["direction"], source = "game-two"): FollowUpReading {
  return { sourceId: source, footballSourceId: source, observer: "D. Reid", place: "Moorfield", evidenceId: source + "/note",
    direction: polarity, detail: "The defender recovered in time to head the far-post delivery clear.", season: 1, week: 3 };
}
function withReturn(s: GameState, id: string, value: FollowUpReading, q: FollowUpQuestionId = "trial-RB"): GameState {
  return { ...s, followUpWatchHistory: { ...s.followUpWatchHistory, [id]: { ...s.followUpWatchHistory?.[id],
    [q]: [...(s.followUpWatchHistory?.[id]?.[q] ?? []), value] } } };
}
const assess = (s: GameState) => assessTrialCandidateCases(s,"RB",pair);

describe("using a second match in a trial decision", () => {
  it("separates the keeper’s outlet pass from the director’s question about handling crosses", () => {
    function keeping(problemId: string, actorId: string, fixture: string): Observation {
      return {...watch("ash", [9,11], fixture), rolePassage: {minute:28, position:"GK", route:0, completed:true,
        fieldwork:{version:1, problemId, actorId, partnerId:"outlet", opponentId:"forward", resolution:0}}};
    }
    const outlet = keeping("gk-distributor-short-exits-closed","ash","outlet-match");
    const wrongShirt = keeping("gk-area-inswing-crowd","another-keeper","wrong-shirt");
    const cross = keeping("gk-area-inswing-crowd","ash","cross-match");
    const base = state(outlet, wrongShirt);
    expect(assessTrialCandidateCases(base,"GK",pair).preferredId).toBeUndefined();
    expect(trialComparisonEvidence(base,"ash","GK").filter(row=>row.roleReading)).toEqual([]);
    const after = state(outlet, wrongShirt, cross);
    expect(assessTrialCandidateCases(after,"GK",pair).preferredId).toBe("ash");
    expect(trialComparisonEvidence(after,"ash","GK").filter(row=>row.roleReading).map(row=>row.sourceId)).toEqual([cross.id]);
    const mistaken = {...reading("supports","mistaken"),rolePassage:outlet.rolePassage};
    expect(assessTrialCandidateCases(withReturn(base,"ash",mistaken,"trial-GK"),"GK",pair).preferredId).toBeUndefined();
  });
  it("keeps an adjacent defensive return separate from the specific far-post job", () => {
    const sample = {...reading("supports"),rolePassage:{minute:34,position:"RB" as const,route:0 as const,completed:true,
      fieldwork:{version:1 as const,problemId:"rb-dueller-delay-carrier",actorId:"ash",partnerId:"cover",opponentId:"wing",resolution:0 as const}}};
    const cases = assess(withReturn(state(), "ash",sample,"defensiveIntervention"));
    expect(cases.candidates.find(c=>c.id==="ash")?.returns[0].specificity).toBe("related");
  });
  it("shows what each possible performance would change without reading the fixture or filing a watch", () => {
    const s = state(watch("ash",[12,16]), watch("blair",[9,13]));
    const prior = structuredClone(s);
    const rival = assess(s).candidates.find(c => c.id === "blair")!;
    expect(rival.visitOutcomes).toEqual({
      supports: { standing: "supported", preferredId: "blair" }, concerns: { standing: "concern", preferredId: "ash" },
    });
    for (const direction of ["supports","concerns"] as const) {
      const actual = assess(withReturn(s,"blair",reading(direction)));
      expect(actual.preferredId).toBe(rival.visitOutcomes![direction].preferredId);
      expect(actual.candidates.find(c => c.id === "blair")!.standing).toBe(rival.visitOutcomes![direction].standing);
    }
    expect(assessTrialCandidateCases(s,"RB",[...pair, {id:"third",name:"Third"}]).candidates.every(c => !c.visitOutcomes)).toBe(true);
    expect(s).toEqual(prior);
  });
  it("allows corroboration to break a close call and a poor return to move it the other way", () => {
    const base = state(watch("ash",[11,14]),watch("blair",[11,14]));
    expect(assess(base).preferredId).toBeUndefined();
    const confirms = withReturn(base,"blair",reading("supports"));
    expect(assess(confirms)).toMatchObject({preferredId:"blair", priorPreferredId:undefined, changed:true});
    expect(assess(confirms).candidates[0]).toMatchObject({id:"blair",standing:"strong",priorStanding:"supported"});
    const weak = withReturn(base,"blair",reading("concerns"));
    expect(assess(weak).preferredId).toBe("ash");
    expect(assess(weak).candidates[1].standing).toBe("concern");
    expect(orderTrialCandidates(weak,"RB",pair,p=>p.id)).toEqual(pair);
    expect(orderTrialCandidates(confirms,"RB",pair,p=>p.id)).toEqual([pair[1],pair[0]]);
  });
  it("holds an opposed pair of direct observations open while leaving other eligible players selectable", () => {
    const first = { ...watch("ash",[11,14]),rolePassage:{position:"RB" as const, route:0 as const, minute:15, completed:false} };
    const base = state(first,watch("blair",[8,11]));
    const opposed = withReturn(base,"ash",reading("supports"));
    expect(assess(opposed).candidates.find(c=>c.id==="ash")).toMatchObject({standing:"mixed",priorStanding:"concern"});
    expect(assess(opposed).preferredId).toBeUndefined();
    expect(assess(opposed).candidates).toHaveLength(2);
  });
  it("abstains on quiet, out-of-role, future, copied, uncited or unsigned legacy returns", () => {
    const base = state(watch("ash",[11,14]),watch("blair",[11,14]));
    const onFile = Object.values(base.observations)[1];
    for (const candidate of [
      withReturn(base,"blair",reading()),
      withReturn(base,"blair",reading("supports"),"chanceCreation"),
      withReturn(base,"blair",{...reading("supports"),week:7}),
      withReturn(base,"blair",{...reading("supports",onFile.matchId),commissionedFrom:onFile.id}),
      withReturn(base,"blair",{...reading("supports"),evidenceId:undefined}),
    ]) {
      expect(assess(candidate).preferredId).toBeUndefined();
      expect(assess(candidate).changed).toBe(false);
    }
    const observedOnly = withReturn(base,"blair",{...reading(),detail:"Two tackles and an interception."},"defensiveIntervention");
    expect(assess(observedOnly).candidates[1].standing).toBe("supported");
  });
  it("preserves an independently observed action when its return question was unrelated or inconclusive", () => {
    const event = { ...watch("ash",[10,13],"game-two"),week:3,rolePassage:{position:"RB" as const,route:1 as const,minute:42,completed:true} };
    const base = state(event,watch("blair",[8,11]));
    for (const q of ["chanceCreation","trial-RB"] as const) {
      const quiet = withReturn(base,"ash",{...reading(),evidenceId:undefined},q);
      expect(assess(quiet).preferredId).toBe("ash");
      expect(assess(quiet).priorPreferredId).toBe("ash");
      expect(assess(quiet).changed).toBe(false);
    }
  });
  it("tolerates incomplete old passages and estimates without a valid known range", () => {
    const damaged = {...watch("blair",[11,99]),rolePassage:{position:"RB",route:7,minute:38}} as unknown as Observation;
    expect(assess(state(watch("ash",[8,11]),damaged)).preferredId).toBeUndefined();
  });
  it("counts one physical match once across question history, a filed watch and a forwarded copy", () => {
    const event = {...watch("blair",[11,14],"match:sum"), week:3, rolePassage:{position:"RB" as const,route:0 as const,minute:32,completed:true}};
    const r = {...reading("supports","sum"),evidenceId:event.id};
    const base=state(watch("ash",[8,11]),event);
    let result=withReturn(base,"blair",r,"defensiveIntervention");
    result=withReturn(result,"blair",{...r,sourceId:"colleague",footballSourceId:"fixture:sum"});
    const b=assess(result).candidates[0];
    expect(b).toMatchObject({id:"blair",standing:"supported",priorStanding:"open"});
    expect(b.returns).toHaveLength(1);
    expect(b.returns[0].specificity).toBe("role");
    const cited=trialComparisonEvidence(result,"blair","RB").find(x=>x.kind==="return");
    expect(cited?.sourceId).toBe(trialReturnCitationId(b.returns[0].question,b.returns[0].reading));
  });
  it("rejects a conflicting retained notebook citation, including its embedded role passage", () => {
    const fixture = "later-fixture";
    const own = { ...watch("blair",[11,14],fixture),week:3 };
    const receipt = { ...reading("supports",fixture),evidenceId:own.id,
      rolePassage:{position:"RB" as const,minute:49,route:1 as const,completed:true} };
    const base = state(watch("ash",[11,14]),watch("blair",[11,14]));
    for (const invalid of [
      {...own,playerId:"ash"}, {...own,scoutId:"another-scout"}, {...own,week:1}, {...own,season:0},
      {...own,matchId:"another-match"},{...own,matchId:"another-match",watchSourceId:fixture},{...own,context:"databaseQuery" as const},{...own,id:"different-observation"}
    ]) {
      const s = withReturn({...base,observations:{...base.observations,[own.id]:invalid}},"blair",receipt);
      expect(assess(s).candidates.find(c=>c.id==="blair")?.returns).toEqual([]);
      expect(trialComparisonEvidence(s,"blair","RB").some(e=>e.kind==="return")).toBe(false);
    }
    const authenticated = withReturn({...base,observations:{...base.observations,[own.id]:own}},"blair",receipt);
    // A real return is still available after old observations are compacted.
    expect(assess(authenticated).preferredId).toBe("blair");
    expect(assess(withReturn(base,"blair",receipt)).preferredId).toBe("blair");
  });
  it("lets a colleague's exact timed contest distinguish a positional brief, including from an adjacent question", () => {
    const trial = {...reading("supports"),observer:"Jo Small",rolePassage:{position:"RB" as const,minute:49,route:1 as const,completed:true}};
    const base = state(watch("ash",[11,14]),watch("blair",[11,14]));
    const changed = assess(withReturn(base,"ash",trial,"defensiveIntervention"));
    expect(changed.preferredId).toBe("ash");
    expect(changed.candidates[0].returns[0]).toMatchObject({specificity:"role",reading:{observer:"Jo Small"}});
  });
  it("keeps a strong established role case ahead of a thin adjacent question", () => {
    const direct = {...watch("ash",[11,14]),rolePassage:{position:"RB" as const,route:1 as const,minute:42,completed:true}};
    const base = withReturn(state(direct,watch("blair",[8,11])),"ash",reading("supports","ash-two"));
    const noisy = withReturn(base,"blair",reading("supports"),"defensiveIntervention");
    expect(assess(noisy).preferredId).toBe("ash");
    expect(assess(noisy).candidates[1].standing).toBe("supported");
  });
});
