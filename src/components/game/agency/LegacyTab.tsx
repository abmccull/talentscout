"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Trophy, Star } from "lucide-react";
import type { FinancialRecord, GameState } from "@/engine/core/types";
import { eligibleForIndustryAwards, industryAwardEvidence, industryAwardProgress } from "@/engine/finance/awards";
import { IndustryAwardList } from "./IndustryAwardList";
import { useGameStore } from "@/stores/gameStore";
import { resolvePlayerEntity } from "@/lib/playerResolution";

interface LegacyTabProps {
  state: GameState;
  finances: FinancialRecord;
}

export function LegacyTab({ state, finances }: LegacyTabProps) {
  const selectPlayer = useGameStore((store) => store.selectPlayer);
  const setScreen = useGameStore((store) => store.setScreen);
  const { currentSeason } = state;
  const awards = finances.awards;
  const progress = eligibleForIndustryAwards(state.scout)
    ? industryAwardProgress(finances, state.scout, currentSeason, state.currentWeek, industryAwardEvidence(state))
    : undefined;
  const leading = progress?.nominees[0] ?? progress?.finds.reduce<typeof progress.finds[number] | undefined>(
    (best, find) => !best || find.seasonForm.minutes > best.seasonForm.minutes ? find : best, undefined,
  );
  const yearsInBusiness = currentSeason;
  const totalRevenue =
    finances.reportSalesRevenue +
    finances.retainerRevenue +
    finances.consultingRevenue +
    finances.bonusRevenue +
    (finances.sellOnRevenue ?? 0) +
    finances.placementFeeRevenue;

  const totalReports =
    finances.employees.reduce(
      (sum, employee) => sum + (employee.workProductsGenerated ?? employee.reportsGenerated ?? []).length,
      0,
    );

  const peakEmployeeCount = finances.employees.length; // approximate — would need historical tracking

  return (
    <div className="space-y-4">
      {/* Awards */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <Trophy size={14} className="text-zinc-400" aria-hidden="true" />
            Awards
          </CardTitle>
        </CardHeader>
        <CardContent>
          {progress && (
            <section aria-label="Industry awards in contention" className="mb-5 text-sm">
              <h3 className="font-semibold">In contention · Season {currentSeason}</h3>
              <dl className="mt-2 divide-y divide-zinc-800">
                <div className="py-2">
                  <dt className="font-medium">Scout of the Year</dt>
                  <dd className="mt-1 text-zinc-300">{progress.placed.length >= 2 ? `${progress.placed.length} distinct players placed.` : `${progress.placed.length} of 2 distinct players placed.`}
                    {" "}{progress.matured[0] ? `${progress.matured[0].credit.playerName}’s original report scored ${progress.matured[0].report.attributeAccuracyRating}/100 at review.`
                      : "An original placement report must earn 85/100 at review. Reports are first assessed two seasons after filing."}</dd>
                </div>
                <div className="py-2">
                  <dt className="font-medium">Best Scouting Agency</dt>
                  <dd className="mt-1 text-zinc-300">{progress.paidClients.length ? "Paid client work on record." : "A club must pay for completed scouting work."}
                    {" "}{progress.staffPair.length} of 2 staff credited on different players.
                    {" "}{progress.staffPair.map((row) => row.name + " on " + row.subject).join(" · ")}</dd>
                  {progress.staffPair.length < 2 && <dd className="text-zinc-400">A registration or client-paid assessment scoring at least 75/100 can credit its contributor.</dd>}
                </div>
                <div className="py-2">
                  <dt className="font-medium">Discovery of the Year</dt>
                  <dd className="mt-1 text-zinc-300">{progress.nominees.length ? `${progress.nominees.length} qualifying ${progress.nominees.length === 1 ? "find" : "finds"}.` : "A confirmed find needs 450 minutes and a 7.2 average across at least five competitive appearances this season."}
                    {" "}{leading && (leading.awardEvidence?.season === currentSeason
                      ? `${leading.playerName} qualified for ${leading.clubName} with ${leading.awardEvidence.minutes} minutes and a ${leading.awardEvidence.averageRating.toFixed(2)} average.`
                      : `${leading.playerName} has played ${leading.seasonForm.minutes} minutes for ${leading.clubName} across ${leading.seasonForm.appearances} appearances, averaging ${(leading.seasonForm.ratingTotal / leading.seasonForm.appearances).toFixed(2)}.`)}</dd>
                  {leading && resolvePlayerEntity(state, leading.playerId) && <dd><button type="button"
                    className="mt-1 py-2 text-left font-medium text-[var(--accent)] underline underline-offset-4"
                    onClick={() => { selectPlayer(leading.playerId); setScreen("playerProfile"); }}>
                    Open {leading.playerName}’s player file
                  </button></dd>}
                </div>
              </dl>
            </section>
          )}
          {awards.length === 0 ? (
            <p className="text-sm text-zinc-400">No industry awards earned yet.</p>
          ) : (
            <IndustryAwardList awards={[...awards].reverse()} />
          )}
        </CardContent>
      </Card>

      {/* Agency stats */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <Star size={14} className="text-zinc-400" aria-hidden="true" />
            Agency Statistics
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-lg border border-zinc-800 p-3">
              <p className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1">Total Revenue</p>
              <p className="text-base font-bold text-emerald-400">
                £{totalRevenue.toLocaleString()}
              </p>
            </div>
            <div className="rounded-lg border border-zinc-800 p-3">
              <p className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1">Years Active</p>
              <p className="text-base font-bold text-white">
                {yearsInBusiness}
              </p>
            </div>
            <div className="rounded-lg border border-zinc-800 p-3">
              <p className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1">Reports Generated</p>
              <p className="text-base font-bold text-white">
                {totalReports}
              </p>
            </div>
            <div className="rounded-lg border border-zinc-800 p-3">
              <p className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1">Current Staff</p>
              <p className="text-base font-bold text-white">
                {peakEmployeeCount}
              </p>
            </div>
            <div className="rounded-lg border border-zinc-800 p-3">
              <p className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1">Awards Won</p>
              <p className="text-base font-bold text-amber-400">
                {awards.length}
              </p>
            </div>
            <div className="rounded-lg border border-zinc-800 p-3">
              <p className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1">Active Clients</p>
              <p className="text-base font-bold text-white">
                {finances.clientRelationships.filter((cr) => cr.status === "active").length}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
