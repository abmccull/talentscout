"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import {
  AlertTriangle,
  CheckCircle,
  TrendingUp,
} from "lucide-react";
import type { JobOffer, PerformanceReview } from "@/engine/core/types";
import { calculateSigningBonus } from "@/engine/finance/clubBonuses";
import type {
  CareerMetricTileProps,
  CareerTimelineEntry,
  getOverseasEmploymentContext,
} from "./careerScreenModel";
import { contractCurrency, formatBalance, formatSalary } from "./careerScreenModel";

const contractPercent = new Intl.NumberFormat("en-GB", { style: "percent", maximumFractionDigits: 2 });

export function OverseasEmploymentNotice({ employment, onOpenWorld }: {
  employment: NonNullable<ReturnType<typeof getOverseasEmploymentContext>>;
  onOpenWorld: () => void;
}) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="overseas-employment-context">
      <p className="text-sm text-zinc-300">
        Employer in {employment.employerCountry} · Based in {employment.homeCountry}
        {employment.remainingTravelBudget !== null && (
          <> · £{employment.remainingTravelBudget.toLocaleString("en-GB")} club travel allowance remaining</>
        )}
      </p>
      <Button type="button" variant="outline" size="sm" className="min-h-11" onClick={onOpenWorld}>Open World</Button>
    </div>
  );
}

function metricToneClass(tone: CareerMetricTileProps["tone"]): string {
  switch (tone) {
    case "emerald":
      return "text-emerald-300";
    case "amber":
      return "text-amber-300";
    case "blue":
      return "text-blue-300";
    case "violet":
      return "text-violet-300";
    case "red":
      return "text-red-300";
    default:
      return "text-white";
  }
}

export function timelineToneClasses(tone: CareerTimelineEntry["tone"]): string {
  switch (tone) {
    case "emerald":
      return "border-emerald-500/30 bg-emerald-500/8";
    case "amber":
      return "border-amber-500/30 bg-amber-500/8";
    case "blue":
      return "border-blue-500/30 bg-blue-500/8";
    case "red":
      return "border-red-500/30 bg-red-500/8";
    default:
      return "border-[#27272a] bg-black/20";
  }
}

export function CareerMetricTile({
  label,
  value,
  helper,
  tone = "default",
}: CareerMetricTileProps) {
  return (
    <div className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
      <p className="text-meta font-semibold text-quiet [overflow-wrap:anywhere]">
        {label}
      </p>
      <p className={`mt-1 text-xl font-semibold tabular-nums [overflow-wrap:anywhere] ${metricToneClass(tone)}`}>{value}</p>
      {helper && <p className="mt-1 text-meta text-quiet [overflow-wrap:anywhere]">{helper}</p>}
    </div>
  );
}

export function outcomeColor(outcome: PerformanceReview["outcome"]): string {
  switch (outcome) {
    case "promoted":
      return "text-emerald-400";
    case "retained":
      return "text-blue-400";
    case "warning":
      return "text-amber-400";
    case "fired":
      return "text-red-400";
  }
}

export function outcomeIcon(outcome: PerformanceReview["outcome"]) {
  switch (outcome) {
    case "promoted":
      return <TrendingUp size={14} className="text-emerald-400" aria-hidden="true" />;
    case "retained":
      return <CheckCircle size={14} className="text-blue-400" aria-hidden="true" />;
    case "warning":
      return <AlertTriangle size={14} className="text-amber-400" aria-hidden="true" />;
    case "fired":
      return <AlertTriangle size={14} className="text-red-400" aria-hidden="true" />;
  }
}

interface JobOfferCardProps {
  clubName: string;
  offer: JobOffer;
  onAccept: () => void;
  onDecline: () => void;
}

type JobOfferPerformanceFields = Pick<JobOffer, "objectives" | "signingBonus" | "performanceBonusRate" | "educationBudget" | "severanceWeeks">;

export function JobOfferPerformanceTerms({ terms }: { terms: JobOfferPerformanceFields }) {
  const { objectives, signingBonus, performanceBonusRate, educationBudget, severanceWeeks } = terms;
  return (
    <div className="space-y-2 text-sm text-zinc-300">
      {objectives && (
        <p>
          {objectives.reportsPerSeason} new cases with filed reports · {objectives.minimumAverageQuality}+ quality · {objectives.successfulRecommendations} signing{objectives.successfulRecommendations === 1 ? "" : "s"}
        </p>
      )}
      <p className="flex flex-wrap gap-x-3 gap-y-1">
        {signingBonus !== undefined && signingBonus > 0 && <span>{contractCurrency.format(signingBonus)} signing bonus</span>}
        {performanceBonusRate !== undefined && <span>{contractPercent.format(performanceBonusRate)} contract performance rate</span>}
        {educationBudget !== undefined && <span>{educationBudget > 0 ? `${contractCurrency.format(educationBudget)} education budget` : "No education budget"}</span>}
        {severanceWeeks !== undefined && <span>{severanceWeeks} weeks severance</span>}
      </p>
    </div>
  );
}

export function JobOfferCard({
  clubName,
  offer,
  onAccept,
  onDecline,
}: JobOfferCardProps) {
  const signingBonus = calculateSigningBonus(offer);
  return (
    <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-4">
      <div className="mb-3 flex items-start justify-between">
        <div>
          <p className="font-semibold text-white">{clubName}</p>
          <p className="text-sm text-zinc-400">{offer.role}</p>
        </div>
        <div className="flex gap-1.5">
          {offer.renewalOfContractId && <Badge variant="outline">Renewal</Badge>}
          <Badge variant="secondary">Tier {offer.tier}</Badge>
        </div>
      </div>
      <div className="mb-3 grid grid-cols-2 gap-2 text-xs">
        <div>
          <span className="text-zinc-500">Salary: </span>
          <span className="text-emerald-400 font-semibold">{formatSalary(offer.salary)}</span>
        </div>
        <div>
          <span className="text-zinc-500">Contract: </span>
          <span className="text-white">
            {offer.contractLength} season{offer.contractLength !== 1 ? "s" : ""}
          </span>
        </div>
        {offer.territory && (
          <div className="col-span-2">
            <span className="text-zinc-500">Territory: </span>
            <span className="text-white">{offer.territory}</span>
          </div>
        )}
        <div className="col-span-2">
          <span className="text-zinc-500">Expires: </span>
          <span className="text-amber-400">Week {offer.expiresWeek}</span>
        </div>
      </div>
      {(offer.objectives || signingBonus > 0) && (
        <div className="mb-3 rounded-md border border-white/10 bg-black/20 p-2.5">
          {offer.objectives && (
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
              Success measures
            </p>
          )}
          <JobOfferPerformanceTerms terms={{ ...offer, signingBonus }} />
          {offer.travelBudget !== undefined && <p className="mt-2 text-sm text-zinc-300">{formatBalance(offer.travelBudget)} travel allowance</p>}
        </div>
      )}
      <div className="flex gap-2">
        <Button size="sm" className="flex-1" onClick={onAccept}>
          Accept
        </Button>
        <Button size="sm" variant="outline" className="flex-1" onClick={onDecline}>
          Decline
        </Button>
      </div>
    </div>
  );
}
