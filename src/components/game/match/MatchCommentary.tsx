"use client";

import { useGameStore } from "@/stores/gameStore";
import { officialLineup } from "@/engine/match/officialFieldwork";
import { describeRolePassage } from "@/engine/match/rolePassages";
import { GameLayout } from "../GameLayout";
import { Button } from "@/components/ui/button";

/** Text-only attendance when new fieldwork recordings have been switched off. */
export function MatchCommentary() {
  const { gameState: game, activeMatch: match, advancePhase, endMatch, chooseMatchVantage } = useGameStore();
  if (!game || !match?.commentaryOnly) return null;
  const phase = match.phases[match.currentPhase];
  const fixture = game.fixtures[match.fixtureId];
  const home = game.clubs[fixture.homeClubId];
  const away = game.clubs[fixture.awayClubId];
  const lineup = officialLineup(match.homeStarterIds ?? [], match.awayStarterIds ?? [], match.phases, match.currentPhase);
  const focused = match.focusSelections.filter(selection => selection.phases.includes(match.currentPhase)).map(s => s.playerId);
  const sheet = phase.events.filter(event => event.type === "goal" || event.card || event.substituteId);
  const seen = phase.events.filter(event => focused.includes(event.playerId) && event.rolePassage && !event.rolePassage.fieldwork);
  const last = match.currentPhase === match.phases.length - 1;
  const playerName = (id:string) => [game.players[id]?.firstName, game.players[id]?.lastName].filter(Boolean).join(" ");
  let homeScore = 0, awayScore = 0;
  for (const past of match.phases.slice(0, match.currentPhase + 1)) {
    for (const e of past.events) if (e.type === "goal") {
      if (e.fixtureSide === "home") homeScore++;
      if (e.fixtureSide === "away") awayScore++;
    }
  }
  return <GameLayout><main aria-label="Match commentary" data-testid="match-screen" className="mx-auto w-full max-w-3xl space-y-5 overflow-y-auto p-5">
    <header data-tutorial-id="match-scoreboard">
      <h1 className="text-xl font-semibold">{home.shortName} {homeScore}–{awayScore} {away.shortName}</h1>
      <p>{phase.minute}–{phase.endMinute ?? phase.minute}′</p>
    </header>
    <section data-tutorial-id="match-commentary">
      <h2 className="text-base font-semibold">Public match sheet</h2>
      {sheet.length ? <ul>{sheet.map((e,i) => <li key={i}>{e.description}</li>)}</ul> : <p>No entry in this spell.</p>}
    </section>
    {focused.length > 0 && <section><h2 className="font-semibold">Your watch</h2>
      {seen.length ? <ul>{seen.map((e,i)=><li key={i}>{e.minute}′ · {playerName(e.playerId)} {describeRolePassage(e.rolePassage!)}.</li>)}</ul> : <p>No clear action from the selected player.</p>}
    </section>}
    {!last && <label className="grid gap-1 text-sm" data-tutorial-id="match-focus-panel">Watch next spell
      <select value={match.commentaryTargetId ?? ""} className="min-h-11 rounded border border-[var(--border)] bg-[var(--background)] px-3"
        onChange={e=>chooseMatchVantage(e.target.value || null)}>
        <option value="">Whole play</option>
        {[{club:home,ids:lineup.home},{club:away,ids:lineup.away}].map(({club,ids})=>
          <optgroup key={club.id} label={club.shortName}>{[...ids].map(id=><option value={id} key={id}>{playerName(id)}</option>)}</optgroup>)}
      </select>
    </label>}
    <div data-tutorial-id="match-advance-btn" className="flex gap-2">
      {!last && <Button onClick={advancePhase}>Next Phase</Button>}
      <Button onClick={endMatch} variant={last ? "default" : "outline"}>{last ? "End Match" : "Finish visit now"}</Button>
    </div>
  </main></GameLayout>;
}
