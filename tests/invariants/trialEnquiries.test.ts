import { describe, expect, it } from "vitest";
import type { Contact, GameState, Scout, UnsignedYouth } from "@/engine/core/types";
import type { GoalkeeperMandate } from "@/engine/core/types/goalkeeperMandate";
import { createWeekSchedule } from "@/engine/core/calendar";
import { initializeFinances } from "@/engine/finance/expenses";
import { askTrialEnquiry, trialEnquiryOptions, trialEnquiryReceipts } from "@/engine/finance/trialEnquiries";
import { validTrialEnquiries } from "@/engine/finance/trialEnquiryRecords";
import { placementFamilyPriority } from "@/engine/youth/placementFamilyPriority";
import { buildAbstractCompetitionHarness, minimalGameState } from "./abstractCompetitionHarness";

const client = "abstract-b", owner = "abstract-a", candidate = owner + "-8";
function world() {
  const w = buildAbstractCompetitionHarness();
  const scout = { id:"scout", careerPath:"independent", careerTier:1 } as Scout;
  const finances = initializeFinances(scout, "independent", "normal");
  finances.seniorScoutingCall = {id:"call", kind:"openVacancy", clubId:client, position:"LW", playerId:candidate,
    sourceClubId:owner, opened:{season:1,week:1}, expires:{season:1,week:6}, fixtureIds:[],
    playersAtPosition:[client+"-8"], reason:"Left winger needed"};
  return minimalGameState({...w, seed:"call", currentSeason:1, currentWeek:1, scout, finances, schedule:createWeekSchedule(1,1),
    reports:{}, observations:{}, contacts:{}, managerProfiles:{}, playerMovementHistory:[]});
}
function trustedAgent(state: GameState, playerId: string): Contact {
  return {id:"Inez",name:"Inez Rosa",type:"agent",organization:"Independent",relationship:100,
    reliability:82,knownPlayerIds:[playerId],lastInteractionAt:{week:state.currentWeek,season:state.currentSeason}};
}

describe("the scout's one weekly pre-trial call", () => {
  it("loads genuine dated answers and rejects a forged loan indication or duplicate weekly call", () => {
    const x = askTrialEnquiry(world(),"call",candidate,"director");
    const row = trialEnquiryReceipts(x,"call",candidate)[0];
    expect(validTrialEnquiries(x.trialEnquiries)).toBe(true);
    expect(validTrialEnquiries({[row.id]:{...row,loanInterest:"competeToStart"}})).toBe(false);
    expect(validTrialEnquiries({...x.trialEnquiries,repeat:{...row,id:"repeat"}})).toBe(false);
    expect(validTrialEnquiries({[row.id]:{...row,week:0}})).toBe(false);
  });

  it("records the director's dated warning while the trial is still available", () => {
    const s = world();
    s.clubs[client] = { ...s.clubs[client], budget:0, weeklyWageBudget:100 };
    const x = askTrialEnquiry(s,"call",candidate,"director");
    expect(trialEnquiryReceipts(x,"call",candidate)).toMatchObject([{topic:"director", reason:"budget",signal:"concern",season:1,week:1,cost:0}]);
    expect(x.finances!.seniorScoutingCall?.nominationId).toBeUndefined();
    expect(x.finances!.balance).toBe(s.finances!.balance);
    expect(askTrialEnquiry(x,"call",candidate,"availability")).toBe(x);
    expect(askTrialEnquiry(x,"call",candidate,"director")).toBe(x);
    expect(trialEnquiryOptions(x,"call",candidate).every(o => !!o.restriction)).toBe(true);
    expect(trialEnquiryReceipts(JSON.parse(JSON.stringify(x)),"call",candidate)).toEqual(trialEnquiryReceipts(x,"call",candidate));
    const later = {...x,currentWeek:2};
    expect(trialEnquiryOptions(later,"call",candidate).some(o=>!o.restriction)).toBe(true);
    const closed = {...later, finances:{...later.finances!, seniorScoutingCall:{...later.finances!.seniorScoutingCall!,nominationId:"used"}}};
    expect(askTrialEnquiry(closed,"call",candidate,"availability")).toBe(closed);
    expect(trialEnquiryReceipts(closed,"call",candidate)).toHaveLength(1);
  });

  it("prices a local introduction, honours a real contact and accounts for a wasted call", () => {
    const s = world(), contact = trustedAgent(s,candidate);
    const agency = {...s,contacts:{Inez:contact}};
    const warm = askTrialEnquiry(agency,"call",candidate,"representative");
    expect(trialEnquiryReceipts(warm,"call",candidate)[0]).toMatchObject({cost:0,source:expect.stringContaining("Inez Rosa"),reason:"role"});
    const cold = {...s,contacts:{Inez:{...contact,dormant:true}}};
    const missed = Array.from({length:30},(_,i)=>askTrialEnquiry({...cold,seed:"miss-"+i},"call",candidate,"representative"))
      .find(next=>trialEnquiryReceipts(next,"call",candidate)[0].signal === "unconfirmed")!;
    const receipt = trialEnquiryReceipts(missed,"call",candidate)[0];
    expect(receipt.reason).toBe("unknown");
    expect(receipt.source).not.toContain("Inez");
    expect(missed.finances!.balance).toBe(s.finances!.balance - 15);
    expect(missed.finances!.transactions.filter(t=>t.referenceId === receipt.id)).toMatchObject([{amount:-15,category:"operatingCost"}]);
    expect(askTrialEnquiry(missed,"call",candidate,"representative")).toBe(missed);
    expect(trialEnquiryOptions({...s,finances:{...s.finances!,balance:-1}},"call",candidate)
      .map(o=>Boolean(o.restriction))).toEqual([false,true,true]);
  });

  it("keeps the trial call spent after the owner approaches another club and closes that case", () => {
    const s = world();
    const date = {season:1, week:1};
    s.prospectBacking = { past: {
      id:"past", playerId:candidate, playerName:"Trialist", clubId:client, clubName:s.clubs[client].name,
      reportId:"report", position:"LB", opened:date, expires:{season:1,week:12}, blocker:"budget",
      originalReason:"The director could not fund the move.", status:"closed",
      history:[{kind:"approach", date, clubId:owner, cost:0, text:"Called a known director."}],
    } };
    const reloaded: GameState = JSON.parse(JSON.stringify(s));
    expect(askTrialEnquiry(reloaded,"call",candidate,"director")).toBe(reloaded);
    expect(trialEnquiryOptions(reloaded,"call",candidate)[0].restriction).toContain(s.clubs[owner].name);
    expect(askTrialEnquiry({...reloaded,currentWeek:2},"call",candidate,"director").trialEnquiries).toBeDefined();
  });

  it("rejects an unknown, wrong vacancy, employee, or prospect reserved for another client before ringing", () => {
    const s = world();
    expect(askTrialEnquiry(s,"other",candidate,"director")).toBe(s);
    expect(askTrialEnquiry(s,"call",owner+"-7","director")).toBe(s);
    const insider = {...s,scout:{...s.scout,currentClubId:client}};
    expect(askTrialEnquiry(insider,"call",candidate,"director")).toBe(insider);
    const confidential = {...s,reports:{secret:{id:"secret",playerId:candidate,scoutId:s.scout.id,submittedSeason:1,submittedWeek:1,
      intendedClubId:"other", conviction:"recommend" as const, attributeAssessments:[],strengths:[],weaknesses:[],
      estimatedValue:0,qualityScore:75,summary:"Commissioned observation."}}};
    expect(askTrialEnquiry(confidential,"call",candidate,"director")).toBe(confidential);
    const late = {...s,currentWeek:7};
    expect(askTrialEnquiry(late,"call",candidate,"director")).toBe(late);
  });

  it("routes unsigned youth through the family and carries its actual offer priority", () => {
    const s = world(), player = {...s.players[candidate],age:15,position:"GK" as const,clubId:"",contractClubId:undefined};
    const youth: UnsignedYouth = {id:"youth",player,visibility:15,buzzLevel:0,discoveredBy:[s.scout.id],regionId:"local",country:"england",
      venueAppearances:["schoolMatch"],generatedSeason:1,placed:false,retired:false};
    const prospect = {playerId:candidate,youthId:youth.id,name:"Young keeper",position:"GK" as const};
    const mandate: GoalkeeperMandate = {id:"academy",clubId:client,country:"england",season:1,openingWeek:1,deadlineWeek:5,closingWeek:8,
      keeper:prospect,winger:{...prospect,playerId:"winger"},initialKeeperIds:[],academyKeeperIds:[],visits:[],status:"accepted",vacancy:"expected",
      assessmentFee:100,reservedExpenses:60,history:[]};
    const state = {...s,finances:{...s.finances!,seniorScoutingCall:undefined,goalkeeperMandate:mandate},unsignedYouth:{youth},
      contacts:{local:{...trustedAgent(s,candidate),type:"schoolCoach" as const}}};
    const x = askTrialEnquiry(state,"academy",candidate,"representative");
    const receipt = trialEnquiryReceipts(x,"academy", candidate)[0];
    expect(receipt).toMatchObject({reason:"family",cost:0,source:expect.stringContaining("family")});
    const expected = {minutes:"games",home:"close to home",coaching:"coaching"};
    expect(receipt.detail).toContain(expected[placementFamilyPriority(s.seed,candidate)]);
    expect(x.finances!.goalkeeperMandate?.advice).toBeUndefined();
  });
});
