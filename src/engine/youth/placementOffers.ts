import { isClubBlacklisted } from "../network/clubAccess";
import type {
  Club, GameState, PlacementAdvice, PlacementMandate,
  PlacementOffer, PlacementReport, ScoutReport, UnsignedYouth,
} from "../core/types";
import { placementFamilyPriority } from "./placementFamilyPriority";
import { normalizeCountryKey } from "../../lib/country";
import { getReportMarketAudience, type ReportMarketAudience } from "../reports/reportAudience";
import { quoteAgencyPlacement } from "../finance/agencyPlacementAgreements";
import type { AgencyPlacementQuote } from "../core/types/agencyPlacement";
import { isLiveEmployerVacancy } from "./employerVacancy";
import { addGameWeeks, normalizeAcademyRecruitmentBrief } from "./recruitmentBriefs";

export function getPlacementReportAudience(state: GameState, report: ScoutReport): ReportMarketAudience {
  const rights = getReportMarketAudience(state, report, undefined, false);
  if (rights.restriction) return rights;
  const exclusive = state.finances?.reportListings?.find(listing =>
    listing.reportId === report.id && listing.isExclusive && (listing.status === "active" || listing.status === "sold"));
  if (!exclusive) return rights;
  const recipient = exclusive.status === "sold" ? exclusive.buyerClubId : exclusive.targetClubId;
  if (!recipient || (rights.targetClubId && rights.targetClubId !== recipient)) return { restriction: "This version is reserved for an exclusive buyer." };
  return { targetClubId: recipient };
}

export function canPitchPlacementReport(state: GameState, report: ScoutReport, clubId: string): boolean {
  if (state.scout?.careerPath === "independent" && isClubBlacklisted(state.finances, clubId)) return false;
  const rights = getPlacementReportAudience(state, report);
  return !rights.restriction && (!rights.targetClubId || rights.targetClubId === clubId);
}

export function countPlacementPositionCompetition(state: GameState, club: Club, position: UnsignedYouth["player"]["position"]): number {
  const unique = new Set([...club.playerIds, ...(club.academyPlayerIds ?? [])]);
  let count = 0;
  for (const id of unique) if (state.players?.[id]?.position === position) count++;
  return count;
}

export function getPlacementMandate(state: GameState, clubId: string, briefId?: string): PlacementMandate {
  if (state.scout.careerPath === "independent") return { path: "independent" };
  return { path: "club", clubId, contractId: state.scout.employmentContract?.id, briefId };
}

function recoverPlacementMandate(state: GameState, report: PlacementReport): PlacementMandate {
  const unknown = { path: "unverified" } as const;
  const source = report.reportId && state.reports?.[report.reportId];
  if (report.scoutId !== state.scout.id || (source && source.scoutId !== report.scoutId)) return unknown;
  const briefId = report.briefId ?? (source ? source.briefId : undefined);
  if (briefId && state.youthRecruitmentBriefs?.[briefId]?.clubId !== report.targetClubId) return unknown;
  const contract = state.scout.employmentContract;
  if (state.scout.careerPath === "club" && state.scout.currentClubId === report.targetClubId
    && (!contract || (contract.clubId === report.targetClubId && contract.startSeason <= report.season
      && contract.status !== "expired" && contract.status !== "terminated"))) {
    return getPlacementMandate(state, report.targetClubId, briefId);
  }
  if (state.scout.careerPath !== "independent" || state.scout.currentClubId || state.finances?.careerPath === "club") return unknown;
  // A pre-path career or a dated client receipt establishes independent work. An ambiguous historical job cannot authorize a fee.
  const commissioned = source && state.finances?.clientFieldwork?.some(job => job.clubId === report.targetClubId && job.reportId === source.id);
  const ownClient = source && source.creditedClientClubId === report.targetClubId;
  const firstFreelanceSeason = state.scout.careerPathChosen === false
    || (state.scout.careerPathChosen === undefined && state.scout.careerTier === 1 && !contract
      && (state.performanceReviews?.length ?? 0) === 0);
  if (firstFreelanceSeason || ownClient || commissioned) return { path: "independent" };
  return unknown;
}

/** Bind only unresolved old recommendations while the loaded career context is intact. */
export function captureLegacyPlacementMandates(state: GameState): GameState {
  const legacy = Object.values(state.placementReports ?? {}).filter(report => report.clubResponse === "pending" && !report.proposalMandate);
  if (!legacy.length) return state;
  const placementReports = { ...state.placementReports };
  for (const report of legacy) placementReports[report.id] = { ...report, proposalMandate: recoverPlacementMandate(state, report) };
  return { ...state, placementReports };
}

export function hasPlacementMandate(state: GameState, report: PlacementReport): boolean {
  if (report.scoutId !== state.scout.id) return false;
  const mandate = report.proposalMandate ?? recoverPlacementMandate(state, report);
  if (mandate.path === "unverified" || mandate.path !== state.scout.careerPath) return false;
  if (mandate.path === "independent") return true;
  const contract = state.scout.employmentContract;
  if (mandate.clubId !== state.scout.currentClubId || mandate.clubId !== report.targetClubId
    || (mandate.contractId && contract?.id !== mandate.contractId)
    || contract?.status === "expired" || contract?.status === "terminated") return false;
  if (!mandate.briefId) return true;
  const brief = state.youthRecruitmentBriefs?.[mandate.briefId];
  if (brief && normalizeAcademyRecruitmentBrief(brief).reason === "vacancy" && !isLiveEmployerVacancy(state, brief)) return false;
  if (brief?.employerChoice && (brief.employerChoice.kind !== "recommend"
    || brief.employerChoice.playerId !== state.unsignedYouth[report.unsignedYouthId]?.player.id)) return false;
  return brief?.clubId === mandate.clubId && brief.status === "open"
    && (brief.expiresSeason > state.currentSeason
      || (brief.expiresSeason === state.currentSeason && brief.expiresWeek > state.currentWeek));
}

export function getProspectOffers(state: GameState, unsignedYouthId: string): (PlacementReport & { offer: PlacementOffer })[] {
  return Object.values(state.placementReports).filter((report): report is PlacementReport & { offer: PlacementOffer } =>
    report.unsignedYouthId === unsignedYouthId && report.clubResponse === "pending" && report.offer?.status === "open"
    && hasPlacementMandate(state, report))
    .sort((a, b) => a.targetClubId.localeCompare(b.targetClubId) || a.id.localeCompare(b.id));
}

/** Advice is entered once per decision and evaluated by the family in the normal weekly tick. */
export function advisePlacement(state: GameState, unsignedYouthId: string, advice: PlacementAdvice): GameState {
  const offers = getProspectOffers(state, unsignedYouthId);
  if (!offers.length || !state.unsignedYouth[unsignedYouthId]
    || (advice.kind === "recommend" && !offers.some(report => report.id === advice.offerId))) return state;
  const placementReports = { ...state.placementReports };
  for (const report of offers) {
    placementReports[report.id] = { ...report, offer: { ...report.offer!,
      ...(advice.kind === "wait" && !report.offer.advisedWaitingAt ? {
        advisedWaitingAt: { season: state.currentSeason, week: state.currentWeek },
      } : {}),
      advice: {
      ...advice, week: state.currentWeek, season: state.currentSeason,
    } } };
  }
  return { ...state, placementReports };
}

export function createPlacementOffer(
  state: GameState, report: PlacementReport, youth: UnsignedYouth, club: Club, seasonLength: number, wage: number,
): PlacementOffer {
  const competingPlayers = countPlacementPositionCompetition(state, club, youth.player.position);
  const seniorBench = youth.player.age >= 16 && competingPlayers <= 2;
  const priority = placementFamilyPriority(state.seed, youth.player.id);
  const expires = addGameWeeks(state.currentWeek, state.currentSeason, 4, seasonLength);
  const remainingWeeks = seasonLength - state.currentWeek;
  const targetSeason = remainingWeeks < 8 ? state.currentSeason + 1 : state.currentSeason;
  const targetFraction = targetSeason === state.currentSeason ? remainingWeeks / seasonLength : 1;
  const support = report.supportCondition === "familySupport" ? "Family liaison requested"
    : report.supportCondition === "educationPlan" ? "Education plan requested"
    : report.supportCondition === "playingPathway" ? "Coaching staff asked to review first-team access"
    : "Standard academy support";
  const quotes = state.scout.careerPath === "independent" && state.finances
    ? quoteAgencyPlacement(state, { playerId: youth.player.id, clubId: club.id, sourceId: report.id, pathway: "academy" })
    : [];
  return {
    status: "open", priority, openedWeek: state.currentWeek, openedSeason: state.currentSeason,
    ...(state.scout.careerPath === "independent" && {
      agencyTerms: quotes.length ? { quotes, selected: "guaranteed" as const } : null,
    }),
    expiresWeek: expires.week, expiresSeason: expires.season,
    terms: {
      route: seniorBench ? "seniorBench" : "academy", position: youth.player.position, competingPlayers,
      domestic: normalizeCountryKey(youth.country) === normalizeCountryKey(state.leagues[club.leagueId]?.country),
      coachingRating: club.youthAcademyRating, support, wage, reviewAfterSeasons: 1,
      targetSeason,
      expectedMinutes: seniorBench ? Math.round((competingPlayers < 2 ? 540 : 270) * targetFraction) : 0,
    },
  };
}

/** Commercial terms belong to one club offer and never alter the family's advice or assessment of the route. */
export function chooseYouthAgencyTerms(state: GameState, reportId: string, choice: AgencyPlacementQuote["choice"]): GameState {
  const report = state.placementReports[reportId];
  const offer = report?.offer;
  const terms = offer?.agencyTerms;
  if (state.scout.careerPath !== "independent" || !report || !offer || !terms
    || report.clubResponse !== "pending" || offer.status !== "open" || !hasPlacementMandate(state, report)
    || state.currentSeason > offer.expiresSeason || (state.currentSeason === offer.expiresSeason && state.currentWeek > offer.expiresWeek)
    || terms.selected === choice || !terms.quotes.some(quote => quote.choice === choice)) return state;
  return { ...state, placementReports: { ...state.placementReports, [reportId]: {
    ...report, offer: { ...offer, agencyTerms: { ...terms, selected: choice } },
  } } };
}

export type FamilyResolution = { status: "sign" | "declined" | "expired" | "withdrawn"; reason: string };

function familyFit(offer: PlacementOffer): number {
  const terms = offer.terms;
  switch (offer.priority) {
    case "minutes": return (terms.route === "seniorBench" ? 60 : 38) - Math.min(terms.competingPlayers * 3, 21);
    case "coaching": return 12 + terms.coachingRating * 3;
    case "home": return terms.domestic ? 70 : terms.support === "Family liaison requested" ? 38 : 20;
  }
}

/** All currently live proposals for one prospect are considered together, independently of iteration order. */
export function decidePlacementOffers(state: GameState, reports: PlacementReport[], seasonLength: number): Map<string, FamilyResolution> {
  const decisions = new Map<string, FamilyResolution>();
  const byYouth = new Map<string, PlacementReport[]>();
  const now = state.currentSeason * 1000 + state.currentWeek;
  for (const report of reports) {
    const offer = report.offer;
    if (!hasPlacementMandate(state, report)) {
      decisions.set(report.id, { status: "withdrawn", reason: "The scout no longer holds the original mandate or the vacancy has closed." });
      continue;
    }
    if (!offer || offer.status !== "open") continue;
    if (now > offer.expiresSeason * 1000 + offer.expiresWeek) {
      decisions.set(report.id, { status: "expired", reason: "The offer expired before the family committed." });
      continue;
    }
    const group = byYouth.get(report.unsignedYouthId) ?? [];
    group.push(report);
    byYouth.set(report.unsignedYouthId, group);
  }
  for (const group of byYouth.values()) {
    const advised = group.map(report => report.offer!.advice).filter(value => value !== undefined)
      .sort((a, b) => b.season - a.season || b.week - a.week)[0];
    if (advised?.kind === "wait") continue;
    // Advice against signing raises the family's bar. A strongly preferred route can still win.
    const first = group.map(report => report.offer!).sort((a, b) => a.openedSeason - b.openedSeason || a.openedWeek - b.openedWeek)[0];
    const familyMeeting = addGameWeeks(first.openedWeek, first.openedSeason, 2, seasonLength);
    if (!advised && now < familyMeeting.season * 1000 + familyMeeting.week) continue;
    const ranked = group.map(report => ({
      report,
      fit: familyFit(report.offer!) + (advised?.kind === "recommend" && advised.offerId === report.id ? 8 : 0),
    })).sort((a, b) => b.fit - a.fit || a.report.targetClubId.localeCompare(b.report.targetClubId));
    const choice = ranked[0];
    const minimumFit = advised?.kind === "decline" ? 67 : 27;
    if (choice.fit < minimumFit) {
      for (const report of group) decisions.set(report.id, { status: "declined", reason: "The family declined the available routes because their stated priority was not met." });
    } else {
      const offer = choice.report.offer!;
      const club = state.clubs?.[choice.report.targetClubId]?.name ?? "the club";
      const terms = offer.terms;
      const place = terms.competingPlayers === 1 ? "1 player" : terms.competingPlayers + " players";
      const detail = offer.priority === "minutes"
        ? `Playing time mattered most. ${club} offered ${terms.route === "seniorBench" ? "a route to the senior bench" : "an academy place"}, with ${place} already in that position.`
        : offer.priority === "home"
          ? `Staying close to home mattered most. ${club} offered ${terms.domestic ? "a domestic placement" : terms.support === "Family liaison requested" ? "a move abroad with a family liaison requested" : "a move abroad"}.`
          : `Coaching mattered most. The family chose ${club} with its ${terms.coachingRating}/20 academy coaching rating.`;
      const reason = advised?.kind === "decline" ? detail + " The family went ahead despite your advice to decline." : detail;
      decisions.set(choice.report.id, { status: "sign", reason });
    }
  }
  return decisions;
}
