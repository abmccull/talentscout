import { describe, expect, it, vi } from "vitest";
import { FIELDWORK_BRIEFS, FIELDWORK_PROBLEMS, describeFieldworkIncident, getFieldworkProblem, isFieldworkIncident, resolveFieldworkIncident } from "@/engine/fieldwork/incidents";
import type { FieldworkInput } from "@/engine/fieldwork/incidents";
import { FIELDWORK_MATCHUPS } from "@/engine/fieldwork/tacticalMatchups";
import { fieldworkInvolvement } from "@/engine/fieldwork/fixtureIncidents";
import { rolePassageAnswers } from "@/engine/match/rolePassages";
import { rateSimulatedAppearances } from "@/engine/match/ratings";
import { starter } from "@/engine/match/simulatedEvents";
import { generatePlayer } from "@/engine/players/generation";
import { createRNG } from "@/engine/rng";
import type { Position } from "@/engine/core/types";

const slots: Position[] = ["GK","CB","CB","LB","RB","CDM","CM","CAM","LW","RW","ST"];
const participants = (side: string) => slots.map((position,i) => ({id:side+i,position}));
function visit(position: Position, spell: number, format: FieldworkInput["format"]="eleven"): FieldworkInput {
  return {actor:{id:"subject",position},partners:participants("home"),opponents:participants("away"),
    sourceId:"club opening fixture",spell,format,own:{formation:["3-4-2-1","4-4-2","4-2-3-1"][spell%3]},
    opposition:{formation:["3-5-2","4-3-3","4-4-2"][spell%3]}};
}

describe("football incidents", () => {
  it("counts actual contests without counting a shot again when it was a goal", () => {
    expect(fieldworkInvolvement({cleanSheet:true})).toBe(0);
    expect(fieldworkInvolvement({goals:1,shots:3,assists:1,keyPasses:2,aerialDuelsWon:1})).toBe(6);
  });
  it("reaches all 80 legal positional problems and both distinct recorded outcomes", () => {
    expect(FIELDWORK_BRIEFS).toHaveLength(40);
    expect(FIELDWORK_PROBLEMS).toHaveLength(80);
    expect(FIELDWORK_MATCHUPS).toHaveLength(8);
    const reached = new Set<string>();
    const signatures = new Set<string>();
    for (const p of FIELDWORK_PROBLEMS) signatures.add([p.opening,p.partner,p.opponent].join("|"));
    expect(signatures.size).toBe(80);
    for (const position of new Set(slots)) {
      expect(FIELDWORK_PROBLEMS.filter(p=>p.position===position)).toHaveLength(8);
      for(let spell=0;spell<800;spell++) {
        const incident=resolveFieldworkIncident(visit(position,spell))!;
        expect(isFieldworkIncident(incident)).toBe(true);
        reached.add(incident.problemId+"-"+incident.resolution);
      }
    }
    expect(reached.size).toBe(160);
  });

  it("keeps optional alternatives, hidden attributes and private identities out of accounts", () => {
    const input=visit("CDM", 51);
    const incident=resolveFieldworkIncident(input)!;
    expect(resolveFieldworkIncident({...input,partners:[...input.partners].reverse(),opponents:[...input.opponents].reverse()})).toEqual(incident);
    const p=getFieldworkProblem(incident.problemId)!;
    const perspectives=["actor","partner","opponent","wide"] as const;
    expect(new Set(perspectives.map(v=>describeFieldworkIncident(incident,v))).size).toBe(4);
    for(const vantage of perspectives){
      const text=describeFieldworkIncident(incident,vantage);
      expect(text).not.toContain(p.resolutions[1-incident.resolution].decision);
      expect(text).not.toContain(incident.opponentId);
    }
    const wide=describeFieldworkIncident(incident,"wide");
    expect(wide).not.toContain(p.resolutions[incident.resolution].decision);
    expect(wide).not.toContain(p.partner);
    expect(wide).not.toContain(p.opponent);
    expect(resolveFieldworkIncident({...input,opponents:[]})).toBeUndefined();
    expect(isFieldworkIncident({...incident,partnerId:incident.actorId})).toBe(false);
    const changed={...input.actor,attributes:{injuryProneness:20,bigGameTemperament:20}};
    expect(resolveFieldworkIncident({...input,actor:changed})).toEqual(incident);
    expect(rolePassageAnswers({minute:51,position:"CDM",route:0,completed:incident.resolution===0,fieldwork:incident},p.briefId)).toBe(true);
  });

  it("respects court rules and never infers a system from the surface", () => {
    const complete=visit("ST",1,"futsal");
    const systemJobs=new Set(["futsal-pivot-st","futsal-rotation-st","futsal-isolation-st"]);
    function observedCourtSystem(formation:string) {
      return new Set(Array.from({length:60},(_,spell)=>resolveFieldworkIncident({...complete,spell,own:{formation}})?.problemId)
        .filter(id=>id && systemJobs.has(id)));
    }
    for(const [shape,id] of [["3-1","pivot"],["4-0","rotation"],["2-2","isolation"]]) {
      expect(observedCourtSystem(shape)).toEqual(new Set(["futsal-"+id+"-st"]));
    }
    const informal=resolveFieldworkIncident({...complete,format:"informal"})!;
    expect(observedCourtSystem("4-3-3").size).toBe(1);
    expect(informal.problemId).toMatch(/^local-/);
    expect(FIELDWORK_PROBLEMS.some(p=>p.system && p.formats.includes("informal"))).toBe(false);
  });

  it("preserves every prior grade, stat, result input and random draw while recording only present participants", () => {
    const lineup=(side:string)=>slots.map((position,index)=>starter(generatePlayer(createRNG(side+index),
      {position,clubId:side,ageRange:[18,24],abilityRange:[70,110],nationality:"English"})));
    const home=lineup("home"), away=lineup("away");
    home[1].left=15; home[1].dismissed=true;
    const oldRng=createRNG("proof"), newRng=createRNG("proof");
    const old=rateSimulatedAppearances(oldRng,home,away,0,0,[],"physical-source");
    const current=rateSimulatedAppearances(newRng,home,away,0,0,[],"physical-source",{}, {
      home:{formation:"4-3-3"},away:{formation:"4-4-2"},occupiedMinutes:[15,30,45,60,75],
    });
    expect(newRng.next()).toBe(oldRng.next());
    const recorded=Object.values(current).flatMap(r=>r.fieldworkPassage?[r.fieldworkPassage]:[]);
    expect(recorded.length).toBeGreaterThan(2);
    const occupied=new Set([15,30,45,60,75,...Object.values(old).flatMap(r=>r.rolePassage?[r.rolePassage.minute]:[])]);
    for(const passage of recorded){
      expect(occupied.has(passage.minute)).toBe(false);
      occupied.add(passage.minute);
      const f=passage.fieldwork!;
      for(const id of [f.actorId,f.partnerId,f.opponentId]) {
        const appearance=[...home,...away].find(a=>a.player.id===id)!;
        expect(appearance.entered).toBeLessThan(passage.minute);
        expect(passage.minute).toBeLessThanOrEqual(appearance.left-(appearance.dismissed?1:0));
      }
    }
    const stripped=Object.fromEntries(Object.entries(current).map(([k,r])=>{
      const {fieldworkPassage: extra,...original}=r; void extra; return [k,original];
    }));
    expect(stripped).toEqual(old);
    vi.stubEnv("NEXT_PUBLIC_FIELDWORK_WRITES","false");
    try {
      const paused=rateSimulatedAppearances(createRNG("proof"),home,away,0,0,[],"physical-source",{},
        {home:{},away:{},occupiedMinutes:[]});
      expect(paused).toEqual(old);
      expect(describeFieldworkIncident(recorded[0].fieldwork!,"actor")).toContain(getFieldworkProblem(recorded[0].fieldwork!.problemId)!.opening);
    } finally {vi.unstubAllEnvs();}
  });
});
