"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronRight, NotebookPen, SlidersHorizontal, Star, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isPendingScoutCard } from "@/components/game/new-game/scoutCardPresets";
import { useGameStore } from "@/stores/gameStore";
import type { EvidenceClassificationId } from "@/engine/core/types";
import type { ObservationSession } from "@/engine/observation/types";
import { isOpeningDiscoverySession } from "@/engine/youth/openingCase";
import { findTouchlineEncounter } from "@/engine/rivals/touchlineEncounter";
import { fieldAreaLabels, isFieldArea, openingFieldArea } from "@/engine/fieldwork/areas";
import { witnessedReturnQuestion } from "@/engine/fieldwork/returnQuestion";
import { WATCH_QUESTIONS } from "@/engine/observation/footballCase";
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

const QUICK_TRAIT_CHIPS: ReadonlyArray<{
  id: string;
  label: string;
  interpretation: EvidenceClassificationId;
}> = [
  { id: "vision", label: "Vision", interpretation: "decisionMaking" },
  { id: "composure", label: "Composure", interpretation: "pressureResponse" },
  { id: "firstTouch", label: "First Touch", interpretation: "technicalExecution" },
  { id: "movement", label: "Movement", interpretation: "offBallMovement" },
  { id: "pace", label: "Athleticism", interpretation: "physicalExecution" },
];

export function FieldVisitReader({ session }: { session: ObservationSession }) {
  const game = useGameStore((s) => s.gameState);
  const [diagram, setDiagram] = useFieldDiagram();
  const surface = useFieldworkController();
  const markButton = useRef<HTMLButtonElement>(null);
  const readingSummary = useRef<HTMLElement>(null);
  const moveFocusAfterMark = useRef(false);
  const [selection, setSelection] = useState<string>();
  const [message, setMessage] = useState("");
  const [selectedTraits, setSelectedTraits] = useState<string[]>(["vision"]);
  const visit = session.fieldAccount!;
  const opening = isOpeningDiscoverySession(session);
  const prologue =
    game?.veteranPrologue?.activityInstanceId === session.activityInstanceId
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
  const area = openingFieldArea(fact?.problemId);
  const shirt = visit.participants.find((p) => p.alias === visit.nextFocus);
  const marks = session.eyeTestMarks ?? [];
  const latest = marks.at(-1);
  const named = [...new Set(marks.flatMap((m) => (m.contextual ? [] : [m.playerId])))];
  const pickPrimaryTaggedLead = (allMarks: typeof marks): string | undefined => {
    const counts = new Map<string, number>();
    for (const mark of allMarks) {
      if (mark.contextual) continue;
      counts.set(mark.playerId, (counts.get(mark.playerId) ?? 0) + 1);
    }
    let bestId: string | undefined;
    let bestCount = 0;
    for (const [playerId, count] of counts.entries()) {
      if (
        count > bestCount
        || (count === bestCount && playerId === game?.openingCase?.playerId)
      ) {
        bestId = playerId;
        bestCount = count;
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
  const savedMark = marks.find((m) => m.factId === fact?.factId);
  const marked = Boolean(savedMark);

  // Play-First Cold Open: drop player directly onto Passage 1 of the live pitch
  useEffect(() => {
    if (setup && opening && isPendingScoutCard()) {
      useGameStore.getState().beginSession();
    }
  }, [setup, opening]);

  // Reset trait selection cleanly on new passage
  useEffect(() => {
    setSelectedTraits(["vision"]);
  }, [phase, fact?.factId]);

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
    reaction: draft?.reaction ?? savedMark?.reaction ?? "promising",
    interpretation: draft?.interpretation ?? savedMark?.interpretation ?? "decisionMaking",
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
  const leave = () => {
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
  const related = (fact?.others ?? []).map((p) => (p.part ? `${p.part} · ${p.label}` : p.label));
  const alternativeShirts =
    marked && !session.nextFieldPitchId
      ? (fact?.others ?? []).filter(
          (person) => person.part === "Supporting player" || person.part === "Opponent",
        )
      : [];

  const pitchPins = useMemo<PitchParticipantPin[]>(() => {
    const subjectLabelLower = fact?.subject?.label.toLowerCase();
    const othersByLabel = new Map(
      (fact?.others ?? []).map((o) => [o.label.toLowerCase(), o.part]),
    );
    const list = visit.participants.map((p, idx) => {
      const lower = p.label.toLowerCase();
      const isSubject =
        (subjectLabelLower && lower === subjectLabelLower)
        || (fact?.subject?.playerId && p.playerId === fact.subject.playerId)
        || (idx === 0 && !subjectLabelLower);
      const part = othersByLabel.get(lower);
      const role: PitchParticipantPin["role"] = isSubject
        ? "focus"
        : part === "Opponent"
          ? "opponent"
          : "teammate";
      return {
        alias: p.alias,
        label: p.label,
        shirtNumber: extractShirtNumber(p.label, idx),
        isSubject: Boolean(isSubject),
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

  const toggleTraitChip = (traitId: string) => {
    void import("@/lib/mobile/haptics")
      .then(({ triggerHaptic }) => triggerHaptic("selection"))
      .catch(() => {});
    setSelectedTraits((prev) => {
      const next = prev.includes(traitId)
        ? prev.filter((id) => id !== traitId)
        : [...prev, traitId].slice(-3);
      const primaryTrait = QUICK_TRAIT_CHIPS.find((t) => t.id === (next[0] ?? traitId));
      if (primaryTrait) {
        editReading({ interpretation: primaryTrait.interpretation });
      }
      return next;
    });
  };

  const handleTagAndContinue = (event: React.MouseEvent<HTMLButtonElement>) => {
    void import("@/lib/mobile/haptics")
      .then(({ triggerHaptic }) => triggerHaptic("medium"))
      .catch(() => {});

    if (fact?.subject && !marked) {
      moveFocusAfterMark.current = event.detail === 0;
      const filed = store().fileFieldFact(fact.factId);
      if (filed) {
        const chosenLabels = QUICK_TRAIT_CHIPS
          .filter((t) => selectedTraits.includes(t.id))
          .map((t) => t.label);
        const primaryInterpretation =
          QUICK_TRAIT_CHIPS.find((t) => t.id === selectedTraits[0])?.interpretation
          ?? interpretation;
        const autoNote = note.trim()
          || (chosenLabels.length > 0 ? `Noted: ${chosenLabels.join(" · ")}` : "");
        store().addFieldReading(fact.factId, {
          comparedPrediction,
          reaction: opinion,
          interpretation: primaryInterpretation,
          note: autoNote,
          nextTest,
        });
        setMessage("Moment tagged in your scouting notebook.");
      } else {
        moveFocusAfterMark.current = false;
      }
    }

    if (encounter) return;
    if (!last) {
      setMessage("");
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

  const venueName = (ground?.groundName ?? "Meadow Park").toUpperCase();
  const totalPassages = Math.max(1, session.phases.length);
  const clockLabel = fact ? `${String(fact.minute).padStart(2, "0")}:00 / 90:00` : "KICK-OFF";

  return (
    <section
      ref={surface}
      aria-label="Scouting visit"
      className="relative min-h-full overflow-x-hidden bg-transparent pb-[calc(1.5rem+var(--safe-bottom,env(safe-area-inset-bottom)))] pt-2"
      data-testid="fieldwork-reader"
    >
      <div className="relative z-10 mx-auto w-full max-w-5xl px-3.5 sm:px-6 lg:py-3">
        {/* Single Compact Venue + Passage + Gold Clock Header */}
        <header data-testid="fieldwork-ground" className="mb-2.5">
          <div className="flex items-center justify-between gap-2">
            <h1 className="min-w-0 truncate text-base font-extrabold tracking-tight text-white sm:text-2xl">
              {venueName}
              {!setup && (
                <span className="ml-1.5 text-xs font-bold text-[var(--accent)] sm:text-base">
                  · PASSAGE {phase + 1} OF {totalPassages}
                </span>
              )}
            </h1>
            <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-bold text-[#f0d39a] tabular-nums">
              <span className="h-2 w-2 rounded-full bg-[var(--accent)] shadow-[0_0_8px_rgba(224,190,124,0.7)]" aria-hidden="true" />
              {clockLabel}
            </span>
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
                    ? `Keep your eyes on ${shirt.label} and tag the moments that matter.`
                    : "Watch the passages unfold, tap a jersey to follow them, and tag what stands out.")}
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
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(280px,1fr)]">
              <article className="min-w-0 space-y-3">
                {/* Hero Isometric Floodlit Tactical Pitch */}
                <IsometricTacticalPitch
                  participants={pitchPins}
                  phaseIndex={phase}
                  subjectLabel={fact.subject?.label}
                  onSelectParticipant={(alias) => {
                    void import("@/lib/mobile/haptics")
                      .then(({ triggerHaptic }) => triggerHaptic("selection"))
                      .catch(() => {});
                    store().chooseFieldFocus(alias);
                  }}
                />

                {/* Frosted Play Caption + 1-Tap Trait Chips Card */}
                <div className="atelier-card p-3.5 sm:p-5">
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0">
                      <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--accent)]">
                        {fact.subject?.label ?? "Passage Update"} · {fact.minute}′
                      </p>
                      <p className="mt-1 text-[0.9375rem] font-semibold leading-snug text-white sm:text-base">
                        {fact.text}
                      </p>
                    </div>
                    {marked && (
                      <span className="shrink-0 rounded-full border border-[var(--primary)]/50 bg-[var(--primary)]/18 px-2.5 py-0.5 text-xs font-bold text-[var(--primary)]">
                        Tagged
                      </span>
                    )}
                  </div>

                  {/* 1-Tap Glowing Scouting Trait Pills */}
                  {fact.subject && (
                    <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Tag observed traits">
                      {QUICK_TRAIT_CHIPS.map((trait) => {
                        const isActive = selectedTraits.includes(trait.id);
                        return (
                          <button
                            key={trait.id}
                            type="button"
                            aria-pressed={isActive}
                            onClick={() => toggleTraitChip(trait.id)}
                            className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition-all duration-150 ${
                              isActive
                                ? "atelier-pill-active"
                                : "atelier-pill hover:border-[var(--border-strong)] hover:text-white"
                            }`}
                          >
                            {isActive && <Check size={12} strokeWidth={3} aria-hidden="true" />}
                            <span>{trait.label}</span>
                          </button>
                        );
                      })}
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

                {/* Primary Thumb-Zone CTA (Always Visible Above the Fold!) */}
                {!encounter && (
                  <div className="space-y-2">
                    <button
                      ref={markButton}
                      type="button"
                      data-testid={fact.subject && !marked ? "fieldwork-mark" : last ? "fieldwork-primary-finish" : "fieldwork-next"}
                      data-tutorial-id={fact.subject && !marked ? "fieldwork-mark" : last ? "fieldwork-primary-finish" : "fieldwork-next"}
                      onClick={handleTagAndContinue}
                      className="atelier-cta flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl px-6 text-sm font-extrabold uppercase tracking-[0.06em] text-[var(--primary-foreground)] transition"
                    >
                      <Star size={16} fill="currentColor" aria-hidden="true" />
                      <span>
                        {fact.subject && !marked
                          ? last
                            ? "Tag Moment & Finish Match"
                            : "Tag Moment & Continue"
                          : last
                            ? "Finish Visit & Make Call"
                            : "Continue to Next Passage"}
                      </span>
                    </button>

                    <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                      {!last && Boolean(fact.subject && !marked) && (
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
                          Skip without tagging &rarr;
                        </button>
                      )}
                      {marked && fact.subject && (
                        <button
                          type="button"
                          onClick={(event) => {
                            moveFocusAfterMark.current = event.detail === 0;
                            if (store().undoFieldMark(fact.factId)) {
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
                  </div>
                )}

                {/* Horizontal Player Focus Pills below CTA */}
                {!last && visit.participants.length > 0 && (
                  <div className="atelier-card p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-[var(--muted-foreground)]">
                        Watch Next Spell
                      </p>
                      {related.length > 0 && (
                        <span className="truncate text-xs text-[var(--muted-foreground)]">
                          {related.length} nearby
                        </span>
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
                      {visit.participants.map((p, idx) => {
                        const active = visit.nextFocus === p.alias;
                        const shortLabel = p.label.split("·")[0]?.trim() || p.label;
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
                            #{extractShirtNumber(p.label, idx)} {shortLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {diagram && area && <FieldDiagram area={area} />}
                <FieldTerms text={fact.text} />

                {/* Power-User Advanced Controls Drawer (keeps select/notes 1 tap away without cluttering mobile) */}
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
                        Switch pitch
                        <select
                          className="mt-1 block min-h-10 w-full rounded-xl border border-[var(--border)] bg-[#0f1712] px-3 text-xs text-white"
                          value={session.nextFieldPitchId ?? ground.pitchId}
                          onChange={(e) => store().chooseFieldPitch(e.target.value)}
                        >
                          <option value={ground.pitchId}>{ground.pitchName} (stay)</option>
                          {session.fieldPitches.map((p) => (
                            <option key={p.id} value={p.id}>{p.ground.pitchName}</option>
                          ))}
                        </select>
                      </label>
                    ) : null}

                    {alternativeShirts.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {alternativeShirts.map((person) => (
                          <Button
                            key={person.alias}
                            size="sm"
                            variant="outline"
                            aria-pressed={visit.nextFocus === person.alias}
                            onClick={() => store().chooseFieldFocus(person.alias)}
                          >
                            Follow {person.label}
                          </Button>
                        ))}
                      </div>
                    )}

                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="text-xs font-semibold text-[#c9d6cc]">
                        Verdict lean
                        <select
                          value={opinion}
                          onChange={(e) => editReading({ reaction: e.target.value as typeof opinion })}
                          className="mt-1 block min-h-10 w-full rounded-xl border border-[var(--border)] bg-[#0f1712] px-2.5 text-xs text-white"
                        >
                          <option value="promising">Promising</option>
                          <option value="interesting">Worth following</option>
                          <option value="concerning">Concerning</option>
                          <option value="needs_more_data">Insufficient evidence</option>
                        </select>
                      </label>
                      <label className="text-xs font-semibold text-[#c9d6cc]">
                        Evidence category
                        <select
                          className="mt-1 block min-h-10 w-full rounded-xl border border-[var(--border)] bg-[#0f1712] px-2.5 text-xs text-white"
                          value={interpretation}
                          onChange={(e) =>
                            editReading({ interpretation: e.target.value as EvidenceClassificationId })
                          }
                        >
                          <option value="decisionMaking">Decision making</option>
                          <option value="pressureResponse">Response to pressure</option>
                          <option value="technicalExecution">Technical execution</option>
                          <option value="offBallMovement">Movement without the ball</option>
                          <option value="physicalExecution">Physical execution</option>
                          <option value="noConclusion">Keep question open</option>
                        </select>
                      </label>
                    </div>

                    <label className="block text-xs font-semibold text-[#c9d6cc]">
                      Custom notebook note
                      <textarea
                        rows={2}
                        className="mt-1 block w-full rounded-xl border border-[var(--border)] bg-[#0f1712] p-2.5 text-xs text-white"
                        maxLength={500}
                        placeholder="Optional freeform observation…"
                        value={note}
                        onChange={(e) => editReading({ note: e.target.value })}
                      />
                    </label>

                    <label className="block text-xs font-semibold text-[#c9d6cc]">
                      What to test next
                      <input
                        className="mt-1 block min-h-10 w-full rounded-xl border border-[var(--border)] bg-[#0f1712] px-3 text-xs text-white"
                        maxLength={300}
                        placeholder="Optional follow-up check…"
                        value={nextTest}
                        onChange={(e) => editReading({ nextTest: e.target.value })}
                      />
                    </label>

                    {canCompare && prediction && (
                      <label className="block text-xs font-semibold text-[#c9d6cc]">
                        {WATCH_QUESTIONS[prediction.question]}
                        <span className="mt-0.5 block font-normal text-[var(--muted-foreground)]">
                          Earlier read: {prediction.prediction}
                        </span>
                        <select
                          className="mt-1 block min-h-10 w-full rounded-xl border border-[var(--border)] bg-[#0f1712] px-2.5 text-xs text-white"
                          value={comparedPrediction ?? ""}
                          onChange={(event) =>
                            editReading({
                              comparedPrediction: (event.target.value as typeof comparedPrediction) || undefined,
                            })
                          }
                        >
                          <option value="">Leave comparison open</option>
                          <option value="held">My read held</option>
                          <option value="changed">My read changed</option>
                          <option value="uncertain">Could not tell</option>
                        </select>
                      </label>
                    )}

                    {marked && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          if (
                            store().addFieldReading(fact.factId, {
                              comparedPrediction,
                              reaction: opinion,
                              interpretation,
                              note,
                              nextTest,
                            })
                          ) {
                            setMessage("Detailed reading saved.");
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
                    {marks.length} {marks.length === 1 ? "Tag" : "Tags"}
                  </span>
                </div>

                {marks.length > 0 ? (
                  <ol className="mt-3.5 space-y-2.5 text-xs leading-relaxed">
                    {marks.map((mark, idx) => {
                      const isLatest = mark === latest;
                      return (
                        <li
                          key={mark.id ?? `${mark.factId}-${idx}`}
                          className={`rounded-xl border px-3 py-2 ${
                            isLatest
                              ? "border-[var(--primary)]/50 bg-[var(--primary)]/10 text-white"
                              : "border-[var(--border)] bg-black/20 text-[#b8c6bb]"
                          }`}
                        >
                          <span className="block text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-[var(--accent)]">
                            Passage {mark.phaseIndex + 1}
                            {mark.witnessedMinute !== undefined ? ` · ${mark.witnessedMinute}′` : ""}
                          </span>
                          <span className="mt-0.5 block">{mark.note || mark.description}</span>
                        </li>
                      );
                    })}
                  </ol>
                ) : (
                  <p className="mt-3 text-xs leading-relaxed text-[var(--muted-foreground)]">
                    Tap traits on the passage card and tag standout moments to build your case.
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
                  className="mt-4 w-full"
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
