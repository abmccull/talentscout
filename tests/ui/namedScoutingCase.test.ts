import { describe, expect, it } from "vitest";
import type { GameState, ScoutReport } from "@/engine/core/types";
import { namedCaseFacts, weeklyCasePlayer } from "@/engine/reports/namedCaseFacts";
import { reportCirculation } from "@/engine/reports/reportCirculation";

const report = { id: "r1", playerId: "prospect", scoutId: "owner", recommendedAction: "pass", submittedSeason: 1, submittedWeek: 4, intendedClubId: "town" } as ScoutReport;
function career(overrides: Partial<GameState> = {}) {
  return { currentWeek: 4, currentSeason: 1, scout: { id: "owner" }, unsignedYouth: {},
    reports: { r1:report }, players: { prospect: { id:"prospect", clubId:"town", firstName:"Alex", lastName:"Hale" }, hidden:{id:"hidden", firstName:"Kim", lastName:"Lane"} },
    clubs: { town:{name:"Old Town"}, city:{name:"Ridge City"} }, fixtures: {}, ...overrides } as GameState;
}
describe("case circulation at filing and on return", () => {
  it("keeps a named call, an intended audience and an older delivery separate from formal circulation", () => {
    const state = career({ openingCase: {playerId:"prospect", selectedChoiceId:"callClub", clubId:"city"} as GameState["openingCase"],
      reportDeliveries: { prev: { reportId: "old", clubId:"town" } } as unknown as GameState["reportDeliveries"] });
    const receipt = reportCirculation(state, report);
    expect(receipt.disclosure).toContain("Ridge City");
    expect(receipt.recipients).toContain("No delivery");
    expect(receipt.next).toContain("fresh sighting");
    const anon = reportCirculation({...state,openingCase:{...state.openingCase!,clubId:undefined}},report);
    expect(anon.disclosure).toContain("name was not recorded");
    expect(reportCirculation({...state, openingCase:{...state.openingCase!, selectedChoiceId:"verify",sourceContactName:"Coach Lee"}},report).disclosure).toContain("asked Coach Lee");
    expect(reportCirculation({...state, openingCase:{...state.openingCase!, selectedChoiceId:"protect",sourceContactName:"Coach Lee"}},report).disclosure).toContain("between you and Coach Lee");
  });
  it("combines exact delivery, accepted legacy bids and an employer reply without naming an unaccepted bidder", () => {
    const state = career({reportDeliveries:{one:{reportId:"r1",clubId:"city",status:"awaitingDecision"}} as unknown as GameState["reportDeliveries"],
      finances:{reportListings:[{reportId:"r1",status:"active",bids:[{clubId:"city",status:"accepted"},{clubId:"hidden",status:"pending"}]}]} as unknown as GameState["finances"],
      clubResponses:[{reportId:"r1",clubId:"town"}] as GameState["clubResponses"]});
    const receipt = reportCirculation(state,report);
    expect(receipt.recipients).toBe("Ridge City, Old Town");
    expect(receipt.next).toContain("Wait for a reply from Ridge City");
    expect(reportCirculation(career({clubResponses:[{reportId:"r1"}] as GameState["clubResponses"]}),report).recipients).toContain("name was not recorded");
  });
  it("recovers only a known single subject from a weekly priority", () => {
    const state = career();
    expect(weeklyCasePlayer(state,{screen:"reportHistory", reportId:"r1"},["hidden"])?.name).toBe("Alex Hale");
    expect(weeklyCasePlayer(state,{screen:"inbox"},["hidden"])).toBeUndefined();
    expect(weeklyCasePlayer({...state,watchlist:["hidden"]},{screen:"inbox"},["hidden","prospect"])).toBeUndefined();
  });
  it("distinguishes a real booking from a roster fixture and an unbooked opening, including stale dates", () => {
    const state = career({ openingCase:{id:"oc1",playerId:"prospect",sourceContactName:"Coach Lee"} as GameState["openingCase"],
      fixtures:{old:{id:"old-s1",homeClubId:"town",awayClubId:"city",week:2}, new:{id:"new-s1",homeClubId:"city",awayClubId:"town",week:6},
        pastSeason:{id:"past-s2",homeClubId:"town",awayClubId:"city",week:4}} as unknown as GameState["fixtures"] });
    const facts = namedCaseFacts(state,"prospect",report)!;
    expect(facts.source).toContain("Coach Lee");
    expect(facts.fixture).toContain("Ridge City v Old Town · week 6");
    expect(facts.fixture).toContain("unconfirmed");
    expect(facts.deadline).toContain("No active deadline");
    const active = {...report, recommendedAction:"monitor", decisionDeadlineSeason:1, decisionDeadlineWeek:7} as ScoutReport;
    const schedule = {week:4,season:1,completed:false,activities:[null,null,null,{instanceId:"opening-followup-oc1",type:"schoolMatch",targetId:"prospect",description:"Fen Common School",slots:1}]} as GameState["schedule"];
    const booked = namedCaseFacts({...state,schedule},"prospect",active)!;
    expect(booked.fixture).toContain("Booked · Fen Common School · Thursday");
    expect(booked.deadline).toContain("week 7");
    expect(reportCirculation({...state,schedule},active).next).toContain("Attend the booked Thursday visit");
    expect(namedCaseFacts({...state,currentWeek:8,schedule},"prospect",active)?.deadline).toContain("No active deadline");
  });
});
