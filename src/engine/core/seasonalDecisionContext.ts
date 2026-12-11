import type { Contact, GameState, ScoutReport, SeasonEvent, SeasonEventChoice,
  SeasonalDecisionMemory, SeasonalDecisionType } from "./types";
import { gameWeeksBetween, isGameDateAtOrAfter } from "./gameDate";
import { getFiledReportAction, indexLatestPlayerReports } from "@/engine/reports/reportAccountability";
import { readDecisionEvidenceObservationIds } from "@/engine/reports/archivedDecisionEvidence";
import { getScoutingSourceKey } from "@/engine/scout/abilityProjection";
import { readSeasonalCaseProgress, readSeasonalDeadline, readSeasonalMonthlyCashCosts } from "./seasonalDecisionPressure";

const TYPES = ["earlySeasonAssessment", "injuryCrisisPeriod", "midSeasonReview", "springRevival"] as const;

export function isSeasonalDecisionType(type: SeasonEvent["type"]): type is SeasonalDecisionType {
  return TYPES.some(candidate => candidate === type);
}

function knownPlayerName(state: GameState, playerId: string): string | undefined {
  const player = state.players?.[playerId] ?? state.unsignedYouth?.[playerId]?.player;
  return player && [player.firstName, player.lastName].filter(Boolean).join(" ");
}

function latestRelevantReport(state: GameState): ScoutReport | undefined {
  const recent = Object.values(state.reports ?? {}).filter(report => {
    if (report.scoutId !== state.scout.id || report.staffVacancySource || report.submittedSeason < state.currentSeason - 1
      || report.submittedSeason > state.currentSeason || !knownPlayerName(state, report.playerId)) return false;
    const age = gameWeeksBetween(state.fixtures, { season: report.submittedSeason, week: report.submittedWeek },
      { season: state.currentSeason, week: state.currentWeek });
    return age >= 0 && age <= 9;
  });
  return [...indexLatestPlayerReports(recent, state.scout.id).values()].sort((a, b) =>
    b.submittedSeason - a.submittedSeason || b.submittedWeek - a.submittedWeek || a.id.localeCompare(b.id)
  )[0];
}

function independentWatches(state: GameState, report: ScoutReport): number {
  const sources = new Set(report.forecastWatchSourceIds ?? []);
  for (const id of readDecisionEvidenceObservationIds(report) ?? report.evidenceObservationIds ?? []) {
    const observation = state.observations?.[id];
    if (observation?.scoutId !== state.scout.id || observation?.playerId !== report.playerId) continue;
    const source = getScoutingSourceKey(observation);
    if (source) sources.add(source);
  }
  return Math.min(3, sources.size);
}

export function seasonalContactIsAvailable(
  state: Pick<GameState, "currentSeason" | "currentWeek">, contact: Contact | undefined,
): contact is Contact {
  return Boolean(contact && !contact.dormant && Number.isFinite(contact.trustLevel ?? contact.relationship)
    && (!contact.accessSuspendedUntil
    || isGameDateAtOrAfter({ season: state.currentSeason, week: state.currentWeek }, contact.accessSuspendedUntil)));
}

function contextContact(state: GameState, report: ScoutReport | undefined): Contact | undefined {
  const linkedId = report?.briefId && state.youthRecruitmentBriefs?.[report.briefId]?.sourceContactId;
  const playerId = report?.playerId;
  const knowsPlayer = (contact: Contact) => Boolean(playerId && contact.knownPlayerIds?.includes(playerId));
  return Object.values(state.contacts ?? {})
    .filter(contact => seasonalContactIsAvailable(state, contact)
      && ((contact.trustLevel ?? contact.relationship) >= 30)
      && (contact.id === linkedId || (playerId ? knowsPlayer(contact) : contact.lastInteractionAt?.season === state.currentSeason)))
    .sort((a, b) => Number(b.id === linkedId) - Number(a.id === linkedId)
      || Number(knowsPlayer(b)) - Number(knowsPlayer(a))
      || (b.trustLevel ?? b.relationship) - (a.trustLevel ?? a.relationship)
      || a.id.localeCompare(b.id))[0];
}

function previousDecision(
  state: GameState, type: SeasonalDecisionType, playerId: string | undefined, contactId: string | undefined,
): SeasonalDecisionMemory | undefined {
  return TYPES.flatMap(key => {
    const record = state.seasonalDecisionMemory?.[key];
    if (!record || record.season > state.currentSeason || state.currentSeason - record.season > 1
      || (record.season === state.currentSeason && record.week >= state.currentWeek)) return [];
    return key === type || (playerId && record.playerId === playerId) || (contactId && record.contactId === contactId)
      ? [record] : [];
  }).sort((a, b) => b.season - a.season || b.week - a.week)[0];
}

function liveInjurySnapshot(state: GameState): { count: number; sampleNames: string[] } {
  const relevantClubIds = new Set<string>();
  if (state.scout.currentClubId) relevantClubIds.add(state.scout.currentClubId);
  for (const contract of state.finances?.retainerContracts ?? []) {
    if (contract.status === "active") relevantClubIds.add(contract.clubId);
  }
  const watchSet = new Set(state.watchlist ?? []);
  const injuredNames: string[] = [];
  let count = 0;

  for (const player of Object.values(state.players ?? {})) {
    if (!player?.injured) continue;
    const relevant = relevantClubIds.size === 0
      || relevantClubIds.has(player.clubId)
      || watchSet.has(player.id);
    if (!relevant) continue;
    count += 1;
    if (injuredNames.length < 2) {
      injuredNames.push(`${player.firstName} ${player.lastName}`.trim());
    }
  }
  for (const youth of Object.values(state.unsignedYouth ?? {})) {
    if (youth?.placed || youth?.retired || !youth?.player?.injured) continue;
    count += 1;
    if (injuredNames.length < 2) {
      injuredNames.push(`${youth.player.firstName} ${youth.player.lastName}`.trim());
    }
  }
  return { count, sampleNames: injuredNames };
}

export function openContextualSeasonalDecision(state: GameState, event: SeasonEvent): SeasonEvent {
  if (!isSeasonalDecisionType(event.type) || !event.decisionPrompt || event.decisionContext) return event;
  const report = latestRelevantReport(state);
  const evidence = report ? {
    playerId: report.playerId, reportId: report.id, name: knownPlayerName(state, report.playerId)!,
    independentWatches: independentWatches(state, report),
  } : undefined;
  const contact = contextContact(state, report);
  const prior = previousDecision(state, event.type, evidence?.playerId, contact?.id);
  const filedAction = getFiledReportAction(report);
  const held = filedAction === "pass";
  const comparison = report?.evidenceAssessment?.frameComparison;
  const openChallenge = Boolean(comparison?.challenge && comparison.verdict === "open");
  const corroborated = (evidence?.independentWatches ?? 0) >= 2 && !openChallenge;
  const publicFollowThrough = prior?.posture === "present";
  const priorReserved = prior?.posture === "reserve";
  const standingAtStake = evidence ? (held ? 1 : 2) : 0;
  const trusted = contact && (contact.trustLevel ?? contact.relationship) >= 55;
  const liveInjuries = event.type === "injuryCrisisPeriod" ? liveInjurySnapshot(state) : undefined;
  const acuteInjuryLoad = (liveInjuries?.count ?? 0) >= 3;
  const { disposition, briefId } = readSeasonalCaseProgress(state, report);
  const caseExhausted = disposition === "settled";
  const filedNextStep = filedAction === "inviteForTrial" || filedAction === "offerAcademyPlace";
  const recruitmentReady = Boolean(report && report.conviction !== "note" && !caseExhausted
    && (filedNextStep || (!filedAction && report.conviction !== undefined)));
  const deadline = readSeasonalDeadline(state, briefId, recruitmentReady && filedNextStep && corroborated);
  const fitsDeadline = deadline?.kind === "vacancy" && deadline.reportAddressesVacancy;
  const competingWork = Boolean(deadline && !fitsDeadline);
  const canGiveAvailabilityUpdate = event.type === "injuryCrisisPeriod" && filedAction === "monitor"
    && corroborated && !disposition && !competingWork;
  const monthlyCashCosts = event.type === "injuryCrisisPeriod" || event.type === "midSeasonReview" || event.type === "springRevival"
    ? readSeasonalMonthlyCashCosts(state) : undefined;
  const careerTier = state.scout.careerTier ?? 1;
  const tierCostMultiplier: Record<number, number> = { 1: 1, 2: 1.15, 3: 1.3, 4: 2.2, 5: 3.5 };
  const scaleCost = (base: number) => Math.round((base * (tierCostMultiplier[careerTier] ?? 1)) / 10) * 10;
  const balance = state.finances?.balance;
  const cashRunwayMonths = monthlyCashCosts && monthlyCashCosts > 0 && balance !== undefined
    ? balance / monthlyCashCosts : undefined;
  const tightCashRunway = cashRunwayMonths !== undefined && cashRunwayMonths < 3;
  const seniorCareerStage = careerTier >= 3;
  const namedCheck = Boolean(contact && (!corroborated || competingWork || caseExhausted));
  const repeatCredit = caseExhausted ? 3 : disposition === "shared" ? 2 : 0;
  const presentationStanding = Number(fitsDeadline) - Number(competingWork);
  const presentationWork = (competingWork ? 3 : 0) + (caseExhausted ? 2 : 0);
  const recovery = competingWork ? 2 : 0;
  const dueText = deadline && (deadline.due.season === state.currentSeason
    ? `Week ${deadline.due.week}` : `Season ${deadline.due.season}, Week ${deadline.due.week}`);
  const injuryNote = liveInjuries
    ? liveInjuries.count >= 3
      ? `Live squad check: ${liveInjuries.count} players across your active clubs are sidelined${liveInjuries.sampleNames.length ? ` (including ${liveInjuries.sampleNames.join(" and ")})` : ""}, increasing demand for immediate cover.`
      : liveInjuries.count > 0
        ? `Live squad check: ${liveInjuries.count} active ${liveInjuries.count === 1 ? "injury is" : "injuries are"} currently logged${liveInjuries.sampleNames.length ? ` (${liveInjuries.sampleNames.join(", ")})` : ""}.`
        : "Live squad check: active injury counts are currently light across your immediate clubs, keeping replacement pressure measured."
    : undefined;
  const budgetNote = event.type === "injuryCrisisPeriod" && acuteInjuryLoad && monthlyCashCosts !== undefined && balance !== undefined
    ? tightCashRunway
      ? `Cash reserve check: £${balance.toLocaleString("en-GB")} against £${monthlyCashCosts.toLocaleString("en-GB")}/mo costs leaves under 3 months of runway; paid emergency audits risk solvency.`
      : `Cash reserve check: £${balance.toLocaleString("en-GB")} gives room to commission external cover work without straining £${monthlyCashCosts.toLocaleString("en-GB")}/mo operating costs.`
    : undefined;
  const stageNote = event.type === "injuryCrisisPeriod" && acuteInjuryLoad && seniorCareerStage
    ? `Career stage: at Tier ${careerTier}, clubs expect either direct cover leadership or a delegated senior triage desk.`
    : undefined;
  const notes = [
    evidence
      ? evidence.name + "'s latest filed report cites " + (evidence.independentWatches > 2 ? "3+" : evidence.independentWatches)
        + " distinct watch " + (evidence.independentWatches === 1 ? "source." : "sources.")
        + (held ? " Your filed call was to pass." : "")
      : "You have no recent filed case to bring to this decision.",
    ...(injuryNote ? [injuryNote] : []),
    ...(budgetNote ? [budgetNote] : []),
    ...(stageNote ? [stageNote] : []),
    ...(openChallenge ? ["The report records counterevidence you left unresolved. Presenting it takes more preparation."] : []),
    ...(canGiveAvailabilityUpdate ? ["Your filed call is to keep watching. You can share the confirmed observations without endorsing a replacement."] : []),
    ...(caseExhausted ? ["This case has closed. Defending it still explains your judgment, with less credit for a new lead."]
      : disposition === "shared" ? ["This report has already been shared. Repeating the same evidence earns less standing."] : []),
    ...(deadline?.kind === "vacancy" ? [
      `${deadline.clubName}'s academy brief closes at the start of ${dueText}. ${fitsDeadline
        ? "Your filed case answers that brief."
        : "Holding time keeps you available to work on that brief."}`,
    ] : deadline?.kind === "retainer" ? [
      `${deadline.clubName} still needs ${deadline.reportsOwed} ${deadline.reportsOwed === 1 ? "report" : "reports"} for its £${deadline.fee.toLocaleString("en-GB")} retainer at the close of ${dueText}.`,
    ] : []),
    ...(contact ? [contact.name + (trusted ? " is ready to share some of the follow-up workload." : " can help if you are willing to spend some trust.")] : []),
    ...(prior ? ["Your Week " + prior.week + " call in Season " + prior.season + " was “" + prior.label + "”. "
      + (publicFollowThrough ? "Narrowing the brief now carries a credibility cost." : "You kept the earlier commitment limited.")] : []),
  ];

  function choice(label: string, description: string, posture: NonNullable<SeasonEventChoice["posture"]>,
    reputation: number, fatigue: number, trust = 0, commitCost = 0): SeasonEventChoice {
    return {
      label, description, posture,
      effects: [
        ...(reputation ? [{ type: "reputationBonus" as const, value: reputation }] : []),
        ...(fatigue ? [{ type: "fatigueModifier" as const, value: fatigue / 10 }] : []),
      ],
      ...(commitCost ? { commitCost } : {}),
      ...(contact && trust ? { contactTrust: { contactId: contact.id, name: contact.name, delta: trust } } : {}),
    };
  }

  const reserveStanding = publicFollowThrough ? -1 : 0;
  const liaison = namedCheck ? -1 : 0;
  const subject = evidence ? " on " + evidence.name : "";
  const assessmentReserveCredit = 1 + reserveStanding - Number(fitsDeadline);
  const personalReviewCredit = Math.max(2, (evidence ? 3 + standingAtStake : 4) - repeatCredit + presentationStanding);
  const readerCredit = disposition || openChallenge ? personalReviewCredit : personalReviewCredit - 1;
  let choices: SeasonEventChoice[];
  switch (event.type) {
    case "earlySeasonAssessment":
      choices = [
        choice("Defend your scouting calls", "Take questions" + subject + " and make the limits of your evidence clear.", "present",
          Math.max(assessmentReserveCredit + 1, (evidence ? 2 + standingAtStake : 3) - repeatCredit + presentationStanding),
          (corroborated ? 1 : evidence ? 5 : 4) + presentationWork, corroborated && !namedCheck ? 2 : liaison),
        choice("Keep time for an evidence check", "File a narrower review and keep energy for the next watch.", "reserve",
          assessmentReserveCredit, -3 - recovery),
      ];
      break;
    case "injuryCrisisPeriod": {
      const crisisUrgencyBonus = acuteInjuryLoad ? 1 : 0;
      const crisisWorkloadBonus = acuteInjuryLoad ? 1 : 0;
      const priorReserveFriction = priorReserved && !publicFollowThrough ? -1 : 0;
      choices = [
        choice(
          acuteInjuryLoad ? "Deliver an emergency replacement brief" : "Prepare an availability brief",
          acuteInjuryLoad
            ? `Respond to ${liveInjuries!.count} live injuries with what was actually observed${subject} and flag immediate gaps.`
            : "Explain what was actually observed" + subject + " and what still needs a new check.",
          "present",
          Math.max(1, (corroborated && recruitmentReady ? 3 : evidence ? 2 : 1) + crisisUrgencyBonus - repeatCredit + presentationStanding),
          (corroborated && recruitmentReady ? 1 : 4) + presentationWork + crisisWorkloadBonus,
          contact ? (corroborated && recruitmentReady && !namedCheck ? 3 : 1) : 0,
        ),
        choice(
          "Protect time for replacements",
          priorReserved
            ? "Step back a second time to keep your schedule open, knowing decision-makers expected you to step forward after your earlier hold."
            : "Step back from the wider briefing to preserve energy for replacement work.",
          "reserve",
          -1 + reserveStanding + priorReserveFriction + Number(competingWork) - Number(fitsDeadline),
          -4 - recovery,
          evidence && contact && !caseExhausted ? -2 : 0,
        ),
        ...(canGiveAvailabilityUpdate ? [
          { ...choice("Give an evidence-only update", "Share what your watches established" + subject + " and leave the replacement recommendation open.", "share",
            1, -2), sharedEvidence: true },
        ] : []),
        ...(contact && namedCheck ? [
          choice("Request a source check", "Ask " + contact.name + " to check availability without speaking for the whole shortlist.", "share", 1, -1, -1),
        ] : []),
        ...(acuteInjuryLoad && trusted && !namedCheck ? [
          choice("Co-brief with " + contact.name, "Split the emergency cover shortlist with a trusted contact to cut fatigue at a small relationship cost.", "share",
            2, -2, -1, scaleCost(60)),
        ] : []),
        ...(acuteInjuryLoad && seniorCareerStage ? [
          choice(
            "Mobilize senior recruitment desk",
            `Use your Tier ${careerTier} standing to coordinate emergency cover through external analysts without burning touchline energy.`,
            "share",
            Math.max(2, (corroborated && recruitmentReady ? 3 : 2) + crisisUrgencyBonus - repeatCredit + presentationStanding),
            -2,
            contact ? -1 : 0,
            scaleCost(120),
          ),
        ] : []),
        ...(acuteInjuryLoad ? [
          choice(
            "Commission an external shortlist audit",
            "Pay specialist analysts to assemble an urgent replacement dossier, trading cash runway for standing and recovery.",
            "share",
            Math.max(2, (corroborated ? 3 : 2) + crisisUrgencyBonus - repeatCredit),
            -2,
            contact ? 1 : 0,
            scaleCost(180),
          ),
        ] : []),
      ];
      break;
    }
    case "midSeasonReview":
      choices = [
        choice("Lead the review in person", "Defend the filed case" + subject + " and distinguish your judgment from what is still uncertain.", "present",
          personalReviewCredit, (corroborated ? 2 : evidence ? 6 : 5) + presentationWork, corroborated && !namedCheck ? 2 : liaison),
        choice("Send a short written handover", "Keep the handover to the evidence you can defend and save time for other cases.", "reserve",
          Math.min(personalReviewCredit - 1, 2 + reserveStanding - Number(fitsDeadline)), -3 - recovery),
        choice("Hire a second reader", trusted ? contact.name + " can review the evidence at a lower rate and take on part of the work." : "Pay for a second reading and keep energy for other casework.", "share",
          readerCredit, corroborated ? -2 : -1, trusted ? -1 : 0, scaleCost(trusted ? 90 : 140)),
      ];
      break;
    case "springRevival":
      choices = [
        choice("Brief contacts on the late movers", "Revisit the latest conclusions" + subject + " in a briefing for your network.", "present",
          Math.max(1, (corroborated ? 3 : 2) - repeatCredit + presentationStanding),
          (corroborated ? 1 : 3) + presentationWork, corroborated && !namedCheck ? 2 : liaison),
        choice("Set aside time for the run-in", "Keep the late briefing off your schedule and accept a smaller public contribution.", "reserve",
          -1 + reserveStanding + Number(competingWork) - Number(fitsDeadline), -4 - recovery),
        choice("Share the briefing workload", trusted ? contact.name + " can prepare part of the background brief at a lower rate." : "Pay for help with the background work.", "share",
          Math.max(1, (corroborated ? 2 : 1) - Number(caseExhausted) + Number(fitsDeadline)), -2, trusted ? -1 : 0, scaleCost(trusted ? 60 : 90)),
      ];
      break;
  }

  return { ...event, choices, decisionContext: {
    ...(evidence && { evidence }),
    ...(contact && { contact: { id: contact.id, name: contact.name } }),
    ...(prior && { prior: { season: prior.season, week: prior.week, label: prior.label, posture: prior.posture } }),
    ...(disposition && { caseDisposition: disposition }),
    ...(deadline && { deadline }),
    ...(monthlyCashCosts !== undefined && { monthlyCashCosts }),
    notes,
  } };
}
