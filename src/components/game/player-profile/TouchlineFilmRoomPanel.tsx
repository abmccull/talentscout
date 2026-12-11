"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Eye,
  Film,
  RefreshCw,
  ThumbsDown,
  ThumbsUp,
  Video,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useGameStore } from "@/stores/gameStore";
import { isWeekPlanningLocked } from "@/engine/core/quickScout";
import { TOUCHLINE_CAMERA_PRICE } from "@/engine/finance/colleagueFilm";
import {
  VIDEOGRAPHER_HIRE_PRICE,
  buildPlayerTouchlineLedger,
  getScoutHindsightProfile,
  getTapeReviewFatigueCost,
  hasAgencyVideographer,
  ownsTapeCapability,
  type TapeReviewResult,
} from "@/engine/finance/tapeReview";
import { skillLabel } from "@/engine/fieldwork/tacticalClips";

interface TouchlineFilmRoomPanelProps {
  playerId: string;
}

export function TouchlineFilmRoomPanel({ playerId }: TouchlineFilmRoomPanelProps) {
  const gameState = useGameStore((s) => s.gameState);
  const buyTouchlineCamera = useGameStore((s) => s.buyTouchlineCamera);
  const hireAgencyVideographer = useGameStore((s) => s.hireAgencyVideographer);
  const reviewRecordedTape = useGameStore((s) => s.reviewRecordedTape);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [lastAuditMarkId, setLastAuditMarkId] = useState<string | null>(null);

  const ledger = useMemo(
    () => (gameState ? buildPlayerTouchlineLedger(gameState, playerId) : null),
    [gameState, playerId],
  );
  const hindsight = useMemo(
    () => (gameState ? getScoutHindsightProfile(gameState) : null),
    [gameState],
  );

  if (!gameState || !ledger) return null;

  const hasAnyReads =
    ledger.strengths.length > 0
    || ledger.redFlags.length > 0
    || ledger.retests.length > 0;
  if (!hasAnyReads) return null;

  const hasTapeKit = ownsTapeCapability(gameState);
  const hasVideographer = hasAgencyVideographer(gameState);
  const fatigueCost = getTapeReviewFatigueCost(gameState);
  const canAffordFatigue = gameState.scout.fatigue + fatigueCost <= 100;
  const locked = isWeekPlanningLocked(gameState);
  const balance = gameState.finances?.balance ?? 0;
  const isIndependent = gameState.finances?.careerPath === "independent" && gameState.scout.careerPath !== "club";

  const handleReview = (markId: string) => {
    const result: TapeReviewResult | null = reviewRecordedTape(markId);
    if (!result) {
      setFeedback("Unable to review tape right now — check scout fatigue or wait until the week unlocks.");
      return;
    }
    setLastAuditMarkId(markId);
    const parts = [result.audit.headline];
    if (result.attributeTightened) {
      parts.push(`${skillLabel(result.attributeTightened)} range tightened`);
    }
    if (result.judgmentGained) {
      parts.push("Player Judgment +1");
    }
    setFeedback(parts.join(" · "));
  };

  const handleReviseToTape = (
    markId: string,
    actualPolarity: "positive" | "negative",
    testedAttr: NonNullable<TapeReviewResult["attributeTightened"]>,
  ) => {
    const result = reviewRecordedTape(markId, {
      reaction: actualPolarity === "positive" ? "promising" : "concerning",
      taggedAttribute: testedAttr,
    });
    if (result) {
      setFeedback(
        `Tag revised from tape to ${actualPolarity === "positive" ? "+ Strength" : "− Red Flag"}: ${skillLabel(testedAttr)}.`,
      );
    }
  };

  return (
    <section
      aria-label="Touchline read and film room"
      className="atelier-card space-y-3.5 p-4 sm:p-5"
      data-testid="touchline-film-room"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="dossier-eyebrow">Your Touchline Read</p>
          <h2 className="mt-0.5 text-base font-extrabold text-white">
            Strengths, Red Flags &amp; Film Room
          </h2>
        </div>
        {hindsight && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent)]/40 bg-[var(--accent)]/12 px-2.5 py-0.5 text-xs font-bold text-[#f0d39a]">
            <Eye size={12} aria-hidden="true" />
            {hindsight.label}
          </span>
        )}
      </div>

      {/* Strengths vs Red Flags Split */}
      <div className="grid gap-2.5 sm:grid-cols-2">
        <div className="rounded-xl border border-[var(--primary)]/28 bg-[var(--primary)]/[0.07] p-3">
          <p className="flex items-center gap-1.5 text-[0.6875rem] font-extrabold uppercase tracking-[0.12em] text-[var(--primary)]">
            <ThumbsUp size={12} aria-hidden="true" />
            Strengths Logged
          </p>
          {ledger.strengths.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {ledger.strengths.map((item) => (
                <span
                  key={item.attribute}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--primary)]/45 bg-[var(--primary)]/16 px-2.5 py-0.5 text-xs font-bold text-[#e5f8d8]"
                >
                  + {item.label}
                  {item.count > 1 ? ` ×${item.count}` : ""}
                </span>
              ))}
            </div>
          ) : (
            <p className="mt-1.5 text-xs text-[var(--muted-foreground)]">
              No strengths logged yet.
            </p>
          )}
        </div>

        <div className="rounded-xl border border-rose-400/28 bg-rose-500/[0.07] p-3">
          <p className="flex items-center gap-1.5 text-[0.6875rem] font-extrabold uppercase tracking-[0.12em] text-rose-300">
            <ThumbsDown size={12} aria-hidden="true" />
            Red Flags Logged
          </p>
          {ledger.redFlags.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {ledger.redFlags.map((item) => (
                <span
                  key={item.attribute}
                  className="inline-flex items-center gap-1 rounded-full border border-rose-400/45 bg-rose-500/18 px-2.5 py-0.5 text-xs font-bold text-rose-100"
                >
                  − {item.label}
                  {item.count > 1 ? ` ×${item.count}` : ""}
                </span>
              ))}
            </div>
          ) : (
            <p className="mt-1.5 text-xs text-[var(--muted-foreground)]">
              No concerns flagged yet.
            </p>
          )}
        </div>
      </div>

      {/* Film Room / Tape Audit Section */}
      {ledger.recordedClips.length > 0 && (
        <div className="space-y-2.5 border-t border-[var(--border)] pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-[0.12em] text-[#d9e7dc]">
              <Film size={14} className="text-[var(--accent)]" aria-hidden="true" />
              Film Room · {ledger.recordedClips.length} Tagged {ledger.recordedClips.length === 1 ? "Clip" : "Clips"}
            </p>
            {hasTapeKit && (
              <span className="text-xs font-semibold text-[var(--muted-foreground)]">
                {hasVideographer ? "Videographer Active" : "Touchline Camera"} · {fatigueCost} Fatigue / audit
              </span>
            )}
          </div>

          {!hasTapeKit ? (
            <div className="rounded-xl border border-[var(--border)] bg-black/25 p-3 text-xs text-[#c7d4ca]">
              <p className="leading-relaxed">
                Want to double-check your touchline calls on slow-motion tape and tighten attribute clarity? Invest in a Touchline Camera or hire an Agency Videographer.
              </p>
              {isIndependent && (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={locked || balance < TOUCHLINE_CAMERA_PRICE}
                    onClick={buyTouchlineCamera}
                  >
                    <Camera size={13} className="mr-1.5" aria-hidden="true" />
                    Buy Camera · £{TOUCHLINE_CAMERA_PRICE}
                  </Button>
                  <Button
                    size="sm"
                    variant="default"
                    disabled={locked || balance < VIDEOGRAPHER_HIRE_PRICE}
                    onClick={hireAgencyVideographer}
                  >
                    <Video size={13} className="mr-1.5" aria-hidden="true" />
                    Hire Videographer · £{VIDEOGRAPHER_HIRE_PRICE}
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {ledger.recordedClips.slice(0, 4).map(({ entry, mark, audit }) => {
                const isReviewed = Boolean(mark.tapeReviewed);
                const showCalibration = isReviewed || (hindsight?.tier ?? 0) >= 2;
                return (
                  <div
                    key={mark.id}
                    className={`rounded-xl border p-3 text-xs ${
                      lastAuditMarkId === mark.id
                        ? "border-[var(--primary)]/50 bg-[var(--primary)]/[0.08]"
                        : "border-[var(--border)] bg-black/25"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-white">
                        S{entry.season} W{entry.week}
                        {mark.witnessedMinute !== undefined ? ` · ${mark.witnessedMinute}′` : ""} ·{" "}
                        {mark.reaction === "concerning"
                          ? "− Red Flag"
                          : mark.reaction === "promising"
                            ? "+ Strength"
                            : "? Re-test"}
                        {mark.taggedAttribute ? ` (${skillLabel(mark.taggedAttribute)})` : ""}
                      </span>
                      {!isReviewed && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={locked || !canAffordFatigue}
                          onClick={() => handleReview(mark.id)}
                          className="h-8 px-2.5 text-xs"
                        >
                          <Film size={12} className="mr-1" aria-hidden="true" />
                          Review Tape ({fatigueCost} Fatigue)
                        </Button>
                      )}
                      {isReviewed && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-[var(--primary)]/40 bg-[var(--primary)]/14 px-2 py-0.5 text-[0.6875rem] font-bold text-[var(--primary)]">
                          <CheckCircle2 size={11} aria-hidden="true" />
                          Tape Audited
                        </span>
                      )}
                    </div>

                    {showCalibration && audit.verdict !== "ungraded" && (
                      <div className="mt-2 space-y-1.5 border-t border-white/10 pt-2">
                        <p
                          className={`flex items-center gap-1.5 font-bold ${
                            audit.verdict === "spotOn"
                              ? "text-[var(--primary)]"
                              : audit.verdict === "misread"
                                ? "text-rose-300"
                                : "text-[#f0d39a]"
                          }`}
                        >
                          {audit.verdict === "misread" && <AlertTriangle size={12} aria-hidden="true" />}
                          {audit.headline}
                        </p>
                        <p className="text-[#c5d4c8]">{audit.detail}</p>
                        {isReviewed &&
                          audit.verdict !== "spotOn" &&
                          audit.actualPolarity &&
                          audit.testedAttribute && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={locked}
                              onClick={() =>
                                handleReviseToTape(
                                  mark.id,
                                  audit.actualPolarity!,
                                  audit.testedAttribute!,
                                )
                              }
                              className="mt-1 h-8 px-2.5 text-xs"
                            >
                              <RefreshCw size={12} className="mr-1.5" aria-hidden="true" />
                              Revise tag to {audit.actualPolarity === "positive" ? "+ Strength" : "− Red Flag"}:{" "}
                              {skillLabel(audit.testedAttribute)}
                            </Button>
                          )}
                      </div>
                    )}
                  </div>
                );
              })}

              {!hasVideographer && isIndependent && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--accent)]/30 bg-[var(--accent)]/[0.07] px-3 py-2 text-xs">
                  <span className="text-[#e8d9b5]">
                    Upgrade to an Agency Videographer for 5-fatigue reviews &amp; ±1 attribute clarity.
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={locked || balance < VIDEOGRAPHER_HIRE_PRICE}
                    onClick={hireAgencyVideographer}
                    className="h-8 px-2.5 text-xs"
                  >
                    <Video size={12} className="mr-1" aria-hidden="true" />
                    Hire · £{VIDEOGRAPHER_HIRE_PRICE}
                  </Button>
                </div>
              )}
            </div>
          )}

          {feedback && (
            <p role="status" className="rounded-xl border border-[var(--primary)]/35 bg-[var(--primary)]/12 px-3 py-2 text-xs font-semibold text-[var(--primary)]">
              {feedback}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
