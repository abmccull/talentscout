"use client";

import { useState, type FormEvent } from "react";
import type { EvidenceClassificationId, EyeTestMark, EyeTestMarkInput } from "@/engine/core/types";
import type { EyeTestActor, EyeTestFact } from "@/engine/observation/eyeTestPossessions";
import { FRAME_READ_LABELS } from "@/engine/observation/frameComparison";

const control = "mt-1 min-h-11 w-full rounded border border-[var(--border)] bg-[var(--surface)] px-2 text-sm text-[var(--foreground)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--primary)]";
interface Props {
  actor: EyeTestActor;
  fact: EyeTestFact;
  phaseIndex: number;
  frameIndex: number;
  atSeconds?: number;
  existing?: EyeTestMark;
  onSave: (input: EyeTestMarkInput) => boolean;
  onClose: () => void;
}

export function FrameMarkForm({ actor, fact, phaseIndex, frameIndex, atSeconds, existing, onSave, onClose }: Props) {
  const [interpretation, setInterpretation] = useState<EvidenceClassificationId>(existing?.interpretation ?? "noConclusion");
  const [confidence, setConfidence] = useState<EyeTestMarkInput["confidence"]>(existing?.confidence ?? "tentative");
  const [reaction, setReaction] = useState<EyeTestMarkInput["reaction"]>(existing?.reaction ?? "needs_more_data");
  const [nextTest, setNextTest] = useState(existing?.nextTest ?? "");
  const [note, setNote] = useState(existing?.note ?? "");
  const [rejected,setRejected] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    const accepted = onSave({ phaseIndex, frameIndex, ...(atSeconds !== undefined && { atSeconds }), playerId: actor.id, factId: fact.id, interpretation,
      reaction, confidence, nextTest: nextTest.trim(), note: note.trim() || undefined });
    if (!accepted) setRejected(true);
  }

  return <form onSubmit={submit} onKeyDown={event => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  }} className="mt-2 border-t border-[var(--border)] pt-3" aria-label="Record your observation" data-tutorial-id="observation-reactions">
    <h3 className="font-semibold text-[var(--foreground)]">Your mark · {actor.name} · {atSeconds ?? frameIndex * 2}s</h3>
    <details className="text-sm text-[var(--muted-foreground)]"><summary className="w-fit cursor-pointer py-2">Recorded account</summary><p>{fact.description}</p></details>
    {existing && (existing.atSeconds ?? existing.frameIndex * 2) !== (atSeconds ?? frameIndex * 2) && <p className="mt-1 text-sm">Saving this frame replaces your {existing.atSeconds ?? existing.frameIndex * 2}s mark for this shirt in this passage.</p>}
    {actor.contextual && <p className="mt-1 text-sm text-[var(--muted-foreground)]">Unidentified player · This mark stays in the watch notebook.</p>}
    <div className="mt-3 grid grid-cols-2 gap-2">
      <label className="col-span-2 text-xs text-[var(--muted-foreground)]">What might it show?
        <select className={control} value={interpretation} onChange={e => setInterpretation(e.target.value as EvidenceClassificationId)}>
          {Object.entries(FRAME_READ_LABELS).map(([value,label]) => <option value={value} key={value}>{label}</option>)}
        </select>
      </label>
      <label className="text-xs text-[var(--muted-foreground)]">Initial impression
        <select className={control} value={reaction} onChange={e => setReaction(e.target.value as EyeTestMarkInput["reaction"])}>
          <option value="interesting">Worth another look</option><option value="promising">Promising</option>
          <option value="concerning">Concerning</option><option value="needs_more_data">Need more evidence</option>
        </select>
      </label>
      <label className="text-xs text-[var(--muted-foreground)]">Confidence
        <select className={control} value={confidence} onChange={e => setConfidence(e.target.value as EyeTestMarkInput["confidence"])}>
          <option value="tentative">Tentative</option><option value="working">Working read</option>
          <option value="supported">Supported</option><option value="robust">Strongly held</option>
        </select>
      </label>
    </div>
    <div className="mt-2 grid gap-2">
      <label className="text-xs text-[var(--muted-foreground)]">Notebook annotation
        <input className={control} placeholder="What caught your eye?" maxLength={240} value={note} onChange={e => setNote(e.target.value)} />
      </label>
      <label className="text-xs text-[var(--muted-foreground)]">What would you test next?
        <input className={control} placeholder="For example, watch against a higher press" maxLength={180} value={nextTest} onChange={e => setNextTest(e.target.value)} />
      </label>
    </div>
    {rejected && <p role="alert" className="mt-2 text-sm">This mark could not be saved. Close the editor and select the frame again.</p>}
    <div className="mt-3 flex gap-3"><button type="submit" className="min-h-11 rounded bg-[var(--primary)] px-4 font-semibold text-[var(--primary-foreground)]">Save mark</button>
      <button type="button" onClick={onClose} className="min-h-11 px-3 text-sm underline">Cancel</button></div>
  </form>;
}
