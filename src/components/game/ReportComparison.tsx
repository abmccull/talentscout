"use client";

import { useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { useGameStore } from "@/stores/gameStore";
import { GameLayout } from "./GameLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ArrowLeft, ChevronDown, X } from "lucide-react";
import type {
  ScoutReport,
  ConvictionLevel,
  Player,
} from "@/engine/core/types";
import { PLAYER_COLORS, RadarChart, PositionBars, StrengthWeaknessMatrix } from "./comparison/ComparisonPrimitives";
import { StarRating, StarRatingRange } from "@/components/ui/StarRating";
import { YouthPortrait } from "./YouthPortrait";
import { buildReportComparisonViewModel, resolveReportComparisonPlayers } from "./reportComparisonModel";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const CONVICTION_LABELS: Record<ConvictionLevel, string> = {
  note: "Note",
  recommend: "Recommend",
  strongRecommend: "Strong Rec",
  tablePound: "Table Pound",
};

const CONVICTION_VARIANT: Record<
  ConvictionLevel,
  "default" | "secondary" | "success" | "warning" | "destructive" | "outline"
> = {
  note: "outline",
  recommend: "secondary",
  strongRecommend: "success",
  tablePound: "default",
};

const DOMAIN_LABELS: Record<string, string> = {
  technical: "Technical",
  physical: "Physical",
  mental: "Mental",
  tactical: "Tactical",
  hidden: "Hidden",
};

// ---------------------------------------------------------------------------
// Format helpers
// ---------------------------------------------------------------------------

function formatValue(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(0)}k`;
  return String(value);
}

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------

export function ReportComparison() {
  const {
    reportsById,
    playersById,
    unsignedYouthById,
    retiredPlayersById,
    clubsById,
    comparisonReportIds,
    clearComparison,
    removeFromComparison,
    setScreen,
  } = useGameStore(
    useShallow((state) => ({
      reportsById: state.gameState?.reports,
      playersById: state.gameState?.players,
      unsignedYouthById: state.gameState?.unsignedYouth,
      retiredPlayersById: state.gameState?.retiredPlayers,
      clubsById: state.gameState?.clubs,
      comparisonReportIds: state.comparisonReportIds,
      clearComparison: state.clearComparison,
      removeFromComparison: state.removeFromComparison,
      setScreen: state.setScreen,
    })),
  );

  const { reports, players, comparisonView, playerNames } = useMemo(() => {
    if (!reportsById || !playersById) {
      return {
        reports: [] as ScoutReport[],
        players: [] as (Player | undefined)[],
        comparisonView: null as ReturnType<typeof buildReportComparisonViewModel> | null,
        playerNames: [] as string[],
      };
    }

    const rpts = comparisonReportIds
      .map((id) => reportsById[id])
      .filter((r): r is ScoutReport => r != null);

    const plrs = resolveReportComparisonPlayers(rpts, {
      players: playersById,
      unsignedYouth: unsignedYouthById ?? {},
      retiredPlayers: retiredPlayersById,
    });
    const names = plrs.map((p) => (p ? `${p.firstName} ${p.lastName}` : "Unknown"));
    const comp = rpts.length >= 2
      ? buildReportComparisonViewModel({
        reports: rpts,
        players: plrs,
        clubs: clubsById,
      })
      : null;

    return { reports: rpts, players: plrs, comparisonView: comp, playerNames: names };
  }, [reportsById, playersById, unsignedYouthById, retiredPlayersById, clubsById, comparisonReportIds]);

  if (!reportsById || !playersById || reports.length < 2 || !comparisonView) {
    return (
      <GameLayout>
        <div className="game-workspace relative min-h-full max-w-[1280px]">
            <div className="relative z-10 flex flex-col items-center justify-center py-20 text-center">
            <p className="text-sm text-quiet mb-4">
              Select at least 2 reports from Report History to compare.
            </p>
            <Button size="sm" onClick={() => setScreen("reportHistory")}>
              <ArrowLeft size={14} className="mr-1" /> Back to Reports
            </Button>
          </div>
        </div>
      </GameLayout>
    );
  }

  return (
    <GameLayout>
      <div className="game-workspace relative min-h-full max-w-[1280px]">
        <div className="relative z-10">
          {/* Header */}
          <div className="mb-7 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="dossier-title">Report Comparison</h1>
              <p className="text-sm text-zinc-400">
                {reports.length} players. Your judgments, evidence and open questions.
              </p>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={clearComparison}>
                Clear All
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setScreen("reportHistory")}
              >
                <ArrowLeft size={14} className="mr-1" /> Back
              </Button>
            </div>
          </div>

          <section className="mb-5 border-t border-[var(--border)] pt-4" aria-label="Comparison decision">
            <p className="text-base font-medium leading-6">
              {new Set(comparisonView.cards.map((card) => card.recommendedActionLabel)).size > 1
                ? "These reports recommend different next steps."
                : comparisonView.cards[0].recommendedActionLabel === "Action not specified"
                  ? "A next step has not been recorded in these reports."
                  : `${reports.length === 2 ? "Both" : "All"} reports recommend: ${comparisonView.cards[0].recommendedActionLabel}.`}
            </p>
            <p className="mt-2 text-sm leading-6 text-quiet">{comparisonView.headline}</p>
          </section>

          <div className={`mb-6 grid gap-5 ${reports.length === 2 ? "grid-cols-2" : "grid-cols-1 sm:grid-cols-3"}`}>
            {reports.map((report, idx) => {
              const player = players[idx];
              const card = comparisonView.cards[idx];
              return (
                <article key={report.id} className="relative min-w-0 border-t-2 border-[var(--border)] pt-5">
                  <button onClick={() => removeFromComparison(report.id)} className="absolute right-0 top-2 flex h-11 w-11 items-center justify-center rounded text-quiet hover:bg-[var(--surface-interactive)]" aria-label={`Remove ${playerNames[idx]} from comparison`}><X size={15} /></button>
                  {player && <YouthPortrait playerId={player.id} age={player.age} size={96} alt={playerNames[idx]} className="mb-3 !h-20 !w-20 !rounded-sm !ring-0 sm:!h-28 sm:!w-28" />}
                  <p className="dossier-eyebrow">File {idx + 1}</p>
                  <h2 className="font-editorial mt-1 text-2xl leading-tight sm:text-3xl">{playerNames[idx]}</h2>
                  {player && <p className="mt-2 text-sm text-quiet">{player.position} · {player.age}</p>}
                  <p className="mt-3 text-sm font-semibold leading-5 text-[var(--primary)]">{card.recommendedActionLabel}</p>
                  <p className="mt-1 text-sm leading-6 text-quiet">{card.projectedRoleLabel}</p>
                  <dl className="mt-4 space-y-3 text-sm">
                    <div><dt className="dossier-eyebrow">Confidence</dt><dd className="mt-1">{card.confidenceSummary}</dd></div>
                    <div><dt className="dossier-eyebrow">Evidence</dt><dd className="mt-1">{card.evidenceCount} {card.evidenceCount === 1 ? "cue" : "cues"} · {card.unknownCount} {card.unknownCount === 1 ? "unknown" : "unknowns"}</dd></div>
                    <div><dt className="dossier-eyebrow">Main concern</dt><dd className="mt-1 leading-6 text-[var(--signal-moment)]">{card.primaryRiskLabel}</dd></div>
                  </dl>
                  <details className="mt-4 text-sm text-quiet">
                    <summary className="min-h-11 cursor-pointer py-3">Assessment context</summary>
                    <dl className="space-y-3 pb-3">
                      <div><dt>Conviction</dt><dd className="text-[var(--foreground)]">{CONVICTION_LABELS[card.conviction]}</dd></div>
                      <div><dt>Estimated value</dt><dd className="text-[var(--foreground)]">{formatValue(card.estimatedValue)}</dd></div>
                      <div><dt>Target club</dt><dd className="text-[var(--foreground)]">{card.targetClubName}</dd></div>
                      {card.perceivedCAStars != null && <div><dt>Estimated current ability</dt><dd><StarRating rating={card.perceivedCAStars} size="sm" /></dd></div>}
                      {card.perceivedPARange != null && <div><dt>Estimated potential</dt><dd><StarRatingRange low={card.perceivedPARange[0]} high={card.perceivedPARange[1]} size="sm" /></dd></div>}
                    </dl>
                  </details>
                </article>
              );
            })}
          </div>

          <details className="group border-t border-[var(--border)]" data-testid="comparison-judgments">
            <summary className="flex min-h-14 cursor-pointer items-center justify-between gap-3 py-4 text-base font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ring)]">
              Professional judgment <ChevronDown size={18} aria-hidden="true" />
            </summary>
            <div className="pb-5">
              <p className="mb-4 text-sm leading-6 text-quiet">{comparisonView.explanation}</p>
              {comparisonView.mode === "legacy" ? (
                <p className="text-sm text-zinc-400 leading-relaxed">
                  These selections predate structured verdicts, so there is no authored judgment matrix to compare here.
                  Use the legacy attribute lens below.
                </p>
              ) : (
                <div className="space-y-3">
                  {comparisonView.structuredRows.map((row) => (
                    <div key={row.category} className="border-t border-[var(--border)] pt-3">
                      <div className="border-b border-white/8 px-3 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-quiet">
                        {row.label}
                      </div>
                      <div className={`grid gap-3 p-3 ${reports.length === 2 ? "md:grid-cols-2" : "lg:grid-cols-3"}`}>
                        {row.cells.map((cell, idx) => (
                          <div key={cell.reportId} className="min-w-0 py-2">
                            <div className="mb-2 flex items-center gap-2">
                              <span className={`w-4 h-4 rounded-full ${PLAYER_COLORS[idx].bg}`} aria-hidden="true" />
                              <span className={`text-xs font-semibold ${PLAYER_COLORS[idx].text}`}>{playerNames[idx]}</span>
                              {cell.confidenceLabel && (
                                <Badge variant="outline" className="ml-auto text-xs">
                                  {cell.confidenceLabel}
                                </Badge>
                              )}
                            </div>
                            {cell.available ? (
                              <div className="space-y-2 text-xs">
                                <p className="text-zinc-200">{cell.verdict}</p>
                                <p className="text-quiet">Evidence points: {cell.evidenceCount}</p>
                                <p className="text-zinc-400">
                                  {cell.uncertainty ?? "No explicit uncertainty recorded."}
                                </p>
                              </div>
                            ) : (
                              <p className="text-xs text-quiet">
                                No structured judgment filed for this category.
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </details>

          {comparisonView.legacyComparison && (
            <details className="border-t border-[var(--border)]" data-testid="comparison-earlier-estimates">
              <summary className="flex min-h-14 cursor-pointer items-center justify-between gap-3 py-4 text-base font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ring)]">
                Earlier attribute estimates <ChevronDown size={18} aria-hidden="true" />
              </summary>
              <div className="grid grid-cols-1 gap-6 pb-5 lg:grid-cols-2">
              {/* Radar Chart */}
              <Card>
                <CardContent className="px-0 py-5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-quiet mb-1">
                    {comparisonView.legacyHeading}
                  </h3>
                  <p className="mb-3 text-xs text-quiet leading-relaxed">
                    {comparisonView.legacyExplanation}
                  </p>
                  {/* Legend */}
                  <div className="flex gap-4 mb-3">
                    {playerNames.map((name, idx) => (
                      <div key={idx} className="flex items-center gap-1.5">
                        <span className={`w-3 h-3 rounded-full ${PLAYER_COLORS[idx].bg}`} />
                        <span className={`text-xs ${PLAYER_COLORS[idx].text}`}>{name}</span>
                      </div>
                    ))}
                  </div>
                  <RadarChart
                    attributes={comparisonView.legacyComparison.attributes}
                    playerCount={reports.length}
                  />
                </CardContent>
              </Card>

              {/* Attribute comparison table */}
              <Card>
              <CardContent className="px-0 py-5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-quiet mb-3">
                  Legacy Attribute Comparison
                </h3>
                <div className="overflow-y-auto max-h-[400px] space-y-0.5">
                  {/* Group by domain */}
                  {(["technical", "physical", "mental", "tactical"] as const).map((domain) => {
                    const domainAttrs = comparisonView.legacyComparison?.attributes.filter((a) => a.domain === domain) ?? [];
                    if (domainAttrs.length === 0) return null;
                    return (
                      <div key={domain} className="mb-3">
                        <div className="text-xs font-semibold uppercase tracking-wider text-quiet mb-1">
                          {DOMAIN_LABELS[domain]}
                        </div>
                        {domainAttrs.map((attr) => (
                          <div key={attr.attribute} className="flex items-center gap-2 py-0.5">
                            <span className="w-28 shrink-0 text-xs text-zinc-400 capitalize">
                              {String(attr.attribute).replace(/([A-Z])/g, " $1").trim()}
                            </span>
                            <div className="flex-1 flex gap-1">
                              {attr.values.map((val, idx) => (
                                <div
                                  key={idx}
                                  className="flex-1 flex items-center gap-1"
                                >
                                  <div className="flex-1 relative h-2 rounded-full bg-[#1a1a1a] overflow-hidden">
                                    <div
                                      className={`absolute left-0 top-0 h-full rounded-full ${PLAYER_COLORS[idx].bg} ${
                                        idx === attr.bestIndex ? "opacity-90" : "opacity-50"
                                      }`}
                                      style={{ width: `${(val / 20) * 100}%` }}
                                    />
                                  </div>
                                  <span
                                    className={`w-5 text-right text-xs font-mono font-bold ${
                                      idx === attr.bestIndex ? PLAYER_COLORS[idx].text : "text-quiet"
                                    }`}
                                  >
                                    {val || "-"}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </div>
              </CardContent>
              </Card>
              </div>
            </details>
          )}

          {/* Position suitability + Strengths/Weaknesses */}
          <details className="border-t border-[var(--border)]" data-testid="comparison-strengths">
            <summary className="flex min-h-14 cursor-pointer items-center justify-between gap-3 py-4 text-base font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ring)]">
              Strengths, concerns and role fit <ChevronDown size={18} aria-hidden="true" />
            </summary>
          <div className={`grid grid-cols-1 gap-6 pb-5 ${comparisonView.legacyComparison ? "lg:grid-cols-2" : ""}`}>
            {comparisonView.legacyComparison && (
              <Card>
                <CardContent className="px-0 py-5">
                  <div className="mb-2 text-xs text-quiet">
                    Legacy position-fit estimates remain available because every selected report includes attribute-era assessments.
                  </div>
                  <PositionBars reports={reports} playerNames={playerNames} />
                </CardContent>
              </Card>
            )}
            <Card>
              <CardContent className="px-0 py-5">
                <StrengthWeaknessMatrix reports={reports} playerNames={playerNames} />
              </CardContent>
            </Card>
          </div>
          </details>

          {/* Key Metrics Summary Table */}
          <details className="border-t border-[var(--border)]" data-testid="comparison-reference">
            <summary className="flex min-h-14 cursor-pointer items-center justify-between gap-3 py-4 text-base font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ring)]">
              All report values <ChevronDown size={18} aria-hidden="true" />
            </summary>
              <div className="overflow-x-auto pb-5" role="region" aria-label="Report values side by side" tabIndex={0}>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#27272a] text-left text-xs text-quiet">
                      <th className="px-4 py-3 font-medium">Metric</th>
                      {playerNames.map((name, idx) => (
                        <th key={idx} className={`px-4 py-3 font-medium ${PLAYER_COLORS[idx].text}`}>
                          {name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      {
                        label: "Report Style",
                        render: (_: ScoutReport, idx: number) => comparisonView.cards[idx].reportStyleLabel,
                      },
                      {
                        label: "Conviction",
                        render: (report: ScoutReport) => CONVICTION_LABELS[report.conviction],
                      },
                      {
                        label: "Est. Value",
                        render: (report: ScoutReport) => formatValue(report.estimatedValue),
                      },
                      {
                        label: "Target Club",
                        render: (_: ScoutReport, idx: number) => comparisonView.cards[idx].targetClubName,
                      },
                      {
                        label: "Role",
                        render: (_: ScoutReport, idx: number) => comparisonView.cards[idx].projectedRoleLabel,
                      },
                      {
                        label: "Recommended Action",
                        render: (_: ScoutReport, idx: number) => comparisonView.cards[idx].recommendedActionLabel,
                      },
                      {
                        label: "Audience",
                        render: (_: ScoutReport, idx: number) => comparisonView.cards[idx].audienceLabel,
                      },
                      {
                        label: "Evidence Points",
                        render: (_: ScoutReport, idx: number) => String(comparisonView.cards[idx].evidenceCount),
                      },
                      {
                        label: "Open Unknowns",
                        render: (_: ScoutReport, idx: number) => String(comparisonView.cards[idx].unknownCount),
                      },
                      {
                        label: "Confidence",
                        render: (_: ScoutReport, idx: number) => comparisonView.cards[idx].confidenceSummary,
                      },
                      {
                        label: "Primary Risk",
                        render: (_: ScoutReport, idx: number) => comparisonView.cards[idx].primaryRiskLabel,
                      },
                      {
                        label: "CA Stars",
                        render: (report: ScoutReport) =>
                          report.perceivedCAStars != null ? `${report.perceivedCAStars}` : "-",
                      },
                      {
                        label: "PA Range",
                        render: (report: ScoutReport) =>
                          report.perceivedPARange
                            ? `${report.perceivedPARange[0]}-${report.perceivedPARange[1]}`
                            : "-",
                      },
                      {
                        label: "Strengths",
                        render: (_: ScoutReport, idx: number) => String(comparisonView.cards[idx].strengthCount),
                      },
                      {
                        label: "Weaknesses",
                        render: (_: ScoutReport, idx: number) => String(comparisonView.cards[idx].weaknessCount),
                      },
                      ...(comparisonView.legacyComparison ? [{
                        label: "Legacy Avg Attribute",
                        render: (_: ScoutReport, idx: number) =>
                          comparisonView.legacyComparison?.metrics[idx].avgAttribute.toFixed(1) ?? "-",
                      }] : []),
                    ].map((row) => (
                      <tr key={row.label} className="border-b border-[#27272a]">
                        <td className="px-4 py-2.5 text-xs text-zinc-400">{row.label}</td>
                        {reports.map((report, idx) => (
                          <td key={report.id} className={`px-4 py-2.5 text-xs font-medium ${PLAYER_COLORS[idx].text}`}>
                            {row.render(report, idx)}
                          </td>
                        ))}
                      </tr>
                    ))}

                    {/* Age row from player data */}
                    <tr className="border-b border-[#27272a]">
                      <td className="px-4 py-2.5 text-xs text-zinc-400">Age</td>
                      {players.map((p, idx) => (
                        <td key={idx} className={`px-4 py-2.5 text-xs font-medium ${PLAYER_COLORS[idx].text}`}>
                          {p?.age ?? "-"}
                        </td>
                      ))}
                    </tr>

                    {/* Position row */}
                    <tr className="border-b border-[#27272a]">
                      <td className="px-4 py-2.5 text-xs text-zinc-400">Position</td>
                      {players.map((p, idx) => (
                        <td key={idx} className={`px-4 py-2.5 text-xs font-medium ${PLAYER_COLORS[idx].text}`}>
                          {p?.position ?? "-"}
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
          </details>
        </div>
      </div>
    </GameLayout>
  );
}
