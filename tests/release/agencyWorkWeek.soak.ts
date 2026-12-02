import "fake-indexeddb/auto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { canScheduleActivity, getScheduledActivityInstances } from "@/engine/core/calendar";
import type { Activity, GameState } from "@/engine/core/types";
import { clientFieldworkOffers, fieldworkProspects, fieldworkReports } from "@/engine/finance/clientFieldwork";
import { ROLE_DEFINITIONS } from "@/engine/players/roles";
import { getPlacementPitchOptions } from "@/engine/youth/placement";
import { useGameStore } from "@/stores/gameStore";
import { collectKnownScoutedPlayers } from "@/components/game/queries/playerDatabaseQuery";
import {
  authorAutonomousReportForPlayer, chooseAutonomousPlacementDestination, createAutonomousCareerTelemetry,
  driveAutonomousYouthCareerWeek,
} from "./autonomousYouthCareerDriver";

vi.mock("@/lib/activeSaveProvider", () => ({
  getActiveSaveProvider: async () => ({ save: async () => undefined }), isSupabaseCloudSaveActive: async () => false,
}));

const store = () => useGameStore.getState();
const game = () => store().gameState!;
const seed = "quality-balance-smoke-discovery-v1-01";
const output = process.env.AGENCY_WEEK_OUTPUT;
const selected = process.env.AGENCY_WEEK_CASE;
const reference = process.env.AGENCY_WEEK_CONTROL === "true";
type Policy = "generalist" | "smallGround" | "specialist" | "delegated";
type Office = "solo" | "staffed";

async function start() {
  await store().startNewGame({ scoutFirstName: "Casey", scoutLastName: "Vale", scoutAge: 24,
    specialization: "youth", difficulty: "normal", worldSeed: seed, selectedCountries: ["england"],
    startingCountry: "england", nationality: "English", openingMode: "desk", originId: "academy-apprentice",
    flawId: "fragile-network", doctrineIds: ["evidence-first"],
    skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 } });
}

async function receipt(name: string, results: unknown) {
  if (!output) return;
  await mkdir(output, { recursive: true });
  await writeFile(resolve(output, name + ".json"), JSON.stringify({ seed, reference, results }, null, 2) + "\n");
}

function signedContracts(state: GameState) {
  return state.finances!.retainerContracts.map(contract => ({
    id:contract.id, club:contract.clubId, status:contract.status, requiredMonthly:contract.requiredReportsPerMonth,
    deliveredThisPeriod:contract.reportsDeliveredThisMonth, qualifyingReports:contract.deliveredReportIds ?? [],
  }));
}

function registrationIds(state: GameState) {
  return Object.keys(state.unsignedYouth).filter(id => id.startsWith("unsigned_registration_")).sort();
}

function add(activity?: Activity) {
  if (!activity) return false;
  const state = game();
  const day = state.schedule.activities.findIndex((_, index) => canScheduleActivity(state.schedule, activity, index, state.scout));
  if (day < 0) return false;
  store().scheduleActivity(activity, day);
  return game().schedule.activities[day]?.type === activity.type;
}

function workWeek(policy: Policy, week: number, quiet: boolean) {
  const available = store().getAvailableCalendarActivities().filter(activity => !activity.hiddenLeagueId);
  const option = (type: Activity["type"]) => available.find(activity => activity.type === type);
  if (quiet) { add(option("rest")); return; }
  const pool = Object.values(game().unsignedYouth);
  const known = new Set(collectKnownScoutedPlayers(game()).map(player => player.id));
  const roleMatches = (id: string) => pool.some(youth => youth.player.id === id && (policy !== "specialist"
    || ["CB", "LB", "RB"].includes(youth.player.position)));
  const pitch = option("writePlacementReport");
  for (const id of [...known].filter(roleMatches)) {
    const destination = chooseAutonomousPlacementDestination(game(), id);
    const target = pitch?.targetPool?.find(item => item.id === id || pool.some(y => y.id === item.id && y.player.id === id));
    if (pitch && target && destination && add({ ...pitch, targetId: target.id, targetPool: undefined, destinationClubId: destination })) break;
  }
  const reported = new Set(Object.values(game().reports).map(report => report.playerId));
  let followId: string | undefined;
  if (policy !== "smallGround") {
    const follow = option("followUpSession");
    const eligible = follow?.targetPool?.filter(item => known.has(item.id) && roleMatches(item.id)) ?? [];
    const job = game().finances?.clientFieldwork?.find(item => item.status === "active" && !item.verifiedObservationId);
    const subject = eligible.find(item => item.id === job?.playerId) ?? eligible.find(item => !reported.has(item.id)) ?? eligible[0];
    if (follow && subject && add({ ...follow, targetId: subject.id, targetPool: undefined })) followId = subject.id;
  }
  const venue = policy === "smallGround" ? "streetFootball" : week % 2 === 0 ? "schoolMatch" : "grassrootsTournament";
  if (!add(option(venue))) add(option("schoolMatch"));
  const writing = option("writeReport");
  const subject = writing?.targetPool?.find(target => target.id === followId && !reported.has(target.id))
    ?? writing?.targetPool?.find(target => known.has(target.id) && !reported.has(target.id) && roleMatches(target.id));
  if (subject && writing) add({ ...writing, targetId: subject.id, targetPool: undefined });
  add(option("rest"));
}

function workClientBook() {
  let job = game().finances?.clientFieldwork?.find(item => item.status === "active");
  if (!job) {
    for (const offer of clientFieldworkOffers(game())) {
      const subject = fieldworkProspects(game(), offer).find(player => Object.values(game().observations)
        .some(obs => obs.scoutId === game().scout.id && obs.playerId === player.id));
      if (!subject) continue;
      store().acceptClientFieldwork(offer.id, subject.id);
      job = game().finances?.clientFieldwork?.find(item => item.status === "active");
      if (job) break;
    }
  }
  if (job) {
    const filed = fieldworkReports(game(), job)[0];
    if (filed) store().deliverClientFieldwork(filed.id);
  }
}

async function deliverOneRetainerReport() {
  if (reference) return;
  // This new source does not exist in the historical control. Resolve it only
  // when exercising the candidate's actual finance selector and delivery action.
  const moduleName = "@/engine/finance/authoredRetainerDelivery";
  const api: typeof import("@/engine/finance/authoredRetainerDelivery") = await import(/* @vite-ignore */ moduleName);
  for (const contract of game().finances!.retainerContracts.filter(item => item.status === "active")) {
    const report = api.eligibleRetainerReports(game(),contract.id)[0];
    if (!report) continue;
    const prior = game().finances!.balance;
    store().deliverRetainerReport(contract.id,report.id);
    const active = game().finances!.retainerContracts.find(item => item.id === contract.id);
    expect(active?.deliveredReportIds).toContain(report.id);
    expect(game().finances!.balance).toBe(prior);
    break;
  }
}

function gradeTwo(policy: Policy) {
  if (reference) return [];
  const receipts: string[] = [];
  const state = game();
  const youth = new Map(Object.values(state.unsignedYouth).map(item => [item.player.id, item]));
  const graded = new Set(Object.keys(state.privateProspectRatings ?? {}));
  const eligible = Object.values(state.observations).filter(obs => obs.scoutId === state.scout.id && youth.has(obs.playerId))
    .sort((a, b) => Number(graded.has(a.playerId)) - Number(graded.has(b.playerId)) || b.season-a.season || b.week-a.week || a.id.localeCompare(b.id));
  for (const obs of eligible) {
    const person = youth.get(obs.playerId)!.player;
    if (receipts.includes(person.id) || (policy === "specialist" && !["CB","RB","LB"].includes(person.position))) continue;
    const role = ROLE_DEFINITIONS.find(definition => definition.positions.includes(person.position))?.role;
    if (!role) continue;
    const read = obs.attributeReadings[0];
    // User-input policy uses public observations and broad provisional ratings; the harness has no ability lookup.
    const reason = read ? "I want independent evidence of " + read.attribute + " before raising the forecast."
      : "I need a second observation before strengthening the role projection.";
    const sourceKey = "observation:" + obs.id;
    const before = game().privateProspectRatings?.[person.id]?.length ?? 0;
    store().savePrivateProspectRating(person.id, { decision: "rate", sourceKey, current: 2,
      potential: 3, role, confidence: "low", reason });
    if ((game().privateProspectRatings?.[person.id]?.length ?? 0) > before) receipts.push(person.id);
    if (receipts.length === 2) break;
  }
  return receipts;
}

function snapshot(state: GameState) {
  const known = new Set(collectKnownScoutedPlayers(state).map(person => person.id));
  const row = Object.values(state.unsignedYouth);
  const rosters = Object.values(state.fieldVisitRosters ?? {});
  const product = state.finances?.staffWorkProducts ?? [];
  return {
    known: [...known], observed: [...new Set(Object.values(state.observations).filter(obs => obs.scoutId === state.scout.id).map(obs => obs.playerId))],
    unsignedKnown: row.filter(youth => known.has(youth.player.id)).map(youth => youth.player.id),
    eventPeople: [...new Set(rosters.flatMap(roster => roster.playerIds))],
    reports: Object.values(state.reports).map(report => ({ id: report.id, player: report.playerId })),
    pitches: Object.values(state.placementReports).map(pitch => ({id:pitch.id, source:pitch.reportId, player:pitch.unsignedYouthId,
      club:pitch.targetClubId, response:pitch.clubResponse, offer:pitch.offer?.status})),
    registrations: state.alumniRecords.map(alumnus => alumnus.playerId),
    staffProducts: product.map(item => ({ id: item.id, player: item.playerId, status: item.status,
      unsigned: Boolean(item.unsignedYouthId) || row.some(youth => youth.player.id === item.playerId),
      issuedSeason:item.createdSeason, issuedWeek:item.createdWeek })),
    balance: state.finances!.balance,
  };
}

const difference = (a: string[], b: string[]) => { const old = new Set(b); return a.filter(id => !old.has(id)); };

async function runWindow(weeks: number, policy: Policy, quietWeek?: number) {
  const startState = game();
  const before = snapshot(startState);
  const telemetry = createAutonomousCareerTelemetry("commercial");
  const rows = [], recommendations = new Map<string,{ player:string; club:string; report:string }>();
  const initialReferences = new Set(startState.finances!.transactions.map(t => t.referenceId).filter(Boolean));
  const incomeRows = new Map<string,{ amount:number; category?:string; description:string }>();
  let retained = 0;
  for (let index = 0; index < weeks; index++) {
    const playing = game(), prior = snapshot(playing), quiet = index === quietWeek;
    const beforeBalance = playing.finances!.balance;
    const txStart = playing.finances!.transactions.length;
    let calendar: Array<{type:Activity["type"]; day:number; source?:string; roster:string[]}> = [];
    await driveAutonomousYouthCareerWeek(telemetry, {
      planWeek: () => workWeek(policy, index, quiet),
      afterSchedule: () => {
        calendar = getScheduledActivityInstances(game().schedule).map(({activity,dayIndex}) => ({
          type:activity.type, day:dayIndex, source:activity.instanceId, roster:activity.groundRoster ?? [],
        }));
      },
    });
    const graded = quiet ? [] : gradeTwo(policy);
    if (!quiet) {
      // The human can choose one justified recipient per working week, or none.
      const available = Object.values(game().observations).filter(obs => obs.scoutId === game().scout.id);
      for (const obs of available) {
        if (authorAutonomousReportForPlayer(obs.playerId, telemetry)) break;
      }
      const candidates = collectKnownScoutedPlayers(game()).filter(person => !recommendations.has(person.id)
        && (policy !== "specialist" || ["CB","LB","RB"].includes(person.position)));
      for (const person of candidates) {
        const state = game();
        const nextClub = chooseAutonomousPlacementDestination(state, person.id);
        if (!nextClub) continue;
        const report = getPlacementPitchOptions(state, person.id)?.reportByClubId[nextClub];
        if (!report) continue;
        recommendations.set(person.id, { player:person.id, club:nextClub, report:report.id });
        break;
      }
      workClientBook();
      await deliverOneRetainerReport();
      if (!reference) {
        for (const lead of game().finances!.staffWorkProducts.filter(item => item.status === "awaitingReview")) {
          store().triageStaffWorkProduct(lead.id,"keptPrivate");
          if (game().finances!.staffWorkProducts.find(item => item.id === lead.id)?.status === "keptPrivate") retained++;
        }
      }
    }
    const state = game(), next = snapshot(state);
    const tx = state.finances!.transactions;
    // Monthly settlement can reorder transactions, so use the full ledger for verification.
    expect(tx.reduce((sum,t) => sum+t.amount,0)).toBe(state.finances!.balance);
    const references = tx.flatMap(t => t.referenceId ? [t.referenceId] : []);
    expect(new Set(references).size).toBe(references.length);
    for (const t of tx) if (t.referenceId && !initialReferences.has(t.referenceId)) incomeRows.set(t.referenceId,
      {amount:t.amount, category:t.category, description:t.description});
    const delta = state.finances!.balance - beforeBalance;
    rows.push({ season:playing.currentSeason, week:playing.currentWeek, quiet, calendar, graded, cashChange:delta,
      retainerPeriods:signedContracts(state), worldIntake:difference(registrationIds(state), registrationIds(playing)),
      ledgerRecordDelta: tx.length-txStart, newNamed: difference(next.unsignedKnown,prior.unsignedKnown),
      rosterPeople: difference(next.eventPeople,prior.eventPeople), firstObserved: difference(next.observed,prior.observed),
      deliveredPitches: next.pitches.filter(pitch => !prior.pitches.some(p => p.id === pitch.id)), registrations:difference(next.registrations,prior.registrations),
      staff:next.staffProducts.filter(item => !prior.staffProducts.some(p => p.id === item.id))});
  }
  const last = snapshot(game());
  const firstSeen = new Set(before.unsignedKnown);
  const intakeBlocks: Array<{ firstWeek: number; weeks: number; newProspects: number }> = [];
  for (let start = 0; start < rows.length; start += 12) {
    const block = rows.slice(start, start + 12);
    const added = new Set(block.flatMap(row => row.newNamed).filter(id => !firstSeen.has(id)));
    for (const id of added) firstSeen.add(id);
    intakeBlocks.push({ firstWeek:block[0].week, weeks:block.length, newProspects:added.size });
  }
  return { policy, weeks, start: {season:startState.currentSeason,week:startState.currentWeek,balance:before.balance},
    end: {season:game().currentSeason,week:game().currentWeek,balance:last.balance}, rosterSourceAvailable: !reference,
    commissionedJobs:(game().finances?.clientFieldwork ?? []).map(job => ({
      id:job.id, player:job.playerId, client:job.clubId, fee:job.fee, status:job.status, report:job.reportId,
    })),
    unsignedKnown:difference([...new Set(rows.flatMap(row => row.newNamed))],before.unsignedKnown),
    rosterExposed:difference([...new Set(rows.flatMap(row => row.rosterPeople))],before.eventPeople),
    firsthandOrSimulated:difference([...new Set(rows.flatMap(row => row.firstObserved))],before.observed), retainedStaff:retained,
    reports:last.reports.filter(report => !before.reports.some(r => r.id === report.id)),
    ratingCount:rows.reduce((sum,row) => sum+row.graded.length,0), proposedRecipients:[...recommendations.values()],
    pitches:last.pitches.filter(pitch => !before.pitches.some(p => p.id === pitch.id)),
    registrations:difference(last.registrations,before.registrations), staffProducts:last.staffProducts.filter(p => !before.staffProducts.some(q => q.id === p.id)),
    transactions:[...incomeRows.entries()].map(([referenceId,entry]) => ({referenceId,...entry})),
    intakeBlocks, rows };
}

async function establishOffice() {
  await start();
  const driver = createAutonomousCareerTelemetry("commercial");
  for (let i=0;i<18;i++) await driveAutonomousYouthCareerWeek(driver);
  const actual = game();
  // The quarter isolates the work of an eligible agency, retaining exactly the earned balance and client book.
  const established: GameState = {...actual, scout:{...actual.scout,careerPath:"independent",independentTier:3}};
  return {established, earnedTier:actual.scout.independentTier ?? null};
}

async function office(eligible: GameState, kind: Office) {
  useGameStore.setState({gameState:structuredClone(eligible),activeSession:null,weekSimulation:null,currentScreen:"dashboard"});
  store().upgradeAgencyOffice("coworking");
  expect(game().finances!.office.tier).toBe("coworking");
  if (kind === "staffed") {
    store().hireAgencyEmployee("scout");
    const scout = game().finances!.employees.find(person => person.role === "scout");
    expect(scout).toBeDefined();
    store().assignAgencyEmployee(scout!.id,{type:"scoutRegion",targetRegion:"england",assignedWeek:game().currentWeek,assignedSeason:game().currentSeason});
  }
}

describe.runIf(Boolean(output))("working an agency across ordinary calendar weeks", () => {
  it.runIf(!selected || selected === "month")("records four weeks of active, small-ground and specialist work",async () => {
    const runs = [];
    for (const policy of ["generalist","smallGround","specialist"] as const) {
      await start();
      runs.push(await runWindow(4,policy));
    }
    await receipt("month", runs);
    for (const run of runs) {
      expect(run.rows).toHaveLength(4);
      expect(run.unsignedKnown.length).toBeGreaterThan(0);
      expect(run.end.week-run.start.week).toBe(4);
      for(const offer of run.proposedRecipients) expect(offer.club && offer.report).toBeTruthy();
    }
    if (!reference) {
      const generalist = runs[0];
      expect(generalist.rosterExposed.length).toBeGreaterThanOrEqual(12);
      expect(generalist.rosterExposed.length).toBeLessThanOrEqual(24);
      expect(generalist.ratingCount).toBeGreaterThanOrEqual(6);
      expect(generalist.ratingCount).toBeLessThanOrEqual(12);
      expect(generalist.proposedRecipients.length).toBeGreaterThanOrEqual(2);
      expect(generalist.proposedRecipients.length).toBeLessThanOrEqual(4);
      expect(generalist.pitches.length).toBeGreaterThan(0);
      expect(generalist.registrations).toHaveLength(0);
    }
  });
  it.runIf(!selected || selected === "quarter")("compares a costed employed regional scout with the same solo office across a quiet week",async () => {
    const { established, earnedTier } = await establishOffice();
    const runs = [];
    for (const kind of ["solo","staffed"] as const) {
      await office(established,kind);
      runs.push({kind, ...await runWindow(12,"generalist",5)});
    }
    await receipt("quarter",{earnedTier,fixtureTier:3,preOfficeBalance:established.finances!.balance,runs});
    expect(runs.every(run => run.rows.length === 12 && run.rows[5].quiet)).toBe(true);
    expect(runs[0].staffProducts).toHaveLength(0);
    expect(runs[1].staffProducts.length).toBeGreaterThan(0);
    expect(runs[1].transactions.some(t => t.amount < 0 && t.referenceId.includes(":employee:"))).toBe(true);
    for (const run of runs) {
      const fees = run.transactions.filter(entry => entry.amount > 0 &&
        (entry.referenceId.startsWith("youth-placement:") ||
          (entry.referenceId.startsWith("agency-payment:") && entry.referenceId.includes(":registration:"))));
      expect(fees.length).toBeGreaterThan(0);
      expect(fees.length).toBeLessThanOrEqual(run.registrations.length);
      expect(run.transactions.some(entry => entry.referenceId.startsWith("retainer-close:"))).toBe(true);
    }
    if (!reference) expect(runs[1].staffProducts.some(p => p.unsigned)).toBe(true);
  });
  it.runIf(!selected || selected === "season")("compares local, defensive specialist and staffed portfolios over a season",async () => {
    const { established, earnedTier } = await establishOffice();
    const runs = [];
    for (const policy of ["generalist","specialist","delegated"] as const) {
      await office(established, policy === "delegated" ? "staffed":"solo");
      runs.push(await runWindow(46,policy));
    }
    await receipt("season",{earnedTier,fixtureTier:3,runs});
    expect(runs.every(run => run.end.season > run.start.season)).toBe(true);
    expect(runs[0].staffProducts).toHaveLength(0);
    expect(runs[2].staffProducts.length).toBeGreaterThan(0);
    if (!reference) {
      // This generalist attends an ordinary home ground every working week. A depleted
      // catchment cannot replenish only at rollover and leave complete quarters empty.
      for (const block of runs[0].intakeBlocks) expect(block.newProspects).toBeGreaterThan(0);
    }
  });
  it.runIf(!selected || selected === "quiet")("continues paying staff and registering the same world intake during a quiet quarter",async () => {
    const { established, earnedTier } = await establishOffice();
    await office(established,"staffed");
    const before = game();
    const weeks = [];
    for (let index=0; index<12; index++) {
      const prior = game();
      for (let day=0; day<prior.schedule.activities.length; day++) store().unscheduleActivity(day);
      expect(add(store().getAvailableCalendarActivities().find(activity => activity.type === "rest"))).toBe(true);
      store().startWeekSimulation();
      let sim = store().weekSimulation;
      expect(sim).toBeTruthy();
      while (sim && sim.currentDay < sim.dayResults.length) {
        await store().advanceDay();
        sim = store().weekSimulation;
      }
      const state = game();
      expect(state.currentWeek).toBe(prior.currentWeek+1);
      expect(state.finances!.balance).toBe(state.finances!.transactions.reduce((sum,tx) => sum+tx.amount,0));
      weeks.push({season:prior.currentSeason, week:prior.currentWeek, balance:state.finances!.balance,
        worldIntake:difference(registrationIds(state),registrationIds(prior)),
        staff:state.finances!.staffWorkProducts.length, registrations:state.alumniRecords.length, retainers:signedContracts(state)});
    }
    const knownRefs = new Set(before.finances!.transactions.map(tx => tx.referenceId));
    const tx = game().finances!.transactions.filter(tx => tx.referenceId && !knownRefs.has(tx.referenceId));
    const quietReceipt = {earnedTier,fixtureTier:3, activeClientsBefore:signedContracts(before), weeks,
      startingBalance:before.finances!.balance, closingBalance:game().finances!.balance, transactions:tx,
      incomingRegistrations:game().alumniRecords.length-before.alumniRecords.length};
    expect(tx.some(row => row.referenceId!.includes(":employee:") && row.amount<0)).toBe(true);
    expect(tx.some(row => row.referenceId!.includes(":operating-expenses") && row.amount<0)).toBe(true);
    expect(Object.keys(game().placementReports)).toEqual(Object.keys(before.placementReports));
    expect(Object.keys(game().reports)).toEqual(Object.keys(before.reports));
    expect(new Set(tx.map(row => row.referenceId)).size).toBe(tx.length);
    await office(established,"staffed");
    const active = await runWindow(12,"generalist",5);
    const activeIntake = active.rows.map(row => row.worldIntake);
    await receipt("quiet",{...quietReceipt,activeIntake});
    expect(weeks.map(row => row.worldIntake)).toEqual(activeIntake);
    if (!reference) expect(activeIntake.flat().some(id => id.startsWith("unsigned_registration_england_"))).toBe(true);
  });
});
