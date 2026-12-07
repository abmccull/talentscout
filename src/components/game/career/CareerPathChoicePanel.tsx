"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { formatStanding } from "@/engine/career/standingDisplay";
import type { GameState, JobOffer } from "@/engine/core/types";
import { getCareerPathRequirements, getClubPathOpening } from "@/engine/career/pathChoice";
import { buildEmploymentContract } from "@/engine/career/progression";
import { getScoutHomeCountry } from "@/engine/world/travel";
import { getCountryDisplayName, normalizeCountryKey } from "@/lib/country";
import { JobOfferPerformanceTerms } from "./CareerScreenShared";
import { contractCurrency } from "./careerScreenModel";

const pounds = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 });

interface Props {
  gameState: NonNullable<Parameters<typeof getCareerPathRequirements>[1]>
    & Parameters<typeof getClubPathOpening>[0]
    & Pick<GameState, "finances" | "leagues">;
  eligible: boolean;
  onClub: (offer: JobOffer) => boolean;
  onIndependent: () => void;
}

export function CareerPathChoicePanel({ gameState, eligible, onClub, onIndependent }: Props) {
  const { scout, finances } = gameState;
  const [acceptedOffer, setAcceptedOffer] = useState<JobOffer>();
  const [updated, setUpdated] = useState(false);
  const moveFocus = useRef(false);
  const receipt = useRef<HTMLParagraphElement>(null);
  const accepted = acceptedOffer && scout.careerPathChosen && scout.currentClubId === acceptedOffer.clubId
    ? acceptedOffer
    : undefined;
  useLayoutEffect(() => {
    if (accepted && moveFocus.current) {
      moveFocus.current = false;
      receipt.current?.focus();
    }
  }, [accepted]);

  if (!finances || (scout.careerPathChosen && !accepted)) return null;
  const requirements = getCareerPathRequirements(scout, gameState);
  const { references, youthDepth } = requirements;
  const workingTowardsTierTwo = scout.careerTier < 2;
  const offer = eligible ? getClubPathOpening(gameState).offer : undefined;
  const contract = offer && buildEmploymentContract(scout, offer, gameState.currentSeason);
  const seasons = contract && contract.endSeason - contract.startSeason;
  const club = contract ? gameState.clubs[contract.clubId] : undefined;
  const country = normalizeCountryKey(club ? gameState.leagues[club.leagueId]?.country : undefined);
  const homeCountry = country ? normalizeCountryKey(getScoutHomeCountry(scout)) : undefined;
  return <>
    <p ref={receipt} role="status" tabIndex={-1} className={accepted ? "mb-5 text-sm text-zinc-200" : "sr-only"}>
      {accepted && `You joined ${gameState.clubs[accepted.clubId]?.name ?? "the club"} as ${accepted.role}.`}
    </p>
    {!scout.careerPathChosen && (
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
      {eligible && <div className="grid items-start gap-3 pt-1 sm:grid-cols-2">
        <div className="space-y-2 rounded-md border border-sky-400/30 p-3">
          <h3 className="font-semibold text-sky-200">Club Scout</h3>
          {offer && contract && club ? (
            <>
              <div id="career-path-club-terms" className="space-y-1 text-sm text-zinc-300">
                <p className="font-medium text-zinc-100">{club.name}{country && <> · {getCountryDisplayName(country)}</>}</p>
                <p>{contract.role} · {contractCurrency.format(contract.weeklySalary)} per week · {seasons} season{seasons === 1 ? "" : "s"}</p>
                {contract.travelBudget !== undefined && <p>{contractCurrency.format(contract.travelBudget)} club travel allowance</p>}
                {homeCountry && homeCountry !== country && <p>Your base stays in {getCountryDisplayName(homeCountry)}.</p>}
                {contract.territory && <p>Territory · {contract.territory}</p>}
              </div>
              <details className="text-sm">
                <summary className="min-h-11 cursor-pointer py-2">Objectives and benefits</summary>
                <JobOfferPerformanceTerms terms={contract} />
              </details>
              <button
                type="button"
                aria-describedby="career-path-club-terms"
                onClick={(event) => {
                  if (onClub(offer)) {
                    moveFocus.current = event.detail === 0;
                    setAcceptedOffer(offer);
                  } else {
                    setUpdated(true);
                  }
                }}
                className="min-h-11 w-full rounded-md border border-sky-400/40 px-3 py-1.5 font-semibold text-sky-100 hover:border-sky-300 focus-visible:outline"
              >
                Accept club role
              </button>
              {updated && <p role="status" className="text-sm text-amber-200">The opening has changed. Review the current terms before accepting.</p>}
            </>
          ) : <p className="text-sm text-zinc-300">No suitable club opening this week.</p>}
        </div>
        <button type="button" onClick={onIndependent} className="min-h-16 rounded-md border border-emerald-400/30 p-3 text-left hover:border-emerald-300 focus-visible:outline">
          <span className="block font-semibold text-emerald-200">Independent Scout</span>
          <span className="text-sm text-zinc-300">Place prospects across clubs, sell reports and build your own agency.</span>
        </button>
      </div>}
    </section>
    )}
  </>;
}
