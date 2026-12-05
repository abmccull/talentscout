"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { useGameStore } from "@/stores/gameStore";
import type { KnownScoutedPlayer } from "../queries/playerDatabaseQuery";
import { getResolvedPlayerIds } from "@/lib/playerResolution";
import { availableReportEvidence } from "@/engine/reports/bookedFieldEvidence";

export function ProspectBookActions({ player }: { player: KnownScoutedPlayer }) {
  const t = useTranslations("privateRating");
  const state = useGameStore(s => s.gameState);
  const disposition = useGameStore(s => s.setProspectDisposition);
  const startReport = useGameStore(s => s.startReport);
  const openBooking = useGameStore(s => s.setPendingCalendarActivity);
  const screen = useGameStore(s => s.setScreen);
  const assign = useGameStore(s => s.assignAgencyEmployee);
  const [employeeId, setEmployeeId] = useState("");
  const [message, setMessage] = useState("");
  if (!state || player.status === "Retired") return null;
  const aliases = new Set(getResolvedPlayerIds(state, player.id));
  const hasPersonalObservation = Object.values(state.observations).some(obs => obs.scoutId === state.scout.id && aliases.has(obs.playerId));
  const classified = availableReportEvidence(state, player.id).length > 0;
  const canDraft = hasPersonalObservation && (state.scout.primarySpecialization !== "youth" || classified);
  const scouts = state.finances?.employees.filter(e => e.role === "scout" && !e.onLeave && (!e.currentAssignment || e.currentAssignment.type === "idle")) ?? [];
  return <div role="group" aria-label={t("actions")} className="flex flex-wrap items-end gap-2 border-b border-[var(--border)] pb-3">
    <Button type="button" variant="outline" aria-pressed={player.watched} onClick={() => disposition(player.id, "track")}>{t("track")}</Button>
    <Button type="button" variant="outline" aria-pressed={player.tag === "passedForNow"} onClick={() => disposition(player.id, "pass")}>{t("pass")}</Button>
    {player.status === "Unsigned" && <Button type="button" variant="outline" onClick={() => {
      openBooking({ type: "followUpSession", targetId: player.id, label: player.name }); screen("calendar");
    }}>{t("coverage")}</Button>}
    <Button type="button" variant="outline" disabled={!canDraft} title={canDraft ? undefined : t("needed")}
      onClick={() => startReport(player.id)}>{t("report")}</Button>
    {scouts.length > 0 && <div className="flex flex-wrap items-end gap-2"><label className="grid gap-1 text-sm">{t("staff")}
      <select className="min-h-11 rounded border border-[var(--border)] bg-[var(--background)] px-2" value={employeeId} onChange={e => setEmployeeId(e.target.value)}>
        <option value="">{t("noScout")}</option>{scouts.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
      </select></label>
      <Button type="button" variant="outline" disabled={!employeeId} onClick={() => {
        const employee = scouts.find(e => e.id === employeeId);
        if (!employee) return;
        assign(employee.id, { type: "scoutPlayer", targetPlayerId: player.id, assignedWeek: state.currentWeek, assignedSeason: state.currentSeason });
        const saved = useGameStore.getState().gameState?.finances?.employees.find(e => e.id === employee.id);
        if (saved?.currentAssignment?.type === "scoutPlayer" && saved.currentAssignment.targetPlayerId === player.id) {
          setEmployeeId(""); setMessage(t("assigned", { name: employee.name }));
        }
      }}>{t("assign")}</Button></div>}
    <span role="status" className="text-sm">{message}</span>
  </div>;
}
