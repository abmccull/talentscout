import { describe, expect, it } from "vitest";
import type { MatchPhase, Player } from "@/engine/core/types";
import type { ObservationSession } from "@/engine/observation/types";
import { revealFieldVisit, type FieldVisitAccount } from "@/engine/fieldwork/account";
import { isFieldVisitAccount } from "@/engine/fieldwork/visitValidation";
import { openingFieldArea } from "@/engine/fieldwork/areas";
import type { FieldworkIncident } from "@/engine/fieldwork/footballTypes";
import { witnessOfficialSpell } from "@/engine/match/officialFieldwork";

const wide: FieldworkIncident = { version:1, actorId:"1", partnerId:"2", opponentId:"3", problemId:"rb-presser-slow-wide-pass", resolution:0 };
const centre = {...wide, problemId:"cm-box-runner-runner-ahead"};
const spell = {minute:18, incidents:[wide, centre]};

describe("watching an area", () => {
  it("admits only an anchored incident and preserves a quiet spell when play is elsewhere", () => {
    const visit:FieldVisitAccount = {version:1, sourceId:"booking", participants:[1,2,3].map((alias) => ({alias, label:"Shirt "+alias, side:alias===3 ? "Away":"Home", shirt:alias})),
      spells:[spell, spell], witnessed:[], nextFocus:null, nextArea:"central"};
    const first = revealFieldVisit({fieldAccount:visit, state:"active", currentPhaseIndex:0} as ObservationSession);
    expect(first.fieldAccount!.witnessed[0].facts[0]).toMatchObject({problemId:centre.problemId, vantage:"wide"});
    expect(isFieldVisitAccount(first.fieldAccount)).toBe(true);
    const next = revealFieldVisit({...first, currentPhaseIndex:1, fieldAccount:{...first.fieldAccount!,nextArea:"box"}});
    expect(next.fieldAccount!.witnessed[1].facts[0].subject).toBeUndefined();
    expect(next.fieldAccount!.witnessed[0]).toEqual(first.fieldAccount!.witnessed[0]);
    expect(next.fieldAccount!.spells).toEqual(visit.spells);
    expect(isFieldVisitAccount({...next.fieldAccount,nextFocus:1})).toBe(false);
    expect(openingFieldArea("local-wide-recovery-cdm")).toBe("wide");
    expect(openingFieldArea("futsal-centre-exchange-st")).toBe("central");
    expect(openingFieldArea("unknown")).toBeUndefined();
  });
  it("keeps named and area evidence eligible while selecting distinct wide problems in a busy spell", () => {
    const actors = Object.fromEntries([1, 2, 3].map(id => [String(id), {id:String(id),firstName:"Player",lastName:String(id)}])) as Record<string, Player>;
    const box = {...wide, problemId:"gk-stopper-screened-shot"};
    const event = (incident: FieldworkIncident, minute:number) => ({playerId:"1", minute, type:"pass", rolePassage:{fieldwork:incident},description:"A pass."});
    const phase = {minute:1,endMinute:20,events:[event(wide,3),event(wide,4),event(centre,5),event(box,6)]} as unknown as MatchPhase;
    const publicView = witnessOfficialSpell("fixture",0,phase,null,actors,new Set(),undefined,[wide.problemId]);
    expect(publicView.accounts.map(a => a.problemId)).toEqual([centre.problemId,box.problemId]);
    expect(witnessOfficialSpell("fixture",0,phase,"1",actors,new Set(),undefined,[wide.problemId]).accounts).toHaveLength(4);
    expect(witnessOfficialSpell("fixture",0,phase,null,actors,new Set(),"wide",[wide.problemId]).accounts).toHaveLength(2);
  });
  it("keeps public fixture events but omits out-of-area tactical detail", () => {
    const players = Object.fromEntries([1,2,3].map(id => [String(id), {id:String(id), firstName:"Player",lastName:String(id)}])) as Record<string,Player>;
    const phase = {minute:1,endMinute:20,events:[wide,centre].map((incident,index)=>({playerId:"1", minute:3+index, type:"pass", rolePassage:{fieldwork:incident}, description:"a pass"}))} as unknown as MatchPhase;
    const goal = {type:"goal", minute:7, playerId:"3",description:"A goal."} as MatchPhase["events"][number];
    const events = {...phase, events:[...phase.events, goal]};
    const result = witnessOfficialSpell("fixture",0,events,null,players,new Set(),"wide");
    expect(result.area).toBe("wide");
    expect(result.accounts.map(f=>f.eventIndex)).toEqual([0,2]);
    expect(witnessOfficialSpell("fixture",0,events,null,players).accounts).toHaveLength(3);
  });
});
