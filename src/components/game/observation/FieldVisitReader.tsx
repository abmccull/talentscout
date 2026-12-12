"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Film,
  HelpCircle,
  NotebookPen,
  SlidersHorizontal,
  Sparkles,
  Star,
  ThumbsDown,
  ThumbsUp,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { isPendingScoutCard } from "@/components/game/new-game/scoutCardPresets";
import { useGameStore } from "@/stores/gameStore";
import type { EyeTestMark, PlayerAttribute } from "@/engine/core/types";
import type { ObservationSession } from "@/engine/observation/types";
import { isOpeningDiscoverySession } from "@/engine/youth/openingCase";
import { findTouchlineEncounter } from "@/engine/rivals/touchlineEncounter";
import { fieldAreaLabels, isFieldArea, openingFieldArea } from "@/engine/fieldwork/areas";
import { interpretationsForFieldFact } from "@/engine/fieldwork/account";
import { witnessedReturnQuestion } from "@/engine/fieldwork/returnQuestion";
import { WATCH_QUESTIONS } from "@/engine/observation/footballCase";
import {
  SCOUTABLE_SKILLS,
  classificationForSkill,
  isCoreAttributeForPosition,
  resolveTacticalClip,
  skillLabel,
  type ScoutableSkillDomain,
} from "@/engine/fieldwork/tacticalClips";
import {
  evaluateMarkCalibration,
  getScoutHindsightProfile,
  hasAgencyVideographer,
  ownsTapeCapability,
} from "@/engine/finance/tapeReview";
import { FieldTerms } from "./FieldTerms";
import { FieldDiagram, useFieldDiagram } from "./FieldDiagram";
import {
  IsometricTacticalPitch,
  extractShirtNumber,
  type PitchParticipantPin,
} from "./IsometricTacticalPitch";
import { canFileRoutineVisit } from "@/stores/actions/routineFieldwork";
import { useFieldworkController } from "./useFieldworkController";
import { FieldworkExit } from "./FieldworkExit";
import { FOLLOW_UP_QUESTIONS } from "@/engine/observation/watchQuestionDefinitions";

type ScoutVerdict = "promising" | "concerning" | "interesting";

const SKILL_DOMAINS: readonly ScoutableSkillDomain[] = [
  "Technical",
  "Physical",
  "Mental",
  "Tactical",
];

export function FieldVisitReader({ session }: { session: ObservationSession }) {
  const game = useGameStore((s) => s.gameState);
  const [diagram, setDiagram] = useFieldDiagram();
  const surface = useFieldworkController();
  const markButton = useRef<HTMLButtonElement>(null);
  const readingSummary = useRef<HTMLElement>(null);
  const moveFocusAfterMark = useRef(false);
  const [message, setMessage] = useState("");
  const [selection, setSelection] = useState<string | undefined>(undefined);
  const [selectedVerdict, setSelectedVerdict] = useState<ScoutVerdict | null>(null);
  const [selectedSkill, setSelectedSkill] = useState<PlayerAttribute | null>(null);
  const [showAllSkills, setShowAllSkills] = useState(false);
  const [showAllShirts, setShowAllShirts] = useState(false);
  const [activeBeat, setActiveBeat] = useState<1 | 2 | 3>(1);
  const [showDebrief, setShowDebrief] = useState(false);

  const visit = session.fieldAccount!;
  const opening = isOpeningDiscoverySession(session);
  const prologue =
    opening && game?.veteranPrologue?.activityInstanceId === session.activityInstanceId
      ? game?.veteranPrologue
      : undefined;
  const commissioned = session.fieldwork?.subjectId
    ? game?.followUpQuestions?.[session.fieldwork.subjectId]?.question
    : undefined;
  const brief =
    session.eyeTestFollowUp?.question
    || (commissioned && FOLLOW_UP_QUESTIONS[commissioned])
    || (session.mandateVisit?.role === "keeper"
      ? "The club has a goalkeeping vacancy. What can you establish about the keeper on this visit?"
      : session.mandateVisit?.role === "winger"
        ? "The winger is your private lead. Does this visit justify putting their name forward?"
        : undefined);

  const setup = session.state === "setup";
  const phase = session.currentPhaseIndex;
  const last = phase >= session.phases.length - 1;
  const current = visit.witnessed.find((w) => w.phaseIndex === phase);
  const fact = current?.facts[0];
  const shirt = visit.participants.find((p) => p.alias === visit.nextFocus);
  const marks = useMemo(() => session.eyeTestMarks ?? [], [session.eyeTestMarks]);
  const latest = marks.at(-1);
  const named = [...new Set(marks.flatMap((m) => (m.contextual ? [] : [m.playerId])))];

  const pickPrimaryTaggedLead = (allMarks: readonly EyeTestMark[]): string | undefined => {
    const counts = new Map<string, number>();
    const positiveCounts = new Map<string, number>();
    for (const mark of allMarks) {
      if (mark.contextual) continue;
      counts.set(mark.playerId, (counts.get(mark.playerId) ?? 0) + 1);
      if (mark.reaction === "promising") {
        positiveCounts.set(mark.playerId, (positiveCounts.get(mark.playerId) ?? 0) + 1);
      }
    }
    let bestId: string | undefined;
    let bestScore = -1;
    for (const [playerId, count] of counts.entries()) {
      const score = count * 2 + (positiveCounts.get(playerId) ?? 0);
      if (
        score > bestScore
        || (score === bestScore && playerId === game?.openingCase?.playerId)
      ) {
        bestId = playerId;
        bestScore = score;
      }
    }
    return bestId;
  };

  const defaultLead = pickPrimaryTaggedLead(marks);
  const selected =
    selection === ""
      ? undefined
      : selection !== undefined && named.includes(selection)
        ? selection
        : defaultLead;
  const ground = session.observationGround;
  const isSmallSided = Boolean(
    (ground?.playersPerSide ?? 11) <= 5
    || ground?.setting === "street"
    || ground?.setting === "futsal",
  );
  const savedMark = marks.find((m) => m.factId === fact?.factId);
  const marked = Boolean(savedMark);

  // Unified player lookup covering both club rosters AND unsigned youth prospects
  const allPlayersById = useMemo(() => {
    const map: Record<string, import("@/engine/core/types").Player> = {
      ...(game?.players ?? {}),
    };
    if (game?.unsignedYouth) {
      for (const youth of Object.values(game.unsignedYouth)) {
        if (youth.player?.id && !map[youth.player.id]) {
          map[youth.player.id] = youth.player;
        }
      }
    }
    return map;
  }, [game?.players, game?.unsignedYouth]);

  // Resolve vivid named 3-beat tactical clip + context-matched football skills
  const tacticalClip = useMemo(
    () => (fact ? resolveTacticalClip(visit, fact, allPlayersById, { smallSided: isSmallSided }) : null),
    [visit, fact, allPlayersById, isSmallSided],
  );
  const area = tacticalClip?.isShowcase ? tacticalClip.area : openingFieldArea(fact?.problemId);
  const focusedShirtPosition = shirt?.playerId ? allPlayersById[shirt.playerId]?.position : undefined;

  // Play-First Cold Open: drop player directly onto Passage 1 of the live pitch
  useEffect(() => {
    if (setup && opening && isPendingScoutCard()) {
      useGameStore.getState().beginSession();
    }
  }, [setup, opening]);

  // Scroll back to top on mobile/desktop whenever moving to a new passage or opening Debrief
  // so the player always sees Beat 1 of the animated tactical pitch.
  useEffect(() => {
    if (typeof window === "undefined") return;
    window.scrollTo({ top: 0, behavior: "auto" });
    document.getElementById("game-main")?.scrollTo({ top: 0, behavior: "auto" });
  }, [phase, showDebrief]);

  // NEVER pre-select a verdict or trait! Every passage starts completely clean & neutral.
  useEffect(() => {
    if (savedMark) {
      setSelectedVerdict(
        savedMark.reaction === "needs_more_data" ? "interesting" : savedMark.reaction,
      );
      setSelectedSkill(savedMark.taggedAttribute ?? null);
    } else {
      setSelectedVerdict(null);
      setSelectedSkill(null);
    }
    setShowAllSkills(false);
    setActiveBeat(1);
  }, [phase, fact?.factId, savedMark]);

  useLayoutEffect(() => {
    if (!moveFocusAfterMark.current) return;
    moveFocusAfterMark.current = false;
    (marked ? readingSummary.current : markButton.current)?.focus();
  }, [marked]);

  const draft =
    session.fieldReadingDraft?.factId === fact?.factId
      ? session.fieldReadingDraft?.reading
      : undefined;
  const reading = {
    comparedPrediction: draft?.comparedPrediction ?? savedMark?.comparedPrediction,
    note: draft?.note ?? savedMark?.note ?? "",
    nextTest: draft?.nextTest ?? savedMark?.nextTest ?? "",
    reaction: draft?.reaction ?? savedMark?.reaction ?? selectedVerdict ?? "promising",
    interpretation:
      draft?.interpretation
      ?? savedMark?.interpretation
      ?? classificationForSkill(selectedSkill ?? undefined),
  } as const;
  const { note, nextTest, reaction: opinion, interpretation, comparedPrediction } = reading;
  const prediction = session.eyeTestFollowUp?.hypothesis;
  const canCompare = Boolean(
    prediction
      && session.eyeTestFollowUp
      && witnessedReturnQuestion(prediction.question, session.eyeTestFollowUp.playerId, fact),
  );
  const editReading = (change: Partial<typeof reading>) => {
    if (fact) useGameStore.getState().draftFieldReading(fact.factId, { ...reading, ...change });
  };
  const store = useGameStore.getState;
  const encounter = game && findTouchlineEncounter(game, session);

  const commitPendingCallIfReady = (keyboardTriggered = false) => {
    if (!fact?.subject || marked || (selectedVerdict === null && selectedSkill === null)) {
      return false;
    }
    moveFocusAfterMark.current = keyboardTriggered;
    const filed = store().fileFieldFact(fact.factId);
    if (!filed) {
      moveFocusAfterMark.current = false;
      return false;
    }
    const verdictToSave: EyeTestMark["reaction"] = selectedVerdict ?? "interesting";
    const skillToSave = selectedSkill ?? undefined;
    const supportedInterps = interpretationsForFieldFact(fact);
    const skillInterp = classificationForSkill(skillToSave);
    const chosenInterp =
      verdictToSave === "interesting"
        ? "noConclusion"
        : skillToSave && supportedInterps.includes(skillInterp)
          ? skillInterp
          : supportedInterps[0] ?? skillInterp;
    const verdictPrefix =
      verdictToSave === "promising"
        ? "+ Strength"
        : verdictToSave === "concerning"
          ? "− Red Flag"
          : "? Re-test";
    const autoNote =
      note.trim()
      || (skillToSave ? `${verdictPrefix}: ${skillLabel(skillToSave)}` : verdictPrefix);
    if (
      store().addFieldReading(fact.factId, {
        comparedPrediction,
        reaction: verdictToSave,
        interpretation: chosenInterp,
        taggedAttribute: skillToSave,
        clipOutcome: tacticalClip?.actualResolution,
        clipTestedAttribute: tacticalClip?.testedAttribute,
        clipSummary: tacticalClip
          ? [tacticalClip.action, tacticalClip.outcome].filter(Boolean).join(" ")
          : undefined,
        witnessedArea: area,
        note: autoNote,
        nextTest,
      })
    ) {
      setMessage("Call saved to notebook.");
      return true;
    }
    return false;
  };

  const commitFinish = () => {
    void import("@/lib/mobile/haptics")
      .then(({ triggerHaptic }) => triggerHaptic("medium"))
      .catch(() => {});
    const liveMarks = store().activeSession?.eyeTestMarks ?? marks;
    const liveNamed = [...new Set(liveMarks.flatMap((m) => (m.contextual ? [] : [m.playerId])))];
    const resolvedLead =
      selection === ""
        ? null
        : selection !== undefined && liveNamed.includes(selection)
          ? selection
          : pickPrimaryTaggedLead(liveMarks) ?? null;
    store().finishFieldwork(resolvedLead);
  };

  const leave = () => {
    commitPendingCallIfReady(false);
    const liveMarks = store().activeSession?.eyeTestMarks ?? marks;
    const namedMarks = liveMarks.filter((m) => !m.contextual);
    if (!showDebrief && namedMarks.length > 0) {
      setShowDebrief(true);
      return;
    }
    commitFinish();
  };

  const handleBeatChange = useCallback((beat: 1 | 2 | 3) => {
    setActiveBeat(beat);
  }, []);

  // Build pitch pins with accurate Home/Away side separation (teammates vs opponents)
  const pitchPins = useMemo<PitchParticipantPin[]>(() => {
    const subjectAlias = fact?.subject?.alias;
    const subjectShirt = visit.participants.find((p) => p.alias === subjectAlias);
    const subjectSide = subjectShirt?.side ?? "Home";

    const list = visit.participants.map((p, idx) => {
      const isSubject = subjectAlias !== undefined ? p.alias === subjectAlias : idx === 0;
      const role: PitchParticipantPin["role"] = isSubject
        ? "focus"
        : p.side === subjectSide
          ? "teammate"
          : "opponent";
      return {
        alias: p.alias,
        label: p.label,
        shirtNumber: String(p.shirt ?? extractShirtNumber(p.label, idx)),
        isSubject,
        isFocused: visit.nextFocus === p.alias,
        role,
      };
    });
    if (list.length === 0 && fact?.subject) {
      list.push({
        alias: 1,
        label: fact.subject.label,
        shirtNumber: extractShirtNumber(fact.subject.label, 0),
        isSubject: true,
        isFocused: true,
        role: "focus",
      });
    }
    return list;
  }, [visit.participants, visit.nextFocus, fact]);

  // Separate named prospects from anonymous bib shirts so Watch Next Spell stays super clean!
  const { namedParticipants, bibParticipants } = useMemo(() => {
    const namedList = visit.participants.filter((p) => Boolean(p.playerId));
    const bibList = visit.participants.filter((p) => !p.playerId);
    return { namedParticipants: namedList, bibParticipants: bibList };
  }, [visit.participants]);

  const handleSelectVerdict = (verdict: ScoutVerdict) => {
    void import("@/lib/mobile/haptics")
      .then(({ triggerHaptic }) => triggerHaptic("selection"))
      .catch(() => {});
    setSelectedVerdict((prev) => (prev === verdict ? null : verdict));
  };

  const handleSelectSkill = (attr: PlayerAttribute) => {
    void import("@/lib/mobile/haptics")
      .then(({ triggerHaptic }) => triggerHaptic("selection"))
      .catch(() => {});
    setSelectedSkill((prev) => (prev === attr ? null : attr));
  };

  const hasNewCallReady = Boolean(fact?.subject && !marked && (selectedVerdict !== null || selectedSkill !== null));
  const effectiveVerdict: ScoutVerdict = selectedVerdict ?? "interesting";

  const handlePrimaryAction = (event: React.MouseEvent<HTMLButtonElement>) => {
    void import("@/lib/mobile/haptics")
      .then(({ triggerHaptic }) => triggerHaptic("medium"))
      .catch(() => {});

    commitPendingCallIfReady(event.detail === 0);

    const liveState = store().gameState;
    const liveSession = store().activeSession;
    const liveEncounter =
      liveState && liveSession
        ? findTouchlineEncounter(liveState, liveSession)
        : encounter;
    if (liveEncounter) return;
    if (!last) {
      store().advanceSessionPhase();
    } else {
      leave();
    }
  };

  const routine = canFileRoutineVisit(session) ? (
    <div className="mt-3">
      <Button
        variant="outline"
        size="sm"
        aria-describedby="routine-remit"
        onClick={() => store().fileRoutineVisit()}
      >
        File routine visit
      </Button>
      <p id="routine-remit" className="mt-1 text-xs text-[var(--muted-foreground)]">
        Stay {shirt ? `with ${shirt.label}` : "on whole play"} through the final spell.
      </p>
    </div>
  ) : null;

  const venueName = ground?.groundName ?? "Local Touchline";
  const totalPassages = Math.max(1, session.phases.length);
  const clockLabel = fact ? `${String(fact.minute).padStart(2, "0")}:00` : "KICK-OFF";

  // Build Post-Visit Match Debrief data
  const debriefSummary = useMemo(() => {
    if (!showDebrief) return null;
    const namedMarks = marks.filter((m) => !m.contextual);
    const byPlayer = new Map<
      string,
      {
        playerId: string;
        name: string;
        position?: string;
        strengths: EyeTestMark[];
        redFlags: EyeTestMark[];
        retests: EyeTestMark[];
        marks: EyeTestMark[];
      }
    >();
    for (const m of namedMarks) {
      const p = allPlayersById[m.playerId];
      const sessionP = session.players.find((sp) => sp.playerId === m.playerId);
      const existing = byPlayer.get(m.playerId) ?? {
        playerId: m.playerId,
        name: p ? `${p.firstName} ${p.lastName}` : sessionP?.name ?? m.playerId,
        position: p?.position,
        strengths: [],
        redFlags: [],
        retests: [],
        marks: [],
      };
      if (m.reaction === "promising") existing.strengths.push(m);
      else if (m.reaction === "concerning") existing.redFlags.push(m);
      else existing.retests.push(m);
      existing.marks.push(m);
      byPlayer.set(m.playerId, existing);
    }

    const hindsight = game ? getScoutHindsightProfile(game) : null;
    const tapeCaptured = Boolean(
      session.fieldKitAtArrival || (game && ownsTapeCapability(game)),
    );
    const hasVideographer = Boolean(game && hasAgencyVideographer(game));
    const gradedMarks = namedMarks.filter((m) => m.clipOutcome !== undefined);
    const sharpCount = gradedMarks.filter((m) => {
      const audit = evaluateMarkCalibration(m);
      return audit.verdict === "spotOn" || audit.verdict === "partial" || audit.verdict === "cautious";
    }).length;

    return {
      prospects: [...byPlayer.values()],
      hindsight,
      tapeCaptured,
      hasVideographer,
      gradedCount: gradedMarks.length,
      sharpCount,
    };
  }, [showDebrief, marks, game, allPlayersById, session.players, session.fieldKitAtArrival]);

  // Adaptive CTA styling & copy
  const ctaStyles = hasNewCallReady
    ? effectiveVerdict === "concerning"
      ? "bg-gradient-to-r from-[#f08b7d] via-[#e9a47f] to-[#e0be7c] text-[#1a0f0e] shadow-[0_12px_28px_rgba(240,139,125,0.28)]"
      : effectiveVerdict === "promising"
        ? "atelier-cta text-[var(--primary-foreground)]"
        : "bg-gradient-to-r from-[#d8c68f] to-[#e4c686] text-[#151208] shadow-[0_10px_24px_rgba(224,190,124,0.24)]"
    : "border border-[var(--border-strong)] bg-[rgba(22,33,26,0.9)] text-white hover:border-[var(--primary)]/50";

  const ctaLabel = (() => {
    if (hasNewCallReady) {
      const skillText = selectedSkill ? ` ${skillLabel(selectedSkill).toUpperCase()}` : "";
      if (effectiveVerdict === "promising") {
        return last ? `Log Strength:${skillText} & Finish` : `Log Strength:${skillText} & Continue`;
      }
      if (effectiveVerdict === "concerning") {
        return last ? `Log Red Flag:${skillText} & Finish` : `Log Red Flag:${skillText} & Continue`;
      }
      return last ? `Flag Re-Test:${skillText} & Finish` : `Flag Re-Test:${skillText} & Continue`;
    }
    return last ? "Finish Visit & Review Notes" : "Next Passage";
  })();

  // Post-Visit Match Debrief Screen
  if (showDebrief && debriefSummary) {
    return (
      <section
        ref={surface}
        aria-label="Match scouting debrief"
        data-testid="fieldwork-debrief"
        className="relative min-h-full overflow-x-hidden bg-transparent pb-[calc(2rem+var(--safe-bottom,env(safe-area-inset-bottom)))] pt-3"
      >
        <div className="relative z-10 mx-auto w-full max-w-2xl space-y-4 px-4 sm:px-6">
          <div className="text-center">
            <p className="dossier-eyebrow">Full-Time Touchline Debrief</p>
            <h1 className="mt-1 text-2xl font-extrabold uppercase tracking-tight text-white sm:text-3xl">
              {venueName}
            </h1>
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              Your logged Strengths, Red Flags, and Re-test calls are now updating each prospect&apos;s dossier.
            </p>
          </div>

          {/* Hindsight / Tape Status Strip */}
          <div className="atelier-card flex flex-wrap items-center justify-between gap-2.5 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--accent)]">
                {debriefSummary.hindsight?.label ?? "Touchline Fog of War"}
              </p>
              <p className="mt-0.5 text-xs text-[#c7d4ca]">
                {debriefSummary.hindsight?.tier === 2 && debriefSummary.gradedCount > 0
                  ? `Veteran Hindsight: ${debriefSummary.sharpCount} of ${debriefSummary.gradedCount} calls aligned cleanly with the play.`
                  : debriefSummary.hindsight?.tier === 1 && debriefSummary.gradedCount > 0
                    ? `Developing Hindsight: ${debriefSummary.sharpCount} of ${debriefSummary.gradedCount} touchline calls felt sharp.`
                    : debriefSummary.tapeCaptured
                      ? debriefSummary.hasVideographer
                        ? "Your Agency Videographer captured multi-angle tape. Open any player's Dossier → Film Room to audit your calls."
                        : "Touchline Camera captured your tagged plays. Open any player's Dossier → Film Room to audit on tape."
                      : "Pure Fog of War: invest in a Touchline Camera (£180) or Agency Videographer (£450) to review tape & calibrate calls."}
              </p>
            </div>
            {debriefSummary.tapeCaptured && (
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--primary)]/45 bg-[var(--primary)]/14 px-2.5 py-1 text-xs font-bold text-[var(--primary)]">
                <Film size={13} aria-hidden="true" />
                Tape Saved
              </span>
            )}
          </div>

          {/* Prospect Breakdown Cards */}
          <div className="space-y-3">
            {debriefSummary.prospects.map((prospect) => (
              <div key={prospect.playerId} className="atelier-card-active space-y-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-extrabold text-white">{prospect.name}</h2>
                    {prospect.position && (
                      <p className="text-xs font-semibold text-[var(--accent)]">{prospect.position}</p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
                    {prospect.strengths.length > 0 && (
                      <span className="rounded-full border border-[var(--primary)]/45 bg-[var(--primary)]/16 px-2.5 py-0.5 text-[var(--primary)]">
                        +{prospect.strengths.length} Strength{prospect.strengths.length > 1 ? "s" : ""}
                      </span>
                    )}
                    {prospect.redFlags.length > 0 && (
                      <span className="rounded-full border border-rose-400/45 bg-rose-500/16 px-2.5 py-0.5 text-rose-300">
                        −{prospect.redFlags.length} Flag{prospect.redFlags.length > 1 ? "s" : ""}
                      </span>
                    )}
                    {prospect.retests.length > 0 && (
                      <span className="rounded-full border border-[var(--accent)]/45 bg-[var(--accent)]/16 px-2.5 py-0.5 text-[#f5dba1]">
                        ?{prospect.retests.length} Re-test{prospect.retests.length > 1 ? "s" : ""}
                      </span>
                    )}
                  </div>
                </div>

                {/* Strengths vs Red Flags Split */}
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div className="rounded-xl border border-[var(--primary)]/25 bg-[var(--primary)]/[0.06] p-2.5">
                    <p className="text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-[var(--primary)]">
                      Strengths Logged
                    </p>
                    {prospect.strengths.length > 0 ? (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {prospect.strengths.map((m) => (
                          <span
                            key={m.id}
                            className="rounded-full border border-[var(--primary)]/40 bg-[var(--primary)]/14 px-2.5 py-0.5 text-xs font-bold text-[#dff5d0]"
                          >
                            + {skillLabel(m.taggedAttribute)}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-1 text-xs text-[var(--muted-foreground)]">None flagged</p>
                    )}
                  </div>

                  <div className="rounded-xl border border-rose-400/25 bg-rose-500/[0.06] p-2.5">
                    <p className="text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-rose-300">
                      Red Flags Logged
                    </p>
                    {prospect.redFlags.length > 0 ? (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {prospect.redFlags.map((m) => (
                          <span
                            key={m.id}
                            className="rounded-full border border-rose-400/40 bg-rose-500/16 px-2.5 py-0.5 text-xs font-bold text-rose-200"
                          >
                            − {skillLabel(m.taggedAttribute)}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-1 text-xs text-[var(--muted-foreground)]">None flagged</p>
                    )}
                  </div>
                </div>

                {prospect.retests.length > 0 && (
                  <div className="rounded-xl border border-[var(--accent)]/25 bg-[var(--accent)]/[0.06] p-2.5">
                    <p className="text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-[#f0d39a]">
                      Flagged to Re-test
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {prospect.retests.map((m) => (
                        <span
                          key={m.id}
                          className="rounded-full border border-[var(--accent)]/40 bg-[var(--accent)]/14 px-2.5 py-0.5 text-xs font-bold text-[#faecc6]"
                        >
                          ? {skillLabel(m.taggedAttribute)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Veteran Hindsight (Tier 2) Call-by-Call Breakdown */}
                {debriefSummary.hindsight?.tier === 2 && (
                  <div className="space-y-1.5 border-t border-[var(--border)] pt-2.5">
                    <p className="text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-[var(--accent)]">
                      Veteran Hindsight Audit
                    </p>
                    {prospect.marks.map((m) => {
                      const audit = evaluateMarkCalibration(m);
                      if (audit.verdict === "ungraded") return null;
                      return (
                        <p key={m.id} className="text-xs text-[#cfdcd2]">
                          <span
                            className={
                              audit.verdict === "spotOn"
                                ? "font-bold text-[var(--primary)]"
                                : audit.verdict === "misread"
                                  ? "font-bold text-rose-300"
                                  : "font-bold text-[#f0d39a]"
                            }
                          >
                            {audit.headline}:
                          </span>{" "}
                          {audit.detail}
                        </p>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Lead selector if multiple players tagged on opening match */}
          {opening && named.length > 1 && (
            <div className="atelier-card p-3.5">
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-[var(--accent)]">
                Lead Prospect to Follow
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {named.map((id) => {
                  const p = allPlayersById[id];
                  const label = p
                    ? `${p.firstName} ${p.lastName} (${p.position})`
                    : session.players.find((sp) => sp.playerId === id)?.name ?? id;
                  const active = selected === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setSelection(id)}
                      className={`min-h-10 rounded-full px-3.5 text-xs font-bold transition ${
                        active ? "atelier-pill-active" : "atelier-pill"
                      }`}
                    >
                      {active ? "✓ " : ""}{label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <button
            type="button"
            data-testid="fieldwork-debrief-confirm"
            onClick={commitFinish}
            className="atelier-cta flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl px-6 text-sm font-extrabold uppercase tracking-[0.06em] text-[var(--primary-foreground)] transition"
          >
            <span>{opening ? "Make Your Call on This Lead" : "Save Notes & Return"}</span>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      ref={surface}
      aria-label="Scouting visit"
      className="relative min-h-full overflow-x-hidden bg-transparent pb-[calc(1.5rem+var(--safe-bottom,env(safe-area-inset-bottom)))] pt-2"
      data-testid="fieldwork-reader"
    >
      <div className="relative z-10 mx-auto w-full max-w-5xl px-3.5 sm:px-6 lg:py-3">
        {/* Non-Truncating Venue + Passage Pill + Clock Header */}
        <header data-testid="fieldwork-ground" className="mb-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h1 className="truncate text-sm font-extrabold uppercase tracking-tight text-white sm:text-xl">
                {venueName}
              </h1>
              {ground?.pitchName && (
                <p className="truncate text-[0.6875rem] font-medium text-[#9eb2a4]">
                  {ground.pitchName}
                </p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {!setup && (
                <span className="whitespace-nowrap rounded-full border border-[var(--accent)]/40 bg-[var(--accent)]/12 px-2.5 py-0.5 text-xs font-extrabold tracking-[0.06em] text-[#f0d39a] tabular-nums">
                  PASSAGE {phase + 1}/{totalPassages}
                </span>
              )}
              <span className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-[#cfdcd2] tabular-nums">
                {clockLabel}
              </span>
            </div>
          </div>

          {/* Segmented Passage Progress Bar */}
          {!setup && (
            <div className="mt-2 grid gap-1.5" style={{ gridTemplateColumns: `repeat(${totalPassages}, minmax(0, 1fr))` }}>
              {Array.from({ length: totalPassages }).map((_, idx) => {
                const active = idx <= phase;
                return (
                  <div
                    key={idx}
                    className={`h-1.5 rounded-full transition-all duration-300 ${
                      active
                        ? "bg-[var(--primary)] shadow-[0_0_12px_rgba(184,220,159,0.5)]"
                        : "bg-white/[0.1]"
                    }`}
                  />
                );
              })}
            </div>
          )}

          {!setup && brief && (
            <p className="mt-2 rounded-xl border border-[var(--accent)]/25 bg-[var(--accent)]/[0.08] px-3 py-1.5 text-xs font-medium text-[#f1deb5]">
              {brief}
            </p>
          )}
        </header>

        {setup ? (
          <section className="mx-auto max-w-2xl space-y-4 py-2">
            <IsometricTacticalPitch
              participants={pitchPins}
              phaseIndex={0}
              subjectLabel={shirt?.label ?? "PRE-MATCH PITCH"}
              focusPosition={focusedShirtPosition}
              smallSided={isSmallSided}
              animationType={focusedShirtPosition === "GK" ? "keeperAction" : "throughBall"}
              resolution={0}
            />
            <div className="atelier-card-active p-5">
              <p className="dossier-eyebrow">Touchline Brief</p>
              <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-white">
                {prologue?.title ?? (opening ? "Your first look" : "Ready on the touchline")}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[#cfdcd2]">
                {brief
                  || prologue?.premise
                  || (shirt
                    ? `Keep your eyes on ${shirt.label}. Call out both real strengths and red flags as the play unfolds.`
                    : "Watch each animated play, call Strengths or Red Flags honestly, and tag the exact skill tested.")}
              </p>
              {prologue && (
                <p className="mt-2 text-xs text-[var(--accent)]">
                  {prologue.deadline} · {prologue.stakeholderConflict}
                </p>
              )}
              <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
                <Button
                  size="lg"
                  className="flex-1 uppercase tracking-[0.05em]"
                  data-tutorial-id="fieldwork-begin"
                  data-testid="fieldwork-begin"
                  onClick={() => store().beginSession()}
                >
                  <span>{opening ? "Watch the Match" : "Begin Visit"}</span>
                  <ChevronRight size={18} aria-hidden="true" />
                </Button>
                {!opening && (
                  <Button variant="outline" size="lg" onClick={() => store().endObservationSession()}>
                    Back to Desk
                  </Button>
                )}
              </div>
              {routine}
            </div>
          </section>
        ) : (
          current &&
          fact && (
            <div className="grid items-start gap-3.5 lg:grid-cols-[minmax(0,1.6fr)_minmax(280px,1fr)]">
              <article className="min-w-0 space-y-2.5">
                {/* Auto-Playing 2.8s 3-Beat Animated Isometric Tactical Clip */}
                <IsometricTacticalPitch
                  participants={pitchPins}
                  phaseIndex={phase}
                  subjectLabel={tacticalClip ? tacticalClip.actorName : fact.subject?.label ?? shirt?.label}
                  focusPosition={tacticalClip?.playingRole ?? focusedShirtPosition}
                  teammatePositions={tacticalClip?.teammatePositions}
                  opponentPositions={tacticalClip?.opponentPositions}
                  clipKey={tacticalClip?.clipKey ?? fact.factId}
                  animationType={
                    tacticalClip?.animationType
                    ?? (focusedShirtPosition === "GK" ? "keeperAction" : "throughBall")
                  }
                  resolution={tacticalClip?.actualResolution ?? 0}
                  quiet={!fact.subject}
                  smallSided={isSmallSided}
                  onBeatChange={handleBeatChange}
                  onSelectParticipant={(alias) => {
                    void import("@/lib/mobile/haptics")
                      .then(({ triggerHaptic }) => triggerHaptic("selection"))
                      .catch(() => {});
                    store().chooseFieldFocus(alias);
                  }}
                />

                {/* Crystal-Clear Named 3-Beat Narration + Position Context + Dual-Polarity Tagging */}
                <div className="atelier-card p-3 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="min-w-0 flex flex-wrap items-center gap-1.5">
                      <p
                        data-testid="fieldwork-subject-heading"
                        data-subject-label={fact.subject?.label ?? ""}
                        className="text-xs font-extrabold uppercase tracking-[0.1em] text-[var(--accent)]"
                      >
                        {tacticalClip
                          ? `${tacticalClip.actorName} · ${tacticalClip.playingRole} · ${fact.minute}′`
                          : `${fact.subject?.label ?? "Passage Update"} · ${fact.minute}′`}
                      </p>
                      {tacticalClip && (
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[0.6875rem] font-bold ${
                            tacticalClip.outOfPosition
                              ? "border-amber-400/50 bg-amber-500/16 text-[#f8d792]"
                              : "border-[var(--primary)]/35 bg-[var(--primary)]/12 text-[#cfecc0]"
                          }`}
                        >
                          {tacticalClip.outOfPosition
                            ? `Out of Pos · Nat ${tacticalClip.actorPosition} at ${tacticalClip.playingRole}`
                            : `In Role · ${tacticalClip.positionRoleLabel}`}
                        </span>
                      )}
                    </div>
                    {marked && savedMark && (
                      <span
                        className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                          savedMark.reaction === "concerning"
                            ? "border-rose-400/50 bg-rose-500/18 text-rose-200"
                            : savedMark.reaction === "promising"
                              ? "border-[var(--primary)]/50 bg-[var(--primary)]/18 text-[var(--primary)]"
                              : "border-[var(--accent)]/50 bg-[var(--accent)]/16 text-[#f0d39a]"
                        }`}
                      >
                        {savedMark.reaction === "concerning"
                          ? "− Red Flag"
                          : savedMark.reaction === "promising"
                            ? "+ Strength"
                            : "? Re-test"}
                      </span>
                    )}
                  </div>

                  {/* Position Core Focus & Matchup Context */}
                  {tacticalClip && (
                    <p className="mt-1.5 text-xs leading-snug text-[#9eb2a4]">
                      <span className="font-bold text-[#c7d9cc]">Core {tacticalClip.playingRole} job:</span>{" "}
                      {tacticalClip.positionCoreFocus}
                    </p>
                  )}

                  {/* Named 3-Beat Play Breakdown (Setup -> Action -> Outcome) */}
                  {tacticalClip ? (
                    <div className="mt-2.5 space-y-1.5 text-sm leading-snug" data-testid="fieldwork-clip-body">
                      <p
                        className={`transition-colors ${
                          activeBeat === 1 ? "text-white" : "text-[#b6c5b9]"
                        }`}
                      >
                        {tacticalClip.setup}
                      </p>
                      <p
                        data-testid="fieldwork-clip-action"
                        className={`font-semibold transition-colors ${
                          activeBeat === 2 ? "text-[#f5e1b3]" : "text-white"
                        }`}
                      >
                        {tacticalClip.action}
                      </p>
                      {tacticalClip.outcome && (
                        <p
                          className={`text-[0.875rem] transition-colors ${
                            activeBeat === 3 ? "font-semibold text-[#d9eed0]" : "text-[#c3d2c6]"
                          }`}
                        >
                          {tacticalClip.outcome}
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="mt-1.5 text-[0.9375rem] font-semibold leading-snug text-white">
                      {fact.text}
                    </p>
                  )}

                  {/* Step 1: Dual-Polarity Verdict Pills (ZERO Pre-Selection!) */}
                  {fact.subject && !marked && (
                    <div className="mt-3.5 space-y-2.5 border-t border-[var(--border)] pt-3">
                      <div>
                        <p className="mb-1.5 text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-[var(--muted-foreground)]">
                          1 · Your Call
                        </p>
                        <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Call this moment">
                          <button
                            type="button"
                            data-testid="verdict-strength"
                            aria-pressed={selectedVerdict === "promising"}
                            onClick={() => handleSelectVerdict("promising")}
                            className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-extrabold transition ${
                              selectedVerdict === "promising"
                                ? "border-[var(--primary)] bg-[var(--primary)]/22 text-[#e7f8dc] shadow-[0_0_16px_rgba(184,220,159,0.28)]"
                                : "border-[var(--border)] bg-black/25 text-[#c5d4c8] hover:border-[var(--primary)]/45 hover:text-white"
                            }`}
                          >
                            <ThumbsUp size={13} aria-hidden="true" />
                            <span>+ Strength</span>
                          </button>
                          <button
                            type="button"
                            data-testid="verdict-redflag"
                            aria-pressed={selectedVerdict === "concerning"}
                            onClick={() => handleSelectVerdict("concerning")}
                            className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-extrabold transition ${
                              selectedVerdict === "concerning"
                                ? "border-rose-400 bg-rose-500/22 text-rose-100 shadow-[0_0_16px_rgba(244,114,132,0.28)]"
                                : "border-[var(--border)] bg-black/25 text-[#c5d4c8] hover:border-rose-400/50 hover:text-white"
                            }`}
                          >
                            <ThumbsDown size={13} aria-hidden="true" />
                            <span>− Red Flag</span>
                          </button>
                          <button
                            type="button"
                            data-testid="verdict-retest"
                            aria-pressed={selectedVerdict === "interesting"}
                            onClick={() => handleSelectVerdict("interesting")}
                            className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-extrabold transition ${
                              selectedVerdict === "interesting"
                                ? "border-[var(--accent)] bg-[var(--accent)]/22 text-[#faecc6] shadow-[0_0_16px_rgba(224,190,124,0.25)]"
                                : "border-[var(--border)] bg-black/25 text-[#c5d4c8] hover:border-[var(--accent)]/50 hover:text-white"
                            }`}
                          >
                            <HelpCircle size={13} aria-hidden="true" />
                            <span>? Re-test</span>
                          </button>
                        </div>
                      </div>

                      {/* Step 2: Context-Matched Specific Football Skills + All-Skills Expander */}
                      <div>
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <p className="text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-[var(--muted-foreground)]">
                            2 · Skill Tested{" "}
                            {tacticalClip && (
                              <span className="font-semibold normal-case tracking-normal text-[#8fa495]">
                                (• core for {tacticalClip.playingRole})
                              </span>
                            )}
                          </p>
                          <button
                            type="button"
                            onClick={() => setShowAllSkills((v) => !v)}
                            className="inline-flex items-center gap-1 text-xs font-bold text-[var(--primary)] hover:underline"
                          >
                            <span>{showAllSkills ? "Fewer skills" : "All skills"}</span>
                            {showAllSkills ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                          </button>
                        </div>

                        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Tag specific football skill">
                          {(tacticalClip?.contextSkills ?? ["passing", "firstTouch", "positioning", "composure", "pace"]).map((attr) => {
                            const isActive = selectedSkill === attr;
                            const isCore = isCoreAttributeForPosition(
                              tacticalClip?.playingRole ?? tacticalClip?.actorPosition,
                              attr,
                            );
                            const activeClass =
                              selectedVerdict === "concerning"
                                ? "border-rose-400 bg-rose-500/24 text-rose-100 shadow-[0_0_14px_rgba(244,114,132,0.26)]"
                                : "atelier-pill-active";
                            return (
                              <button
                                key={attr}
                                type="button"
                                data-testid={`skill-chip-${attr}`}
                                aria-pressed={isActive}
                                title={isCore && tacticalClip ? `Core skill for ${tacticalClip.positionRoleLabel}` : undefined}
                                onClick={() => handleSelectSkill(attr)}
                                className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition ${
                                  isActive
                                    ? activeClass
                                    : "atelier-pill hover:border-[var(--border-strong)] hover:text-white"
                                }`}
                              >
                                {isActive ? (
                                  <Check size={12} strokeWidth={3} aria-hidden="true" />
                                ) : isCore ? (
                                  <span
                                    className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]"
                                    aria-hidden="true"
                                  />
                                ) : null}
                                <span>{skillLabel(attr)}</span>
                              </button>
                            );
                          })}
                        </div>

                        {/* Expandable Full 25-Attribute Football Skill Matrix */}
                        {showAllSkills && (
                          <div className="mt-2.5 space-y-2 rounded-xl border border-[var(--border)] bg-black/30 p-3">
                            {SKILL_DOMAINS.map((domain) => (
                              <div key={domain}>
                                <p className="mb-1 text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-[var(--accent)]">
                                  {domain}
                                </p>
                                <div className="flex flex-wrap gap-1">
                                  {SCOUTABLE_SKILLS.filter((s) => s.domain === domain).map((skill) => {
                                    const isActive = selectedSkill === skill.attribute;
                                    return (
                                      <button
                                        key={skill.attribute}
                                        type="button"
                                        aria-pressed={isActive}
                                        onClick={() => handleSelectSkill(skill.attribute)}
                                        className={`min-h-8 rounded-full border px-2.5 text-xs font-semibold transition ${
                                          isActive
                                            ? selectedVerdict === "concerning"
                                              ? "border-rose-400 bg-rose-500/24 text-rose-100"
                                              : "atelier-pill-active"
                                            : "border-white/10 bg-white/[0.03] text-[#c0cec3] hover:border-white/25 hover:text-white"
                                        }`}
                                      >
                                        {skill.shortLabel}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Touchline Rival Encounter */}
                  {encounter && (
                    <div
                      role="region"
                      aria-label="Touchline decision"
                      className="mt-3.5 rounded-2xl border border-[var(--accent)]/45 bg-[var(--accent)]/10 p-3.5"
                    >
                      <p className="dossier-eyebrow">Touchline Moment</p>
                      <p className="mt-1 text-sm font-semibold text-white">
                        {encounter.rivalName} is approaching {encounter.youth.player.lastName}&rsquo;s family.
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button size="sm" onClick={() => store().chooseTouchlineAction("introduction")}>
                          Take the introduction
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => store().chooseTouchlineAction("stay")}>
                          Stay and watch
                        </Button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Adaptive Primary Thumb-Zone CTA */}
                {!encounter && (
                  <div className="space-y-2">
                    <button
                      ref={markButton}
                      type="button"
                      data-testid={
                        hasNewCallReady
                          ? "fieldwork-mark"
                          : last
                            ? "fieldwork-primary-finish"
                            : "fieldwork-next"
                      }
                      data-tutorial-id={
                        hasNewCallReady
                          ? "fieldwork-mark"
                          : last
                            ? "fieldwork-primary-finish"
                            : "fieldwork-next"
                      }
                      onClick={handlePrimaryAction}
                      className={`scroll-my-4 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl px-6 text-sm font-extrabold uppercase tracking-[0.05em] transition ${ctaStyles}`}
                    >
                      {hasNewCallReady ? (
                        effectiveVerdict === "concerning" ? (
                          <AlertTriangle size={16} aria-hidden="true" />
                        ) : effectiveVerdict === "promising" ? (
                          <Star size={16} fill="currentColor" aria-hidden="true" />
                        ) : (
                          <Sparkles size={16} aria-hidden="true" />
                        )
                      ) : null}
                      <span>{ctaLabel}</span>
                      {!hasNewCallReady && <ChevronRight size={17} aria-hidden="true" />}
                    </button>

                    <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                      {!last && hasNewCallReady && (
                        <button
                          type="button"
                          data-testid="fieldwork-next"
                          data-tutorial-id="fieldwork-next"
                          onClick={() => {
                            setMessage("");
                            store().advanceSessionPhase();
                          }}
                          className="min-h-10 text-xs font-semibold text-[var(--muted-foreground)] transition hover:text-white"
                        >
                          Skip without logging &rarr;
                        </button>
                      )}
                      {marked && fact.subject && (
                        <button
                          type="button"
                          onClick={(event) => {
                            moveFocusAfterMark.current = event.detail === 0;
                            if (store().undoFieldMark(fact.factId)) {
                              setSelectedVerdict(null);
                              setSelectedSkill(null);
                              setMessage("Tag removed from notebook.");
                            } else {
                              moveFocusAfterMark.current = false;
                            }
                          }}
                          className="inline-flex min-h-10 items-center gap-1 text-xs font-semibold text-[var(--muted-foreground)] hover:text-white"
                        >
                          <Undo2 size={13} aria-hidden="true" />
                          Undo tag
                        </button>
                      )}
                      {area && (
                        <button
                          type="button"
                          aria-pressed={diagram}
                          className="min-h-10 text-xs font-semibold text-[var(--primary)] hover:underline"
                          onClick={() => setDiagram(!diagram)}
                        >
                          {diagram ? "Hide zone diagram" : "Zone diagram"}
                        </button>
                      )}
                    </div>
                    {diagram && area && <FieldDiagram area={area} />}
                  </div>
                )}

                {/* Clean Watch Next Spell Strip (Named Prospects First — Anonymous Bibs Tucked Away) */}
                {!last && visit.participants.length > 0 && (
                  <div className="atelier-card p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-[var(--muted-foreground)]">
                        Watch Next Spell
                      </p>
                      {bibParticipants.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowAllShirts((v) => !v)}
                          className="text-xs font-semibold text-[var(--muted-foreground)] hover:text-white"
                        >
                          {showAllShirts ? "Hide other shirts" : `+${bibParticipants.length} other shirts`}
                        </button>
                      )}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        aria-pressed={visit.nextFocus == null && !visit.nextArea}
                        onClick={() => store().chooseFieldFocus(null)}
                        className={`min-h-9 rounded-full px-3 text-xs font-semibold transition ${
                          visit.nextFocus == null && !visit.nextArea
                            ? "border border-[var(--primary)]/70 bg-[var(--primary)]/18 text-[var(--primary)]"
                            : "atelier-pill"
                        }`}
                      >
                        Whole Pitch
                      </button>
                      {(showAllShirts ? visit.participants : namedParticipants.slice(0, 6)).map((p, idx) => {
                        const active = visit.nextFocus === p.alias;
                        const shortLabel = p.label.split("·")[0]?.trim() || p.label;
                        const pos = p.playerId ? allPlayersById[p.playerId]?.position : undefined;
                        return (
                          <button
                            key={p.alias}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              void import("@/lib/mobile/haptics")
                                .then(({ triggerHaptic }) => triggerHaptic("selection"))
                                .catch(() => {});
                              store().chooseFieldFocus(p.alias);
                            }}
                            className={`min-h-9 rounded-full px-3 text-xs font-semibold transition ${
                              active
                                ? "border border-[var(--accent)]/80 bg-[var(--accent)]/18 text-[#f5dba1]"
                                : "atelier-pill hover:border-[var(--border-strong)]"
                            }`}
                          >
                            {p.playerId
                              ? `${shortLabel}${pos ? ` · ${pos}` : ""}`
                              : `${p.side} #${p.shirt ?? extractShirtNumber(p.label, idx)}`}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <FieldTerms
                  text={
                    tacticalClip
                      ? [tacticalClip.setup, tacticalClip.action, tacticalClip.outcome]
                          .filter(Boolean)
                          .join(" ")
                      : fact.text
                  }
                />

                {/* Power-User Advanced Controls Drawer */}
                <details className="atelier-card group overflow-hidden">
                  <summary
                    ref={readingSummary}
                    className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-xs font-bold uppercase tracking-[0.14em] text-[#b8c6bb]"
                  >
                    <span className="flex items-center gap-2">
                      <SlidersHorizontal size={14} className="text-[var(--accent)]" aria-hidden="true" />
                      Detailed Note &amp; Area Focus
                    </span>
                    <span className="text-[var(--primary)] group-open:hidden">Optional</span>
                    <span className="hidden text-[var(--muted-foreground)] group-open:inline">Hide</span>
                  </summary>
                  <div className="space-y-3 border-t border-[var(--border)] px-4 py-4">
                    {!last && (
                      <label className="block text-xs font-semibold text-[#c9d6cc]">
                        Detailed focus / pitch area
                        <select
                          data-testid="fieldwork-focus"
                          data-tutorial-id="fieldwork-focus"
                          className="mt-1 block min-h-10 w-full rounded-xl border border-[var(--border)] bg-[#0f1712] px-3 text-xs text-white"
                          value={visit.nextArea ? `area:${visit.nextArea}` : visit.nextFocus ?? ""}
                          onChange={(e) => {
                            const value = e.target.value;
                            const chosenArea = value.startsWith("area:") ? value.slice(5) : undefined;
                            if (isFieldArea(chosenArea)) store().chooseFieldFocus(null, chosenArea);
                            else store().chooseFieldFocus(value === "" ? null : Number(value));
                          }}
                        >
                          <option value="">Whole play</option>
                          {visit.participants.map((p) => (
                            <option key={p.alias} value={p.alias}>{p.label}</option>
                          ))}
                          <optgroup label="Area of play">
                            {Object.entries(fieldAreaLabels)
                              .filter(([key]) => (ground?.playersPerSide ?? 11) > 5 || key === "wide" || key === "central")
                              .map(([key, label]) => (
                                <option key={key} value={`area:${key}`}>{label}</option>
                              ))}
                          </optgroup>
                        </select>
                      </label>
                    )}

                    {session.fieldPitches?.length && ground ? (
                      <label className="block text-xs font-semibold text-[#c9d6cc]">
                        Pitch location
                        <select
                          className="mt-1 block min-h-10 w-full rounded-xl border border-[var(--border)] bg-[#0f1712] px-3 text-xs text-white"
                          value={session.nextFieldPitchId ?? ground.pitchId}
                          onChange={(e) => store().chooseFieldPitch(e.target.value)}
                        >
                          {[ground, ...session.fieldPitches.map((p) => p.ground)].map((item) => (
                            <option key={item.pitchId} value={item.pitchId}>{item.pitchName}</option>
                          ))}
                        </select>
                      </label>
                    ) : null}

                    {canCompare && prediction && (
                      <label className="block text-xs font-semibold text-[#c9d6cc]">
                        Against: {WATCH_QUESTIONS[prediction.question]}
                        <select
                          className="mt-1 block min-h-10 w-full rounded-xl border border-[var(--border)] bg-[#0f1712] px-3 text-xs text-white"
                          value={comparedPrediction ?? ""}
                          onChange={(e) =>
                            editReading({
                              comparedPrediction: (e.target.value || undefined) as typeof comparedPrediction,
                            })
                          }
                        >
                          <option value="">Not judged here</option>
                          <option value="held">Held as expected</option>
                          <option value="changed">Changed here</option>
                          <option value="uncertain">Uncertain</option>
                        </select>
                      </label>
                    )}

                    <label className="block text-xs font-semibold text-[#c9d6cc]">
                      Private scout note (optional)
                      <textarea
                        rows={2}
                        className="mt-1 block w-full rounded-xl border border-[var(--border)] bg-[#0f1712] px-3 py-2 text-xs text-white"
                        value={note}
                        onChange={(e) => editReading({ note: e.target.value })}
                        placeholder="e.g., Silky touch on the turn, but struggled to track the overlap..."
                      />
                    </label>

                    <label className="block text-xs font-semibold text-[#c9d6cc]">
                      What to test next watch (optional)
                      <input
                        className="mt-1 block min-h-10 w-full rounded-xl border border-[var(--border)] bg-[#0f1712] px-3 text-xs text-white"
                        value={nextTest}
                        onChange={(e) => editReading({ nextTest: e.target.value })}
                        placeholder="e.g., Watch recovery pace against a quicker winger"
                      />
                    </label>

                    {marked && fact.subject && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          if (
                            store().addFieldReading(fact.factId, {
                              comparedPrediction,
                              reaction: selectedVerdict ?? opinion,
                              interpretation: selectedSkill
                                ? classificationForSkill(selectedSkill)
                                : interpretation,
                              taggedAttribute: selectedSkill ?? undefined,
                              clipOutcome: tacticalClip?.actualResolution,
                              clipTestedAttribute: tacticalClip?.testedAttribute,
                              note,
                              nextTest,
                            })
                          ) {
                            setMessage("Detailed note saved.");
                          }
                        }}
                      >
                        Save detailed note
                      </Button>
                    )}
                  </div>
                </details>
              </article>

              {/* Frosted Scouting Notebook Sidebar / Summary */}
              <aside className="atelier-card p-4 sm:p-5" aria-label="Your scouting notebook">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <NotebookPen size={16} className="text-[var(--primary)]" aria-hidden="true" />
                    <h2 className="text-sm font-extrabold uppercase tracking-[0.12em] text-white">
                      Notebook
                    </h2>
                  </div>
                  <span className="rounded-full border border-[var(--primary)]/40 bg-[var(--primary)]/14 px-2.5 py-0.5 text-xs font-bold text-[var(--primary)] tabular-nums">
                    {marks.length} {marks.length === 1 ? "Call" : "Calls"}
                  </span>
                </div>

                {marks.length > 0 ? (
                  <ol className="mt-3.5 space-y-2 text-xs leading-relaxed">
                    {marks.map((mark, idx) => {
                      const isLatest = mark === latest;
                      const isFlag = mark.reaction === "concerning";
                      const isStrength = mark.reaction === "promising";
                      return (
                        <li
                          key={mark.id ?? `${mark.factId}-${idx}`}
                          className={`rounded-xl border px-3 py-2 ${
                            isFlag
                              ? "border-rose-400/40 bg-rose-500/10 text-rose-100"
                              : isLatest || isStrength
                                ? "border-[var(--primary)]/45 bg-[var(--primary)]/10 text-white"
                                : "border-[var(--border)] bg-black/20 text-[#b8c6bb]"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[0.6875rem] font-bold uppercase tracking-[0.1em] text-[var(--accent)]">
                              P{mark.phaseIndex + 1}
                              {mark.witnessedMinute !== undefined ? ` · ${mark.witnessedMinute}′` : ""}
                            </span>
                            <span
                              className={`text-[0.6875rem] font-extrabold ${
                                isFlag
                                  ? "text-rose-300"
                                  : isStrength
                                    ? "text-[var(--primary)]"
                                    : "text-[#f0d39a]"
                              }`}
                            >
                              {isFlag ? "− Flag" : isStrength ? "+ Strength" : "? Re-test"}
                              {mark.taggedAttribute ? ` · ${skillLabel(mark.taggedAttribute)}` : ""}
                            </span>
                          </div>
                          <span className="mt-0.5 block text-[#d2dfd5]">{mark.note || mark.description}</span>
                        </li>
                      );
                    })}
                  </ol>
                ) : (
                  <p className="mt-3 text-xs leading-relaxed text-[var(--muted-foreground)]">
                    Watch each animated play and log genuine Strengths (+) or Red Flags (−) on specific skills.
                  </p>
                )}

                {opening && named.length > 1 && (
                  <label className="mt-4 block text-xs font-semibold text-[#c9d6cc]">
                    Lead to follow
                    <select
                      className="mt-1 block min-h-10 w-full rounded-xl border border-[var(--border)] bg-[#0f1712] px-2.5 text-xs text-white"
                      value={selected ?? ""}
                      onChange={(e) => setSelection(e.target.value)}
                    >
                      <option value="">Keep the question open</option>
                      {named.map((id) => (
                        <option key={id} value={id}>
                          {session.players.find((p) => p.playerId === id)?.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <Button
                  className="scroll-my-4 mt-4 w-full"
                  data-testid="fieldwork-finish"
                  data-tutorial-id="fieldwork-finish"
                  variant={last ? "default" : "outline"}
                  onClick={leave}
                >
                  Finish Visit
                </Button>
                {routine}
                {!opening && (
                  <details className="mt-3 border-t border-[var(--border)] pt-2">
                    <summary className="min-h-10 cursor-pointer py-1.5 text-xs font-bold text-[var(--primary)]">
                      Plan next working day
                    </summary>
                    <FieldworkExit session={session} subjectId={selected ?? fact.subject?.playerId ?? null} />
                  </details>
                )}
              </aside>
            </div>
          )
        )}

        {message && (
          <p
            role="status"
            className="mt-3 rounded-xl border border-[var(--primary)]/35 bg-[var(--primary)]/12 px-3.5 py-2 text-center text-xs font-semibold text-[var(--primary)]"
          >
            {message}
          </p>
        )}
      </div>
    </section>
  );
}
