import { formatStanding } from "@/engine/career/standingDisplay";
import type { FinancialRecord } from "@/engine/core/types";
import { getCareerPathRequirements } from "@/engine/career/pathChoice";

const pounds = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 });

interface Props {
  gameState: NonNullable<Parameters<typeof getCareerPathRequirements>[1]> & { finances?: FinancialRecord };
  eligible: boolean;
  onClub: () => void;
  onIndependent: () => void;
}

export function CareerPathChoicePanel({ gameState, eligible, onClub, onIndependent }: Props) {
  const { scout, finances } = gameState;
  if (scout.careerPathChosen || !finances) return null;
  const requirements = getCareerPathRequirements(scout, gameState);
  const { references, youthDepth } = requirements;
  const workingTowardsTierTwo = scout.careerTier < 2;
  return (
    <section aria-label="Career path" className="mb-5 space-y-2 rounded-lg border border-white/15 bg-black/20 p-4">
      <h2 className="text-base font-semibold">{eligible ? "Choose your career path" : "Working towards a career path"}</h2>
      <p className="text-sm text-zinc-300">
        Reach {requirements.minReputation} reputation or place three different prospects at two or more clubs through your own recommendations.
      </p>
      <p className="text-sm text-zinc-300">
        Reputation {formatStanding(scout.reputation)}/{requirements.minReputation} · Registered prospects {references.players}/3 · Receiving clubs {references.clubs}/2
      </p>
      <p className="text-sm text-zinc-300">Professional reports on different players {scout.reportsSubmitted}/{requirements.minReportsSubmitted}</p>
      {!eligible && youthDepth && references.players < youthDepth.minRegisteredPlayers && (
        <p className="text-sm text-zinc-300">
          When {youthDepth.minRegisteredPlayers} of your recommended prospects complete registration, you can qualify with reports on {youthDepth.minReportsSubmitted} different players.
        </p>
      )}
      {!eligible && (
        <p className="text-sm text-zinc-300">
          Cash on hand {pounds.format(finances.balance)}{workingTowardsTierTwo
            ? ` · ${pounds.format(requirements.minTierTwoBalance)} needed to reach tier 2`
            : ` · ${pounds.format(requirements.minChoiceBalance)} needed to choose a path`}
        </p>
      )}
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
