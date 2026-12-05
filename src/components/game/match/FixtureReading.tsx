"use client";
import { useState } from "react";
import type { OfficialScoutReading } from "@/engine/match/officialFieldworkTypes";
import { Button } from "@/components/ui/button";

export function FixtureReading({saved,save}:{saved?:OfficialScoutReading;save:(reading:OfficialScoutReading)=>void}) {
  const [reading,setReading]=useState<OfficialScoutReading>(()=>saved ?? {reaction:"interesting",note:"",nextTest:""});
  const [dirty,setDirty]=useState(false);
  const update=(fields:Partial<OfficialScoutReading>)=>{setReading({...reading,...fields});setDirty(true);};
  return <details className="mt-2 text-sm"><summary className="inline-flex min-h-11 cursor-pointer items-center underline">
    {saved ? "Edit your reading" : "Add your reading"}</summary>
    <div className="my-2 grid max-w-lg gap-3">
      <label>Your judgment<select className="mt-1 block min-h-11 w-full rounded border border-[var(--border)] bg-[var(--background)] px-2"
        value={reading.reaction} onChange={e=>update({reaction:e.target.value as OfficialScoutReading["reaction"]})}>
        <option value="interesting">Worth noting</option><option value="promising">Promising</option>
        <option value="concerning">Concern</option><option value="needs_more_data">Insufficient evidence</option>
      </select></label>
      <label>What did you make of it?<textarea rows={2} maxLength={600} className="mt-1 block w-full rounded border border-[var(--border)] bg-[var(--background)] p-2"
        value={reading.note} onChange={e=>update({note:e.target.value})}/></label>
      <label>What would you look for next?<input maxLength={240} className="mt-1 block min-h-11 w-full rounded border border-[var(--border)] bg-[var(--background)] px-2"
        value={reading.nextTest} onChange={e=>update({nextTest:e.target.value})}/></label>
      <Button size="sm" variant="outline" className="min-h-11 justify-self-start"
        disabled={!dirty} onClick={()=>{save(reading);setDirty(false);}}>{saved && !dirty ? "Reading saved" : "Save reading"}</Button>
    </div>
  </details>;
}
