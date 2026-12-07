import type { CareerPromotionReceipt, CareerPromotionWorkKind } from "@/engine/career/promotionPortfolio";
import type { GameState } from "@/engine/core/types";
import { isPlayerVisibleToScout, resolvePlayerDisplayName, resolvePlayerEntity } from "@/lib/playerResolution";
import { isGameScreenAllowedForBuild } from "@/stores/gameScreenScope";

export const PROMOTION_WORK_LABELS: Record<CareerPromotionWorkKind, string> = {
  commission: "Commissioned work",
  judgment: "Reviewed judgment",
  pathway: "Player pathway",
};

const sourceLabel: Record<CareerPromotionReceipt["source"], string> = {
  delivery: "Completed delivery",
  review: "Judgment upheld on review",
  registration: "Verified academy registration",
  firstTeamDebut: "First-team debut",
  internationalCallUp: "International call-up",
};

interface PromotionReceiptListProps {
  gameState: GameState;
  receipts: readonly CareerPromotionReceipt[];
  onOpenPlayer: (playerId: string) => void;
  onOpenReport: (reportId: string) => void;
}

export function PromotionReceiptList({ gameState, receipts, onOpenPlayer, onOpenReport }: PromotionReceiptListProps) {
  if (!receipts.length) {
    return <p className="px-3 pb-3 text-sm text-zinc-300">No qualifying work is recorded in this review window.</p>;
  }

  const reportLinkAllowed = isGameScreenAllowedForBuild("reportHistory");
  const dossierLinkAllowed = isGameScreenAllowedForBuild("playerProfile");
  return (
    <ol aria-label="Work counted for promotion, newest first" className="divide-y divide-white/10 px-3">
      {receipts.map((receipt) => {
        const getOwnedReport = (reportId?: string) => {
          const report = reportId ? gameState.reports[reportId] : undefined;
          return report?.scoutId === gameState.scout.id && report.playerId === receipt.playerId ? report : undefined;
        };
        const ownReport = getOwnedReport(receipt.reportId);
        const breadth = receipt.breadth;
        const breadthReport = breadth?.reportId !== receipt.reportId ? getOwnedReport(breadth?.reportId) : undefined;
        const visible = ownReport || breadthReport || isPlayerVisibleToScout(gameState, receipt.playerId);
        const player = visible ? resolvePlayerEntity(gameState, receipt.playerId) : null;
        const name = visible ? resolvePlayerDisplayName(gameState, receipt.playerId) : "Prospect details unavailable";
        const club = receipt.clubId ? gameState.clubs[receipt.clubId]?.name : undefined;
        return (
          <li key={receipt.playerId} className="min-w-0 py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <p className="break-words text-sm font-semibold text-zinc-100">{name}</p>
              <p className="text-sm tabular-nums text-zinc-200">
                {receipt.points} {receipt.points === 1 ? "point" : "points"}
              </p>
            </div>
            <p className="mt-1 text-sm text-zinc-300">
              {sourceLabel[receipt.source]} · Season {receipt.date.season}, week {receipt.date.week}
              {club && ` · ${club}`}
            </p>
            {breadth && (
              <p className="mt-1 text-sm text-zinc-300">
                Counts for breadth · {PROMOTION_WORK_LABELS[breadth.kind]}
                {breadth.sourceId !== receipt.sourceId
                  && ` · ${sourceLabel[breadth.source]} · Season ${breadth.date.season}, week ${breadth.date.week}`}
              </p>
            )}
            <div className="flex flex-wrap gap-x-4">
              {player && !player.isRetired && dossierLinkAllowed && (
                <button type="button" className="min-h-11 text-sm text-[var(--primary)] underline"
                  aria-label={`Open dossier for ${name}`}
                  onClick={() => onOpenPlayer(player.playerId)}>Open dossier</button>
              )}
              {ownReport && reportLinkAllowed && (
                <button type="button" className="min-h-11 text-sm text-[var(--primary)] underline"
                  aria-label={`Open filed report for ${name}`}
                  onClick={() => onOpenReport(ownReport.id)}>Open filed report</button>
              )}
              {breadthReport && reportLinkAllowed && (
                <button type="button" className="min-h-11 text-sm text-[var(--primary)] underline"
                  aria-label={`Open report for ${name}'s work kind`}
                  onClick={() => onOpenReport(breadthReport.id)}>Open report counted for breadth</button>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
