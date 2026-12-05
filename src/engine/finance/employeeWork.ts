/**
 * Employee work simulation — processes weekly employee assignments
 * and generates output (reports, quality bonuses, client leads, admin savings).
 */

import type { RNG } from "../rng/index";
import { countryKeyFromNationality, normalizeCountryKey } from "@/lib/country";
import type {
  FinancialRecord,
  AgencyEmployee,
  EmployeeLogEntry,
  Player,
  Club,
  League,
  Scout,
  ScoutReport,
  StaffScoutingSignal,
  StaffScoutingWorkProduct,
  UnsignedYouth,
} from "../core/types";
import {
  appendAnalystReview,
  createAnalystReviewArtifact,
  formatAnalystEvidenceCategory,
  formatAnalystReviewBias,
  MAX_AVAILABLE_ANALYST_REVIEWS,
} from "./analystReviews";
import { addGameWeeksWithSeasonLength } from "../core/gameDate";
import { buildYouthRetainerBrief } from "./retainerBriefs";
import { chooseStaffLead, staffFieldSkills } from "./staffScouting";
import { hasWeeklyFixtureDuty } from "./staffAttendance";
import { isInStaffTraining } from "./employeeSkills";
import { postingAllowsAssignment } from "./staffPosting";

// ---------------------------------------------------------------------------
// Public result type
// ---------------------------------------------------------------------------

export interface EmployeeWorkResult {
  finances: FinancialRecord;
  generatedWorkProducts: StaffScoutingWorkProduct[];
  logEntries: EmployeeLogEntry[];
  inboxMessages: Array<{ title: string; body: string }>;
}

// ---------------------------------------------------------------------------
// Efficiency helpers
// ---------------------------------------------------------------------------

/**
 * Compute an efficiency multiplier [0, 1] for an employee based on morale and fatigue.
 * Quality contribution is factored in separately at call sites.
 */
export function getEmployeeEfficiency(employee: AgencyEmployee): number {
  const moraleFactor = employee.morale / 100;
  const fatigueFactor = 1 - employee.fatigue / 200;
  const qualityFactor = employee.quality / 20;
  // Compensation satisfaction changes output by at most -12%/+4%. Quality,
  // morale, and fatigue remain the primary drivers, so premium pay helps but
  // never becomes a dominant substitute for good management.
  const paySatisfaction = Math.max(
    0,
    Math.min(100, employee.paySatisfaction ?? 65),
  );
  const payFactor = Math.max(0.88, Math.min(1.04, 0.88 + paySatisfaction * 0.0016));
  return Math.max(0, Math.min(1, moraleFactor * fatigueFactor * qualityFactor * payFactor));
}

/** Resolve the office whose quality modifier actually applies to this employee. */
export function getEmployeeOfficeQualityBonus(
  finances: Pick<FinancialRecord, "office" | "satelliteOffices">,
  employeeId: string,
): number {
  return finances.satelliteOffices.find((office) =>
    office.employeeIds.includes(employeeId),
  )?.qualityBonus ?? finances.office.qualityBonus ?? 0;
}

// ---------------------------------------------------------------------------
// Internal: scout work
// ---------------------------------------------------------------------------

function processScoutWork(
  rng: RNG,
  emp: AgencyEmployee,
  efficiency: number,
  players: Record<string, Player>,
  clubs: Record<string, Club>,
  leagues: Record<string, League>,
  unsignedYouth: Record<string, UnsignedYouth>,
  youthSpecialist: boolean,
  result: EmployeeWorkResult,
  week: number,
  season: number,
): void {
  const assignment = emp.currentAssignment;
  const posting = result.finances.satelliteOffices?.find(office => office.employeeIds.includes(emp.id));
  const independent = assignment?.type === "scoutRegion" && assignment.searchIntent === "independent";
  const activeClient = independent ? undefined : assignment?.targetClubId
    ? result.finances.retainerContracts.find((contract) =>
        contract.clubId === assignment.targetClubId && contract.status === "active"
        && contract.reportsDeliveredThisMonth < contract.requiredReportsPerMonth
      )
    : result.finances.retainerContracts
        .filter((contract) =>
          contract.status === "active"
          && contract.reportsDeliveredThisMonth < contract.requiredReportsPerMonth
        )
        .sort((left, right) =>
          (right.requiredReportsPerMonth - right.reportsDeliveredThisMonth)
          - (left.requiredReportsPerMonth - left.reportsDeliveredThisMonth)
          || left.id.localeCompare(right.id)
        )[0];

  // Use the home competition for regional unsigned coverage. Invitation-only
  // tournament pools are available only through their own scouting events.
  const localYouth = Object.values(unsignedYouth).filter((youth) =>
    !youth.placed && !youth.retired && !players[youth.player.id],
  );
  let candidates: Player[];
  if (assignment?.type === "scoutPlayer") {
    const id = assignment.targetPlayerId;
    const target = id && (players[id] ?? localYouth.find((youth) => youth.player.id === id || youth.id === id)?.player);
    candidates = target ? [target] : [];
  } else {
    const region = normalizeCountryKey(assignment?.targetRegion ?? emp.regionSpecialization);
    const unsignedCandidates = region ? localYouth.filter((youth) =>
      !youth.sourceLeagueId && !youth.player.injured && normalizeCountryKey(youth.country) === region,
    ).map((youth) => youth.player) : [];
    const prioritizeUnsigned = youthSpecialist && unsignedCandidates.length > 0 && !activeClient && !assignment?.targetClubId;
    const regionalPlayers = prioritizeUnsigned ? [] : Object.values(players).filter((player) => {
      const club = clubs[player.clubId];
      const country = club && leagues[club.leagueId]?.country;
      return region !== undefined && region === (normalizeCountryKey(country)
        ?? (posting ? undefined : countryKeyFromNationality(player.nationality)));
    });
    candidates = [...regionalPlayers, ...unsignedCandidates];
  }
  if (candidates.length === 0) {
    result.logEntries.push({ week, season, action: `${emp.name} found no available players for this assignment.` });
    return;
  }

  let clientClubId: string | undefined;
  let clientCommitment: StaffScoutingWorkProduct["clientCommitment"];
  if (activeClient) {
    const briefMatches = candidates.filter((player) => {
      if (player.clubId === activeClient.clubId || player.contractClubId === activeClient.clubId) return false;
      if (!activeClient.brief) return true;
      return activeClient.brief.targetPositions.includes(player.position)
        && player.age >= activeClient.brief.ageRange[0]
        && player.age <= activeClient.brief.ageRange[1];
    });
    if (briefMatches.length > 0) {
      candidates = briefMatches;
      clientClubId = activeClient.clubId;
      clientCommitment = { kind: "retainer", id: activeClient.id };
    }
  }
  if (!clientClubId && !independent && assignment?.targetClubId) {
    const consulting = result.finances.consultingContracts.filter(contract =>
      contract.status === "active" && contract.clubId === assignment.targetClubId
      && (contract.deliverables ?? []).some(d => d.type !== "presentation" && d.delivered < d.required))
      .sort((a, b) => a.deadlineSeason - b.deadlineSeason || a.deadline - b.deadline || a.id.localeCompare(b.id))[0];
    const outsideClub = candidates.filter(player => player.clubId !== assignment.targetClubId && player.contractClubId !== assignment.targetClubId);
    if (consulting && outsideClub.length) {
      candidates = outsideClub;
      clientClubId = assignment.targetClubId;
      clientCommitment = { kind: "consulting", id: consulting.id };
    }
  }

  const unsignedByPlayer = new Map(localYouth.map(youth => [youth.player.id, youth]));
  const subject = assignment?.type === "scoutPlayer" ? candidates[0] : undefined;
  const country = subject ? unsignedByPlayer.get(subject.id)?.country
    ?? leagues[clubs[subject.clubId]?.leagueId]?.country ?? (posting ? undefined : countryKeyFromNationality(subject.nationality))
    : assignment?.targetRegion ?? emp.regionSpecialization;
  if (!postingAllowsAssignment(posting?.region, assignment, country)) {
    result.logEntries.push({ week, season, action: `${emp.name} could not attend from the current office posting.` });
    return;
  }
  const skills = staffFieldSkills(emp, country);
  const reportChance = Math.min(0.9, 0.24 + skills.coverage / 20 * 0.30 + 0.12 * efficiency
    + skills.experience * 0.08 + skills.familiarity * 0.14);
  if (!rng.chance(reportChance)) {
    result.logEntries.push({
      week,
      season,
      action: `${emp.name} scouted this week but found nothing report-worthy.`,
    });
    return;
  }

  if (assignment?.type === "scoutRegion") {
    const alreadyCovered = new Set([...result.finances.staffWorkProducts, ...result.generatedWorkProducts]
      .map((product) => product.playerId));
    const fresh = candidates.filter((player) => !alreadyCovered.has(player.id));
    if (fresh.length) candidates = fresh;
  }
  const { player: target, evidence } = chooseStaffLead(rng, candidates, unsignedByPlayer, skills, { season, week });
  const unsigned = unsignedByPlayer.get(target.id);

  // Office support and employee condition improve a lead's clarity. Staff do
  // not read hidden attributes and cannot author the player's report.
  const officeBonus = getEmployeeOfficeQualityBonus(result.finances, emp.id);
  const qualityScore = Math.min(100, Math.round(
    12 + skills.accuracy * 1.8 + (target.age <= 21 ? skills.youthEye : skills.accuracy) * 0.8
    + efficiency * 16 + skills.experience * 8 + skills.familiarity * 8 + officeBonus * 100,
  ));
  const currentClub = clubs[target.clubId];
  const confidence: StaffScoutingSignal["confidence"] = qualityScore >= 75
    ? "strong"
    : qualityScore >= 50
      ? "working"
      : "limited";
  const signals: StaffScoutingSignal[] = [
    {
      id: `role:${target.id}`,
      category: "role",
      statement: `${target.age}-year-old ${target.position}${currentClub ? ` with ${currentClub.name}` : ""}.`,
      source: assignment?.type === "scoutPlayer" ? "liveCoverage" : "videoReview",
      confidence,
    },
    evidence.performance,
    {
      id: `availability:${target.id}`,
      category: "availability",
      statement: unsigned
        ? "Unsigned at the time of coverage. Check availability and family preferences before making an approach."
        : target.onLoan
        ? `Currently on loan; the contract remains with ${clubs[target.contractClubId ?? ""]?.name ?? "the parent club"}.`
        : `Contract runs to season ${target.contractExpiry}; any approach needs a fresh availability check.`,
      source: "networkCheck",
      confidence: "working",
    },
  ];
  const productId = `staff-work:${emp.id}:${target.id}:s${season}w${week}`;
  const product: StaffScoutingWorkProduct = {
    id: productId,
    playerId: target.id,
    subjectName: `${target.firstName} ${target.lastName}`,
    fieldworkType: assignment?.type === "scoutRegion" ? "regionalSearch" : "targetCheck",
    ...(unsigned && { unsignedYouthId: unsigned.id }),
    ...(assignment?.type === "scoutRegion" && { coverageCountry: normalizeCountryKey(assignment.targetRegion ?? emp.regionSpecialization) }),
    employeeId: emp.id,
    employeeName: emp.name,
    clientClubId,
    ...(clientCommitment && { clientCommitment }),
    createdWeek: week,
    createdSeason: season,
    status: "awaitingReview",
    qualityScore,
    signals,
    limitation: evidence.advice,
    suggestedConviction: evidence.nextLook,
  };

  if (!result.finances.staffWorkProducts.some((candidate) => candidate.id === productId)) {
    result.generatedWorkProducts.push(product);
  }

  // Track work-product IDs without mixing them into report history.
  const updatedEmployees = result.finances.employees.map((e) =>
    e.id === emp.id
      ? {
          ...e,
          workProductsGenerated: Array.from(new Set([
            ...(e.workProductsGenerated ?? []),
            productId,
          ])),
        }
      : e,
  );
  result.finances = { ...result.finances, employees: updatedEmployees };

  result.logEntries.push({
    week,
    season,
    action: `${emp.name} prepared a review lead on ${target.firstName} ${target.lastName}.`,
    result: `Staff work quality: ${qualityScore}`,
    workProductId: productId,
  });
  result.inboxMessages.push({
    title: "Staff scouting ready for review",
    body: `${emp.name} has prepared a lead on ${target.firstName} ${target.lastName}. Review the evidence before it can count toward a client commitment.`,
  });
}

// ---------------------------------------------------------------------------
// Internal: analyst work
// ---------------------------------------------------------------------------

function processAnalystWork(
  emp: AgencyEmployee,
  efficiency: number,
  result: EmployeeWorkResult,
  reports: Record<string, ScoutReport>,
  scoutId: string,
  week: number,
  season: number,
): void {
  const review = createAnalystReviewArtifact({
    employee: emp,
    efficiency,
    reports,
    scoutId,
    existingReviews: result.finances.analystReviews,
    week,
    season,
  });

  if (!review) {
    const availableCount = result.finances.analystReviews.filter(
      (candidate) => candidate.status === "available",
    ).length;
    const resultCopy = availableCount >= MAX_AVAILABLE_ANALYST_REVIEWS
      ? `Review queue full (${availableCount}/${MAX_AVAILABLE_ANALYST_REVIEWS})`
      : "This week's review is already recorded";
    result.logEntries.push({
      week,
      season,
      action: `${emp.name} could not add another analyst review.`,
      result: resultCopy,
    });
    return;
  }

  result.finances = appendAnalystReview(result.finances, review);
  const category = formatAnalystEvidenceCategory(review.evidenceCategory);
  const bias = formatAnalystReviewBias(review.bias);
  const target = review.scope === "reportRevision"
    ? `revision ${review.sourceReportId}`
    : "the next eligible report";

  result.logEntries.push({
    week,
    season,
    action: `${emp.name} completed an evidence review for ${target}.`,
    result: `${category}; +${review.craftQualityBonus} craft points available`,
  });

  result.inboxMessages.push({
    title: `Analyst Review Ready: ${category}`,
    body: `${emp.name} reviewed ${target}.\n\nCritique: ${review.critique}\n\nMethod bias — ${bias}: ${review.biasDisclosure}\n\nThis review adds ${review.craftQualityBonus} craft points to one eligible report and is consumed when that report is filed.`,
  });
}

// ---------------------------------------------------------------------------
// Internal: administrator work
// ---------------------------------------------------------------------------

function processAdminWork(
  rng: RNG,
  emp: AgencyEmployee,
  efficiency: number,
  result: EmployeeWorkResult,
  week: number,
  season: number,
): void {
  // Administrators reduce overhead by auto-processing admin tasks.
  // Represented as a small transaction credit proportional to quality.
  const costControl = emp.skills?.skill1 ?? emp.quality;
  const savingPercent = costControl * 0.5 * efficiency; // up to ~37.5% at cost control 15, efficiency 1
  const overheadCredit = Math.round((result.finances.office.monthlyCost * savingPercent) / 100 / 4); // weekly fraction
  const referenceId = `admin-saving:${emp.id}:s${season}w${week}`;

  if (
    overheadCredit > 0
    && !result.finances.transactions.some((transaction) =>
      transaction.referenceId === referenceId
    )
  ) {
    result.finances = {
      ...result.finances,
      balance: result.finances.balance + overheadCredit,
      transactions: [
        ...result.finances.transactions,
        {
          week,
          season,
          amount: overheadCredit,
          description: `Admin efficiency saving (${emp.name})`,
          referenceId,
          category: "operatingCost",
        },
      ],
    };

    result.logEntries.push({
      week,
      season,
      action: `${emp.name} handled admin duties, saving £${overheadCredit} in overhead.`,
      result: `+£${overheadCredit}`,
    });
  } else {
    result.logEntries.push({ week, season, action: `${emp.name} handled routine admin duties.` });
  }
}

// ---------------------------------------------------------------------------
// Internal: relationship manager work
// ---------------------------------------------------------------------------

function processRelationshipManagerWork(
  rng: RNG,
  emp: AgencyEmployee,
  efficiency: number,
  clubs: Record<string, Club>,
  players: Record<string, Player>,
  scout: Scout,
  result: EmployeeWorkResult,
  week: number,
  season: number,
): void {
  // 10–25% chance per week of generating a new retainer lead (governed by prospecting skill).
  const prospecting = emp.skills?.skill1 ?? emp.quality;
  const leadChance = Math.min(0.25, 0.10 + (prospecting / 20) * 0.15 * efficiency);
  if (!rng.chance(leadChance)) {
    result.logEntries.push({ week, season, action: `${emp.name} worked client relationships — no new leads this week.` });
    return;
  }

  const clubList = Object.values(clubs);
  if (clubList.length === 0) {
    result.logEntries.push({ week, season, action: `${emp.name} found no clubs to pitch to this week.` });
    return;
  }

  // Pick a club that doesn't already have an active retainer
  const activeClubIds = new Set(
    result.finances.retainerContracts.filter((r) => r.status === "active").map((r) => r.clubId),
  );
  const pendingClubIds = new Set(result.finances.pendingRetainerOffers.map((r) => r.clubId));

  const blacklistedClubIds = new Set(result.finances.blacklistedClubs ?? []);
  const available = clubList.filter((c) =>
    !activeClubIds.has(c.id)
    && !pendingClubIds.has(c.id)
    && !blacklistedClubIds.has(c.id)
  );
  if (available.length === 0) {
    result.logEntries.push({
      week,
      season,
      action: `${emp.name} worked the market, but every suitable club is already covered.`,
    });
    return;
  }
  const prospect = rng.pick(available);

  const tier = prospect.reputation >= 75 ? 3 : prospect.reputation >= 40 ? 2 : 1;
  const feeRanges: Record<number, [number, number]> = {
    1: [500, 1000],
    2: [1500, 3000],
    3: [4000, 8000],
  };
  const [minFee, maxFee] = feeRanges[tier] ?? [500, 1000];

  // Negotiation skill (skill3) biases the roll toward maxFee
  const negotiation = emp.skills?.skill3 ?? emp.quality;
  const feeRoll = rng.nextInt(minFee, maxFee);
  const negotiationBonus = Math.round((maxFee - minFee) * (negotiation / 20) * 0.3);
  const monthlyFee = Math.min(maxFee, feeRoll + negotiationBonus);
  const offerExpiry = addGameWeeksWithSeasonLength({ week, season }, 3);
  const offer = {
    id: `retainer_${prospect.id}_rm_${week}_${season}`,
    sourcedByEmployeeId: emp.id,
    clubId: prospect.id,
    tier: tier as 1 | 2 | 3 | 4 | 5,
    monthlyFee,
    requiredReportsPerMonth: tier + 1,
    reportsDeliveredThisMonth: 0,
    status: "active" as const,
    brief: buildYouthRetainerBrief(prospect, players, tier as 1 | 2 | 3),
    offeredWeek: week,
    offeredSeason: season,
    offerExpiresWeek: offerExpiry.week,
    offerExpiresSeason: offerExpiry.season,
    termMonths: 3,
    deliveredReportIds: [],
    averageDeliveredQuality: 0,
    consecutivePeriodsMet: 0,
    consecutivePeriodsMissed: 0,
  };

  result.finances = {
    ...result.finances,
    pendingRetainerOffers: [...result.finances.pendingRetainerOffers, offer],
  };

  result.logEntries.push({
    week,
    season,
    action: `${emp.name} secured a retainer lead from ${prospect.name}.`,
    result: `Tier ${tier} offer — £${offer.monthlyFee}/mo`,
  });

  result.inboxMessages.push({
    title: "New Retainer Lead",
    body: `${emp.name} has negotiated a Tier ${tier} retainer offer from ${prospect.name} (£${offer.monthlyFee}/mo). Review in your contracts panel.`,
  });
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

/**
 * Process all active employee assignments for one week.
 * Returns updated finances, reviewable staff work, log entries, and inbox messages.
 */
export function processEmployeeWork(
  rng: RNG,
  finances: FinancialRecord,
  players: Record<string, Player>,
  clubs: Record<string, Club>,
  scout: Scout,
  reports: Record<string, ScoutReport>,
  week: number,
  season: number,
  leagues: Record<string, League> = {},
  unsignedYouth: Record<string, UnsignedYouth> = {},
): EmployeeWorkResult {
  if (finances.lastEmployeeWorkWeek?.week === week && finances.lastEmployeeWorkWeek.season === season) {
    return { finances, generatedWorkProducts: [], logEntries: [], inboxMessages: [] };
  }
  const result: EmployeeWorkResult = {
    finances: {
      ...finances,
      lastEmployeeWorkWeek: { week, season },
      analystReviews: finances.analystReviews ?? [],
      staffWorkProducts: finances.staffWorkProducts ?? [],
    },
    generatedWorkProducts: [],
    logEntries: [],
    inboxMessages: [],
  };

  for (const emp of finances.employees) {

    const training = isInStaffTraining(emp, { week, season });
    if (training || emp.onLeave) {
      result.logEntries.push({ week, season, action: training ? `${emp.name} spent the week in training.` : `${emp.name} is on leave.` });
      continue;
    }

    if (emp.currentAssignment?.fieldworkId || emp.currentAssignment?.placementCheckId ||
      hasWeeklyFixtureDuty(finances, emp.id, { season, week })) continue;
    if (!emp.currentAssignment || emp.currentAssignment.type === "idle") {
      result.logEntries.push({ week, season, action: `${emp.name} is idle — no assignment.` });
      continue;
    }

    const priorLogCount = result.logEntries.length;
    const efficiency = getEmployeeEfficiency(emp);

    switch (emp.role) {
      case "scout":
      case "mentee":
        processScoutWork(rng, emp, efficiency, players, clubs, leagues, unsignedYouth,
          scout.primarySpecialization === "youth", result, week, season);
        break;
      case "analyst":
        processAnalystWork(
          emp,
          efficiency,
          result,
          reports,
          scout.id,
          week,
          season,
        );
        break;
      case "administrator":
        processAdminWork(rng, emp, efficiency, result, week, season);
        break;
      case "relationshipManager":
        processRelationshipManagerWork(
          rng,
          emp,
          efficiency,
          clubs,
          players,
          scout,
          result,
          week,
          season,
        );
        break;
    }

    // Update the employee's weekly log (keep last 8 entries)
    if (result.logEntries.length > priorLogCount) {
      const latestEntry = result.logEntries[result.logEntries.length - 1];
      const currentEmpInUpdated = result.finances.employees.find((e) => e.id === emp.id);
      if (currentEmpInUpdated) {
        const newLog = [...currentEmpInUpdated.weeklyLog, latestEntry].slice(-8);
        const finalEmployees = result.finances.employees.map((e) =>
          e.id === emp.id ? { ...e, weeklyLog: newLog } : e,
        );
        result.finances = { ...result.finances, employees: finalEmployees };
      }
    }
  }

  return result;
}
