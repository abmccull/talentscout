import type { Club, Contact, GameState, Player, UnsignedYouth } from "../core/types";
import { canIntroduceAtClub, isClubBlacklisted } from "../network/clubAccess";
import { isContactAccessSuspended } from "../network/contacts";
import { getCommissionDisclosureRisk } from "../youth/caseWork";
import { canPitchPlacementReport } from "../youth/placementOffers";
import { isKnownAcademyAlternative } from "./academyTrialCandidates";
import { canAnswerSeniorCall, fitsSeniorVacancy, seniorVacancyBook } from "./seniorVacancy";
import type { TrialEnquiryTopic } from "./trialEnquiryRecords";

export interface EnquiryContext {
  vacancyId: string;
  club: Club;
  player: Player;
  youth?: UnsignedYouth;
}

function canDiscuss(state: GameState, playerId: string, clubId: string) {
  if (isClubBlacklisted(state.finances, clubId) || getCommissionDisclosureRisk(state, playerId, clubId)) return false;
  // A current report reserved for another recipient cannot be used to sound out this director.
  const reports = Object.values(state.reports ?? {}).filter(r => r.playerId === playerId && r.scoutId === state.scout.id);
  const superseded = new Set(reports.map(r => r.supersedesReportId));
  const current = reports.filter(r => !superseded.has(r.id));
  return !current.length || current.some(r => (!r.intendedClubId || r.intendedClubId === clubId)
    && canPitchPlacementReport(state, r, clubId));
}

/** Recheck the live mandate and the owner's right to discuss this individual on every call. */
export function trialEnquiryContext(state: GameState, playerId: string, vacancyId?: string): EnquiryContext | undefined {
  if (state.scout.careerPath !== "independent" || state.scout.currentClubId || !state.finances) return;
  const call = state.finances.seniorScoutingCall;
  if (call?.kind === "openVacancy" && (!vacancyId || vacancyId === call.id) && canAnswerSeniorCall(state, call)) {
    const player = seniorVacancyBook(state, call).find(p => p.id === playerId);
    if (player && fitsSeniorVacancy(player, call.position) && canDiscuss(state, playerId, call.clubId)) {
      return { vacancyId: call.id, club: state.clubs[call.clubId], player };
    }
  }
  const m = state.finances.goalkeeperMandate;
  if (!m || (vacancyId && m.id !== vacancyId) || m.status !== "accepted" || m.advice || m.vacancy === "filled"
    || state.currentSeason !== m.season || state.currentWeek > m.deadlineWeek || !state.clubs[m.clubId]) return;
  const club = state.clubs[m.clubId];
  const youth = m.keeper.playerId === playerId ? state.unsignedYouth[m.keeper.youthId]
    : Object.values(state.unsignedYouth).find(y => y.player.id === playerId && isKnownAcademyAlternative(state, m, club, y));
  if (youth && !youth.placed && !youth.retired && youth.player.id === playerId && canDiscuss(state, playerId, m.clubId)) {
    return { vacancyId: m.id, club: state.clubs[m.clubId], player: youth.player, youth };
  }
}

export interface EnquiryRoute {
  topic: TrialEnquiryTopic;
  label: string;
  source: string;
  cost: number;
  contact?: Contact;
  restriction?: string;
}

function relevantContact(state: GameState, context: EnquiryContext, topic: TrialEnquiryTopic) {
  const { club, player, youth } = context;
  const seller = state.clubs[player.contractClubId ?? player.clubId];
  const now = { season: state.currentSeason, week: state.currentWeek };
  return Object.values(state.contacts ?? {}).filter(c => {
    if (c.dormant || c.relationship <= 0 || isContactAccessSuspended(c, now)) return false;
    const organization = topic === "director" ? club : seller;
    if (topic === "director" || (topic === "availability" && seller)) {
      return organization && canIntroduceAtClub(c, organization, now)
        && ["sportingDirector", "academyDirector", "academyCoach", "clubStaff"].includes(c.type);
    }
    const knowsPlayer = c.knownPlayerIds.includes(player.id) || (!!youth && c.knownPlayerIds.includes(youth.id));
    const types = youth ? ["youthAgent", "academyCoach", "schoolCoach", "grassrootsOrganizer"] : ["agent"];
    return knowsPlayer && types.includes(c.type);
  }).sort((a,b) => (b.trustLevel ?? b.relationship) - (a.trustLevel ?? a.relationship) || a.id.localeCompare(b.id))[0];
}

export function enquiryRoute(state: GameState, ctx: EnquiryContext, topic: TrialEnquiryTopic): EnquiryRoute {
  const contact = relevantContact(state, ctx, topic);
  const {club, player, youth} = ctx;
  const seller = state.clubs[player.contractClubId ?? player.clubId];
  const managerClub = topic === "director" ? club : seller;
  const managerName = managerClub && state.managerProfiles?.[managerClub.id]?.managerName;
  const name = player.firstName + " " + player.lastName;
  let source: string, label: string;
  if (topic === "director") {
    label = "Ask the director";
    source = club.name + " recruitment office";
  } else if (topic === "availability") {
    label = "Ask about availability";
    source = youth ? name + "’s local registration contact" : seller ? seller.name + " recruitment office" : name + "’s registration contact";
  } else {
    label = youth ? "Ask the family" : "Ask the representative";
    source = youth ? "The " + player.lastName + " family" : name + "’s representative";
  }
  if (contact) source += " via " + contact.name;
  else if (managerName && (topic === "director" || (topic === "availability" && !youth))) source += " via " + managerName;
  const recipient = topic === "director" ? club.id : topic === "availability" && seller ? seller.id : (contact?.id ?? player.id);
  const restriction = getCommissionDisclosureRisk(state, player.id, recipient)
    ? "A confidentiality commitment rules out approaching this source." : undefined;
  return {topic, label, source, cost: topic === "director" || contact ? 0 : 15, contact, restriction};
}
