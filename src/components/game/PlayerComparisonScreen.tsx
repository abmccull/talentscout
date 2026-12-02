"use client";
import { useTranslations } from "next-intl";

import { useMemo, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { useGameStore } from "@/stores/gameStore";
import { Button } from "@/components/ui/button";
import type { AttributeReading } from "@/engine/core/types";
import { GameLayout } from "./GameLayout";
import { PLAYER_COLORS, RadarChart } from "./comparison/ComparisonPrimitives";
import { collectKnownScoutedPlayers, type KnownScoutedPlayer } from "./queries/playerDatabaseQuery";
import { ProspectWorkspaceTabs } from "./prospects/ProspectWorkspaceTabs";

function attributeName(value: string) {
  const name = value.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return name[0].toUpperCase() + name.slice(1);
}

function range(reading?: AttributeReading) {
  if (!reading) return "Unobserved";
  if (reading.rangeLow == null || reading.rangeHigh == null) return `About ${reading.perceivedValue}`;
  return reading.rangeLow === reading.rangeHigh ? String(reading.rangeLow) : `${reading.rangeLow}–${reading.rangeHigh}`;
}

function abilityBand(player: KnownScoutedPlayer, type: "current" | "potential") {
  if (!player.perceived) return "Unassessed";
  const { caLow, caHigh, paLow, paHigh } = player.perceived;
  const [low, high] = type === "current" ? [caLow, caHigh] : [paLow, paHigh];
  return low === high ? `${low} stars` : `${low}–${high} stars`;
}

export function PlayerComparisonScreen() {
  const gameState = useGameStore((state) => state.gameState);
  const gradeText = useTranslations("privateRating");
  const setScreen = useGameStore((state) => state.setScreen);
  const selectPlayer = useGameStore((state) => state.selectPlayer);
  const selected = useGameStore((state) => state.comparisonPlayerIds);
  const toggle = useGameStore((state) => state.toggleComparisonPlayer);
  const clear = useGameStore((state) => state.clearPlayerComparison);
  const [candidate, setCandidate] = useState("");
  const known = useMemo(() => gameState ? collectKnownScoutedPlayers(gameState) : [], [gameState]);
  const columns = selected.flatMap((id) => known.find((player) => player.id === id) ?? []);
  const choices = known.filter((player) => !selected.includes(player.id)).sort((a, b) => a.name.localeCompare(b.name));
  const attributes = [...new Set(columns.flatMap((player) => player.readings.map((reading) => reading.attribute)))].sort();
  const marks = columns.map((player) => new Map(player.readings.map((reading) => [reading.attribute, reading])));
  const common = attributes.filter((attribute) => marks.every((entries) => entries.has(attribute))).map((attribute) => ({
    attribute, values: marks.map((entries) => entries.get(attribute)!.perceivedValue),
  }));
  const metrics: [string, (player: KnownScoutedPlayer) => ReactNode][] = [
    [gradeText("latest"), (p) => {
      const grade = gameState?.privateProspectRatings?.[p.id]?.at(-1);
      if (!grade) return "—";
      const decision = grade.decision === "hold" ? gradeText("hold") : `${grade.current}★ / ${grade.potential}★ · ${attributeName(grade.role ?? "")}`;
      return `${decision} · ${gradeText(grade.confidence)}\n${grade.source.label}\n${grade.reason}`;
    }],
    ["Registration", (p) => [p.status, p.clubName].filter(Boolean).join(" · ")],
    ["Position / age", (p) => `${p.position} · ${p.age}`],
    ["Current ability", (p) => abilityBand(p, "current")],
    ["Potential", (p) => abilityBand(p, "potential")],
    ["Projected role", (p) => p.roles.map(({ role }) => attributeName(role)).join(", ") || "Unassessed"],
    ["Saved cues", (p) => p.evidenceCount],
    ["Observations", (p) => p.observationCount],
    ["Reports filed", (p) => p.reportCount],
    ["Latest field note", (p) => p.latestNote || "No field note"],
    ["Watchlist note", (p) => p.note || "No watchlist note"],
  ];
  const td = "border-b border-[var(--border)] px-3 py-3 align-top";
  return (
    <GameLayout>
      <section data-tutorial-id="prospect-comparison" aria-label="Player comparison workspace" className="game-workspace mx-auto w-full px-4 pb-12 pt-5 sm:px-7 lg:px-10">
        <ProspectWorkspaceTabs active="playerComparison" />
        <header className="flex flex-wrap items-end justify-between gap-4 py-6">
          <div><h1 className="font-editorial text-4xl">Player comparison</h1>
            <p className="mt-1 text-sm text-[var(--muted-foreground)]">{columns.length} of 3 prospects selected</p></div>
          {columns.length > 0 && <Button variant="ghost" onClick={clear}>Clear comparison</Button>}
        </header>
        {columns.length < 3 && <form className="mb-5 flex flex-wrap items-end gap-2" onSubmit={(event) => {
          event.preventDefault();
          if (choices.some((p) => p.id === candidate)) { toggle(candidate); setCandidate(""); }
        }}>
          <label className="flex flex-col gap-1.5 text-xs text-[var(--muted-foreground)]">Add a known prospect
            <select className="min-h-11 max-w-full rounded border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-[var(--foreground)]" value={candidate} onChange={(event) => setCandidate(event.target.value)}>
              <option value="">Choose a prospect</option>
              {choices.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.position} · {p.age}</option>)}
            </select>
          </label><Button type="submit" variant="outline" disabled={!candidate}>Add to comparison</Button>
        </form>}
        {columns.length < 2 ? <div className="border-y border-[var(--border)] py-6">
          {columns.map((p) => <Button key={p.id} variant="outline" className="mb-3" onClick={() => toggle(p.id)} aria-label={`Remove ${p.name} from comparison`}>{p.name}<X size={16} aria-hidden="true" /></Button>)}
          <p className="text-sm text-[var(--muted-foreground)]">Choose at least two prospects to compare their scouting evidence.</p>
          <Button variant="ghost" className="mt-2" onClick={() => setScreen("scoutedArchive")}>Browse scouted archive</Button>
        </div> : <>
          <div tabIndex={0} role="region" aria-label="Side-by-side scouting evidence" className="overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ring)]">
            <table className="w-full border-collapse text-left text-sm"><caption className="sr-only">Side-by-side prospect comparison</caption>
              <thead><tr><th scope="col" className={td + " w-36"}>Scouting evidence</th>
                {columns.map((p, i) => <th scope="col" key={p.id} className={td + " min-w-40"}>
                  <div className="flex items-center justify-between gap-2">
                    <button className={`min-h-11 text-left font-semibold underline-offset-4 hover:underline ${PLAYER_COLORS[i].text}`}
                      onClick={() => { selectPlayer(p.id); setScreen("playerProfile"); }}>{p.name}</button>
                    <button type="button" onClick={() => toggle(p.id)} aria-label={`Remove ${p.name} from comparison`} className="grid h-11 w-11 shrink-0 place-items-center"><X size={16} aria-hidden="true" /></button>
                  </div>
                </th>)}
              </tr></thead>
              <tbody>{metrics.map(([title, value]) => <tr key={title}><th scope="row" className={td + " font-medium text-[var(--muted-foreground)]"}>{title}</th>
                {columns.map((p) => <td key={p.id} className={td + " max-w-72 whitespace-pre-wrap break-words"}>{value(p)}</td>)}</tr>)}
                {attributes.length > 0 && <tr><th colSpan={columns.length + 1} className="pt-6 pb-2 text-base font-semibold">Observed attributes <span className="text-xs font-normal text-[var(--muted-foreground)]">1–20</span></th></tr>}
                {attributes.map((attribute) => <tr key={attribute}><th scope="row" className={td + " font-medium text-[var(--muted-foreground)]"}>{attributeName(attribute)}</th>
                  {columns.map((p, i) => <td key={p.id} className={td + " tabular-nums"}>{range(marks[i].get(attribute))}</td>)}</tr>)}
              </tbody>
            </table>
          </div>
          {common.length >= 3 && <details className="mt-5 border-y border-[var(--border)] py-2"><summary className="min-h-11 cursor-pointer py-3 font-semibold">Compare shared attribute readings</summary>
            <RadarChart attributes={common} playerCount={columns.length} /></details>}
        </>}
      </section>
    </GameLayout>
  );
}
