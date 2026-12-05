"use client";

import { useId, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { ROLE_DEFINITIONS } from "@/engine/players/roles";
import { privateRatingSources } from "@/lib/privateProspectRatings";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { useGameStore } from "@/stores/gameStore";
import type { PlayerRole } from "@/engine/core/types";
import type { PrivateRatingConfidence } from "@/types/privateProspectRating";
import type { KnownScoutedPlayer } from "../queries/playerDatabaseQuery";
import { ProspectBookActions } from "./ProspectBookActions";

const field = "min-h-11 w-full rounded border border-[var(--border)] bg-[var(--background)] px-2 text-sm text-[var(--foreground)]";
const label = "flex min-w-0 flex-col gap-1 text-sm font-medium";
const grades = Array.from({ length: 10 }, (_, index) => (index + 1) / 2);
export const roleLabel = (role: string) => role.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, c => c.toUpperCase());

export function PrivateRatingEditor({ player, close }: { player: KnownScoutedPlayer; close: () => void }) {
  const t = useTranslations("privateRating");
  const messageId = useId();
  const state = useGameStore(s => s.gameState);
  const save = useGameStore(s => s.savePrivateProspectRating);
  const history = state?.privateProspectRatings?.[player.id] ?? [];
  const latest = history.at(-1);
  const sources = useMemo(() => state ? privateRatingSources(state, player.id) : [], [state, player.id]);
  const previousSource = latest && sources.find(s => s.kind === latest.source.kind && s.id === latest.source.id);
  const [basis, setBasis] = useState(previousSource?.key ?? sources[0]?.key ?? "");
  const basisOption = sources.find(source => source.key === basis);
  const [decision, setDecision] = useState<"rate" | "hold">(latest?.decision ?? (basisOption?.canRate ? "rate" : "hold"));
  const [current, setCurrent] = useState(latest?.current?.toString() ?? "");
  const [potential, setPotential] = useState(latest?.potential?.toString() ?? "");
  const [role, setRole] = useState<PlayerRole | "">(latest?.role ?? "");
  const [confidence, setConfidence] = useState<PrivateRatingConfidence>(latest?.confidence ?? "low");
  const [reason, setReason] = useState(latest?.reason ?? "");
  const [message, setMessage] = useState("");
  if (!state) return null;
  const entity = resolvePlayerEntity(state, player.id);
  const canEdit = entity && !entity.isRetired && sources.length > 0;
  const sourcePosition = entity?.player.position;
  const options = grades.map(value => <option key={value} value={value}>{t("stars", { value })}</option>);
  return <div className="space-y-4 border-l-2 border-[var(--primary)] px-4 py-4">
    <ProspectBookActions player={player} />
    {canEdit ? <form aria-label={t("open", { name: player.name })} onSubmit={e => {
      e.preventDefault();
      const saved = save(player.id, { decision, sourceKey: basis, current: Number(current), potential: Number(potential),
        role: role || undefined, confidence, reason });
      setMessage(t(saved ? "saved" : "failed"));
    }} className="grid gap-3 sm:grid-cols-3">
      <label className={label + " sm:col-span-2"}>{t("source")}
        <select className={field} value={basis} required onChange={e => {
          setBasis(e.target.value);
          if (!sources.find(s => s.key === e.target.value)?.canRate) setDecision("hold");
          setMessage("");
        }}>{sources.map(source => <option key={source.key} value={source.key}>{source.label}</option>)}</select>
      </label>
      <label className={label}>{t("decision")}<select className={field} value={decision} onChange={e => setDecision(e.target.value as "rate" | "hold")}>
        <option value="rate" disabled={!basisOption?.canRate}>{t("rate")}</option><option value="hold">{t("hold")}</option>
      </select></label>
      {basisOption?.excerpt && <p className="text-sm leading-5 text-[var(--muted-foreground)] sm:col-span-3">{basisOption.excerpt}</p>}
      {!basisOption?.canRate && <p className="text-sm text-[var(--muted-foreground)] sm:col-span-3">{t("basis")}</p>}
      {decision === "rate" && <>
        <label className={label}>{t("current")}<select className={field} value={current} required onChange={e => setCurrent(e.target.value)}><option value="">{t("choose")}</option>{options}</select></label>
        <label className={label}>{t("potential")}<select className={field} value={potential} required onChange={e => setPotential(e.target.value)}><option value="">{t("choose")}</option>{options}</select></label>
        <label className={label}>{t("role")}<select className={field} value={role} required onChange={e => setRole(e.target.value as PlayerRole)}>
          <option value="">{t("choose")}</option>
          {ROLE_DEFINITIONS.filter(d => sourcePosition && d.positions.includes(sourcePosition)).map(d => <option key={d.role} value={d.role}>{roleLabel(d.role)}</option>)}
        </select></label>
      </>}
      <label className={label}>{t("confidence")}<select className={field} value={confidence} onChange={e => setConfidence(e.target.value as PrivateRatingConfidence)}>
        {(["low", "medium", "high"] as const).map(c => <option key={c} value={c}>{t(c)}</option>)}
      </select></label>
      <label className={label + " sm:col-span-2"}>{t("reason")}
        <textarea className={field + " p-2"} value={reason} maxLength={500} rows={2} required onChange={e => setReason(e.target.value)} />
      </label>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-3"><Button type="submit">{t("save")}</Button>
        <span id={messageId} role="status" className="text-sm">{message}</span></div>
    </form> : <p className="text-sm">{t("noBasis")}</p>}
    {history.length > 0 && <details className="border-t border-[var(--border)]"><summary className="cursor-pointer py-3 text-sm">{t("history")} ({history.length})</summary>
      <ol aria-label={t("history")} className="space-y-2 text-sm">{[...history].reverse().map(item => <li key={item.revision}>
        <strong>{t("date", { season: item.season, week: item.week })} · {item.decision === "hold" ? t("hold") : `${item.current}★ / ${item.potential}★ · ${roleLabel(item.role ?? "")}`}</strong>
        <p>{item.source.label} · {t(item.confidence)}</p><p className="whitespace-pre-wrap break-words">{item.reason}</p>
      </li>)}</ol></details>}
    <Button variant="ghost" type="button" onClick={close}>{t("close")}</Button>
  </div>;
}
