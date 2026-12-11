"use client";

import { useState } from "react";
import { Stethoscope, Video, UserCheck, Ticket, Lock } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useGameStore } from "@/stores/gameStore";
import {
  getEquipmentToolUsageKey,
  isScoutingToolUnlocked,
  SCOUTING_EQUIPMENT_TOOLS,
  type ScoutingEquipmentToolId,
} from "@/engine/finance/equipmentTools";

interface EquipmentToolsPanelProps {
  playerId: string;
}

const TOOL_ICONS: Record<ScoutingEquipmentToolId, typeof Stethoscope> = {
  medical_load_screen: Stethoscope,
  remote_film_crosscheck: Video,
  character_background_check: UserCheck,
  showcase_accreditation_pass: Ticket,
};

export function EquipmentToolsPanel({ playerId }: EquipmentToolsPanelProps) {
  const gameState = useGameStore((s) => s.gameState);
  const runScoutingEquipmentTool = useGameStore((s) => s.useScoutingEquipmentTool);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  if (!gameState) return null;

  const activeTools = SCOUTING_EQUIPMENT_TOOLS.filter((t) => !t.passive);
  const accreditationUnlocked = isScoutingToolUnlocked(gameState, "showcase_accreditation_pass");

  return (
    <Card
      data-testid="equipment-tools-panel"
      className="border-[var(--border)] bg-[var(--surface)]"
    >
      <CardHeader className="border-b border-[var(--border)] pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="font-editorial text-lg text-white">
            Active Scouting Tools
          </CardTitle>
          {accreditationUnlocked && (
            <Badge variant="outline" className="border-emerald-400/40 bg-emerald-500/10 text-[11px] text-emerald-200">
              <Ticket size={11} className="mr-1" aria-hidden="true" />
              Showcase Pass (-35% fees)
            </Badge>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-3 pt-4">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {activeTools.map((tool) => {
            const Icon = TOOL_ICONS[tool.id];
            const unlocked = isScoutingToolUnlocked(gameState, tool.id);
            const usageKey = getEquipmentToolUsageKey(tool.id, playerId);
            const usedThisSeason = gameState.equipmentToolUsage?.[usageKey]?.lastSeason === gameState.currentSeason;
            const disabled = !unlocked || usedThisSeason || gameState.scout.fatigue + tool.fatigueCost > 100;

            return (
              <Button
                key={tool.id}
                type="button"
                variant="outline"
                disabled={disabled}
                onClick={() => {
                  const res = runScoutingEquipmentTool(tool.id, playerId);
                  setFeedback({
                    ok: res.ok,
                    text: res.ok ? (res.summary ?? `${tool.name} completed.`) : (res.reason ?? "Tool unavailable."),
                  });
                }}
                className="h-auto min-h-14 flex-col items-start gap-1 whitespace-normal border-zinc-700 bg-zinc-950/60 px-3 py-2.5 text-left hover:border-amber-400/50 hover:bg-amber-400/10 disabled:opacity-60"
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    {unlocked ? (
                      <Icon size={13} className="shrink-0 text-amber-300" aria-hidden="true" />
                    ) : (
                      <Lock size={12} className="shrink-0 text-zinc-400" aria-hidden="true" />
                    )}
                    {tool.name}
                  </span>
                </span>
                <span className="text-[11px] leading-snug text-zinc-300">
                  {usedThisSeason
                    ? "Completed this season"
                    : unlocked
                      ? `${tool.tagline} · +${tool.fatigueCost} fatigue`
                      : `Requires: ${tool.unlockRequirementLabel}`}
                </span>
              </Button>
            );
          })}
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
