import { describe, expect, it } from "vitest";
import type { GameState, ReflectionJournalEntry } from "@/engine/core/types";
import { fieldIdentitySources, identifyFieldShirt } from "@/engine/fieldwork/identification";

import { availableReportEvidence } from "@/engine/reports/bookedFieldEvidence";
import { restoreConfirmedFieldNotes } from "@/engine/fieldwork/confirmedNotes";

function career(): GameState {
  const mark = { id:"marked", contextual:true, factId:"fact", playerId:"shirt:3", phaseIndex:1, supported:[], interpretation:"noConclusion", confidence:"tentative", reaction:"needs_more_data", nextTest:"", frameIndex:0, clipId:"ground/1", description:"Away 3 screened the pass." };
  const entry = {id:"visit", sessionId:"visit", activityType:"schoolMatch", week:1, season:1, playerIds:[], fieldworkRoster:[], eyeTestMarks:[mark],
    fieldSources:{ ground:{country:"England", publishedSheet:"County tournament programme"} },
    fieldIdentityIndex:{"ground#3":"alex"},
    fieldAccounts:[{sourceId:"ground",factId:"fact",phaseIndex:1,minute:27,subject:{alias:3,label:"Away 3"}}]} as unknown as ReflectionJournalEntry;
  return {scout:{id:"owner"},observations:{},currentWeek:2,currentSeason:1, players:{alex:{id:"alex",firstName:"Alex",lastName:"Reed"}},
    unsignedYouth:{}, retiredPlayers:{}, contacts:{local:{id:"local",name:"Kelly",country:"England",relationship:60,knownPlayerIds:["alex"]}},
    reflectionJournal:{visit:entry}} as unknown as GameState;
}
describe("identifying only the shirt a scout filed", () => {
  it("retains the original wording and binds the named lead to the independent dated source once", () => {
    const before=career(), after=identifyFieldShirt(before,"visit","marked","sheet"), entry=after.reflectionJournal.visit;
    expect(entry.eyeTestMarks).toEqual(before.reflectionJournal.visit.eyeTestMarks);
    expect(entry.fieldworkRoster).toEqual(["alex"]);
    const watch = after.observations["observation:visit:alex"];
    expect(watch).toMatchObject({watchSourceId:"ground", playerId:"alex", week:1, season:1, fieldworkMarkIds:["marked"], attributeReadings:[], flaggedMoments:[]});
    const [card] = availableReportEvidence(after, "alex");
    expect(card).toMatchObject({id:"marked", playerId:"alex", watchSourceId:"ground", minute:27, observedAt:{week:1,season:1}, classification:"noConclusion"});
    expect(card.detail).toContain("season 1, week 2");
    expect(restoreConfirmedFieldNotes(after)).toBe(after);
    const originalReceipt = {...entry.fieldIdentifications![0], notesLinked:undefined};
    const early = {...after, observations:{}, reflectionJournal:{visit:{...entry, evidenceCards:[], observationIds:[], fieldIdentifications:[originalReceipt]}}};
    expect(restoreConfirmedFieldNotes(early)).toEqual(after);
    expect(entry.fieldIdentifications).toEqual([expect.objectContaining({markId:"marked",source:"sheet",
      date:{season:1,week:2},confirmed:{playerId:"alex",name:"Alex Reed"}})]);
    expect(identifyFieldShirt(after,"visit","marked","sheet")).toBe(after);
  });
  it("restores by the saved journal key when an older entry lacks its own id", () => {
    const state = career();
    const { id: _legacyId, ...entry } = state.reflectionJournal.visit;
    const legacy = { ...state, reflectionJournal: { "journal-slot": entry as ReflectionJournalEntry } };
    const identified = identifyFieldShirt(legacy, "journal-slot", "marked", "sheet");
    expect(Object.keys(identified.reflectionJournal)).toEqual(["journal-slot"]);
    const saved = identified.reflectionJournal["journal-slot"];
    const receipt = { ...saved.fieldIdentifications![0], notesLinked: undefined };
    const unlinked = { ...identified, observations: {}, reflectionJournal: { "journal-slot": {
      ...saved, evidenceCards: [], observationIds: [], fieldIdentifications: [receipt],
    } } };
    expect(restoreConfirmedFieldNotes(unlinked)).toEqual(identified);
  });
  it("offers the same sources for an unknown bib and an actual player and closes an unsupported enquiry", () => {
    const known=career(), anonymous=career();
    anonymous.reflectionJournal.visit.fieldIdentityIndex={};
    const options = (s: GameState) => fieldIdentitySources(s,s.reflectionJournal.visit,"marked");
    expect(options(anonymous)).toEqual(options(known));
    const after=identifyFieldShirt(anonymous,"visit","marked","local");
    expect(after.reflectionJournal.visit.fieldworkRoster).toEqual([]);
    expect(availableReportEvidence(after,"alex")).toEqual([]);
    expect(after.observations).toEqual({});
    expect(after.reflectionJournal.visit.fieldIdentifications?.[0].confirmed).toBeUndefined();
    expect(identifyFieldShirt(after,"visit","marked","local")).toBe(after);
    expect(identifyFieldShirt(known,"visit","unknown","sheet")).toBe(known);
  });
  it("requires a lawful active contact to recognise the actual subject", () => {
    const state=career(), entry=state.reflectionJournal.visit;
    delete entry.fieldSources!.ground.publishedSheet;
    state.contacts.local.knownPlayerIds=[];
    expect(identifyFieldShirt(state,"visit","marked","local").reflectionJournal.visit.fieldworkRoster).toEqual([]);
    state.contacts.local.knownPlayerIds=["alex"];
    expect(identifyFieldShirt(state,"visit","marked","local").reflectionJournal.visit.fieldworkRoster).toEqual(["alex"]);
    state.contacts.local.dormant=true;
    expect(identifyFieldShirt(state,"visit","marked","local")).toBe(state);
    expect(identifyFieldShirt(state,"visit","marked","sheet")).toBe(state);
  });
});
