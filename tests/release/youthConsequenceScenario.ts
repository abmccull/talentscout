import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { expect } from "vitest";
import type { Activity, GameState, RecommendationReview, ScoutReport } from "@/engine/core/types";
import { getAvailableActivities, getScheduledActivityInstances } from "@/engine/core/calendar";
import { getSeasonLength } from "@/engine/core/gameDate";
import {
  getEvidenceClaimOptions,
  getEvidenceNextTestOptions, getEvidenceUnknownOptions,
} from "@/engine/scout/evidenceModel";
import { indexLatestPlayerReports } from "@/engine/reports/reportAccountability";
import { getEligibleClubsForPlacement } from "@/engine/youth/placement";
import { resolveEyeTestFact } from "@/engine/observation/eyeTestPossessions";
import { useGameStore } from "@/stores/gameStore";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import {
  authorAutonomousReportForPlayer, chooseAutonomousPlacementDestination, createAutonomousCareerTelemetry,
  driveAutonomousYouthCareerWeek,
} from "./autonomousYouthCareerDriver";

type Clock = { season: number; week: number };
const clock = (state: GameState): Clock => ({ season: state.currentSeason, week: state.currentWeek });
const order = (a: Clock, b: Clock) => a.season - b.season || a.week - b.week;
const stateNow = (): GameState => {
  const state = useGameStore.getState().gameState;
  if (!state) throw new Error("Youth consequence scenario lost its career");
  return state;
};
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value) ?? "undefined").digest("hex");

function sourceIdentity() {
  const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
  const paths = git("ls-files", "--cached", "--others", "--exclude-standard", "-z", "src", "tests", "scripts", "package.json", "package-lock.json", "vitest*", "tsconfig.json")
    .split("\0").filter(Boolean).sort();
  const files = paths.map((path) => ({ path, sha256: createHash("sha256").update(readFileSync(path)).digest("hex") }));
  return { commit: git("rev-parse", "HEAD"), tree: git("rev-parse", "HEAD^{tree}"),
    worktreeStatus: git("status", "--porcelain"), files, fingerprint: digest(files) };
}

// Validation results and deliveries may be added later. These are the authored
// judgment and its immutable evidence, which later feedback must not rewrite.
function filedJudgment(report: ScoutReport) {
  return copy({ id: report.id, playerId: report.playerId, scoutId: report.scoutId,
    submittedWeek: report.submittedWeek, submittedSeason: report.submittedSeason, summary: report.summary,
    conviction: report.conviction, recommendedAction: report.recommendedAction,
    decisionReceipt: report.decisionReceipt, evidenceObservationIds: report.evidenceObservationIds,
    evidenceAssessment: report.evidenceAssessment, categoryVerdicts: report.categoryVerdicts,
    intendedClubId: report.intendedClubId, strengths: report.strengths, weaknesses: report.weaknesses });
}

interface Attempt {
  playerId: string;
  destinationClubId: string;
  scheduledAt: Clock;
  report: ReturnType<typeof filedJudgment>;
  evidenceHashes: Record<string, string>;
  placementIds: string[];
  history: Array<{ at: Clock; responses: Array<{ id: string; response: string | undefined }> }>;
  canonicalSigning?: unknown;
}

function reportEvidenceHashes(state: GameState, report: ScoutReport): Record<string, string> {
  expect(report.evidenceObservationIds?.length, "A scenario judgment needs earned observation evidence").toBeGreaterThan(0);
  return Object.fromEntries((report.evidenceObservationIds ?? []).map((id) => {
    expect(state.observations[id], `Missing filed evidence ${id}`).toBeDefined();
    return [id, digest(state.observations[id])];
  }));
}

function assertPreserved(state: GameState, report: ReturnType<typeof filedJudgment>, hashes: Record<string, string>) {
  expect(state.reports[report.id], "The original filed judgment disappeared").toBeDefined();
  expect(filedJudgment(state.reports[report.id])).toEqual(report);
  for (const [id, hash] of Object.entries(hashes)) expect(digest(state.observations[id]), `Evidence ${id} changed`).toBe(hash);
}

function offeredActivities(state: GameState): Activity[] {
  return getAvailableActivities(state.scout, state.currentWeek, Object.values(state.fixtures), Object.values(state.contacts),
    state.subRegions, state.observations, state.unsignedYouth, state.players, undefined, state.youthTournaments,
    state.reports, { currentSeason: state.currentSeason, consequenceState: state.consequenceState });
}

/** Spend real calendar time, preserving entire multi-day instances when replacing work. */
function scheduleCaseWork(activity: Activity): { type: Activity["type"]; targetId?: string; destinationClubId?: string; dayIndex: number; reused: boolean } {
  const store = useGameStore.getState();
  const schedule = stateNow().schedule;
  const existing = getScheduledActivityInstances(schedule).find((entry) => entry.activity.type === activity.type
    && entry.activity.targetId === activity.targetId && entry.activity.destinationClubId === activity.destinationClubId);
  if (existing) return { type: activity.type, targetId: activity.targetId, destinationClubId: activity.destinationClubId,
    dayIndex: existing.dayIndex, reused: true };
  let dayIndex = schedule.activities.findIndex((_, index) => index + activity.slots <= 7
    && schedule.activities.slice(index, index + activity.slots).every((entry) => entry === null));
  if (dayIndex < 0) {
    dayIndex = 7 - activity.slots;
    for (let index = dayIndex; index < 7; index += 1) {
      if (stateNow().schedule.activities[index]) store.unscheduleActivity(index);
    }
  }
  store.scheduleActivity({ ...activity, targetPool: undefined }, dayIndex);
  const booked = stateNow().schedule.activities[dayIndex];
  expect(booked?.type).toBe(activity.type);
  expect(booked?.slots).toBe(activity.slots);
  expect(booked?.targetId).toBe(activity.targetId);
  expect(booked?.destinationClubId).toBe(activity.destinationClubId);
  return { type: activity.type, targetId: activity.targetId, destinationClubId: activity.destinationClubId, dayIndex, reused: false };
}

function finishOpeningAndPass() {
  const store = useGameStore.getState();
  const opening = stateNow().openingCase!;
  const setup = store.activeSession;
  expect(setup?.state).toBe("setup");
  store.beginSession();
  for (let step = 0; step < setup!.phases.length; step += 1) {
    const session = useGameStore.getState().activeSession!;
    const phase = session.phases[session.currentPhaseIndex];
    if (phase.isHalfTime) store.setSessionHalftimeApproach("challenge");
    const frameIndex = 2;
    const fact = resolveEyeTestFact(session, phase.index, frameIndex, opening.playerId);
    expect(fact).toBeDefined();
    expect(store.markEyeTestObservation({
      phaseIndex: phase.index, frameIndex, playerId: opening.playerId, factId: fact!.id,
      interpretation: fact!.classifications[0], confidence: "tentative", reaction: "needs_more_data",
      nextTest: "Watch this behaviour again against a different opponent.",
    })).toBe(true);
    store.advanceSessionPhase();
  }
  const reflection = useGameStore.getState().activeSession!;
  expect(reflection.state).toBe("reflection");
  store.endObservationSession();
  expect(useGameStore.getState().activeSession).toBeNull();
  const cards = Object.values(stateNow().reflectionJournal).flatMap((entry) => entry.evidenceCards ?? [])
    .filter((card) => card.playerId === opening.playerId);
  const card = cards[0];
  expect(card).toBeDefined();
  const unknown = getEvidenceUnknownOptions(card)[0];
  store.resolveOpeningDiscoveryChoice("protect");
  const before = stateNow();
  const beforeMoney = copy(before.finances);
  const beforeScout = copy(before.scout);
  store.submitReport("note", "", [], [], undefined, {
    evidenceCardId: card.id, claimOptionId: getEvidenceClaimOptions(card)[0].id,
    unknownOptionId: unknown.id, nextTestId: getEvidenceNextTestOptions(unknown)[0].id,
    confidence: "tentative", recommendation: "pass",
  });
  const after = stateNow();
  const report = Object.values(after.reports).find((entry) => entry.playerId === opening.playerId)!;
  expect(report?.recommendedAction).toBe("pass");
  expect(report.decisionReceipt?.action).toBe("pass");
  expect(after.finances).toEqual(beforeMoney);
  expect(after.scout).toEqual(beforeScout);
  expect(after.schedule).toEqual(before.schedule);
  expect(Object.values(after.placementReports)).toHaveLength(0);
  expect(useGameStore.getState().pendingListingReportId).toBeNull();
  // Repeat the same action; no new receipt, review or reward can appear.
  const immutable = filedJudgment(report);
  const count = Object.keys(after.reports).length;
  store.submitReport("note", "Duplicate pass", [], []);
  expect(Object.keys(stateNow().reports)).toHaveLength(count);
  expect(filedJudgment(stateNow().reports[report.id])).toEqual(immutable);
  const reviews = Object.values(after.recommendationReviews).filter((review) => review.reportId === report.id);
  expect(reviews.map((review) => review.checkpoint).sort()).toEqual(["oneSeason", "twoSeasons"]);
  expect(reviews.every((review) => review.status === "scheduled" && review.decisionKind === "pass")).toBe(true);
  return { report: immutable, evidenceHashes: reportEvidenceHashes(after, report), reviewIds: reviews.map((review) => review.id) };
}

/** One ordinary career, at most three visible eligible pitches; acceptance is never forced. */
export async function runYouthConsequenceScenario(seed: string, outputPath: string): Promise<void> {
  const output = resolve(outputPath);
  if (existsSync(output)) throw new Error(`Refusing to overwrite earlier consequence evidence: ${output}`);
  const source = sourceIdentity();
  const attempts: Attempt[] = [];
  const snapshots: unknown[] = [];
  const preparationTrace: Array<Record<string, unknown>> = [];
  const completed = new Map<string, RecommendationReview>();
  const reviewMessageReceipts = new Map<string, { receivedAt: Clock; message: GameState["inbox"][number] }>();
  const archivedReviewMessages = new Set<string>();
  const telemetry = createAutonomousCareerTelemetry("cautious");
  let pass: ReturnType<typeof finishOpeningAndPass> | undefined;
  let error: string | undefined;
  let sourceAfter: ReturnType<typeof sourceIdentity> | undefined;
  let replayChecked = false;
  let ticks = 0;
  let preparationTargetId: string | undefined;
  const checkReviews = () => {
    const state = stateNow();
    const relevant = Object.values(state.recommendationReviews).filter((review) => pass?.reviewIds.includes(review.id)
      || attempts.some((attempt) => attempt.report.id === review.reportId && review.origin !== "decision"));
    for (const review of relevant) {
      const due = { season: review.dueSeason, week: review.dueWeek };
      if (order(clock(state), due) < 0) expect(review.status, `${review.id} completed early`).toBe("scheduled");
      if (review.status !== "complete") continue;
      expect(order({ season: review.completedSeason!, week: review.completedWeek! }, due)).toBeGreaterThanOrEqual(0);
      const preserved = completed.get(review.id);
      if (preserved) expect(review).toEqual(preserved);
      else completed.set(review.id, copy(review));
      const messages = state.inbox.filter((message) => message.id === `recommendation-review-${review.id}`);
      const receipt = reviewMessageReceipts.get(review.id);
      if (!receipt) {
        expect(messages, "A completed review must deliver its feedback once").toHaveLength(1);
        reviewMessageReceipts.set(review.id, { receivedAt: clock(state), message: copy(messages[0]) });
      } else {
        // The real inbox retains 200 messages. Preserve delivery evidence here
        // rather than require a year-old notification to remain in the inbox.
        expect(messages.length).toBeLessThanOrEqual(1);
        if (messages.length === 0) archivedReviewMessages.add(review.id);
        else {
          expect(archivedReviewMessages.has(review.id), "Archived review feedback was delivered again").toBe(false);
          expect({ ...messages[0], read: receipt.message.read }).toEqual(receipt.message);
        }
      }
      if (review.decisionKind === "pass") {
        expect(review.overallScore).toBeUndefined();
        expect(review.categoryScores).toBeUndefined();
        expect(review.confidenceCalibration).toBeUndefined();
      }
      for (const evidence of review.evidence ?? []) {
        if (evidence.source === "movement") {
          const movement = state.playerMovementHistory.find((entry) => entry.id === evidence.sourceId);
          expect(movement, `Unresolvable review movement ${evidence.sourceId}`).toBeDefined();
          expect(movement!.playerId).toBe(review.playerId);
          expect(order(movement!, due)).toBeLessThanOrEqual(0);
        } else if (evidence.source === "seasonRating") {
          const season = Number(evidence.sourceId?.match(/_s(\d+)$/)?.[1]);
          expect(season).toBeLessThan(review.dueSeason);
          expect(resolvePlayerEntity(state, review.playerId)?.player.seasonRatings?.some((rating) => rating.season === season)).toBe(true);
        } else if (evidence.source === "injury") {
          const injury = resolvePlayerEntity(state, review.playerId)?.player.injuryHistory?.injuries
            .find((entry) => entry.id === evidence.sourceId);
          expect(injury, `Unresolvable review injury ${evidence.sourceId}`).toBeDefined();
          expect(order({ week: injury!.occurredWeek, season: injury!.occurredSeason }, due)).toBeLessThanOrEqual(0);
        }
      }
    }
    return relevant;
  };
  const collect = () => {
    const state = stateNow();
    if (pass) assertPreserved(state, pass.report, pass.evidenceHashes);
    for (const attempt of attempts) {
      assertPreserved(state, attempt.report, attempt.evidenceHashes);
      const placements = Object.values(state.placementReports).filter((entry) => entry.reportId === attempt.report.id
        && entry.targetClubId === attempt.destinationClubId);
      attempt.placementIds = placements.map((entry) => entry.id);
      const responses = placements.map((entry) => ({ id: entry.id, response: entry.clubResponse }));
      if (digest(attempt.history.at(-1)?.responses) !== digest(responses)) attempt.history.push({ at: clock(state), responses });
      for (const placement of placements) {
        expect(placement.deliveryId).toBeTruthy();
        expect(state.reportDeliveries[placement.deliveryId!]).toBeDefined();
        if (placement.clubResponse !== "accepted" || attempt.canonicalSigning) continue;
        expect(attempt.history.some((entry) => entry.responses.some((response) => response.response === "pending"))).toBe(true);
        expect(placement.decisionId).toBeTruthy();
        const decision = state.clubDecisions[placement.decisionId!];
        expect(decision).toBeDefined();
        const movement = state.playerMovementHistory.find((entry) => entry.playerId === attempt.playerId
          && entry.type === "youthSigning" && entry.toClubId === attempt.destinationClubId
          && order(entry, attempt.scheduledAt) >= 0);
        expect(movement, "Accepted pitch has no canonical signing").toBeDefined();
        const player = state.players[attempt.playerId];
        expect(player?.contractClubId).toBe(attempt.destinationClubId);
        expect(player.contractExpiry).toBeGreaterThanOrEqual(state.currentSeason);
        const club = state.clubs[attempt.destinationClubId];
        expect([...club.playerIds, ...(club.academyPlayerIds ?? [])]).toContain(attempt.playerId);
        expect(Object.values(state.unsignedYouth).some((youth) => youth.player.id === attempt.playerId)).toBe(false);
        const alumni = state.alumniRecords.filter((entry) => entry.placementReportId === placement.id);
        expect(alumni).toHaveLength(1);
        expect(state.scoutingCases[placement.caseId!]?.status).toBe("placed");
        const reviews = Object.values(state.recommendationReviews).filter((review) => review.reportId === attempt.report.id && review.origin !== "decision");
        expect(reviews.map((review) => review.checkpoint).sort()).toEqual(["oneSeason", "twoSeasons"]);
        attempt.canonicalSigning = copy({ placement, decision, movement, alumni: alumni[0],
          contract: { clubId: player.contractClubId, expires: player.contractExpiry }, reviews });
      }
    }
    const reviews = checkReviews();
    snapshots.push({ at: clock(state), ticks, reports: Object.keys(state.reports).length,
      placements: Object.values(state.placementReports).map((entry) => ({ id: entry.id, response: entry.clubResponse })),
      reviews: reviews.map((review) => ({ id: review.id, status: review.status, dueSeason: review.dueSeason, dueWeek: review.dueWeek })),
      balance: state.finances?.balance, reputation: state.scout.reputation, tier: state.scout.careerTier });
    return reviews;
  };
  try {
    await useGameStore.getState().startNewGame({
      scoutFirstName: "Consequence", scoutLastName: "Scout", scoutAge: 24, specialization: "youth",
      difficulty: "normal", worldSeed: seed, selectedCountries: ["england"], startingCountry: "england", nationality: "English",
      skillAllocations: { technicalEye: 2, psychologicalRead: 2, playerJudgment: 2, potentialAssessment: 2 },
      originId: "academy-apprentice", flawId: "fragile-network", doctrineIds: ["evidence-first"], openingMode: "tutorial",
    });
    pass = finishOpeningAndPass();
    collect();
    const seasonLength = getSeasonLength(stateNow().fixtures, stateNow().currentSeason);
    const maxPreparationWeeks = 26;
    const maxTicks = maxPreparationWeeks + seasonLength * 2 + 4;
    let finishedAtTick: number | undefined;
    while (ticks < maxTicks) {
      await driveAutonomousYouthCareerWeek(telemetry, { placementAdvice: "deferToFamily", afterSchedule: () => {
        const store = useGameStore.getState();
        for (const attempt of attempts) {
          const delivery = Object.values(stateNow().placementReports).find(pitch => pitch.reportId === attempt.report.id
            && pitch.targetClubId === attempt.destinationClubId && pitch.offer?.status === "open" && !pitch.offer.advice);
          if (delivery) store.adviseYouthPlacement(delivery.unsignedYouthId, { kind: "recommend", offerId: delivery.id });
        }
        // The scenario owns a bounded pitch policy; ordinary profile runs do
        // not use this callback. All other work, costs and weekly systems run.
        for (const { activity, dayIndex } of getScheduledActivityInstances(stateNow().schedule)) {
          if (activity.type === "writePlacementReport") store.unscheduleActivity(dayIndex);
        }
        if (attempts.length >= 3 || ticks >= maxPreparationWeeks || attempts.some((entry) => entry.canonicalSigning)) return;
        const state = stateNow();
        const available = offeredActivities(state);
        const followUp = available.find((activity) => activity.type === "followUpSession");
        const pitch = available.find((activity) => activity.type === "writePlacementReport");
        const latestReports = indexLatestPlayerReports(Object.values(state.reports), state.scout.id);
        const counts = new Map<string, number>();
        for (const observation of Object.values(state.observations)) {
          if (observation.scoutId === state.scout.id) counts.set(observation.playerId, (counts.get(observation.playerId) ?? 0) + 1);
        }
        const candidates = Object.values(state.unsignedYouth).filter((youth) => (counts.get(youth.player.id) ?? 0) > 0).map((youth) => {
          const latest = latestReports.get(youth.player.id);
          const eligibleClubs = getEligibleClubsForPlacement(youth, Object.values(state.clubs), state.scout, state.leagues,
            { preferredClubId: latest?.intendedClubId });
          const candidate = { playerId: youth.player.id, youthId: youth.id, name: `${youth.player.firstName} ${youth.player.lastName}`,
            age: youth.player.age, position: youth.player.position, observations: counts.get(youth.player.id)!,
            placed: youth.placed, retired: !!youth.retired, isPassSubject: youth.player.id === pass!.report.playerId,
            attempted: attempts.some((attempt) => attempt.playerId === youth.player.id),
            reportId: latest?.id, latestAction: latest?.recommendedAction, intendedClubId: latest?.intendedClubId,
            offeredFollowUp: followUp?.targetPool?.some((entry) => entry.id === youth.player.id) ?? false,
            offeredPitch: pitch?.targetPool?.some((entry) => entry.id === youth.player.id) ?? false,
            eligibleClubIds: eligibleClubs.map((club) => club.id),
            matchingAudience: !latest?.intendedClubId || eligibleClubs.some((club) => club.id === latest.intendedClubId) };
          return { ...candidate, pitchExclusions: [
            ...(candidate.isPassSubject ? ["private-pass-subject-reserved-for-independent-review"] : []),
            ...(candidate.attempted ? ["already-attempted"] : []),
            ...(candidate.placed || candidate.retired ? ["inactive-unsigned-player"] : []),
            ...(candidate.latestAction === "pass" ? ["latest-judgment-is-private-pass"] : []),
            ...(candidate.observations < 3 ? ["fewer-than-three-observations"] : []),
            ...(!candidate.reportId ? ["no-own-filed-report"] : []),
            ...(!candidate.offeredPitch ? ["not-in-offered-pitch-pool"] : []),
            ...(candidate.eligibleClubIds.length === 0 ? ["no-eligible-academy"] : []),
            ...(!candidate.matchingAudience ? ["authored-audience-is-ineligible"] : []),
          ] };
        });
        const retainedEntity = preparationTargetId ? resolvePlayerEntity(state, preparationTargetId) : null;
        const trace: Record<string, unknown> = { at: clock(state), ticks, fatigue: state.scout.fatigue,
          offeredActivities: available.map((activity) => ({ type: activity.type, slots: activity.slots,
            targetId: activity.targetId, targets: activity.targetPool?.map((entry) => ({ id: entry.id, observations: entry.observations })) })),
          candidates, retainedTargetId: preparationTargetId,
          retainedTargetStatus: preparationTargetId ? { resolved: !!retainedEntity, unsigned: retainedEntity?.isUnsignedYouth,
            retired: retainedEntity?.isRetired, clubId: retainedEntity?.player.clubId } : undefined };
        preparationTrace.push(trace);
        const eligible = candidates.filter((candidate) => !candidate.isPassSubject && !candidate.attempted
          && !candidate.placed && !candidate.retired && candidate.latestAction !== "pass"
          && candidate.eligibleClubIds.length > 0 && candidate.matchingAudience);
        const target = eligible.find((candidate) => candidate.playerId === preparationTargetId)
          ?? eligible.filter((candidate) => candidate.offeredFollowUp || candidate.offeredPitch)
            .sort((a, b) => b.observations - a.observations || a.name.localeCompare(b.name) || a.playerId.localeCompare(b.playerId))[0];
        if (!target) {
          preparationTargetId = undefined;
          const discovery = available.find((activity) => activity.type === "schoolMatch");
          trace.reason = discovery ? "discover-another-unsigned-player" : "no-discovery-activity-currently-available";
          if (discovery) trace.action = scheduleCaseWork(discovery);
          return;
        }
        preparationTargetId = target.playerId;
        trace.selectedTargetId = target.playerId;
        if (target.observations < 3) {
          trace.reason = target.offeredFollowUp ? "buy-another-targeted-observation" : "target-missing-from-follow-up-picker";
          if (target.offeredFollowUp) trace.action = scheduleCaseWork({ ...followUp!, targetId: target.playerId });
          return;
        }
        if (!target.reportId) {
          const authored = authorAutonomousReportForPlayer(target.playerId, telemetry);
          trace.authoredReportId = authored?.id;
          if (!authored) { trace.reason = "selected-target-report-submission-did-not-file"; return; }
        }
        const current = stateNow();
        const offeredPitch = offeredActivities(current).find((activity) => activity.type === "writePlacementReport"
          && activity.targetPool?.some((entry) => entry.id === target.playerId));
        if (!offeredPitch) { trace.reason = "filed-target-missing-from-pitch-picker"; return; }
        const destinationClubId = chooseAutonomousPlacementDestination(current, target.playerId);
        if (!destinationClubId) { trace.reason = "filed-target-has-no-eligible-destination"; return; }
        const report = indexLatestPlayerReports(Object.values(current.reports), current.scout.id).get(target.playerId)!;
        trace.reason = "pitch-selected-evidence-backed-case";
        trace.action = scheduleCaseWork({ ...offeredPitch, targetId: target.playerId, destinationClubId });
        expect(report.decisionReceipt).toBeDefined();
        attempts.push({ playerId: target.playerId, destinationClubId, scheduledAt: clock(current),
          report: filedJudgment(report), evidenceHashes: reportEvidenceHashes(current, report), placementIds: [], history: [] });
        preparationTargetId = undefined;
      } });
      ticks += 1;
      const reviews = collect();
      const signed = attempts.filter((attempt) => attempt.canonicalSigning);
      const required = reviews.filter((review) => pass!.reviewIds.includes(review.id)
        || signed.some((attempt) => attempt.report.id === review.reportId));
      const allDueAndComplete = signed.length > 0 && required.length === 2 + signed.length * 2
        && required.every((review) => review.status === "complete");
      if (allDueAndComplete && finishedAtTick === undefined) finishedAtTick = ticks;
      if (finishedAtTick !== undefined && ticks > finishedAtTick) { replayChecked = true; break; }
    }
    expect(attempts.length, "No legal observable candidate produced a pitch within 26 ordinary weeks").toBeGreaterThan(0);
    expect(attempts.some((attempt) => attempt.canonicalSigning), "No club accepted the bounded eligible attempts; coverage is partial, not fabricated").toBe(true);
    expect(replayChecked, "Both review horizons and a later idempotence week must execute").toBe(true);
    const serialized = JSON.parse(JSON.stringify(stateNow())) as GameState;
    assertPreserved(serialized, pass.report, pass.evidenceHashes);
    for (const attempt of attempts) assertPreserved(serialized, attempt.report, attempt.evidenceHashes);
    for (const review of completed.values()) expect(serialized.recommendationReviews[review.id]).toEqual(review);
  } catch (cause) {
    error = cause instanceof Error ? cause.stack ?? cause.message : String(cause);
    throw cause;
  } finally {
    sourceAfter = sourceIdentity();
    const sourceStable = source.fingerprint === sourceAfter.fingerprint && source.commit === sourceAfter.commit;
    const final = useGameStore.getState().gameState;
    const relevantPlayerIds = new Set([...(pass ? [pass.report.playerId] : []), ...attempts.map((attempt) => attempt.playerId)]);
    const observableOutcomes = final ? [...relevantPlayerIds].map((id) => {
      const entity = resolvePlayerEntity(final, id);
      return { playerId: id, resolved: !!entity, retired: entity?.isRetired,
        clubId: entity?.player.clubId, contractClubId: entity?.player.contractClubId,
        seasonRatings: entity?.player.seasonRatings, injuries: entity?.player.injuryHistory?.injuries,
        movements: final.playerMovementHistory.filter((entry) => entry.playerId === id) };
    }) : [];
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output, JSON.stringify({ schemaVersion: 1, kind: "bounded-youth-consequences", seed,
      source, sourceAfter, sourceStable, status: error ? "failed" : sourceStable && replayChecked ? "passed" : "partial",
      limits: { attempts: 3, preparationWeeks: 26, profiles: ["cautious"], durableProvider: false,
        coverage: "One deterministic ordinary career; does not establish balance or all normal-soak branch coverage" },
      ticks, pass, attempts, snapshots, preparationTrace, completedReviews: [...completed.values()], observableOutcomes,
      reviewMessageReceipts: [...reviewMessageReceipts.entries()], archivedReviewMessageIds: [...archivedReviewMessages],
      telemetry, replayChecked, error,
    }, null, 2));
    if (!error) expect(sourceStable, "Source changed during the consequence scenario").toBe(true);
  }
}
