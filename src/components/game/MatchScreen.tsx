"use client";

import { useState } from "react";
import { useGameStore } from "@/stores/gameStore";
import { GameLayout } from "./GameLayout";
import { Button } from "@/components/ui/button";
import { fieldAreaLabels, isFieldArea } from "@/engine/fieldwork/areas";
import { officialLineup } from "@/engine/match/officialFieldwork";
import { BackingMatchBrief } from "./calendar/BackingWatchMatchBrief";
import { FieldTerms } from "./observation/FieldTerms";
import { FieldDiagram, useFieldDiagram } from "./observation/FieldDiagram";
import { useFieldworkController } from "./observation/useFieldworkController";
import { MatchCommentary } from "./match/MatchCommentary";
import { FixtureReading } from "./match/FixtureReading";
import { canFileRoutineMatch } from "@/stores/actions/routineFieldwork";
import { FixtureAccount } from "./match/FixtureAccount";
import { FOLLOW_UP_QUESTIONS } from "@/engine/observation/watchQuestionDefinitions";

export function MatchScreen() {
  const {gameState:game,activeMatch:match,advancePhase,endMatch,chooseMatchVantage,markMatchAccount,interpretMatchMark,undoMatchMark} = useGameStore();
  const [diagram, setDiagram] = useFieldDiagram();
  const surface = useFieldworkController();
  const [review, setReview] = useState<number | null>(null);
  if (match?.commentaryOnly) return <MatchCommentary />;
  if (!game || !match?.fieldwork) return null;
  const visit = match.fieldwork;
  const now = visit.spells.at(-1);
  if (!now) return null;
  const spell = visit.spells.find(s => s.index === review) ?? now;
  const past = spell.index !== now.index;
  const fixture = game.fixtures[match.fixtureId];
  const home = game.clubs[fixture.homeClubId];
  const away = game.clubs[fixture.awayClubId];
  const onPitch = officialLineup(match.homeStarterIds ?? [],match.awayStarterIds ?? [],match.phases,match.currentPhase);
  const name = (id:string | null | undefined) => {
    const p = id && game.players[id];
    return p ? p.firstName + " " + p.lastName : "Whole play";
  };
  const booked = game.schedule.activities.find(a => a?.type === "attendMatch" && a.targetId === fixture.id);
  const question = booked?.watchQuestionPlayerId && game.followUpQuestions?.[booked.watchQuestionPlayerId]?.question;
  const final = match.currentPhase === match.phases.length - 1;
  const groups = [
    {label:home.shortName, ids:[...onPitch.home]}, {label:away.shortName, ids:[...onPitch.away]},
  ];
  const startingUnits = (ids: readonly string[]) => {
    const lines = [0, 0, 0];
    for (const id of ids) {
      const position=match.matchPositions?.[id];
      if (!position || position === "GK") continue;
      const line = ["CB","LB","RB"].includes(position) ? 0 : ["CDM","CM","CAM"].includes(position) ? 1 : 2;
      lines[line]++;
    }
    return lines.join("–");
  };
  const visibleScore = {home:0,away:0};
  for (const entry of match.phases.slice(0,spell.index + 1)) {
    for (const e of entry.events) if (e.type === "goal" && e.fixtureSide) visibleScore[e.fixtureSide]++;
  }

  return <GameLayout><section ref={surface} aria-label="Match visit" data-testid="match-screen" className="mx-auto w-full max-w-3xl space-y-5 overflow-y-auto px-4 py-5 md:px-8">
    <header data-tutorial-id="match-scoreboard" className="border-b border-[var(--border)] pb-3">
      <p className="text-sm text-[var(--muted-foreground)]">{booked?.observationGround?.groundName ?? game.leagues[fixture.leagueId]?.name} · Match visit</p>
      <h1 className="mt-1 text-xl font-semibold">{home.shortName} {visibleScore.home}–{visibleScore.away} {away.shortName}</h1>
      {booked?.watchQuestionPlayerId && <p className="mt-2 text-sm">Your brief · {name(booked.watchQuestionPlayerId)}{question && question in FOLLOW_UP_QUESTIONS ? " · " + FOLLOW_UP_QUESTIONS[question] : ""}</p>}
      {match.matchPositions && <details className="mt-2 text-sm">
        <summary className="cursor-pointer py-2">Starting team sheets</summary>
        <p>By listed position, defenders–midfielders–forwards</p>
        <p>{home.shortName} · {startingUnits(match.homeStarterIds ?? [])} / {away.shortName} · {startingUnits(match.awayStarterIds ?? [])}</p>
      </details>}
    </header>

    <section aria-label="Touchline account" data-tutorial-id="match-commentary" className="space-y-4">
      <div data-tutorial-id="match-phase-desc">
        <h2 className="text-lg font-semibold">{spell.start}–{spell.end}′ · {spell.area ? fieldAreaLabels[spell.area] : name(spell.subjectId)}</h2>
        {past && <p className="text-sm text-[var(--muted-foreground)]">Earlier account</p>}
      </div>
      {!spell.accounts.length && <p>{visit.recovered && spell === visit.spells[0] ? "Your earlier notebook was kept. This part of your previous watch has no saved account." :
        spell.subjectId ? "You kept watching " + name(spell.subjectId) + ". This spell gave you no clear action to file." : "There was no clear action to record in this spell."}</p>}
      <ul className="space-y-4">{spell.accounts.map(fact => {
        const marked = visit.marks.includes(fact.id);
        return <li key={fact.id} className="border-l-2 border-[var(--border)] pl-3">
          <p className="text-sm font-semibold">{fact.minute}′ · {fact.playerName}{fact.publicSheet && " · Public match sheet"}</p>
          <p className="mt-1 leading-relaxed">{fact.detail}</p>
          {fact.people.length > 1 && <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            {fact.people.map(person => person.job + " · " + person.name).join(" / ")}
          </p>}
          {diagram && !fact.publicSheet && fact.people.length > 1 && <FieldDiagram problemId={fact.problemId} subject={fact.playerName}
            others={fact.people.filter(p => p.id !== fact.playerId).map(p => p.job + " · " + p.name)} />}
          <Button size="sm" variant="outline" className="mt-2 min-h-11" disabled={marked} onClick={() => markMatchAccount(fact.id)}
            aria-label={(marked ? "Marked" : fact.publicSheet ? "Save sheet entry for" : "Mark") + " " + fact.playerName + " at " + fact.minute + " minutes"}>{marked ? "Marked in notebook" : fact.publicSheet ? "Save sheet entry" : "Mark observation"}</Button>
          {marked && !Object.values(game.reports).some(r => fact.publicSheet ? r.publicMatchSheet?.some(row=>row.factId===fact.id) : r.evidenceObservationIds?.includes("fieldmark/"+fixture.id+"/"+fact.playerId))
            && <Button variant="ghost" size="sm" className="ml-2 min-h-11" onClick={()=>undoMatchMark(fact.id)}>Undo mark</Button>}
          <FieldTerms text={fact.detail} />
          {marked && <FixtureReading saved={visit.readings?.[fact.id]} save={reading => interpretMatchMark(fact.id,reading)} />}
        </li>;
      })}</ul>
    </section>

    <section data-tutorial-id="match-focus-panel" className="space-y-3 border-y border-[var(--border)] py-4">
      {past ? <Button onClick={() => setReview(null)}>Return to current spell</Button> : <>
        {!final && <div className="space-y-1">
          <label className="block text-sm font-semibold" htmlFor="fixture-vantage">Watch next spell</label>
          <select id="fixture-vantage" className="min-h-11 w-full max-w-md rounded border border-[var(--border)] bg-[var(--background)] px-3"
            value={visit.nextArea ? "area:" + visit.nextArea : visit.nextSubjectId ?? ""} onChange={e => {
              const value=e.target.value;
              const area=value.startsWith("area:") ? value.slice(5) : undefined;
              if (isFieldArea(area)) chooseMatchVantage(null, "general", area);
              else chooseMatchVantage(value || null);
            }}>
            <option value="">Whole play</option>
            <optgroup label="Area of play">{Object.entries(fieldAreaLabels).map(([key,label]) => <option key={key} value={"area:" + key}>{label}</option>)}</optgroup>
            {groups.map(group => <optgroup key={group.label} label={group.label}>{group.ids.map(id =>
              <option key={id} value={id}>{name(id)} · {match.matchPositions?.[id] ?? game.players[id]?.position}</option>)}</optgroup>)}
          </select>
        </div>}
        <BackingMatchBrief state={game} fixtureId={fixture.id} onPitch={new Set([...onPitch.home,...onPitch.away])}
          focused={new Set(visit.nextSubjectId ? [visit.nextSubjectId] : [])} declaredLineups={true} focus={chooseMatchVantage} />
        <div data-tutorial-id="match-advance-btn" className="flex flex-wrap gap-2">
          {!final && <Button className="min-h-11" onClick={advancePhase}>Next Phase</Button>}
          <Button variant={final ? "default" : "outline"} className="min-h-11" onClick={endMatch}>{final ? "End Match" : "Finish visit now"}</Button>
        </div>
        {canFileRoutineMatch(match) && <div className="mt-2">
          <Button variant="outline" className="min-h-11" aria-describedby="routine-remit" onClick={() => useGameStore.getState().fileRoutineVisit()}>File routine visit</Button>
          <p id="routine-remit" className="mt-1 text-sm text-[var(--muted-foreground)]">Stay {visit.waitingFor || visit.nextSubjectId ? "with " + name(visit.waitingFor ?? visit.nextSubjectId) : "on whole play"} through full time.</p>
        </div>}
      </>}
    </section>
    {spell.accounts.some(a => a.people.length > 1) && <label className="inline-flex min-h-11 items-center gap-2 text-sm">
      <input type="checkbox" checked={diagram} onChange={e => setDiagram(e.target.checked)} /> Show player relationships
    </label>}
    <p className="text-sm" role="status" aria-live="polite">{visit.marks.length} {visit.marks.length === 1 ? "observation" : "observations"} marked</p>
    {visit.spells.length > 1 && <label className="block text-sm">Review a witnessed spell
      <select className="ml-2 min-h-11 rounded border border-[var(--border)] bg-[var(--background)] px-2"
        value={spell.index} onChange={e => setReview(Number(e.target.value))}>{visit.spells.map(s =>
        <option key={s.index} value={s.index}>{s.start}–{s.end}′ · {s.area ? fieldAreaLabels[s.area] : name(s.subjectId)}</option>)}</select>
    </label>}
    <FixtureAccount account={visit} />
  </section></GameLayout>;
}
