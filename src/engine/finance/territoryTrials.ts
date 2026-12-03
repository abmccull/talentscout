import type { Activity, Contact, GameDate, GameState, TournamentEvent } from "../core/types";
import { getSeasonLength } from "../core/gameDate";
import { getContactCoverageCountry } from "../network/contacts";
import { bookTournamentEdition } from "../youth/tournamentGround";
import { getScoutHomeCountry, isScoutAbroad } from "../world/travel";
import { getTravelEligibleCountryKeys } from "../world/countryAvailability";
import { normalizeCountryKey } from "@/lib/country";
import { resolvePlayerDisplayName } from "@/lib/playerResolution";

export interface TerritoryTrial {
  id: string;
  country: string;
  contactId: string;
  contactName: string;
  started: GameDate;
  /** Last week on the contact's introduction. No automatic renewal. */
  throughWeek: number;
  withdrawn?: GameDate;
  visits: { id: string; name: string; week: number; attended?: boolean }[];
  accreditationIds: string[];
}

export const TERRITORY_TRIAL_FEE = 120;
export const ACCREDITATION_FEE = 85;

function agencyCanSpend(state: GameState, price: number) {
  const f = state.finances;
  return f?.careerPath === "independent" && state.scout.careerPath !== "club"
    && f.agencySolvency?.status !== "bankrupt" && f.balance >= price;
}

export function trialIsOpen(state: GameState, trial: TerritoryTrial) {
  return !trial.withdrawn && trial.started.season === state.currentSeason && state.currentWeek <= trial.throughWeek;
}

export function territoryContacts(state: GameState): { contact: Contact; country: string }[] {
  const activeCountries = new Set(getTravelEligibleCountryKeys(state));
  const home = normalizeCountryKey(getScoutHomeCountry(state.scout));
  const hosts = new Map<string, Contact>();
  for (const contact of Object.values(state.contacts).sort((a, b) => b.relationship - a.relationship || a.id.localeCompare(b.id))) {
    const country = getContactCoverageCountry(contact);
    if (!country || !activeCountries.has(country) || hosts.has(country) || contact.dormant) continue;
    if (["journalist", "agent", "youthAgent"].includes(contact.type)) continue;
    hosts.set(country, contact);
  }
  return Array.from(hosts, ([country, contact]) => ({ country, contact })).sort((a,b) => Number(b.country === home) - Number(a.country === home));
}

function spend(state: GameState, amount: number, referenceId: string, description: string, eventId?: string): GameState {
  const f = state.finances!;
  return { ...state, finances: { ...f, balance: f.balance - amount, transactions: [...f.transactions, {
    referenceId, description, territoryEventId: eventId, amount: -amount, category: "operatingCost",
    week: state.currentWeek, season: state.currentSeason,
  }] } };
}

export function trialStartReason(state: GameState, contactId: string): string | undefined {
  const host = territoryContacts(state).find(item => item.contact.id === contactId);
  if (!host) return "A local organizer’s introduction is required.";
  if (!agencyCanSpend(state, TERRITORY_TRIAL_FEE)) return "The introduction costs £120 from agency cash.";
  if (state.currentWeek + 3 > getSeasonLength(state.fixtures, state.currentSeason)) return "The next four-week circuit opens next season.";
  if (state.finances?.satelliteOffices.some(office => normalizeCountryKey(office.region) === host.country)) return "Your agency already has a permanent office here.";
  if (state.finances?.territoryTrials?.some(trial => trial.country === host.country && trial.started.season === state.currentSeason
    && state.currentWeek <= trial.throughWeek)) return "This contact has already issued the current four-week invitation.";
  if (!Object.values(state.unsignedYouth).some(y => !y.placed && !y.retired && !y.sourceLeagueId && normalizeCountryKey(y.country) === host.country)) return "The organizer has no active youth teams to introduce this month.";
}

export function startTerritoryTrial(state: GameState, contactId: string): GameState {
  if (trialStartReason(state, contactId)) return state;
  const { country, contact } = territoryContacts(state).find(host => host.contact.id === contactId)!;
  const started = { season: state.currentSeason, week: state.currentWeek };
  const id = `territory:${country}:${started.season}:${started.week}`;
  const tournaments = { ...state.youthTournaments };
  const visits = ["Youth Invitational", "Development Cup"].map((title, index) => {
    const week = started.week + index * 2;
    const visit = { id: `${id}:visit:${index}`, name: `${contact.organization} ${title}`, week };
    const tournament: TournamentEvent = {
      id: visit.id, name: visit.name, country, countryKey: country, participantCountries: [country], territoryTrialId: id,
      category: "grassroots", prestige: "local", startWeek: week, endWeek: week, season: started.season, attended: false,
      discovered: true, discoveryContactId: contact.id, discoverySource: "contact", discoveryWeek: started.week,
      poolSizeMultiplier: 1, observationBonus: 0, extraAttributes: 0,
    };
    tournaments[visit.id] = { ...tournament, groundAssignment: bookTournamentEdition(tournament) };
    return visit;
  });
  const trial: TerritoryTrial = { id, started, throughWeek: started.week + 3, country, contactId, contactName: contact.name, visits, accreditationIds: [] };
  const paid = spend(state, TERRITORY_TRIAL_FEE, id, `Four-week territory introduction · ${contact.name}`, visits[0].id);
  return { ...paid, youthTournaments: tournaments, finances: { ...paid.finances!, territoryTrials: [...(paid.finances!.territoryTrials ?? []), trial] } };
}

export function withdrawTerritoryTrial(state: GameState, id: string): GameState {
  const trial = state.finances?.territoryTrials?.find(t => t.id === id);
  if (!trial || !trialIsOpen(state, trial) || state.schedule.activities.some(a => a?.targetId && trial.visits.some(v => v.id === a.targetId))
    || state.finances?.ordinaryFixtureBookings?.some(b => trial.visits.some(v => v.id === b.eventId))) return state;
  return { ...state, finances: { ...state.finances!, territoryTrials: state.finances!.territoryTrials!.map(t => t.id === id
    ? { ...t, withdrawn: { week: state.currentWeek, season: state.currentSeason } } : t) } };
}

/** A paid pass is offered only for a dated national competition outside existing access. */
export function availableAccreditations(state: GameState): TournamentEvent[] {
  if (state.finances?.careerPath !== "independent") return [];
  const countries = new Set(territoryContacts(state).map(item => item.country));
  return Object.values(state.youthTournaments).filter(t => t.category === "named" && t.prestige === "national"
    && t.season === state.currentSeason && !t.attended && t.endWeek >= state.currentWeek
    && countries.has(normalizeCountryKey(t.country) ?? t.country)
    && (!t.discovered || state.scout.careerTier < 2)
    && !state.finances?.tournamentAccreditations?.includes(t.id))
    .sort((a, b) => a.startWeek - b.startWeek || a.name.localeCompare(b.name));
}

export function buyTournamentAccreditation(state: GameState, id: string): GameState {
  if (!agencyCanSpend(state, ACCREDITATION_FEE)) return state;
  const event = availableAccreditations(state).find(t => t.id === id);
  if (!event) return state;
  const paid = spend(state, ACCREDITATION_FEE, `accreditation:${id}`, `Scouting accreditation · ${event.name}`, id);
  const f = paid.finances!;
  const trial = (f.territoryTrials ?? []).find(t => trialIsOpen(state, t) && t.country === normalizeCountryKey(event.country)
    && event.startWeek <= t.throughWeek);
  return { ...paid, youthTournaments: { ...paid.youthTournaments, [id]: { ...event, discovered: true, discoverySource: event.discoverySource ?? "contact",
    discoveryWeek: event.discoveryWeek ?? state.currentWeek } }, finances: { ...f, tournamentAccreditations: [...(f.tournamentAccreditations ?? []), id],
    territoryTrials: trial ? f.territoryTrials!.map(t => t.id === trial.id ? { ...t, accreditationIds: [...t.accreditationIds, id] } : t) : f.territoryTrials } };
}

export function canAttendTerritoryEdition(state: GameState, event: TournamentEvent) {
  if (event.season !== state.currentSeason || event.attended || state.currentWeek < event.startWeek || state.currentWeek > event.endWeek) return false;
  if (event.territoryTrialId && !state.finances?.territoryTrials?.some(t => t.id === event.territoryTrialId && trialIsOpen(state, t))) return false;
  const country = isScoutAbroad(state.scout, state.currentWeek, state.currentSeason) ? state.scout.travelBooking?.destinationCountry : getScoutHomeCountry(state.scout);
  return normalizeCountryKey(country) === normalizeCountryKey(event.country);
}

export function hasTerritoryAccess(state: GameState, id?: string) {
  return !!id && Boolean(state.youthTournaments[id]?.territoryTrialId || state.finances?.tournamentAccreditations?.includes(id));
}

/** Feed the ordinary planner's picker. Existing bookings in other editions keep their usual rules. */
export function addTerritoryOpportunities(state: GameState, ordinary: Activity[], slotCosts: Pick<Record<Activity["type"], number>, "grassrootsTournament" | "youthFestival">) {
  const ids = new Set([...(state.finances?.tournamentAccreditations ?? []), ...(state.finances?.territoryTrials ?? [])
    .filter(t => trialIsOpen(state, t)).flatMap(t => t.visits.map(v => v.id))]);
  if (!ids.size && !state.finances?.territoryTrials?.length) return ordinary;
  const activities = ordinary.filter(a => !hasTerritoryAccess(state, a.targetId));
  for (const id of ids) {
    const event = state.youthTournaments[id];
    if (!event || !canAttendTerritoryEdition(state, event)) continue;
    const type = event.territoryTrialId ? "grassrootsTournament" : "youthFestival";
    activities.push({ type, slots: slotCosts[type], targetId: id, description: `Scout ${event.name}` });
  }
  return activities;
}

export function markTerritoryAttendance(state: GameState, event: TournamentEvent): GameState {
  if (!event.territoryTrialId) return state;
  const trials = state.finances?.territoryTrials;
  const trial = trials?.find(t => t.id === event.territoryTrialId);
  if (!trial || !trials || trial.visits.find(v => v.id === event.id)?.attended) return state;
  return { ...state, finances: { ...state.finances!, territoryTrials: trials.map(t => t.id === trial.id
    ? { ...t, visits: t.visits.map(v => v.id === event.id ? { ...v, attended: true } : v) } : t) } };
}

export function territoryResults(state: GameState, trial: TerritoryTrial) {
  const ids = new Set([...trial.visits.map(v => v.id), ...trial.accreditationIds]);
  const inPeriod = (season: number, week: number) => season === trial.started.season && week >= trial.started.week && week <= (trial.withdrawn?.week ?? trial.throughWeek);
  const personal = (state.discoveryRecords ?? []).filter(d => d.tournamentId && ids.has(d.tournamentId) && inPeriod(d.discoveredSeason, d.discoveredWeek));
  const staff = (state.finances?.staffWorkProducts ?? []).filter(w => w.fixtureVisit?.firstAgencySighting && w.fixtureVisit.tournamentId
    && ids.has(w.fixtureVisit.tournamentId) && inPeriod(w.createdSeason, w.createdWeek) && !personal.some(d => d.playerId === w.playerId));
  const discoveries = [...personal, ...staff.map(w => ({ playerId: w.playerId, observerName: w.employeeName }))];
  const players = new Set(discoveries.map(d => d.playerId));
  const visitRefs = new Set([...ids].flatMap(id => [`competition-visit:${id}:travel`, `competition-visit:${id}:organisation`]));
  const costs = (state.finances?.transactions ?? []).filter(tx => tx.amount < 0 && inPeriod(tx.season, tx.week)
    && (Boolean(tx.territoryEventId && ids.has(tx.territoryEventId)) || visitRefs.has(tx.referenceId ?? "")));
  const callbacks = new Set(Object.values(state.clubDecisions ?? {}).filter(decision => {
    const player = state.scoutingCases?.[decision.caseId]?.playerId;
    return player && players.has(player) && decision.outcome !== "rejected" && inPeriod(decision.decidedSeason, decision.decidedWeek);
  }).map(d => d.clubId));
  const payments = (state.finances?.agencyPlacementAgreements ?? []).filter(a => players.has(a.playerId))
    .flatMap(a => a.clauses.flatMap(c => c.payments ?? []));
  return { discoveries, callbacks: [...callbacks], costs: -costs.reduce((sum, tx) => sum + tx.amount, 0),
    receipts: payments.filter(p => inPeriod(p.date.season, p.date.week)).reduce((sum, p) => sum + p.amount, 0),
    lifetimeReceipts: payments.reduce((sum, p) => sum + p.amount, 0) };
}

/** Bring the completed month's figures to the desk after its last workday. */
export function deliverTerritoryStatements(state: GameState, completed: GameDate): GameState {
  const due = (state.finances?.territoryTrials ?? []).filter(t => t.started.season === completed.season
    && (t.withdrawn?.week ?? t.throughWeek) === completed.week);
  const notices = due.filter(t => !state.inbox.some(m => m.id === `${t.id}:statement`)).map(t => {
    const result = territoryResults(state, t);
    const players = result.discoveries.map(d => resolvePlayerDisplayName(state, d.playerId));
    const clubs = result.callbacks.map(id => state.clubs[id]?.name).filter(Boolean);
    return { id: `${t.id}:statement`, season: state.currentSeason, week: state.currentWeek, type: "feedback" as const,
      title: `Territory statement · ${t.contactName}`,
      body: `${t.contactName} arranged ${t.visits.length} fixtures. Your agency attended ${t.visits.filter(v => v.attended).length}. Direct costs were £${result.costs.toLocaleString("en-GB")} and £${result.receipts.toLocaleString("en-GB")} arrived during the trial.\nFirst discoveries · ${players.join(", ") || "None"}.\nClubs calling back · ${clubs.join(", ") || "None"}.\nOpen Agency → Territories to review the figures or arrange another introduction.`,
      read: false, actionRequired: false };
  });
  return notices.length ? { ...state, inbox: [...state.inbox, ...notices] } : state;
}
