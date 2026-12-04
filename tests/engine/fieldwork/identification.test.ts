import { describe, expect, it } from "vitest";
import type { GameState, ReflectionJournalEntry } from "@/engine/core/types";
import { fieldIdentitySources, identifyFieldShirt } from "@/engine/fieldwork/identification";

function career(): GameState {
  const mark = { id:"marked", contextual:true, factId:"fact", playerId:"shirt:3", phaseIndex:1, description:"Away 3 screened the pass." };
  const entry = {id:"visit", week:1, season:1, playerIds:[], fieldworkRoster:[], eyeTestMarks:[mark],
    fieldSources:{ ground:{country:"England", publishedSheet:"County tournament programme"} },
    fieldIdentityIndex:{"ground#3":"alex"},
    fieldAccounts:[{sourceId:"ground",factId:"fact",phaseIndex:1,subject:{alias:3,label:"Away 3"}}]} as unknown as ReflectionJournalEntry;
  return {currentWeek:2,currentSeason:1, players:{alex:{id:"alex",firstName:"Alex",lastName:"Reed"}},
    unsignedYouth:{}, retiredPlayers:{}, contacts:{local:{id:"local",name:"Kelly",country:"England",relationship:60,knownPlayerIds:["alex"]}},
    reflectionJournal:{visit:entry}} as unknown as GameState;
}
describe("identifying only the shirt a scout filed", () => {
  it("retains the original wording and binds the named lead to the independent dated source once", () => {
    const before=career(), after=identifyFieldShirt(before,"visit","marked","sheet"), entry=after.reflectionJournal.visit;
    expect(entry.eyeTestMarks).toEqual(before.reflectionJournal.visit.eyeTestMarks);
    expect(entry.fieldworkRoster).toEqual(["alex"]);
    expect(entry.fieldIdentifications).toEqual([expect.objectContaining({markId:"marked",source:"sheet",
      date:{season:1,week:2},confirmed:{playerId:"alex",name:"Alex Reed"}})]);
    expect(identifyFieldShirt(after,"visit","marked","sheet")).toBe(after);
  });
  it("offers the same sources for an unknown bib and an actual player and closes an unsupported enquiry", () => {
    const known=career(), anonymous=career();
    anonymous.reflectionJournal.visit.fieldIdentityIndex={};
    const options = (s: GameState) => fieldIdentitySources(s,s.reflectionJournal.visit,"marked");
    expect(options(anonymous)).toEqual(options(known));
    const after=identifyFieldShirt(anonymous,"visit","marked","local");
    expect(after.reflectionJournal.visit.fieldworkRoster).toEqual([]);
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
