import "fake-indexeddb/auto";
import { writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { describe, expect, it, vi } from "vitest";
import { useGameStore } from "@/stores/gameStore";
import { suggestYouthWeek } from "@/components/game/calendar/suggestYouthWeek";
import { clientFieldworkOffers, fieldworkProspects, fieldworkReports } from "@/engine/finance/clientFieldwork";
import { getScheduledActivityInstances } from "@/engine/core/calendar";
import { getCommissionDisclosureRisk } from "@/engine/youth/caseWork";
import { INTERACTIVE_ACTIVITIES } from "@/engine/observation/types";
import { resolvePlayerDisplayName } from "@/lib/playerResolution";
import { createAutonomousCareerTelemetry, driveAutonomousYouthCareerWeek } from "./autonomousYouthCareerDriver";
import type { ActivityType, GameState, ScoutSkill } from "@/engine/core/types";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }), isSupabaseCloudSaveActive: async () => false,
}));
const store = () => useGameStore.getState();
const game = () => store().gameState!;
const seed = "quality-balance-smoke-discovery-v1-01";

function manageClientBook(acceptJob: boolean) {
  let state = game();
  let job = state.finances?.clientFieldwork?.find(j => j.status === "active");
  if (!job && acceptJob) {
    for (const offer of clientFieldworkOffers(state)) {
      const observations = Object.values(state.observations).filter(o => o.scoutId === state.scout.id);
      const counts = new Map<string, number>();
      for (const o of observations) counts.set(o.playerId, (counts.get(o.playerId) ?? 0) + 1);
      const target = fieldworkProspects(state, offer).sort((a,b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || a.id.localeCompare(b.id))
        .find(p => !getCommissionDisclosureRisk(state, p.id, offer.clubId));
      if (!target) continue;
      store().acceptClientFieldwork(offer.id, target.id);
      state = game();
      job = state.finances?.clientFieldwork?.find(j => j.status === "active");
      if (job) break;
    }
  }
  if (!job) return;
  if (!state.watchlist.includes(job.playerId)) store().toggleWatchlist(job.playerId);
  let filed = fieldworkReports(game(),job)[0];
  if (!filed) {
    const seen = Object.values(state.observations).filter(o => o.playerId === job!.playerId && o.scoutId === state.scout.id);
    const latestWatch = [...seen].sort((a,b)=>b.season-a.season || b.week-a.week || a.id.localeCompare(b.id))[0];
    if (!latestWatch) return;
    store().startReport(job.playerId);
    const name = resolvePlayerDisplayName(state,job.playerId);
    const readings = latestWatch.attributeReadings.slice(0, 2).map(r => r.attribute.replace(/([A-Z])/g," $1").toLowerCase());
    store().submitReport("note", `${name} was observed in season ${latestWatch.season}, week ${latestWatch.week}. I would arrange another watch before recommending a signing.`,
      readings.length ? readings : ["A firsthand observation on file"], ["Repeat the watch in a different context"]);
    filed = fieldworkReports(game(),job)[0];
  }
  if (filed) store().deliverClientFieldwork(filed.id);
}

function totalXp(state: GameState) {
  return Object.entries(state.scout.skills).reduce((sum, [s, rating]) => sum + 5 * rating * (rating-1) + (state.scout.skillXp?.[s as ScoutSkill] ?? 0), 0);
}
async function career(policy: "assisted" | "ordinary") {
  await store().startNewGame({ scoutFirstName:"Casey",scoutLastName:"Vale",scoutAge:24,specialization:"youth",
    difficulty:"normal", worldSeed:seed, selectedCountries:["england"],startingCountry:"england",nationality:"English",
    openingMode:"desk",originId:"academy-apprentice",flawId:"fragile-network",doctrineIds:["evidence-first"],
    skillAllocations:{technicalEye:2,psychologicalRead:2,playerJudgment:2,potentialAssessment:2} });
  const start = game(), initialBalance = start.finances!.balance;
  const telemetry = createAutonomousCareerTelemetry("cautious");
  const weeks = [];
  for (let i=0;i<12;i++) {
    manageClientBook(true);
    const before=game();
    let suggestions=0;
    let activities: ActivityType[] = [];
    await driveAutonomousYouthCareerWeek(telemetry, {
      planWeek: policy === "assisted" ? (state) => {
        const suggested = suggestYouthWeek(state, store().getAvailableCalendarActivities());
        suggestions += suggested.length ? 1 : 0;
        for (const {activity,day} of suggested) store().scheduleActivity(activity,day);
      } : undefined,
      afterSchedule: () => { activities=getScheduledActivityInstances(game().schedule).map(({activity})=>activity.type); },
    });
    manageClientBook(false);
    const next=game();
    expect(next.currentWeek).toBe(before.currentWeek+1);
    const transactions = next.finances!.transactions.filter(t=>t.kind!=="openingBalance");
    expect(initialBalance + transactions.reduce((s,t)=>s+t.amount,0)).toBe(next.finances!.balance);
    weeks.push({week:before.currentWeek, suggestions, activities, interactiveActivities:activities.filter(type=>INTERACTIVE_ACTIVITIES.has(type)).length,
      reports:Object.keys(next.reports).length, observations:Object.keys(next.observations).length, cash:next.finances!.balance,
      cashIn:transactions.filter(t=>t.amount>0).reduce((s,t)=>s+t.amount,0),cashOut:transactions.filter(t=>t.amount<0).reduce((s,t)=>s-t.amount,0),
      earnedXp:totalXp(next)-totalXp(start), delivered:(next.finances!.clientFieldwork??[]).filter(j=>j.status==="delivered").length});
  }
  const final=game(), jobs=final.finances!.clientFieldwork??[];
  const refs=final.finances!.transactions.flatMap(t=>t.referenceId?[t.referenceId]:[]);
  expect(new Set(refs).size).toBe(refs.length);
  expect(initialBalance).toBe(2000);
  return {policy,seed,worldStartWeek:start.currentWeek,worldEndWeek:final.currentWeek,initialBalance,closingBalance:final.finances!.balance,
    incomeByCategory:final.finances!.transactions.filter(t=>t.kind!=="openingBalance" && t.amount>0).reduce<Record<string,number>>((tot,t)=>{const label=t.category ?? t.description;tot[label]=(tot[label]??0)+t.amount;return tot;},{}),
    incomeTransactions:final.finances!.transactions.filter(t=>t.kind!=="openingBalance" && t.amount>0).map(t=>({week:t.week,amount:t.amount,category:t.category,description:t.description,referenceId:t.referenceId})),
    reports:Object.keys(final.reports).length, distinctReportedPlayers:new Set(Object.values(final.reports).map(r=>r.playerId)).size, earnedXp:totalXp(final)-totalXp(start),
    clientWork:jobs.map(j=>({id:j.id,player:j.playerId,fee:j.fee,opened:j.opened,due:j.due,closed:j.closed,status:j.status,reportId:j.reportId})),
    weeks, assertions:{ordinaryTicks:12, weeklyCashReconciled:true, duplicateTransactionRefs:0}};
}

describe.runIf(process.env.SCOUT_ASSISTED_WEEK_OUTPUT)("12-week assisted and ordinary freelance portfolios",()=>{
  it("measures both policies on the same unmodified starting career and explicit client decisions", async()=>{
    const rows=[];
    for(const policy of ["assisted","ordinary"] as const) rows.push(await career(policy));
    await writeFile(process.env.SCOUT_ASSISTED_WEEK_OUTPUT!, JSON.stringify({
      baseCommit:execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),
      seed, method:"Two new normal-difficulty freelance careers with the desk opening on the same seed and starting allocation. Same cautious public driver and explicit decisions on open client business in each arm. The only changed policy is weekly booking. Reports and delivery are submitted by the policy through the normal store. Calendar clicks count only an entire assisted weekly suggestion. No time or fun claims.", rows,
    },null,2)+"\n");
    for (const row of rows) {
      expect(row.reports).toBeGreaterThan(0);
      expect(row.clientWork.some(j=>j.status==="delivered")).toBe(true);
    }
  });
});
