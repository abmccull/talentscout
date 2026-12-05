import type { AgencyEmployee, GameDate, GameState, PlayerAttribute, StaffScoutingWorkProduct } from "../core/types";
import { createRNG } from "../rng";
import { perceiveAttribute } from "../scout/perception";
import { normalizeCountryKey } from "@/lib/country";
import { knownScoutingIds, resolvePlayerEntity } from "@/lib/playerResolution";
import { generateEmployeeName, recruitmentStartWeek } from "./employeeRecruitment";
import { applicationSample, applicantConnection } from "./scoutApplications";
import { canAttendStaffVisit, hasWeeklyFixtureDuty } from "./staffAttendance";
import { describeCoachDrill, staffFieldSkills } from "./staffScouting";
import { coverageObservationFocus, type OrdinaryObservationContext } from "./fixtureObservationFocus";

export interface CoverageFixture extends GameDate {
  id: string;
  country: string;
  day: number;
  playerId: string;
  groundId?: string;
  groundName?: string;
  roster?: readonly string[];
  tournamentId?: string;
  originalWatchSourceId?: string;
  participantCountries?: readonly string[];
  /** An open scouting assignment can originate a new senior or unsigned prospect. */
  sourceKind?: "discovery";
}

export interface FixtureCoverageOption {
  id: string;
  name: string;
  kind: "associate" | "employee";
  fee: number;
  readingSkill: number;
  localReference: boolean;
  relationship: string;
  sampleReport: string;
  availability: string;
}

export interface FixtureCoverageReport extends GameDate {
  id: string; visitId: string; playerId: string; authorId: string; authorName: string;
  kind: FixtureCoverageOption["kind"]; fee: number; day: number;
  summary: string; judgment: StaffScoutingWorkProduct["suggestedConviction"]; disagreement?: string;
}

const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function referenceAtGround(state: GameState, visit: CoverageFixture, country: string | undefined, id: string) {
  const reference = applicantConnection(state, country, id);
  const [, groundCountry, district] = (visit.groundId ?? "").split("/");
  const localReference = Boolean(district && reference.district === district && normalizeCountryKey(country) === groundCountry);
  return { localReference, relationship: reference.description + (localReference ? " Can also request the host coach’s session notes." : "") };
}

function employeeCover(state: GameState, visit: CoverageFixture, employee: AgencyEmployee): FixtureCoverageOption | undefined {
  if (Object.values(state.reflectionJournal ?? {}).some(row => row.filmOpinions?.some(opinion =>
    opinion.employeeId === employee.id && opinion.date.season === visit.season && opinion.date.week === visit.week))) return;
  const assignment = employee.currentAssignment;
  const weeksAhead = visit.season === state.currentSeason ? visit.week - state.currentWeek : 0;
  const weeksAway = employee.activeTraining?.weeksRemaining ?? ((employee.leaveReturnWeek ?? Infinity) + 1);
  // Published course and leave dates can free someone for a future fixture. Recheck their actual status on the day.
  const scheduledEmployee = weeksAhead > 0 && weeksAhead >= weeksAway
    ? { ...employee, onLeave: false, activeTraining: undefined } : employee;
  if (assignment?.fieldworkId || assignment?.placementCheckId ||
      !canAttendStaffVisit(state, scheduledEmployee, visit.country, visit.roster ?? [visit.playerId], assignment, visit, visit.id)) return;
  const field = staffFieldSkills(employee, visit.country);
  return {
    id: employee.id, name: employee.name, kind: "employee", fee: 0, readingSkill: field.readingSkill,
    ...referenceAtGround(state, visit, employee.regionSpecialization, employee.recruitment?.candidateId ?? employee.id),
    sampleReport: applicationSample(employee.role, field.accuracy, visit),
    availability: `${weekdays[visit.day]}, S${visit.season} W${visit.week} · on payroll. Covers this fixture in place of normal fieldwork.`,
  };
}

/** Price, author and available fixture belong to the same public offer throughout its four-week window. */
function localAssociate(state: GameState, visit: CoverageFixture, country: string): FixtureCoverageOption {
  const id = `associate:${country}:s${visit.season}w${recruitmentStartWeek(visit.week)}`;
  const rng = createRNG(`${state.seed}/${id}`);
  const name = generateEmployeeName(rng);
  const readingSkill = rng.nextInt(7, 14);
  return { id, name, kind: "associate", fee: 40 + 5 * readingSkill, readingSkill,
    ...referenceAtGround(state, visit, country, id), sampleReport: applicationSample("scout", readingSkill, visit),
    availability: `${weekdays[visit.day]}, S${visit.season} W${visit.week} · one visit this week. Fee due on attendance.` };
}

export function getFixtureCoverageOptions(state: GameState, visit: CoverageFixture): FixtureCoverageOption[] {
  const finances = state.finances;
  const country = normalizeCountryKey(visit.country);
  if (!finances || finances.careerPath !== "independent" || !country || !Number.isInteger(visit.day)
      || visit.day < 0 || visit.day > 6 || !Number.isSafeInteger(visit.week) || !Number.isSafeInteger(visit.season)
      || visit.week < 1 || visit.season < state.currentSeason || (visit.season === state.currentSeason && visit.week < state.currentWeek)
      || !visit.id || !visit.playerId) return [];
  const work = finances.staffWorkProducts ?? [];
  if (work.some(row => row.fixtureVisit?.id === visit.id)) return [];
  const associate = localAssociate(state, visit, country);
  const options: FixtureCoverageOption[] = [];
  if (!hasWeeklyFixtureDuty(finances, associate.id, visit, visit.id) && finances.balance >= associate.fee) options.push(associate);
  for (const employee of finances.employees) {
    const option = employeeCover(state, visit, employee);
    if (option) options.push(option);
  }
  return options;
}

export function getStandingFixtureCover(state: GameState, visit: CoverageFixture) {
  const available = getFixtureCoverageOptions(state, visit);
  const standing = new Set(state.finances?.employees.filter(person =>
    person.currentAssignment?.type === "scoutRegion" && person.currentAssignment.coverFixtureClashes &&
    normalizeCountryKey(person.currentAssignment.targetRegion) === normalizeCountryKey(visit.country)).map(person => person.id));
  return available.filter(option => option.kind === "employee" && standing.has(option.id))
    .sort((a, b) => b.readingSkill - a.readingSkill || a.id.localeCompare(b.id))[0];
}

function findDifferentReading(state: GameState, playerId: string, authorId: string, attribute: PlayerAttribute,
  low: number, high: number): string | undefined {
  for (const product of [...(state.finances?.staffWorkProducts ?? [])].reverse()) {
    const prior = product.fixtureVisit;
    if (product.playerId === playerId && product.employeeId !== authorId && prior?.attribute === attribute &&
      (low > prior.high || high < prior.low)) return `${product.employeeName} previously estimated ${prior.low}–${prior.high}/20.`;
  }
  for (const observation of Object.values(state.observations ?? {})) {
    if (observation.playerId !== playerId || observation.scoutId !== state.scout.id) continue;
    const prior = observation.attributeReadings.find(row => row.attribute === attribute);
    if (prior?.rangeLow !== undefined && prior.rangeHigh !== undefined && (low > prior.rangeHigh || high < prior.rangeLow)) {
      return `Your S${observation.season} W${observation.week} watch estimated ${prior.rangeLow}–${prior.rangeHigh}/20.`;
    }
  }
}

/** Called once when the booked fixture is played. Never author a personal observation for the owner. */
export function settleFixtureCoverage(state: GameState, visit: CoverageFixture, optionId: string, context?: OrdinaryObservationContext) {
  const f = state.finances;
  if (!f || state.currentSeason !== visit.season || state.currentWeek !== visit.week ||
    !visit.roster?.includes(visit.playerId)) return;
  const option = getFixtureCoverageOptions(state, visit).find(row => row.id === optionId);
  if (!option) return;
  const person = resolvePlayerEntity(state, visit.playerId);
  if (!person || person.isRetired || person.player.injured || person.unsignedYouth?.placed ||
      (person.unsignedYouth && !(visit.participantCountries ?? [visit.country]).some(country =>
        normalizeCountryKey(country) === normalizeCountryKey(person.unsignedYouth!.country)))) return;
  const { attribute, label, followUp } = coverageObservationFocus(state, visit.id, person.playerId, person.player.position, optionId, context);
  const staff = f.employees.find(employee => employee.id === optionId);
  const source = `fixture-coverage:${visit.id}`;
  const rng = createRNG(`${state.seed}/${source}/${optionId}`);
  const estimate = perceiveAttribute(rng, person.player.attributes[attribute], option.readingSkill, 1, 0,
    person.player.form, "followUpSession", staff?.fatigue ?? 0).perceivedValue;
  const spread = Math.max(2, Math.ceil((21 - option.readingSkill) / 4));
  const low = Math.max(1, estimate - spread), high = Math.min(20, estimate + spread);
  const judgment = low >= 12 ? "priorityFollowUp" : high <= 10 ? "monitor" : "investigate";
  const recommendation = judgment === "priorityFollowUp" ? "I would bring this player back."
    : judgment === "monitor" ? "I would keep the name on file and use the next visit elsewhere." : "I would see the player again before approaching a club.";
  const witness = context?.witness;
  const summary = (witness ? (witness.minute ? witness.minute + "′ · " : "") + witness.detail + " " : "") + `${recommendation} ${label} estimated at ${low}–${high}/20 from this visit.`;
  const disagreement = findDifferentReading(state, person.playerId, option.id, attribute, low, high);
  const report: FixtureCoverageReport = { id: source, visitId: visit.id, playerId: person.playerId,
    authorId: option.id, authorName: option.name, kind: option.kind, fee: option.fee, season: visit.season, week: visit.week,
    day: visit.day, summary, judgment, ...(disagreement && { disagreement }) };
  // Compare the completed week's agency evidence before inserting this report. A booking alone never identifies a player.
  const known = visit.sourceKind === "discovery" ? knownScoutingIds(state) : undefined;
  const firstAgencySighting = !!known && !known.has(person.playerId) && !(person.unsignedYouth && known.has(person.unsignedYouth.id));
  const product: StaffScoutingWorkProduct = {
    id: source, playerId: person.playerId, subjectName: `${person.player.firstName} ${person.player.lastName}`,
    employeeId: option.id, employeeName: option.name, createdWeek: visit.week, createdSeason: visit.season,
    fieldworkType: firstAgencySighting ? "regionalSearch" : "targetCheck",
    coverageCountry: normalizeCountryKey(visit.country), unsignedYouthId: person.unsignedYouth?.id,
    status: "awaitingReview", suggestedConviction: judgment, qualityScore: Math.min(90, 27 + option.readingSkill * 3),
    signals: [{ id: source, category: "performance", evidenceDate: { season: visit.season, week: visit.week },
      source: "liveCoverage", confidence: "working", statement: summary }],
    limitation: followUp, fixtureVisit: { id: visit.id, ...(witness && { witness }), groundId: visit.groundId, groundName: visit.groundName,
      ...(visit.originalWatchSourceId && { originalWatchSourceId: visit.originalWatchSourceId }),
      day: visit.day, kind: option.kind, fee: option.fee, attribute, low, high,
      firstAgencySighting, ...(visit.tournamentId && { tournamentId: visit.tournamentId }), ...(disagreement && { disagreement }) },
  };
  const drill = person.unsignedYouth?.localCoachNote;
  if (option.localReference && drill && (drill.season < visit.season || (drill.season === visit.season && drill.week <= visit.week))) {
    product.signals.push({ id: `coach:${person.playerId}:s${drill.season}w${drill.week}`, category: "performance",
      source: "networkCheck", confidence: "limited", evidenceDate: { season: drill.season, week: drill.week }, statement: describeCoachDrill(drill) });
  }
  const transactions = option.fee ? [...f.transactions, { season: visit.season, week: visit.week,
    amount: -option.fee, description: `One visit · ${option.name} · ${product.subjectName}`,
    category: "operatingCost" as const, referenceId: source, counterpartyId: option.id,
    territoryCosts: [{ country: visit.country, amount: option.fee }],
    ...(visit.tournamentId && { territoryEventId: visit.tournamentId }),
    employeeCredit: { employeeId: option.id, kind: "otherCost" as const, label: "Associate visit" } }] : f.transactions;
  const employees = staff ? f.employees.map(employee => employee.id === staff.id ? {
    ...employee, workProductsGenerated: [...(employee.workProductsGenerated ?? []), source],
    weeklyLog: [...employee.weeklyLog, { week: visit.week, season: visit.season, action: `Covered ${product.subjectName}.`, workProductId: source }].slice(-8),
  } : employee) : f.employees;
  return { report, finances: { ...f, employees, balance: f.balance - option.fee, transactions,
    staffWorkProducts: [...(f.staffWorkProducts ?? []), product] } };
}
