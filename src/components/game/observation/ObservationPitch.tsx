"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import type { ObservationSession, SessionPhase } from "@/engine/observation/types";
import { getEyeTestPossession } from "@/engine/observation/eyeTestPossessions";
import { eyeTestMarkAt } from "@/engine/observation/eyeTestNotebook";
import { useGameStore } from "@/stores/gameStore";
import { ArchivedFilmReplay } from "./ArchivedFilmReplay";

interface ObservationPitchProps {
  session: ObservationSession;
  phase: SessionPhase;
  selectedPlayerId: string | null;
  onSelectPlayer: (id: string) => void;
  showHalfTimeLink?: boolean;
}

/** Continue an in-progress legacy visit at its original five evidence checkpoints. */
function RecordedVisit({ session, phase, selectedPlayerId, onSelectPlayer, showHalfTimeLink }: ObservationPitchProps) {
  const saved = session.eyeTestMarks?.filter(mark => mark.phaseIndex === phase.index) ?? [];
  const film = useMemo(() => getEyeTestPossession(session, phase.index), [session, phase.index]);
  const record = useGameStore(state => state.markEyeTestObservation);
  const complete = useGameStore(state => state.completeFieldworkPassage);
  const [index, setIndex] = useState(0);
  const [message, setMessage] = useState("");
  const clip = film?.clip;
  const frame = film?.frames[index];
  const actor = clip?.actors.find(shirt => shirt.id === selectedPlayerId);
  const fact = actor && frame?.facts[actor.id];
  const existing = actor && clip && frame && eyeTestMarkAt(saved, clip, actor.id,
    clip.v === 1 ? undefined : frame.seconds, index);
  function save() {
    if (!frame || !clip || !actor || !fact || existing) return;
    const ok = record({ phaseIndex: phase.index, frameIndex: index, playerId: actor.id,
      ...(clip.v !== 1 && { atSeconds: frame.seconds }), factId: fact.id,
      interpretation: "noConclusion", confidence: "tentative", reaction: "needs_more_data", nextTest: "" });
    setMessage(ok ? "Observation marked." : "This observation could not be marked.");
  }
  function next() {
    if (!film || index >= film.frames.length - 1) return;
    const nextIndex = index + 1;
    setIndex(nextIndex);
    setMessage("");
    if (nextIndex === film.frames.length - 1) complete(session.id, phase.index);
  }
  const owner = clip?.actors.find(shirt => shirt.id === frame?.ownerId);
  return <section data-testid="observation-pitch" aria-label="Recovered visit" className="space-y-3 px-3 py-2 text-sm">
    <h2 className="font-editorial text-lg">{phase.minute}′ · {clip && clip.v !== 1 ? clip.ground.groundName : "Earlier visit"}</h2>
    {frame && clip ? <>
      <label className="flex min-h-11 flex-wrap items-center gap-2">Follow a shirt
        <select className="min-h-11 rounded border bg-[var(--background)] px-2" value={actor?.id ?? ""}
          onChange={event => onSelectPlayer(event.target.value)}>
          <option value="" disabled>Choose a shirt</option>
          {clip.actors.map(shirt => <option key={shirt.id} value={shirt.id}>{shirt.contextual ? (shirt.side === "dark" ? "Dark " : "Light ") + shirt.shirt : shirt.name}</option>)}
        </select>
      </label>
      <p aria-live="polite">{frame.seconds}s · {fact?.description ?? (owner ? (owner.side === "dark" ? "Dark " : "Light ") + owner.shirt + " has the ball." : "The ball is between shirts.")}</p>
      <div className="flex flex-wrap gap-2"><Button disabled={!fact || !!existing} onClick={save}>{existing ? "Marked" : "Mark observation"}</Button>
        <Button variant="outline" disabled={index >= film.frames.length - 1} onClick={next}>Next checkpoint</Button></div>
    </> : <p>The saved passage is unavailable. You can continue the visit with the notes you already have.</p>}
    {saved.map(mark => <ArchivedFilmReplay key={mark.id} clip={clip} mark={mark} />)}
    {showHalfTimeLink && <button type="button" className="min-h-11 underline" onClick={() => document.getElementById("halftime-read-title")?.focus()}>Half-time choices</button>}
    <span role="status">{message}</span>
  </section>;
}

export function ObservationPitch(props: ObservationPitchProps) {
  return <RecordedVisit key={props.session.id + "/" + props.phase.index} {...props} />;
}
