import type { Activity, ActivityType, GameState } from "../core/types";
import { bookTournamentEdition } from "../youth/tournamentGround";
import { findEyeTestSourceMark, suggestedReturnMatch } from "../observation/eyeTestFollowUp";
import { normalizeCountryKey } from "@/lib/country";
import { getObservationVenueCountry, getPlayerScoutingCountry } from "./regionalPresence";
import { getScoutHomeCountry, isScoutAbroad } from "./travel";
import { availableStaffReferrals } from "../finance/staffReferralWatch";
import { hasSchoolMatchEntrants } from "./schoolMatch";
import { CONTINENTAL_MATCH_DAY, continentalVisitRestriction } from "./continentalCompetition";
import { getAttendableFixture } from "./fixtures";
import {
  bookTournamentGround, listObservationGrounds, resolveGroundBooking,
  type GroundBookingInput, type GroundSetting, type GroundSnapshot,
} from "./observationGrounds";

const activityGrounds: Partial<Record<ActivityType, GroundSetting>> = {
  schoolMatch: "grassroots", trainingVisit: "training", academyVisit: "academy",
  academyTrialDay: "academy", youthTournament: "tournament", grassrootsTournament: "tournament",
  youthFestival: "tournament", agencyShowcase: "tournament", streetFootball: "street",
  reserveMatch: "academy", attendMatch: "academy", scoutingMission: "grassroots", trialMatch: "academy",
};

export const groundSettingNames: Record<GroundSetting, string> = {
  training: "Training ground", academy: "Academy match", tournament: "Youth tournament",
  street: "Street football", park: "Park match", grassroots: "Grassroots match", futsal: "Indoor futsal",
};

export function groundActivityLabel(type: ActivityType, setting: GroundSetting): string {
  if (type === "attendMatch") return "League match";
  if (type === "reserveMatch") return "Reserve match";
  if (type === "academyTrialDay") return "Academy trial";
  return groundSettingNames[setting];
}

export function canBookGroundTarget(state: GameState, activity: Activity, dayIndex = CONTINENTAL_MATCH_DAY): boolean {
  if (activity.type === "attendMatch") {
    if (state.scout.primarySpecialization === "youth" || !activity.targetId) return false;
    const fixture = getAttendableFixture(state, activity.targetId);
    return !!fixture && !continentalVisitRestriction(state, fixture, dayIndex)
      && !state.schedule.activities.some(booked => booked?.type === "attendMatch" && booked.targetId === fixture.id);
  }
  if (activity.type === "schoolMatch" && !activity.targetId) return hasSchoolMatchEntrants(state);
  if (activity.staffReferralWatch) return activity.type === "followUpSession" && activity.slots === 1
    && !!activity.targetId && availableStaffReferrals(state).has(activity.targetId);
  if (activity.type !== "followUpSession" || !activity.targetId || !(activity.eyeTestFollowUp || activity.fieldVisitReturn)) return true;
  return canAttendReturnWatch(state, activity.targetId);
}

export function canAttendReturnWatch(state: GameState, playerId: string): boolean {
  const location = isScoutAbroad(state.scout, state.currentWeek, state.currentSeason)
    ? state.scout.travelBooking?.destinationCountry : getScoutHomeCountry(state.scout);
  const country = getPlayerScoutingCountry(state, playerId);
  return !country || normalizeCountryKey(location) === normalizeCountryKey(country);
}

function groundRequest(state: GameState, activity: Activity, day = 0) {
  const targetId = activity.targetId;
  const referral = activity.staffReferralWatch && targetId ? availableStaffReferrals(state).get(targetId) : undefined;
  if (activity.staffReferralWatch && !referral) return;
  const tournament = targetId ? state.youthTournaments?.[targetId] : undefined;
  const fixture = targetId ? state.fixtures?.[targetId] : undefined;
  const clubId = fixture?.homeClubId ?? (targetId && state.clubs?.[targetId] ? targetId : undefined)
    ?? (activity.employerTrialBriefId ? state.scout.currentClubId : undefined);
  const host = fixture?.continentalHostCountry ?? getObservationVenueCountry(state, targetId)
    ?? (clubId ? getObservationVenueCountry(state, clubId) : undefined);
  const destination = isScoutAbroad(state.scout, state.currentWeek, state.currentSeason)
    ? state.scout.travelBooking?.destinationCountry : undefined;
  const preferred = activity.observationGround;
  const followUp = activity.eyeTestFollowUp;
  const returnMatch = activity.fieldVisitReturn?.match ?? (followUp && (followUp.match ?? suggestedReturnMatch(followUp.condition)));
  const original = followUp && targetId ? findEyeTestSourceMark(state, targetId, followUp.markId)?.clip : undefined;
  const sourceGround = original && original.v !== 1 ? original.ground : undefined;
  const country = referral?.country ?? host ?? destination ?? getScoutHomeCountry(state.scout);
  const localGround = sourceGround?.country === normalizeCountryKey(country) ? sourceGround : undefined;
  const sameFormat = localGround && (returnMatch === "fullPitch") === (localGround.playersPerSide === 11);
  const localMatch = activity.type === "schoolMatch" && !tournament && !fixture;
  const setting = tournament ? "tournament" : returnMatch
    ? sameFormat ? localGround.setting : returnMatch === "fullPitch" ? "academy"
      : localGround?.setting === "academy" || localGround?.setting === "training" ? "training" : "park"
    : referral ? "grassroots" : localMatch && preferred && ["grassroots", "park", "futsal"].includes(preferred.setting)
      ? preferred.setting : activityGrounds[activity.type];
  if (!setting) return;
  const input: GroundBookingInput = {
    country, setting,
    ...(localGround && { groundId: localGround.groundId, ...(sameFormat && { pitchId: localGround.pitchId }) }),
    seed: fixture?.id ?? tournament?.id ?? [state.seed, state.currentSeason, state.currentWeek, activity.type, clubId ?? ""].join(":"),
    subRegionName: referral ? state.subRegions?.[referral.regionId]?.name : targetId && state.subRegions?.[targetId] ? state.subRegions[targetId].name : undefined,
    season: fixture?.season ?? state.currentSeason, week: fixture?.week ?? state.currentWeek, day: fixture?.continentalHostCountry ? CONTINENTAL_MATCH_DAY : fixture ? 0 : day, clubId,
    weather: fixture?.weather, ...(returnMatch === "fullPitch" ? { format: "elevenAside" as const } : {}), ...(fixture ? { format: "elevenAside", seniorFixture: true, attendance: fixture.attendance } as const : {}),
    stage: tournament && state.currentWeek === tournament.endWeek && (tournament.endWeek > tournament.startWeek || day >= 5) ? "final" : "group",
  };
  return { input, tournament, localMatch, fixedHost: Boolean(tournament || fixture || clubId) };
}

/** A fixed host outranks the travel itinerary. Player nationality never selects a venue. */
export function resolveActivityGround(state: GameState, activity: Activity, day = 0): GroundSnapshot | undefined {
  const request = groundRequest(state, activity, day);
  if (!request) return;
  const { input, tournament, fixedHost } = request;
  if (tournament) {
    const edition = tournament.groundAssignment && tournament.groundAssignment.country === normalizeCountryKey(input.country)
      ? tournament.groundAssignment : bookTournamentEdition({ ...tournament, country: input.country },
      tournament.subRegionId ? state.subRegions?.[tournament.subRegionId]?.name : undefined);
    return bookTournamentGround(edition, input);
  }
  const selected = activity.observationGround;
  const country = normalizeCountryKey(input.country) ?? input.country;
  // A saved recommendation for a previous trip cannot move a domestic watch overseas.
  if (selected && !fixedHost && selected.country === country) {
    const eligible = listObservationGrounds(input).find(place => place.pitchId === selected.pitchId && place.groundId === selected.groundId);
    if (eligible) return eligible;
  }
  if (input.clubId && !state.fixtures?.[activity.targetId ?? ""] && selected) {
    const campusPitch = listObservationGrounds(input).find(place => place.pitchId === selected.pitchId);
    if (campusPitch) return campusPitch;
  }
  return resolveGroundBooking(input);
}

export function withActivityGround(state: GameState, activity: Activity, day?: number): Activity {
  const ground = resolveActivityGround(state, activity, day);
  return ground ? { ...activity, observationGround: ground } : activity;
}


/** Same day/slot costs and entry requirements as the activity. Only the public fixture changes. */
export function otherActivityGrounds(state: GameState, activity: Activity): GroundSnapshot[] {
  const request = groundRequest(state, activity);
  if (!request || request.tournament || state.fixtures?.[activity.targetId ?? ""] || activity.eyeTestFollowUp) return [];
  const settings: GroundSetting[] = request.localMatch ? ["grassroots", "park", "futsal"] : [request.input.setting];
  return settings.flatMap(setting => listObservationGrounds({ ...request.input, setting }));
}
