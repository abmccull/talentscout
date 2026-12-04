"use client";

import type { OfficialFieldworkAccount } from "@/engine/match/officialFieldworkTypes";

/** The archived account contains only facts admitted while the scout was present. */
export function FixtureAccount({account, open = false}:{account:OfficialFieldworkAccount;open?:boolean}) {
  return <details open={open} className="rounded-md border border-[var(--border)] px-4">
    <summary className="cursor-pointer py-3 font-semibold">Your touchline notebook · {account.marks.length} marked</summary>
    <ol className="space-y-3 pb-4 text-sm">
      {account.spells.map(spell => <li key={spell.index} className="border-t border-[var(--border)] pt-2">
        <h4 className="mb-1 font-semibold">{spell.start}–{spell.end}′</h4>
        {spell.accounts.length ? <ul className="space-y-2">{spell.accounts.map(fact =>
          <li key={fact.id}><span className="font-medium">{fact.minute}′ · {fact.playerName}{fact.publicSheet && " · Public match sheet"}</span>
            {account.marks.includes(fact.id) && <span className="ml-2 text-xs">Marked</span>}
            <p>{fact.detail}</p>
            {account.readings?.[fact.id]?.note && <p className="italic">Your reading · {account.readings[fact.id].note}</p>}
            {account.readings?.[fact.id]?.nextTest && <p>Next visit · {account.readings[fact.id].nextTest}</p>}
          </li>)}</ul> : <p>No identifiable action recorded from this view.</p>}
      </li>)}
    </ol>
  </details>;
}
