"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ScreenBackground } from "@/components/ui/screen-background";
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
import { fieldGroundArt } from "./fieldGroundArt";
import { canFileRoutineVisit } from "@/stores/actions/routineFieldwork";
import { useFieldworkController } from "./useFieldworkController";
import { FieldworkExit } from "./FieldworkExit";
import { FOLLOW_UP_QUESTIONS } from "@/engine/observation/watchQuestionDefinitions";
import { groundActivityLabel } from "@/engine/world/observationBooking";

export function FieldVisitReader({ session }: { session: ObservationSession }) {
  const game = useGameStore((s) => s.gameState);
  const [diagram, setDiagram] = useFieldDiagram();
  const surface = useFieldworkController();
  const markButton = useRef<HTMLButtonElement>(null);
  const readingSummary = useRef<HTMLElement>(null);
  const moveFocusAfterMark = useRef(false);
  const [selection, setSelection] = useState<string>();
  const [message, setMessage] = useState("");
  const visit = session.fieldAccount!;
  const opening = isOpeningDiscoverySession(session);
  const prologue=game?.veteranPrologue?.activityInstanceId===session.activityInstanceId ? game?.veteranPrologue : undefined;
  const commissioned=session.fieldwork?.subjectId ? game?.followUpQuestions?.[session.fieldwork.subjectId]?.question : undefined;
  const brief=session.eyeTestFollowUp?.question || (commissioned && FOLLOW_UP_QUESTIONS[commissioned]) ||
    (session.mandateVisit?.role==="keeper" ? "The club has a goalkeeping vacancy. What can you establish about the keeper on this visit?" :
    session.mandateVisit?.role==="winger" ? "The winger is your private lead. Does this visit justify putting their name forward?" : undefined);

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
  const selected =
    selection !== undefined && named.includes(selection) ? selection : named.length === 1 ? named[0] : undefined;
  const ground = session.observationGround;
  const background = fieldGroundArt(ground);
  const savedMark = marks.find((m) => m.factId === fact?.factId);
  const marked = Boolean(savedMark);
  useLayoutEffect(() => {
    if (!moveFocusAfterMark.current) return;
    moveFocusAfterMark.current = false;
    (marked ? readingSummary.current : markButton.current)?.focus();
  }, [marked]);
  const draft =
    session.fieldReadingDraft?.factId === fact?.factId ? session.fieldReadingDraft?.reading : undefined;
  const reading = {
    comparedPrediction: draft?.comparedPrediction ?? savedMark?.comparedPrediction,
    note: draft?.note ?? savedMark?.note ?? "",
    nextTest: draft?.nextTest ?? savedMark?.nextTest ?? "",
    reaction: draft?.reaction ?? savedMark?.reaction ?? "interesting",
    interpretation: draft?.interpretation ?? savedMark?.interpretation ?? "noConclusion",
  } as const;
  const { note, nextTest, reaction: opinion, interpretation, comparedPrediction } = reading;
  const prediction = session.eyeTestFollowUp?.hypothesis;
  const canCompare = Boolean(prediction && session.eyeTestFollowUp
    && witnessedReturnQuestion(prediction.question, session.eyeTestFollowUp.playerId, fact));
  const editReading = (change: Partial<typeof reading>) => {
    if (fact) useGameStore.getState().draftFieldReading(fact.factId, { ...reading, ...change });
  };
  const store = useGameStore.getState;
  const encounter = game && findTouchlineEncounter(game, session);
  const leave = () => store().finishFieldwork(selected ?? null);
  const related = (fact?.others ?? []).map((p) => p.part ? p.part + " · " + p.label : p.label);
  const alternativeShirts = marked && !session.nextFieldPitchId
    ? (fact?.others ?? []).filter(person => person.part === "Supporting player" || person.part === "Opponent")
    : [];
  const routine = canFileRoutineVisit(session) ? <div className="mt-3">
    <Button variant="outline" className="min-h-11" aria-describedby="routine-remit" onClick={() => store().fileRoutineVisit()}>File routine visit</Button>
    <p id="routine-remit" className="mt-1 text-sm text-[var(--muted-foreground)]">Stay {shirt ? "with " + shirt.label : "on whole play"} through the last spell.</p>
  </div> : null;
  return (
    <section
      ref={surface}
      aria-label="Scouting visit"
      className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-8 lg:py-10"
      data-testid="fieldwork-reader"
    >
      <header data-testid="fieldwork-ground" className="relative isolate overflow-hidden border-b border-[var(--border)] px-4 py-4 sm:px-5">
        {background && <ScreenBackground src={background} opacity={0.84} position="center 62%" />}
        <div className="relative">
          <p className="mb-1 text-sm text-[var(--muted-foreground)]">
            {ground ? groundActivityLabel(session.activityType, ground.setting) : "Scouting visit"} · Week{" "}
            {session.startedAtWeek}
          </p>
          <h1 className="font-editorial text-3xl sm:text-4xl">{ground?.groundName ?? "At the touchline"}</h1>
          {ground && (
            <p className="mt-1 text-sm text-[var(--muted-foreground)]">
              {ground.pitchName} · {ground.locality}
            </p>
          )}
          {!setup && brief && <p className="mt-3 max-w-prose text-sm">{brief}</p>}
          {!setup && session.eyeTestFollowUp?.originalNote && <blockquote className="mt-2 border-l-2 border-[var(--border)] pl-3 text-sm">{session.eyeTestFollowUp.originalNote}</blockquote>}
        </div>
      </header>
      {setup ? (
        <section className="max-w-2xl py-7">
          <h2 className="font-editorial text-2xl">{prologue?.title ?? (opening ? "Your first look" : "Before kick-off")}</h2>
          <p className="mt-3 leading-7">
            {brief || prologue?.premise ||
              (shirt
                ? "Your assignment is to watch " + shirt.label + "."
                : "Watch the play. If someone catches your eye, follow their shirt for the next spell.")}
          </p>
          {prologue && <p className="mt-3 leading-6 text-[var(--muted-foreground)]">{prologue.deadline} · {prologue.stakeholderConflict}</p>}
          {session.eyeTestFollowUp?.originalNote && (
            <blockquote className="my-3 border-l-2 border-[var(--border)] pl-4">
              {session.eyeTestFollowUp.originalNote}
            </blockquote>
          )}
          <Button
            className="mt-5 min-h-11"
            data-tutorial-id="fieldwork-begin"
            data-testid="fieldwork-begin"
            onClick={() => store().beginSession()}
          >
            {opening ? "Watch the match" : "Begin visit"}
          </Button>{!opening && <Button variant="outline" className="ml-2 mt-5 min-h-11" onClick={()=>store().endObservationSession()}>Return to desk</Button>}
          {routine}
        </section>
      ) : (
        current &&
        fact && (
          <div className="grid items-start gap-x-10 lg:grid-cols-[minmax(0,2fr)_minmax(240px,1fr)]">
            <article className="min-w-0 py-6 max-sm:[&_:is(button,input,select,summary,textarea)]:scroll-mb-[calc(4rem+env(safe-area-inset-bottom))]">
              <p className="text-sm tabular-nums text-[var(--muted-foreground)]">
                {fact.minute}′ · Spell {phase + 1} of {session.phases.length}
              </p>
              <h2 className="mt-2 font-editorial text-2xl">{fact.subject?.label ?? "A quiet spell"}</h2>
              <p className="mt-3 max-w-prose leading-7">{fact.text}</p>
              {related.length > 0 && (
                <p className="mt-3 text-sm text-[var(--muted-foreground)]">Also involved · {related.join(", ")}</p>
              )}
              {fact.subject && (
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <Button
                    ref={markButton}
                    data-testid="fieldwork-mark"
                    data-tutorial-id="fieldwork-mark"
                    variant="outline"
                    className="min-h-11"
                    disabled={marked}
                    onClick={(event) => {
                      moveFocusAfterMark.current = event.detail === 0;
                      if (store().fileFieldFact(fact.factId)) setMessage("Observation saved in your notebook.");
                      else moveFocusAfterMark.current = false;
                    }}
                  >
                    {marked ? "Marked in notebook" : "Mark observation"}
                  </Button>
                  {marked && (
                    <Button variant="outline" className="min-h-11" onClick={(event) => {
                      moveFocusAfterMark.current = event.detail === 0;
                      if (store().undoFieldMark(fact.factId)) setMessage("Mark removed. The witnessed passage remains available.");
                      else moveFocusAfterMark.current = false;
                    }}>
                      Undo mark
                    </Button>
                  )}
                  {area && (
                    <button
                      type="button"
                      aria-pressed={diagram}
                      className="min-h-11 underline underline-offset-4"
                      onClick={() => setDiagram(!diagram)}
                    >
                      {diagram ? "Hide pitch area" : "Show pitch area"}
                    </button>
                  )}
                </div>
              )}
              {diagram && area && <FieldDiagram area={area} />}
              <FieldTerms text={fact.text} />
              {marked && (
                <details className="mt-4">
                  <summary ref={readingSummary} className="min-h-11 cursor-pointer py-2 text-sm">Add your reading</summary>
                  <div className="grid max-w-lg gap-3">
                    <label className="text-sm">
                      Your assessment
                      <select
                        value={opinion}
                        onChange={(e) => editReading({ reaction: e.target.value as typeof opinion })}
                        className="mt-1 block min-h-11 w-full rounded border border-[var(--border)] bg-[var(--background)] px-2"
                      >
                        <option value="interesting">Worth following</option>
                        <option value="promising">Promising</option>
                        <option value="concerning">Concerning</option>
                        <option value="needs_more_data">Insufficient evidence</option>
                      </select>
                    </label>
                    <label className="text-sm">
                      What does the passage tell you about?
                      <select
                        className="mt-1 block min-h-11 w-full rounded border border-[var(--border)] bg-[var(--background)] px-2"
                        value={interpretation}
                        onChange={(e) =>
                          editReading({ interpretation: e.target.value as EvidenceClassificationId })
                        }
                      >
                        <option value="noConclusion">Keep the question open</option>
                        <option value="decisionMaking">Decision making</option>
                        <option value="offBallMovement">Movement without the ball</option>
                        <option value="technicalExecution">Technical execution</option>
                        <option value="pressureResponse">Response to pressure</option>
                        <option value="physicalExecution">Physical execution</option>
                      </select>
                    </label>
                    <label className="text-sm">
                      What did you notice?
                      <textarea
                        className="mt-1 block w-full rounded border border-[var(--border)] bg-[var(--background)] p-2"
                        maxLength={500}
                        value={note}
                        onChange={(e) => editReading({ note: e.target.value })}
                      />
                    </label>
                    <label className="text-sm">
                      What would you test next?
                      <input
                        className="mt-1 block min-h-11 w-full rounded border border-[var(--border)] bg-[var(--background)] px-2"
                        maxLength={300}
                        value={nextTest}
                        onChange={(e) => editReading({ nextTest: e.target.value })}
                      />
                    </label>
                    {canCompare && prediction && <label className="text-sm">
                      {WATCH_QUESTIONS[prediction.question]}
                      <span className="block">Your earlier prediction: {prediction.prediction}</span>
                      <select className="mt-1 block min-h-11 w-full rounded border border-[var(--border)] bg-[var(--background)] px-2"
                        value={comparedPrediction ?? ""} onChange={(event) => editReading({ comparedPrediction: event.target.value as typeof comparedPrediction || undefined })}>
                        <option value="">Leave the comparison open</option>
                        <option value="held">My read held</option>
                        <option value="changed">My read changed</option>
                        <option value="uncertain">I could not tell</option>
                      </select>
                    </label>}
                    <Button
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
                        )
                          setMessage("Your reading has been saved.");
                      }}
                    >
                      Save reading
                    </Button>
                  </div>
                </details>
              )}
              {!last && (
                <section className="mt-6 border-t border-[var(--border)] pt-4">
                  <h3 className="font-editorial text-xl">Where will you look next?</h3>
                  <label className="mt-3 block text-sm">
                    Attention for the next spell
                    <select
                      data-testid="fieldwork-focus"
                      data-tutorial-id="fieldwork-focus"
                      className="mt-1 block min-h-11 max-w-full rounded border border-[var(--border)] bg-[var(--background)] px-2"
                      value={visit.nextArea ? "area:" + visit.nextArea : visit.nextFocus ?? ""}
                      onChange={(e) => {
                        const value=e.target.value;
                        const area=value.startsWith("area:") ? value.slice(5) : undefined;
                        if (isFieldArea(area)) store().chooseFieldFocus(null, area);
                        else store().chooseFieldFocus(value === "" ? null : Number(value));
                      }}
                    >
                      <option value="">Whole play</option>
                      {visit.participants.map((p) => (
                        <option key={p.alias} value={p.alias}>
                          {p.label}
                        </option>
                      ))}
                      <optgroup label="Area of play">{Object.entries(fieldAreaLabels).filter(([key]) => (ground?.playersPerSide ?? 11) > 5 || key === "wide" || key === "central").map(([key,label]) => <option key={key} value={"area:" + key}>{label}</option>)}</optgroup>
                    </select>
                  </label>
                  {alternativeShirts.length > 0 && <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Follow a shirt from this passage next">
                    {alternativeShirts.map(person => <Button
                      key={person.alias}
                      variant="outline"
                      aria-pressed={visit.nextFocus === person.alias}
                      className="min-h-11 whitespace-normal text-left"
                      onClick={() => store().chooseFieldFocus(person.alias)}
                    >
                      Follow {person.label} next
                    </Button>)}
                  </div>}
                  {session.fieldPitches?.length && ground ? (
                    <label className="mt-3 block text-sm">
                      Next pitch
                      <select
                        className="mt-1 block min-h-11 rounded border border-[var(--border)] bg-[var(--background)] px-2"
                        value={session.nextFieldPitchId ?? ground.pitchId}
                        onChange={(e) => store().chooseFieldPitch(e.target.value)}
                      >
                        <option value={ground.pitchId}>{ground.pitchName} (stay)</option>
                        {session.fieldPitches.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.ground.pitchName}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  {encounter && (
                    <div role="region" aria-label="Touchline decision" className="mt-4">
                      <p>
                        {encounter.rivalName} is approaching {encounter.youth.player.lastName}’s family.
                      </p>
                      <Button onClick={() => store().chooseTouchlineAction("introduction")}>
                        Take the introduction
                      </Button>
                      <Button variant="outline" onClick={() => store().chooseTouchlineAction("stay")}>
                        Stay and watch
                      </Button>
                    </div>
                  )}
                </section>
              )}
              {!last && !encounter && (
                <div className="mt-4 max-sm:pointer-events-none max-sm:sticky max-sm:bottom-[calc(0.5rem+env(safe-area-inset-bottom))] max-sm:z-10 max-sm:flex max-sm:justify-end">
                  <Button
                    className="min-h-11 max-sm:pointer-events-auto"
                    data-testid="fieldwork-next"
                    data-tutorial-id="fieldwork-next"
                    onClick={() => {
                      setMessage("");
                      store().advanceSessionPhase();
                    }}
                  >
                    Next spell
                  </Button>
                </div>
              )}
            </article>
            <aside
              className="border-t border-[var(--border)] py-5 lg:mt-6 lg:border-t-0 lg:border-l lg:py-0 lg:pl-6"
              aria-label="Your scouting notebook"
            >
              <h2 className="font-editorial text-xl">Your notebook</h2>
              <p className="mt-2 text-sm text-[var(--muted-foreground)]">
                {marks.length} {marks.length === 1 ? "observation" : "observations"} marked
              </p>
              {marks.length > 0 && (
                <ol className="mt-3 space-y-2.5 text-sm leading-6">
                  {marks.map((mark, idx) => {
                    const isLatest = mark === latest;
                    return (
                      <li
                        key={mark.id ?? `${mark.factId}-${idx}`}
                        className={`border-l-2 pl-2.5 ${isLatest ? "border-[var(--primary)] text-[var(--foreground)]" : "border-[var(--border)] text-[var(--muted-foreground)]"}`}
                      >
                        <span className="block text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
                          Spell {mark.phaseIndex + 1}{mark.witnessedMinute !== undefined ? ` · ${mark.witnessedMinute}′` : ""}
                        </span>
                        <span>{mark.note || mark.description}</span>
                      </li>
                    );
                  })}
                </ol>
              )}
              {opening && named.length > 1 && (
                <label className="mt-4 block text-sm">
                  Lead to follow
                  <select
                    className="mt-1 block min-h-11 w-full rounded border border-[var(--border)] bg-[var(--background)]"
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
                className="mt-4 min-h-11"
                data-testid="fieldwork-finish"
                data-tutorial-id="fieldwork-finish"
                variant={last ? "default" : "outline"}
                onClick={leave}
              >
                Finish visit
              </Button>
              {routine}
              {!opening && (
                <details className="mt-2">
                  <summary className="min-h-11 cursor-pointer py-2 text-sm">Plan the next working day</summary>
                  <FieldworkExit session={session} subjectId={selected ?? fact.subject?.playerId ?? null} />
                </details>
              )}
            </aside>
          </div>
        )
      )}
      <p role="status" className="mt-2 text-sm">
        {message}
      </p>
    </section>
  );
}
