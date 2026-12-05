import type { GameDate, GameState, ScoutReport } from "../core/types";
import type { DashboardActionTarget } from "../dashboard/types";
import { FOLLOW_UP_QUESTIONS } from "../observation/watchQuestionDefinitions";
import { isFixtureInSeason } from "../world/fixtures";
import { getResolvedPlayerIds, isPlayerVisibleToScout, knownScoutingIds, resolvePlayerEntity } from "@/lib/playerResolution";

import { caseBookingDay, caseDayNames } from "./caseBooking";
const when = (date: GameDate) => "week " + date.week + ", season " + date.season;
const dateOrder = (left: GameDate, right: GameDate) => left.season - right.season || left.week - right.week;
const readable = (label: string) => label.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();

export function weeklyCasePlayer(state: GameState, target: DashboardActionTarget, related: readonly string[]) {
  const reportId = "reportId" in target && target.reportId;
  const caseId = "caseId" in target && target.caseId;
  const preferred = ("playerId" in target && target.playerId)
    || (reportId && state.reports[reportId]?.playerId)
    || (caseId && state.scoutingCases?.[caseId]?.playerId);
  const players = new Map<string, { id: string; name: string }>();
  for (const id of preferred ? [preferred] : related) {
    const player = resolvePlayerEntity(state, id)?.player;
    if (player && (isPlayerVisibleToScout(state, player.id) || knownScoutingIds(state).has(id))) {
      players.set(player.id, { id: player.id, name: player.firstName + " " + player.lastName });
    }
  }
  return players.size === 1 ? [...players.values()][0] : undefined;
}

export function namedCaseFacts(state: GameState, playerId: string, report?: ScoutReport) {
  const subject = resolvePlayerEntity(state, playerId);
  if (!subject || (!isPlayerVisibleToScout(state, playerId) && !knownScoutingIds(state).has(playerId))) return;
  const ids = new Set(getResolvedPlayerIds(state, playerId));
  const opening = state.openingCase && ids.has(state.openingCase.playerId) ? state.openingCase : undefined;
  const earliest = Object.values(state.observations ?? {}).filter(row => ids.has(row.playerId) && row.scoutId === state.scout.id).sort(dateOrder)[0];
  const tip = [...ids].flatMap(id => state.contactIntel?.[id] ?? []).find(row => row.sourceName);
  const visit = Object.values(state.fieldVisitRosters ?? {}).filter(row => row.playerIds.some(id => ids.has(id))).sort(dateOrder)[0];
  const discovery = state.discoveryRecords?.find(row => ids.has(row.playerId) && (!row.scoutId || row.scoutId === state.scout.id));
  let source = "Original source unrecorded.";
  if (opening?.sourceContactName) source = opening.sourceContactName + " · opening lead";
  else if (tip) source = tip.sourceName + " · contact tip";
  else if (visit) source = visit.groundName + " · " + when(visit);
  else if (earliest) source = "Your " + readable(earliest.context) + " · " + when(earliest);
  else if (discovery) source = "Your discovery" + (discovery.discoveryCountry ? " in " + discovery.discoveryCountry : "") + " · " + when({ season: discovery.discoveredSeason, week: discovery.discoveredWeek });
  else if (report) source = "Your filed report · " + when({ season: report.submittedSeason, week: report.submittedWeek });

  let fixture = "No next fixture confirmed.";
  const schedule = state.schedule;
  const bookingIndex = caseBookingDay(state, ids);
  if (bookingIndex >= 0) {
    const activity = schedule.activities[bookingIndex]!;
    const bookedGame = activity.type === "attendMatch" && activity.targetId ? state.fixtures[activity.targetId] : undefined;
    const title = bookedGame && state.clubs[bookedGame.homeClubId] && state.clubs[bookedGame.awayClubId]
      ? state.clubs[bookedGame.homeClubId].name + " v " + state.clubs[bookedGame.awayClubId].name
      : activity.observationGround?.groundName || activity.description;
    fixture = "Booked · " + title + " · " + caseDayNames[bookingIndex] + ", " + when(schedule);
  } else if (!subject.isRetired && !subject.isUnsignedYouth && subject.player.clubId) {
    const clubId = subject.player.clubId;
    const game = Object.values(state.fixtures ?? {}).filter(match => !match.played && match.week >= state.currentWeek && isFixtureInSeason(match, state.currentSeason)
      && (match.homeClubId === clubId || match.awayClubId === clubId) && state.clubs[match.homeClubId] && state.clubs[match.awayClubId])
      .sort((a, b) => a.week - b.week || a.id.localeCompare(b.id))[0];
    if (game) fixture = state.clubs[game.homeClubId].name + " v " + state.clubs[game.awayClubId].name + " · " + when({ season: state.currentSeason, week: game.week }) + ". Player appearance unconfirmed.";
  }

  const deadlines: { date: GameDate; label: string }[] = [];
  const briefId = report?.briefId ?? opening?.briefId;
  const brief = briefId && state.youthRecruitmentBriefs?.[briefId];
  if (brief && brief.status === "open") deadlines.push({ date: { season: brief.expiresSeason, week: brief.expiresWeek }, label: "Recruitment brief" });
  for (const entry of Object.values(state.prospectBacking ?? {})) {
    if (ids.has(entry.playerId) && ["open", "investigating", "revisit", "referred"].includes(entry.status)) deadlines.push({ date: entry.due ?? entry.expires, label: "Backing decision" });
  }
  for (const intro of Object.values(state.seniorIntroductions ?? {})) {
    if (ids.has(intro.playerId) && intro.scoutId === state.scout.id && intro.status === "open") deadlines.push({date: intro.expires, label: "Introduction closes"});
  }
  if (report && report.recommendedAction !== "pass" && !report.clubResponse && report.decisionDeadlineSeason != null && report.decisionDeadlineWeek != null) {
    deadlines.push({ date: { season: report.decisionDeadlineSeason, week: report.decisionDeadlineWeek }, label: "Report decision" });
  }
  const now = { season: state.currentSeason, week: state.currentWeek };
  const next = deadlines.filter(entry => dateOrder(entry.date, now) >= 0).sort((a,b) => dateOrder(a.date,b.date))[0];
  const question = state.followUpQuestions?.[subject.playerId]?.question;
  return { source, fixture, deadline: next ? next.label + " · " + when(next.date) : "No active deadline recorded.", question: question && FOLLOW_UP_QUESTIONS[question] };
}
