import { formatStanding } from "@/engine/career/standingDisplay";
import type { FinancialRecord } from "@/engine/core/types";
import { getProfessionalPlacementReferences } from "@/engine/career/pathChoice";

interface Props {
  gameState: Parameters<typeof getProfessionalPlacementReferences>[0] & { finances?: FinancialRecord };
  eligible: boolean;
  onClub: () => void;
  onIndependent: () => void;
}

export function CareerPathChoicePanel({ gameState, eligible, onClub, onIndependent }: Props) {
  const { scout, finances } = gameState;
  if (scout.careerPathChosen || !finances) return null;
  const references = getProfessionalPlacementReferences(gameState);
  return (
    <section aria-label="Career path" className="mb-5 space-y-2 rounded-lg border border-white/15 bg-black/20 p-4">
      <h2 className="text-base font-semibold">{eligible ? "Choose your career path" : "Working towards a career path"}</h2>
      <p className="text-sm text-zinc-300">
        Reach 20 reputation or place three different prospects at two or more clubs through your own recommendations.
      </p>
      <p className="text-sm text-zinc-300">
        Reputation {formatStanding(scout.reputation)}/20 · Registered prospects {references.players}/3 · Receiving clubs {references.clubs}/2
      </p>
      <p className="text-sm text-zinc-300">The choice opens at tier 2 with five filed reports and at least £500 on hand.</p>
      {eligible && <div className="grid gap-3 pt-1 sm:grid-cols-2">
        <button type="button" onClick={onClub} className="min-h-16 rounded-md border border-sky-400/30 p-3 text-left hover:border-sky-300 focus-visible:outline">
          <span className="block font-semibold text-sky-200">Club Scout</span>
          <span className="text-sm text-zinc-300">Earn a salary and recruit for one club.</span>
        </button>
        <button type="button" onClick={onIndependent} className="min-h-16 rounded-md border border-emerald-400/30 p-3 text-left hover:border-emerald-300 focus-visible:outline">
          <span className="block font-semibold text-emerald-200">Independent Scout</span>
          <span className="text-sm text-zinc-300">Place prospects across clubs, sell reports and build your own agency.</span>
        </button>
      </div>}
    </section>
  );
}
