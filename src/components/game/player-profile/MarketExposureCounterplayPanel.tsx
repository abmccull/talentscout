"use client";

import { useState } from "react";
import { Radar, ShieldCheck, Zap, Users } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useGameStore } from "@/stores/gameStore";
import {
  COUNTER_PITCH_CLUB_FATIGUE,
  FAST_TRACK_FAMILY_PITCH_COST,
  FAST_TRACK_FAMILY_PITCH_FATIGUE,
  getProspectMarketExposureProfile,
} from "@/engine/scout/visibilityRace";

interface MarketExposureCounterplayPanelProps {
  playerId: string;
}

const TIER_STYLES = {
  hidden: "border-emerald-400/40 bg-emerald-500/10 text-emerald-200",
  whispered: "border-sky-400/40 bg-sky-500/10 text-sky-200",
  trackedByRivals: "border-amber-400/40 bg-amber-500/10 text-amber-200",
  publicBuzz: "border-rose-400/40 bg-rose-500/10 text-rose-200",
} as const;

export function MarketExposureCounterplayPanel({
  playerId,
}: MarketExposureCounterplayPanelProps) {
  const gameState = useGameStore((s) => s.gameState);
  const fastTrackFamilyPitch = useGameStore((s) => s.fastTrackFamilyPitch);
  const counterPitchClub = useGameStore((s) => s.counterPitchClub);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  if (!gameState) return null;

  const isUnsigned = Object.values(gameState.unsignedYouth ?? {}).some(
    (u) => !u.placed && !u.retired && (u.player.id === playerId || u.id === playerId),
  );
  if (!isUnsigned) return null;

  const profile = getProspectMarketExposureProfile(gameState, playerId);
  const observationsCount = Object.values(gameState.observations).filter(
    (o) => o.playerId === playerId,
  ).length;
  const isIndependent = gameState.scout.careerPath === "independent" && Boolean(gameState.finances);
  const canAffordFamily = !isIndependent || (gameState.finances?.balance ?? 0) >= FAST_TRACK_FAMILY_PITCH_COST;
  const canFamilyPitch =
    observationsCount >= 1
    && !profile.exclusivityActive
    && canAffordFamily
    && gameState.scout.fatigue + FAST_TRACK_FAMILY_PITCH_FATIGUE <= 100;
  const canCounterClub =
    observationsCount >= 2
    && profile.clubPitchBoost < 12
    && gameState.scout.fatigue + COUNTER_PITCH_CLUB_FATIGUE <= 100;

  return (
    <Card
      data-testid="market-exposure-counterplay-panel"
      className="border-[var(--border)] bg-[var(--surface)]"
    >
      <CardHeader className="border-b border-[var(--border)] pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Radar size={16} className="text-amber-300" aria-hidden="true" />
            <CardTitle className="font-editorial text-lg text-white">
              First-Mover Race &amp; Rival Counterplay
            </CardTitle>
          </div>
          <Badge variant="outline" className={TIER_STYLES[profile.tier]}>
            {profile.label}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 pt-4">
        {/* Exposure Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-300">Market exposure</span>
            <span className="font-mono font-semibold text-white">{profile.score}/100</span>
          </div>
          <div
            className="h-2 w-full overflow-hidden rounded-full bg-zinc-800"
            role="meter"
            aria-label="Prospect market exposure"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={profile.score}
          >
            <div
              className={`h-full transition-[width] ${
                profile.score < 25
                  ? "bg-emerald-400"
                  : profile.score < 50
                    ? "bg-sky-400"
                    : profile.score < 75
                      ? "bg-amber-400"
                      : "bg-rose-400"
              }`}
              style={{ width: `${profile.score}%` }}
            />
          </div>
          <p className="text-xs leading-relaxed text-zinc-400">{profile.summary}</p>
        </div>

        {/* Status pills: rivals & exclusivity */}
        <div className="flex flex-wrap gap-2 text-xs">
          {profile.trackingRivalNames.length > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded border border-rose-400/30 bg-rose-500/10 px-2.5 py-1 text-rose-200">
              <Users size={12} aria-hidden="true" />
              Tracked by: {profile.trackingRivalNames.join(", ")}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-200">
              Quiet on rival radars
            </span>
          )}
          {profile.exclusivityActive && (
            <span className="inline-flex items-center gap-1.5 rounded border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1 font-medium text-emerald-200">
              <ShieldCheck size={12} aria-hidden="true" />
              Exclusivity locked until {profile.exclusivityUntilLabel}
            </span>
          )}
          {profile.clubPitchBoost > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded border border-sky-400/40 bg-sky-500/15 px-2.5 py-1 font-medium text-sky-200">
              <Zap size={12} aria-hidden="true" />
              +{profile.clubPitchBoost} club counter-pitch weight
            </span>
          )}
        </div>

        {/* Counterplay Actions */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Button
            type="button"
            variant="outline"
            disabled={!canFamilyPitch}
            onClick={() => {
              const res = fastTrackFamilyPitch(playerId);
              setFeedback({
                ok: res.ok,
                text: res.ok ? (res.summary ?? "Family exclusivity secured.") : (res.reason ?? "Action unavailable."),
              });
            }}
            className="h-auto min-h-12 flex-col items-start gap-0.5 whitespace-normal border-zinc-700 bg-zinc-950/60 px-3 py-2.5 text-left hover:border-emerald-400/50 hover:bg-emerald-500/10"
          >
            <span className="text-xs font-semibold text-white">
              Fast-Track Family Pitch {isIndependent ? `(£${FAST_TRACK_FAMILY_PITCH_COST})` : ""}
            </span>
            <span className="text-[11px] leading-snug text-zinc-300">
              Lock a 3-week rival exclusivity window &amp; cool exposure (-15) · +{FAST_TRACK_FAMILY_PITCH_FATIGUE} fatigue
            </span>
          </Button>

          <Button
            type="button"
            variant="outline"
            disabled={!canCounterClub}
            onClick={() => {
              const res = counterPitchClub(playerId);
              setFeedback({
                ok: res.ok,
                text: res.ok ? (res.summary ?? "Club counter-pitch delivered.") : (res.reason ?? "Action unavailable."),
              });
            }}
            className="h-auto min-h-12 flex-col items-start gap-0.5 whitespace-normal border-zinc-700 bg-zinc-950/60 px-3 py-2.5 text-left hover:border-sky-400/50 hover:bg-sky-500/10"
          >
            <span className="text-xs font-semibold text-white">
              Counter-Pitch Club ({observationsCount}/2 watches)
            </span>
            <span className="text-[11px] leading-snug text-zinc-300">
              Push rivals back (-2 progress) &amp; add +12 club pitch weight · +{COUNTER_PITCH_CLUB_FATIGUE} fatigue
            </span>
          </Button>
        </div>

        {feedback && (
          <p
            role="status"
            className={`rounded-md border px-3 py-2 text-xs ${
              feedback.ok
                ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-200"
                : "border-amber-400/30 bg-amber-500/10 text-amber-200"
            }`}
          >
            {feedback.text}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
