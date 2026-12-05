import type { Page } from "@playwright/test";
import type { Observation, ReflectionJournalEntry, ScoutingEvidenceCard } from "../../src/engine/core/types";
import { createRNG } from "../../src/engine/rng";
import { createSession } from "../../src/engine/observation/session";
import { captureEyeTestClip, eyeTestFrameAt, playEyeTestClip, recordEyeTestFilm } from "../../src/engine/observation/eyeTestPossessions";
import { eyeTestCard, recordEyeTestMark } from "../../src/engine/observation/eyeTestNotebook";
import { resolveGroundBooking } from "../../src/engine/world/observationGrounds";
import type { useGameStore } from "../../src/stores/gameStore";

/** Produce a historical career filing with the original encoder. New visits cannot make these recordings. */
export async function seedArchivedVisit(page: Page, prospect: { playerId: string; name: string; position: string },
  activity: "schoolMatch" | "academyVisit", nextTest: string) {
  const week = activity === "schoolMatch" ? 6 : 7;
  const ground = resolveGroundBooking({ country: "england", seed: activity, season: 1, week, setting: "academy" });
  const original = createSession({ activityType: activity, activityInstanceId: "historical-" + activity, specialization: "youth",
    playerPool: [prospect], targetPlayerId: prospect.playerId, seed: activity, season: 1, week }, createRNG(activity));
  let session = recordEyeTestFilm({ ...original, state: "active", eyeTestVersion: 1, eyeTestMarks: [],
    watchSourceId: "session:" + original.id }, ground, original.players, [], undefined, 3);
  const cards: ScoutingEvidenceCard[] = [];
  for (let index = 0; index < (activity === "schoolMatch" ? 1 : 2); index++) {
    const seconds = index === 0 ? 3.75 : 5.15;
    const clip = captureEyeTestClip(session, index)!;
    const frame = eyeTestFrameAt(playEyeTestClip(clip), seconds);
    const fact = frame.facts[prospect.playerId];
    const reading = fact.classifications.find(classification => classification !== "noConclusion") ?? "noConclusion";
    session = recordEyeTestMark({ ...session, currentPhaseIndex: index }, { phaseIndex: index,
      frameIndex: Math.floor(seconds / 2), atSeconds: seconds, playerId: prospect.playerId, factId: fact.id,
      interpretation: reading, confidence: "tentative", reaction: "promising", note: "Private sideline thought",
      nextTest, cameraAngle: "wide", cameraTargetId: null });
    const mark = session.eyeTestMarks?.at(-1);
    if (!mark || mark.phaseIndex !== index) throw new Error("Historical mark did not file");
    cards.push(eyeTestCard(session, mark));
  }
  const journal: ReflectionJournalEntry = { id: session.id, sessionId: session.id, activityType: activity, week, season: 1,
    createdAt: week, watchSourceId: session.watchSourceId, eyeTestMarks: session.eyeTestMarks,
    eyeTestClips: session.recordedFilm, evidenceVersion: 1, evidenceCards: cards, playerIds: [prospect.playerId],
    notes: [], hypotheses: [], summary: "Filed observations from this visit." };
  await page.evaluate(entry => {
    const store = (window as unknown as { __GAME_STORE__: typeof useGameStore }).__GAME_STORE__;
    const state = store.getState().gameState!;
    const playerId=entry.playerIds[0];
    const id="observation:"+entry.id+":"+playerId;
    const observation:Observation={id,playerId,scoutId:state.scout.id,sourceSessionId:entry.id,watchSourceId:entry.watchSourceId,
      week:entry.week,season:entry.season,context:entry.activityType==="academyVisit" ? "academyVisit" : "schoolMatch",
      attributeReadings:[],flaggedMoments:[],notes:(entry.eyeTestMarks ?? []).map(m=>m.description),
      eyeTestMarkIds:(entry.eyeTestMarks ?? []).map(m=>m.id)};
    const youth=Object.values(state.unsignedYouth).find(y=>y.player.id===playerId)!;
    store.setState({gameState:{...state,observations:{...state.observations,[id]:observation},
      unsignedYouth:{...state.unsignedYouth,[youth.id]:{...youth,discoveredBy:[...new Set([...youth.discoveredBy,state.scout.id])]}},
      reflectionJournal:{...state.reflectionJournal,[entry.id]:{...entry,observationIds:[id]}}}});
  }, journal);
}
