import { describe, expect, it } from "vitest";
import { buildFieldVisit, revealFieldVisit, type FieldVisitPlayer } from "@/engine/fieldwork/account";
import { resolveTacticalClip, skillLabel } from "@/engine/fieldwork/tacticalClips";
import {
  TAPE_REVIEW_CAMERA_FATIGUE,
  TAPE_REVIEW_VIDEOGRAPHER_FATIGUE,
  VIDEOGRAPHER_HIRE_PRICE,
  buildPlayerTouchlineLedger,
  evaluateMarkCalibration,
  getScoutHindsightProfile,
  hireAgencyVideographer,
  ownsTapeCapability,
  reviewRecordedTape,
} from "@/engine/finance/tapeReview";
import type { EyeTestMark, GameState, Player } from "@/engine/core/types";
import type { ObservationSession } from "@/engine/observation/types";

function makePlayer(id: string, firstName: string, lastName: string, position: Player["position"], overrides?: Partial<Player["attributes"]>): Player {
  return {
    id,
    firstName,
    lastName,
    age: 16,
    nationality: "English",
    position,
    clubId: "club-1",
    attributes: {
      firstTouch: 15,
      passing: 14,
      dribbling: 14,
      crossing: 16,
      shooting: 13,
      heading: 8,
      tackling: 7,
      finishing: 14,
      pace: 6,
      strength: 8,
      stamina: 11,
      agility: 14,
      jumping: 8,
      balance: 13,
      composure: 14,
      positioning: 12,
      workRate: 11,
      decisionMaking: 13,
      leadership: 9,
      anticipation: 13,
      offTheBall: 14,
      pressing: 10,
      defensiveAwareness: 8,
      vision: 15,
      marking: 7,
      teamwork: 12,
      injuryProneness: 6,
      consistency: 12,
      bigGameTemperament: 12,
      professionalism: 14,
      ...overrides,
    },
  } as unknown as Player;
}

describe("tacticalClips & tapeReview overhaul", () => {
  it("resolves named 3-beat plays even on wide vantage and surfaces context-matched football skills", () => {
    const p1 = makePlayer("p1", "Fraser", "Hesketh", "RW");
    const p2 = makePlayer("p2", "Isaac", "Quinton", "CM");
    const p3 = makePlayer("p3", "Jasper", "Mantell", "CB");
    const roster: FieldVisitPlayer[] = [
      { id: "p1", name: "Fraser Hesketh", position: "RW", profile: { attributes: p1.attributes } },
      { id: "p2", name: "Isaac Quinton", position: "CM", profile: { attributes: p2.attributes } },
      { id: "p3", name: "Jasper Mantell", position: "CB", profile: { attributes: p3.attributes } },
    ];
    const visit = buildFieldVisit({
      sourceId: "test-showcase-seed-1",
      roster,
      periods: [11, 24, 38, 55, 72],
    });

    const seenSkills = new Set<string>();
    const players = { p1, p2, p3 };

    let session = {
      fieldAccount: visit,
      state: "active",
      currentPhaseIndex: 0,
      fieldwork: {},
      eyeTestMarks: [],
    } as unknown as ObservationSession;

    for (let phase = 0; phase < 5; phase += 1) {
      session = revealFieldVisit({ ...session, currentPhaseIndex: phase });
      const fact = session.fieldAccount!.witnessed.find((w) => w.phaseIndex === phase)?.facts[0];
      expect(fact?.subject).toBeDefined();
      const clip = resolveTacticalClip(session.fieldAccount!, fact!, players);
      expect(clip).not.toBeNull();
      expect(clip!.setup.length).toBeGreaterThan(10);
      expect(clip!.action.length).toBeGreaterThan(10);
      // Context skills always include the underlying tested attribute
      expect(clip!.contextSkills).toContain(clip!.testedAttribute);
      expect(clip!.contextSkills.length).toBeGreaterThanOrEqual(4);
      for (const s of clip!.contextSkills) seenSkills.add(s);
    }

    // Variety across concrete football attributes, never locked to 5 generic traits
    expect(seenSkills.size).toBeGreaterThan(5);
    expect(skillLabel("crossing")).toBe("Crossing");
    expect(skillLabel("finishing")).toBe("Finishing");
  });

  it("evaluates dual-polarity Strength & Red Flag calibration accurately", () => {
    const baseMark: EyeTestMark = {
      id: "m1",
      clipId: "field:s1:0",
      phaseIndex: 0,
      frameIndex: 0,
      playerId: "p1",
      factId: "f1",
      description: "Test play",
      interpretation: "technicalExecution",
      confidence: "working",
      reaction: "concerning",
      taggedAttribute: "crossing",
      clipOutcome: 1,
      clipTestedAttribute: "crossing",
      supported: ["technicalExecution"],
      nextTest: "",
    };

    expect(evaluateMarkCalibration(baseMark).verdict).toBe("spotOn");
    expect(
      evaluateMarkCalibration({ ...baseMark, taggedAttribute: "passing" }).verdict,
    ).toBe("partial");
    expect(
      evaluateMarkCalibration({ ...baseMark, reaction: "promising" }).verdict,
    ).toBe("misread");
    expect(
      evaluateMarkCalibration({ ...baseMark, reaction: "interesting" }).verdict,
    ).toBe("cautious");
  });

  it("supports hiring an Agency Videographer, auditing recorded tape for fatigue, tightening attributes, and revising misreads", () => {
    const p1 = makePlayer("p1", "Fraser", "Hesketh", "RW", { crossing: 17, pace: 5 });
    const markStrength: EyeTestMark = {
      id: "m-str",
      clipId: "field:s1:0",
      phaseIndex: 0,
      frameIndex: 0,
      playerId: "p1",
      factId: "f1",
      description: "Whipped back-post cross",
      interpretation: "technicalExecution",
      confidence: "working",
      reaction: "promising",
      taggedAttribute: "crossing",
      clipOutcome: 0,
      clipTestedAttribute: "crossing",
      supported: ["technicalExecution"],
      nextTest: "",
    };
    const markMisread: EyeTestMark = {
      id: "m-mis",
      clipId: "field:s1:2",
      phaseIndex: 2,
      frameIndex: 0,
      playerId: "p1",
      factId: "f2",
      description: "Caught trailing on recovery sprint",
      interpretation: "physicalExecution",
      confidence: "working",
      reaction: "promising", // Scout misread a negative pace flaw as a strength!
      taggedAttribute: "pace",
      clipOutcome: 1,
      clipTestedAttribute: "pace",
      supported: ["physicalExecution"],
      nextTest: "",
    };

    const state = {
      currentSeason: 1,
      currentWeek: 3,
      scout: {
        id: "scout-1",
        careerTier: 1,
        careerPath: "independent",
        fatigue: 20,
        skills: { playerJudgment: 10 },
      },
      finances: {
        careerPath: "independent",
        balance: 700,
        transactions: [],
      },
      players: { p1 },
      observations: {},
      reflectionJournal: {
        j1: {
          id: "j1",
          sessionId: "s1",
          season: 1,
          week: 3,
          playerIds: ["p1"],
          recordedForStaff: true,
          eyeTestMarks: [markStrength, markMisread],
        },
      },
    } as unknown as GameState;

    // Before buying camera or videographer, tape review is unavailable and Hindsight is Tier 0
    expect(ownsTapeCapability(state)).toBe(false);
    expect(getScoutHindsightProfile(state).tier).toBe(0);
    expect(reviewRecordedTape(state, "m-mis")).toBeNull();

    // Hire Agency Videographer (£450)
    const withVideo = hireAgencyVideographer(state);
    expect(withVideo.finances?.balance).toBe(700 - VIDEOGRAPHER_HIRE_PRICE);
    expect(ownsTapeCapability(withVideo)).toBe(true);

    // Review tape on the misread clip — costs 5 fatigue (vs 8 for camera only)
    expect(TAPE_REVIEW_VIDEOGRAPHER_FATIGUE).toBeLessThan(TAPE_REVIEW_CAMERA_FATIGUE);
    const audited = reviewRecordedTape(withVideo, "m-mis");
    expect(audited).not.toBeNull();
    expect(audited!.fatigueSpent).toBe(TAPE_REVIEW_VIDEOGRAPHER_FATIGUE);
    expect(audited!.audit.verdict).toBe("misread");
    expect(audited!.attributeTightened).toBe("pace");
    expect(audited!.nextState.scout.fatigue).toBe(20 + TAPE_REVIEW_VIDEOGRAPHER_FATIGUE);

    // Verify player's scouted Pace reading tightened around true value (5 ± 1)
    const obs = audited!.nextState.observations["tape-review:m-mis"];
    expect(obs?.attributeReadings[0]?.attribute).toBe("pace");
    expect(obs?.attributeReadings[0]?.rangeLow).toBe(4);
    expect(obs?.attributeReadings[0]?.rangeHigh).toBe(6);

    // Revise the misread tag from tape to a Red Flag on Pace (0 extra fatigue!)
    const revised = reviewRecordedTape(audited!.nextState, "m-mis", {
      reaction: "concerning",
      taggedAttribute: "pace",
    });
    expect(revised).not.toBeNull();
    expect(revised!.fatigueSpent).toBe(0);
    expect(revised!.audit.verdict).toBe("spotOn");

    // Touchline ledger now accurately reflects BOTH a Strength (Crossing) and a Red Flag (Pace)!
    const ledger = buildPlayerTouchlineLedger(revised!.nextState, "p1");
    expect(ledger.strengths.map((s) => s.attribute)).toEqual(["crossing"]);
    expect(ledger.redFlags.map((r) => r.attribute)).toEqual(["pace"]);
  });

  it("tightens scouted attributes for unsignedYouth prospects during Film Room tape review and resolves positional context", () => {
    const youthPlayer = makePlayer("youth-p1", "Chester", "Harcourt", "RB", {
      crossing: 15,
      tackling: 14,
    });
    const mark: EyeTestMark = {
      id: "m-youth",
      clipId: "field:s2:0",
      phaseIndex: 0,
      frameIndex: 0,
      playerId: "youth-p1",
      factId: "f-y1",
      description: "Chester Harcourt clips an accurate cross to the back post.",
      interpretation: "technicalExecution",
      confidence: "working",
      reaction: "promising",
      taggedAttribute: "crossing",
      clipOutcome: 0,
      clipTestedAttribute: "crossing",
      supported: ["technicalExecution"],
      nextTest: "",
    };

    const state = {
      currentSeason: 1,
      currentWeek: 2,
      scout: {
        id: "scout-1",
        careerTier: 1,
        careerPath: "independent",
        fatigue: 10,
        skills: { playerJudgment: 10 },
      },
      finances: {
        careerPath: "independent",
        balance: 500,
        videographerHired: { season: 1, week: 1 },
        transactions: [],
      },
      players: {},
      unsignedYouth: {
        "uy-1": {
          id: "uy-1",
          player: youthPlayer,
          discoveredBy: ["scout-1"],
          placed: false,
          retired: false,
        },
      },
      observations: {},
      reflectionJournal: {
        j2: {
          id: "j2",
          sessionId: "s2",
          season: 1,
          week: 2,
          playerIds: ["youth-p1"],
          recordedForStaff: true,
          eyeTestMarks: [mark],
        },
      },
    } as unknown as GameState;

    const result = reviewRecordedTape(state, "m-youth");
    expect(result).not.toBeNull();
    expect(result!.attributeTightened).toBe("crossing");
    const obs = result!.nextState.observations["tape-review:m-youth"];
    expect(obs?.attributeReadings[0]?.perceivedValue).toBe(15);
    expect(obs?.attributeReadings[0]?.rangeLow).toBe(14);
    expect(obs?.attributeReadings[0]?.rangeHigh).toBe(16);

    const visit = buildFieldVisit({
      sourceId: "youth-pos-context",
      roster: [
        {
          id: "youth-p1",
          name: "Chester Harcourt",
          position: "RB",
          profile: { attributes: youthPlayer.attributes },
        },
      ],
      periods: [12, 34],
    });
    const session = revealFieldVisit({
      fieldAccount: visit,
      state: "active",
      currentPhaseIndex: 0,
      fieldwork: {},
      eyeTestMarks: [],
    } as unknown as ObservationSession);
    const fact = session.fieldAccount!.witnessed[0]?.facts[0];
    expect(fact).toBeDefined();
    const clip = resolveTacticalClip(session.fieldAccount!, fact!, { "youth-p1": youthPlayer });
    expect(clip).not.toBeNull();
    expect(clip!.positionCoreFocus.length).toBeGreaterThan(10);
    expect(clip!.teammatePositions.length).toBe(2);
    expect(clip!.opponentPositions.length).toBe(2);
    expect(clip!.action).not.toContain("#1 Chester Harcourt");
  });

  it("keeps a targeted Goalkeeper involved across at least 5 of 6 passages in a full 22-player watch with keeperAction choreography", () => {
    const positions = ["GK", "RB", "CB", "CB", "LB", "CDM", "CM", "CM", "RW", "LW", "ST"] as const;
    const roster: FieldVisitPlayer[] = [];
    const players: Record<string, Player> = {};
    for (let side = 0; side < 2; side += 1) {
      for (let i = 0; i < positions.length; i += 1) {
        const id = `p-${side}-${i}`;
        const pos = positions[i]!;
        const p = makePlayer(id, side === 0 && i === 0 ? "Evan" : `P${side}${i}`, side === 0 && i === 0 ? "Peverell" : "Field", pos);
        players[id] = p;
        roster.push({
          id,
          name: side === 0 && i === 0 ? "Evan Peverell" : undefined,
          position: pos,
          profile: { attributes: p.attributes },
        });
      }
    }
    const visit = buildFieldVisit({
      sourceId: "gk-mandate-watch-22",
      roster,
      periods: [10, 24, 39, 54, 68, 82],
    });
    const gkShirt = visit.participants.find((p) => p.playerId === "p-0-0")!;
    expect(gkShirt).toBeDefined();

    let session = {
      fieldAccount: { ...visit, nextFocus: gkShirt.alias },
      state: "active",
      currentPhaseIndex: 0,
      fieldwork: { subjectId: "p-0-0" },
      eyeTestMarks: [],
    } as unknown as ObservationSession;

    let activeGkPassages = 0;
    for (let phase = 0; phase < 6; phase += 1) {
      session = revealFieldVisit({ ...session, currentPhaseIndex: phase });
      const fact = session.fieldAccount!.witnessed.find((w) => w.phaseIndex === phase)?.facts[0];
      if (fact?.subject) {
        activeGkPassages += 1;
        const clip = resolveTacticalClip(session.fieldAccount!, fact, players);
        expect(clip).not.toBeNull();
        expect(clip!.animationType).toBe("keeperAction");
      }
    }
    expect(activeGkPassages).toBeGreaterThanOrEqual(5);
  });

  it("aligns core position focus with playingRole when out of position and filters 11v11 prose on 5v5 grounds", () => {
    const striker = makePlayer("st-1", "Owen", "Marsh", "ST");
    const visit = buildFieldVisit({
      sourceId: "oop-cdm-test",
      roster: [
        { id: "st-1", name: "Owen Marsh", position: "ST", profile: { attributes: striker.attributes } },
        { id: "cb-1", position: "CB" },
        { id: "cm-1", position: "CM" },
      ],
      periods: [15, 30, 45, 60, 75, 88],
    });
    const subject = visit.participants.find((p) => p.playerId === "st-1")!;
    const mate = visit.participants.find((p) => p.side === subject.side && p.alias !== subject.alias)!;
    const opp = visit.participants.find((p) => p.side !== subject.side)!;
    visit.spells[0]!.incidents = [{
      version: 1,
      problemId: "cdm-winner-loose-control",
      actorId: String(subject.alias),
      partnerId: String(mate.alias),
      opponentId: String(opp.alias),
      resolution: 0,
    }];
    const fact = {
      sourceId: visit.sourceId,
      phaseIndex: 0,
      minute: 15,
      factId: "field:oop-cdm-test:0:non-showcase-seed",
      text: "Loose touch contested centrally.",
      subject: { alias: subject.alias, label: subject.label, playerId: subject.playerId },
      problemId: "cdm-winner-loose-control",
      vantage: "actor" as const,
    };
    const clip = resolveTacticalClip(visit, fact, { "st-1": striker }, { smallSided: true });
    expect(clip).not.toBeNull();
    if (!clip!.isShowcase) {
      expect(clip!.playingRole).toBe("CDM");
      expect(clip!.outOfPosition).toBe(true);
      expect(clip!.positionCoreFocus.toLowerCase()).not.toContain("finishing");
      expect(clip!.positionCoreFocus.toLowerCase()).toContain("screening");
    }
    expect(clip!.setup.toLowerCase()).not.toContain("forty yards of open grass");
  });
});


