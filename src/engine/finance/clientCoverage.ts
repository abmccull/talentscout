import type { Activity, AgencyEmployee, ClientFieldwork, EmployeeAssignment, GameDate, GameState } from "../core/types";
import { HIDDEN_ATTRIBUTES } from "../core/types/player";
import { addActivity, canScheduleActivity, isElapsedScheduleSlot, isForcedRestRequired, removeActivity } from "../core/calendar";
import { gameDateOrdinal } from "../core/gameDate";
import { isWeekPlanningLocked } from "../core/quickScout";
import { observePlayerLight } from "../scout/perception";
import { createRNG } from "../rng";
import { getPlayerScoutingCountry } from "../world/regionalPresence";
import { canAttendReturnWatch } from "../world/observationBooking";
import { getScoutHomeCountry } from "../world/travel";
import { resolveGroundBooking, type GroundSnapshot } from "../world/observationGrounds";
import { getInteractiveActivityCompletionKey } from "@/lib/activityCompletion";
import { normalizeCountryKey } from "@/lib/country";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { isAgencyCareer } from "./agency";

export interface ClientCoverageVisit extends GameDate {
  day: number;
  ground: GroundSnapshot;
  roster: string[];
  sourceId: string;
  status: "open" | "assigned" | "attended" | "missed";
  employeeId?: string;
  previousAssignment?: EmployeeAssignment;
}

type Invite = Pick<ClientFieldwork, "id" | "playerId" | "clubId" | "due">;
const sameWeek = (date: GameDate, state: GameState) => date.season === state.currentSeason && date.week === state.currentWeek;
const presentJob = (state: GameState, id: string) => state.finances?.clientFieldwork?.find(j => j.id === id && j.status === "active");
const hiddenAttributes = new Set<string>(HIDDEN_ATTRIBUTES);

function invitationTiming(state: GameState, playerId: string) {
  const seed = [state.seed, playerId, state.currentSeason, state.currentWeek, "invitation"].join("/");
  const rng = createRNG(seed);
  return { seed, rng, day: rng.nextInt(0, 6) };
}

/** The employee's calendar is independent of the owner's appointments, but their clock is shared. */
export function hasCommissionDayPassed(state: GameState, day: number) {
  return day < (state.schedule.decisionProgress?.day ?? 0);
}

function availableProspect(state: GameState, playerId: string, due: GameDate) {
  const entity = resolvePlayerEntity(state, playerId);
  if (!entity || entity.isRetired || entity.player.injured || entity.unsignedYouth?.placed) return;
  const date = { season: state.currentSeason, week: state.currentWeek };
  const country = entity.unsignedYouth ? normalizeCountryKey(entity.unsignedYouth.country) : getPlayerScoutingCountry(state, entity.player);
  if (country && gameDateOrdinal(date) <= gameDateOrdinal(due)) return { entity, date, country };
}

/** The club invites a known player to one named session in their own playing region. */
export function buildCommissionVisit(state: GameState, job: Invite): ClientCoverageVisit | undefined {
  const subject = availableProspect(state, job.playerId, job.due);
  if (!subject) return;
  const { entity, date, country } = subject;
  const { seed, rng, day } = invitationTiming(state, entity.playerId);
  if (hasCommissionDayPassed(state, day)) return;
  const youth = entity.unsignedYouth;
  const club = state.clubs[entity.player.clubId];
  const ground = resolveGroundBooking({ ...date, day, country, seed,
    setting: club ? "training" : "grassroots", clubId: club?.id,
    subRegionName: youth ? state.subRegions[youth.regionId]?.name : undefined });
  const peers = club
    ? [...(club.academyPlayerIds ?? []), ...club.playerIds].filter(id => state.players[id]?.clubId === club.id && !state.players[id].injured)
    : Object.values(state.unsignedYouth).filter(y => youth && y.regionId === youth.regionId && y.country === youth.country
      && y.sourceLeagueId === youth.sourceLeagueId && !y.placed && !y.retired && !y.player.injured
      && Math.abs(y.player.age - entity.player.age) <= 2).map(y => y.player.id);
  const roster = [entity.playerId, ...rng.shuffle([...new Set(peers)].filter(id => id !== entity.playerId).sort())]
    .slice(0, ground.playersPerSide * 2);
  const sourceId = [ground.pitchId, date.season, date.week, day, entity.playerId].join(":");
  return { ...date, day, ground, roster, sourceId, status: "open" };
}

function ownerActivity(state: GameState, job: ClientFieldwork, visit: ClientCoverageVisit): Activity {
  const player = resolvePlayerEntity(state, job.playerId)?.player;
  return { type: "followUpSession", slots: 1, targetId: job.playerId, instanceId: "client-visit:" + job.id,
    commissionVisitId: job.id, description: (player ? player.firstName + " " + player.lastName : "Client") + " · " + visit.ground.groundName,
    observationGround: visit.ground, groundRoster: visit.roster, fieldFixtureSourceId: visit.sourceId };
}

function attendingTarget(state: GameState, job: ClientFieldwork, visit: ClientCoverageVisit) {
  const entity = resolvePlayerEntity(state, job.playerId);
  return entity && !entity.isRetired && !entity.player.injured && !entity.unsignedYouth?.placed
    && visit.roster.includes(entity.playerId) && getPlayerScoutingCountry(state, entity.playerId) === visit.ground.country ? entity : undefined;
}

export function canBookOwnerCommissionVisit(state: GameState, input: ClientFieldwork): boolean {
  const job = presentJob(state, input.id), visit = job?.visit;
  if (!job || !visit || !sameWeek(visit, state) || visit.status !== "open" || isWeekPlanningLocked(state)
    || !attendingTarget(state, job, visit) || !canAttendReturnWatch(state, job.playerId)) return false;
  return canScheduleActivity(state.schedule, ownerActivity(state, job, visit), visit.day, state.scout);
}

/** A withdrawn invitation, unavailable player or changed location cannot produce a personal read. */
export function isCurrentOwnerCommissionSlot(state: GameState, slot: Activity, day: number) {
  if (!slot.commissionVisitId) return true;
  const job = presentJob(state, slot.commissionVisitId), visit = job?.visit;
  return Boolean(job && visit && visit.status === "open" && sameWeek(visit, state) && visit.day === day
    && slot.targetId === job.playerId && slot.observationGround?.pitchId === visit.ground.pitchId
    && slot.fieldFixtureSourceId === visit.sourceId && attendingTarget(state, job, visit) && canAttendReturnWatch(state, job.playerId));
}

export function bookOwnerCommissionVisit(state: GameState, input: ClientFieldwork): GameState {
  if (!canBookOwnerCommissionVisit(state, input)) return state;
  const job = presentJob(state, input.id)!;
  const visit = job.visit!;
  return { ...state, schedule: addActivity(state.schedule, ownerActivity(state, job, visit), visit.day) };
}

function isLocalStaff(state: GameState, employee: AgencyEmployee, visit: ClientCoverageVisit) {
  const assignment = employee.currentAssignment;
  if (employee.role !== "scout" && employee.role !== "mentee" || employee.onLeave || employee.activeTraining
    || state.finances!.satelliteOffices.some(office => office.employeeIds.includes(employee.id))) return false;
  if (assignment?.type === "scoutPlayer") return visit.roster.includes(assignment.targetPlayerId ?? "");
  if (assignment?.type === "scoutRegion") return normalizeCountryKey(assignment.targetRegion) === visit.ground.country;
  return (!assignment || assignment.type === "idle") && (normalizeCountryKey(getScoutHomeCountry(state.scout)) === visit.ground.country
    || normalizeCountryKey(employee.regionSpecialization) === visit.ground.country);
}

function availableStaffForVisit(state: GameState, visit: ClientCoverageVisit) {
  const f = state.finances;
  if (!f || !isAgencyCareer(state.scout, f) || (f.lastEmployeeWorkWeek && sameWeek(f.lastEmployeeWorkWeek, state))) return [];
  return f.employees.filter(emp => !emp.currentAssignment?.fieldworkId && !emp.currentAssignment?.placementCheckId
    && isLocalStaff(state, emp, visit));
}

export function offerVisitRestriction(state: GameState, offer: Pick<ClientFieldwork, "id" | "clubId" | "due" | "question">, playerId: string): string | undefined {
  if (offer.question?.evidenceRule !== "commissionVisit") return;
  const subject = availableProspect(state, playerId, offer.due);
  if (!subject) return "This prospect is unavailable for the requested visit.";
  if (isWeekPlanningLocked(state)) return "Planning for this visit has closed.";
  const day = state.schedule.decisionProgress ? invitationTiming(state, subject.entity.playerId).day : undefined;
  if (day !== undefined && hasCommissionDayPassed(state, day)) return "The requested visit has already passed.";
  if ((day === undefined || !isElapsedScheduleSlot(state.schedule, day))
    && !isForcedRestRequired(state.scout.fatigue) && canAttendReturnWatch(state, playerId)) return;
  if (state.finances?.employees.length) {
    const visit = buildCommissionVisit(state, { ...offer, playerId });
    if (visit && availableStaffForVisit(state, visit).length) return;
  }
  return "Neither you nor an available field scout can attend this visit.";
}

export function eligibleCoverageStaff(state: GameState, input: ClientFieldwork): AgencyEmployee[] {
  const job = presentJob(state, input.id), visit = job?.visit;
  if (!job || !visit || !sameWeek(visit, state) || visit.status !== "open" || isWeekPlanningLocked(state)
    || hasCommissionDayPassed(state, visit.day) || !attendingTarget(state, job, visit)) return [];
  return availableStaffForVisit(state, visit);
}

function updateJob(state: GameState, job: ClientFieldwork): GameState {
  const f = state.finances!;
  return { ...state, finances: { ...f, clientFieldwork: f.clientFieldwork!.map(j => j.id === job.id ? job : j) } };
}

export function delegateCommissionVisit(state: GameState, input: ClientFieldwork, employeeId: string): GameState {
  const employee = eligibleCoverageStaff(state, input).find(emp => emp.id === employeeId);
  if (!employee) return state;
  const job = presentJob(state, input.id)!;
  const visit = job.visit!;
  const updated = updateJob(state, { ...job, employeeId, delegated: { week: visit.week, season: visit.season },
    visit: { ...visit, status: "assigned", employeeId, previousAssignment: employee.currentAssignment } });
  const schedule = state.schedule.activities[visit.day]?.commissionVisitId === job.id
    ? removeActivity(state.schedule, visit.day) : state.schedule;
  const f = updated.finances!;
  return { ...updated, schedule, finances: { ...f, employees: f.employees.map(e => e.id === employee.id
    ? { ...e, currentAssignment: { type: "scoutPlayer", targetPlayerId: job.playerId, targetClubId: job.clubId,
      fieldworkId: job.id, assignedWeek: visit.week, assignedSeason: visit.season } } : e) } };
}

export function releaseCommissionEmployee(state: GameState, job: ClientFieldwork): GameState {
  const f = state.finances;
  if (!f) return state;
  const day = job.visit?.day;
  const closedBooking = day !== undefined && state.schedule.activities[day]?.commissionVisitId === job.id && !presentJob(state, job.id);
  const schedule = closedBooking ? removeActivity(state.schedule, day) : state.schedule;
  if (!f.employees.some(e => e.currentAssignment?.fieldworkId === job.id)) return closedBooking ? { ...state, schedule } : state;
  return { ...state, schedule, finances: { ...f, employees: f.employees.map(e => e.currentAssignment?.fieldworkId === job.id
    ? { ...e, currentAssignment: job.visit?.previousAssignment } : e) } };
}

/** Settle only as the booked calendar week executes. The ordinary payroll and staff capacity have already run. */
export function settleCommissionCoverage(state: GameState, before: GameState): GameState {
  const job = state.finances?.clientFieldwork?.find(j => j.status === "active" && j.visit);
  const visit = job?.visit;
  if (!job || !visit || visit.status === "attended" || visit.status === "missed") return state;
  const dated = sameWeek(visit, before) && before.schedule.season === visit.season && before.schedule.week === visit.week;
  if (!dated && gameDateOrdinal(visit) >= gameDateOrdinal({ season: before.currentSeason, week: before.currentWeek })) return state;
  const finish = (attended: boolean, staffNote?: ClientFieldwork["staffNote"]) => {
    const result = releaseCommissionEmployee(updateJob(state, {
      ...job, visit: { ...visit, status: attended ? "attended" : "missed", previousAssignment: undefined },
      ...(staffNote && { staffNote }),
    }), job);
    if (!visit.employeeId) return result;
    const f = result.finances!;
    const entry = { week: visit.week, season: visit.season, action: (attended ? "Covered the client visit at " : "Missed the client visit at ") + visit.ground.groundName + "." };
    return { ...result, finances: { ...f, employees: f.employees.map(e => e.id === visit.employeeId
      ? { ...e, weeklyLog: [...e.weeklyLog, entry].slice(-8) } : e) } };
  };
  const player = dated && attendingTarget(before, job, visit);
  if (!player) return finish(false);
  if (!visit.employeeId) {
    const slot = before.schedule.activities[visit.day];
    if (slot?.commissionVisitId !== job.id || slot.targetId !== player.playerId || slot.observationGround?.pitchId !== visit.ground.pitchId) return finish(false);
    const key = getInteractiveActivityCompletionKey(slot, visit.day);
    const observed = Object.values(state.observations).some(o => o.scoutId === state.scout.id && o.playerId === player.playerId
      && o.week === visit.week && o.season === visit.season && o.activityInstanceId === key);
    return finish(observed || Boolean(state.completedInteractiveSessions?.includes(key)));
  }
  const employee = state.finances!.employees.find(e => e.id === visit.employeeId);
  const original = before.finances?.employees.find(e => e.id === visit.employeeId);
  if (!original || !employee || employee.currentAssignment?.fieldworkId !== job.id || original.currentAssignment?.fieldworkId !== job.id
    || !isLocalStaff(before, original, visit) || !isLocalStaff(state, employee, visit)) return finish(false);
  const processed = state.finances?.lastEmployeeWorkWeek;
  if ((!processed || processed.week !== visit.week || processed.season !== visit.season)
    && gameDateOrdinal({ week: state.currentWeek, season: state.currentSeason }) <= gameDateOrdinal(visit)) return state;
  const skills = { ...state.scout.skills };
  for (const key of Object.keys(skills) as (keyof typeof skills)[]) skills[key] = employee.quality;
  const read = observePlayerLight(createRNG([state.seed, visit.sourceId, employee.id].join("/")), player.player,
    { ...state.scout, id: employee.id, fatigue: employee.fatigue, skills }, "followUpSession", []);
  const visible = read.attributeReadings.filter(r => !hiddenAttributes.has(r.attribute)
    && typeof r.rangeLow === "number" && typeof r.rangeHigh === "number"
    && r.rangeLow >= 1 && r.rangeLow <= r.rangeHigh && r.rangeHigh <= 20).slice(0, 3);
  const readings = visible.map(r => {
    const range = r.rangeLow === r.rangeHigh ? String(r.rangeLow) : r.rangeLow + "–" + r.rangeHigh;
    return r.attribute.replace(/([A-Z])/g, " $1").toLowerCase() + " " + range + "/20";
  });
  return finish(true, { employeeName: employee.name, employeeId: employee.id, sourceId: visit.sourceId,
    date: { season: visit.season, week: visit.week }, readings, attributes: visible.map(r => r.attribute) });
}

export function commissionVisitEvidence(state: GameState, job: ClientFieldwork) {
  const recorded = state.finances?.clientFieldwork?.find(j => j.id === job.id && j.playerId === job.playerId);
  const visit = recorded?.visit, staffNote = recorded?.staffNote;
  const roleIndex = staffNote?.attributes?.findIndex(a => recorded?.question?.roleAttributes?.includes(a)) ?? -1;
  const reading = staffNote?.readings[roleIndex]?.trim() || staffNote?.readings.find(text => text.trim().length > 0);
  if (!reading || !staffNote || !visit?.employeeId || visit.status !== "attended" || !visit.roster.includes(job.playerId)
    || recorded?.employeeId !== visit.employeeId || staffNote.employeeId !== visit.employeeId || staffNote.sourceId !== visit.sourceId
    || visit.season !== staffNote.date.season || visit.week !== staffNote.date.week
    || gameDateOrdinal(visit) > gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek })) return [];
  return [{ id: "staff:" + visit.sourceId + ":" + visit.employeeId, playerId: job.playerId,
    label: staffNote.employeeName + " · " + visit.ground.groundName + " · S" + visit.season + " W" + visit.week + " · " + reading,
    sourceId: visit.sourceId, attributes: staffNote.attributes?.filter(a => !hiddenAttributes.has(a)) }];
}

export function isCommissionVisitSource(state: GameState, job: ClientFieldwork, id: string): boolean {
  const visit = state.finances?.clientFieldwork?.find(j => j.id === job.id && j.playerId === job.playerId)?.visit;
  if (!visit || visit.status !== "attended" || !visit.roster.includes(job.playerId)
    || gameDateOrdinal(visit) > gameDateOrdinal({ season: state.currentSeason, week: state.currentWeek })) return false;
  if (visit.employeeId) return commissionVisitEvidence(state, job).some(row => row.id === id);
  const observation = state.observations[id];
  const instance = getInteractiveActivityCompletionKey({ type: "followUpSession", instanceId: "client-visit:" + job.id }, visit.day);
  return Boolean(observation && observation.playerId === job.playerId && observation.scoutId === state.scout.id
    && observation.season === visit.season && observation.week === visit.week && observation.context === "followUpSession"
    && observation.activityInstanceId === instance && observation.watchSourceId === visit.sourceId);
}
