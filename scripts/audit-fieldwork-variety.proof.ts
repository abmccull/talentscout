import "fake-indexeddb/auto";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { useGameStore } from "@/stores/gameStore";
import { advanceWeek, processWeeklyTick } from "@/engine/core/gameLoop";
import { compactCompletedSeasonHistory } from "@/engine/core/weeklySimulationPipeline";
import { refreshCulturalCalendarState } from "@/engine/world/culturalCalendarState";
import { processWeeklySeasonRollover } from "@/stores/actions/weeklySeasonRollover";
import { generateMatchPhases } from "@/engine/match/phases";
import { witnessOfficialSpell } from "@/engine/match/officialFieldwork";
import { getFieldworkProblem } from "@/engine/fieldwork/incidents";
import { fieldworkInvolvement } from "@/engine/fieldwork/fixtureIncidents";
import { createRNG } from "@/engine/rng";
import type { GameState, Position } from "@/engine/core/types";
import type { OfficialFixture } from "@/engine/core/weekly/types";

const positions: Position[] = ["GK","CB","LB","RB","CDM","CM","CAM","LW","RW","ST"];
const countries = ["england","germany","brazil"] as const;
const family = process.env.FIELDWORK_SAMPLE === "reserve" ? "fieldwork-specialist-reserve-v1" : "fieldwork-specialist-qualification-v1";
const firstTwelveOnly = process.env.FIELDWORK_SAMPLE === "pairedFirst12";
const seeds = countries.flatMap(country => Array.from({length: 10}, (_, i) => ({ country,
  seed: family + "/" + country + "/" + String(i + 1).padStart(2, "0") })));
const shard = Number(process.env.FIELDWORK_SHARD ?? 0);
const shards = Number(process.env.FIELDWORK_SHARDS ?? 1);
const output = process.env.FIELDWORK_AUDIT_OUTPUT;
if (!output || !Number.isInteger(shard) || !Number.isInteger(shards) || shard < 0 || shard >= shards) {
  throw new Error("Supply a local FIELDWORK_AUDIT_OUTPUT and a valid zero-based shard.");
}
mkdirSync(output, {recursive:true});

function observe(state: GameState, fixture: OfficialFixture, histories: Map<string, string[][]>) {
  const ratings = Object.values(fixture.playerRatings);
  const participants = (side: "home" | "away", started: boolean) => ratings.filter(r => r.fixtureSide === side
    && Boolean(r.started) === started).map(r => state.players[r.playerId]).filter(Boolean);
  const phases = generateMatchPhases(createRNG(state.seed + "-match-" + fixture.id), {
    fixture, weather: fixture.weather, homePlayers: participants("home", true), awayPlayers: participants("away", true),
    homeBench: participants("home", false), awayBench: participants("away", false),
    official: { ...fixture.officialEvents, scorers: fixture.scorers ?? [], ratings: fixture.playerRatings },
  });
  const policies = [];
  for (const position of ["general", ...positions] as const) {
    // Choose only by the published starting slot and stable person ID, before reading a single incident.
    const candidates = position === "general" ? [] : ratings.filter(r => r.started && r.fixturePosition === position)
      .sort((a,b) => a.playerId.localeCompare(b.playerId));
    if (position !== "general" && !candidates.length) continue;
    const subject = candidates[0]?.playerId ?? null;
    const history = histories.get(position) ?? [];
    const recent = new Set(history.slice(-3).flat());
    const seen: string[] = [];
    let eligibleSelections = 0, freshSelections = 0;
    let offersTwo = false;
    for (const [index, phase] of phases.entries()) {
      const view = witnessOfficialSpell(fixture.id,index,phase,subject,state.players,recent);
      const actorProblems = phase.events.map(event => event.rolePassage?.fieldwork)
        .filter(incident => incident && (!subject || incident.actorId === subject));
      const available = new Set(actorProblems.map(incident => incident!.problemId));
      const showed = view.accounts.filter(a => a.problemId && (!subject || a.vantage === "actor"));
      const picked = showed.map(a => a.problemId!);
      // A two-slot wide window is evaluated one slot at a time. Exhausting the fresh options makes later repetition legitimate.
      for (const id of picked) {
        if ([...available].some(p => !recent.has(p))) {
          eligibleSelections++;
          if (!recent.has(id)) freshSelections++;
        }
        available.delete(id);
      }
      seen.push(...picked);
      // Two people whose distinct jobs have appeared can legitimately be followed into the next spell.
      if (index < phases.length - 1 && view.accounts.some(a => a.problemId && a.people.length >= 2)) offersTwo = true;
    }
    history.push([...new Set(seen)]);
    histories.set(position, history.slice(-3));
    policies.push({position, subject, roleClub: subject ? state.players[subject]?.clubId : null,
      ...(subject && {minutes:fixture.playerRatings[subject].minutesPlayed ?? 90,involvement:fieldworkInvolvement(fixture.playerRatings[subject].stats)}),
      seen, briefs:[...new Set(seen.map(id => getFieldworkProblem(id)?.briefId))],
      eligibleSelections, freshSelections, offersTwo});
  }
  return {fixtureId:fixture.id, home:fixture.homeClubId, away:fixture.awayClubId, season:state.currentSeason, week:state.currentWeek, policies};
}

for (const [i, {country,seed}] of seeds.entries()) if (i % shards === shard) {
  it("plays five seasons of " + seed, async () => {
    await useGameStore.getState().startNewGame({scoutFirstName:"Sam", scoutLastName:"Field", scoutAge:32,
      specialization:"firstTeam", difficulty:"normal", worldSeed:seed, selectedCountries:[country], startingCountry:country,
      openingMode:"desk", skillAllocations:{technicalEye:2, psychologicalRead:2, playerJudgment:2, potentialAssessment:2}});
    let state = useGameStore.getState().gameState!;
    const league = Object.values(state.leagues).filter(l => l.country.toLowerCase() === country && l.coverageTier === "full")
      .sort((a,b) => a.tier-b.tier || a.id.localeCompare(b.id))[0];
    expect(league?.clubIds.length).toBeGreaterThan(1);
    const clubId = [...league.clubIds].sort()[i % league.clubIds.length];
    const histories = new Map<string,string[][]>();
    const visits = [];
    let developed=0, intakes=0, transfers=0, weeks=0;
    const firstSeason=state.currentSeason;
    while (state.currentSeason < firstSeason+5) {
      const before = state;
      const {currentSeason,currentWeek}=before;
      const tick = processWeeklyTick(before,createRNG(seed+"-s"+currentSeason+"-w"+currentWeek));
      const match = tick.fixturesPlayed.filter((f): f is OfficialFixture => Boolean(f.officialEvents && f.playerRatings)
        && (f.homeClubId===clubId || f.awayClubId===clubId)).sort((a,b)=>a.id.localeCompare(b.id))[0];
      if(match) visits.push(observe(before,match,histories));
      developed += tick.playerDevelopment.filter(d=>d.abilityChange!==0).length;
      transfers += tick.transfers.length;
      state=advanceWeek(before,tick);
      if(tick.endOfSeasonTriggered) {
        const rolled=processWeeklySeasonRollover({state,beforeTick:before,sourceState:before,endOfSeasonTriggered:true,predictionAccuracyBonus:0}).state;
        intakes+=Object.keys(rolled.players).filter(id=>!state.players[id]).length;
        state=compactCompletedSeasonHistory(before,{...rolled,culturalCalendarState:refreshCulturalCalendarState(rolled)});
        console.info(seed,"season",currentSeason,"visits",visits.length);
      }
      if (++weeks>310) throw Error("Calendar did not roll over");
      if (firstTwelveOnly && visits.filter(v=>v.policies.some(p=>p.position==="ST")).length>=12) break;
    }
    expect(visits.length).toBeGreaterThanOrEqual(12);
    const file=join(output!,"world-"+String(i+1).padStart(2,"0")+".json");
    writeFileSync(file+".tmp",JSON.stringify({seed,country,clubId,firstSeason,weeks,developed,intakes,transfers,firstTwelveOnly,visits}));
    renameSync(file+".tmp",file);
  });
}
