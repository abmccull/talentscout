import type { GameDate, GameState } from "../core/types";
import { isFinancialPeriodClose } from "../core/annualization";
import { selectPlayerPortfolioEarnings } from "./playerPortfolioEarnings";
import { getCountryDisplayName, normalizeCountryKey } from "@/lib/country";
import { resolvePlayerDisplayName } from "@/lib/playerResolution";

type NamedEntry = { id: string; name: string };
export interface TerritoryStatement extends GameDate {
  country: string;
  fromWeek: number;
  directCosts: number;
  placementReceipts: number;
  clientReceipts: number;
  discoveries: NamedEntry[];
  callbacks: NamedEntry[];
}

/** Attribute work to its original territory even after a player transfers or the office closes. */
export function closeTerritoryPeriod(state: GameState, date: GameDate, seasonLength: number): GameState {
  const f = state.finances;
  if (!f || f.careerPath !== "independent" || !isFinancialPeriodClose(date.week, seasonLength)) return state;
  const noticeId = `territory-period:${date.season}:${date.week}`;
  if (f.territoryStatements?.some(row => row.season === date.season && row.week === date.week)) return state;
  let fromWeek = date.week;
  while (fromWeek > 1 && !isFinancialPeriodClose(fromWeek - 1, seasonLength)) fromWeek--;
  const inPeriod = (d: GameDate) => d.season === date.season && d.week >= fromWeek && d.week <= date.week;
  const rows = new Map<string, TerritoryStatement>();
  function rowFor(country: string) {
    let row = rows.get(country);
    if (!row) {
      row = { ...date, fromWeek, country, directCosts: 0, placementReceipts: 0, clientReceipts: 0, discoveries: [], callbacks: [] };
      rows.set(country, row);
    }
    return row;
  }
  for (const office of f.satelliteOffices ?? []) {
    const country = normalizeCountryKey(office.region);
    if (country) rowFor(country);
  }

  const origins = new Map<string, GameDate & { country: string }>();
  function recordOrigin(id: string, countryId: string | undefined, d: GameDate) {
    const country = normalizeCountryKey(countryId);
    if (!country || d.season > date.season || (d.season === date.season && d.week > date.week)) return;
    const prior = origins.get(id);
    if (!prior || prior.season > d.season || (prior.season === d.season && prior.week > d.week))
      origins.set(id, { ...d, country });
  }
  for (const prior of f.territoryStatements ?? []) for (const person of prior.discoveries)
    recordOrigin(person.id, prior.country, prior);
  for (const source of f.staffWorkProducts ?? []) {
    const id = state.unsignedYouth?.[source.playerId]?.player.id ?? source.playerId;
    if (source.fixtureVisit?.firstAgencySighting) recordOrigin(id, source.coverageCountry, { season: source.createdSeason, week: source.createdWeek });
    else if (source.originatedOn) recordOrigin(id, source.coverageCountry, source.originatedOn);
  }
  const discoveryCountries = new Map<string, string>();
  for (const observation of Object.values(state.observations ?? {})) {
    const country = observation.regionalContext?.countryId ?? observation.situation?.countryId;
    const key = [observation.playerId, observation.season, observation.week].join("/");
    if (country && !discoveryCountries.has(key)) discoveryCountries.set(key, country);
  }
  for (const d of state.discoveryRecords ?? []) {
    const event = d.tournamentId && state.youthTournaments?.[d.tournamentId];
    const country = d.discoveryCountry || (event && event.country) || discoveryCountries.get([d.playerId, d.discoveredSeason, d.discoveredWeek].join("/"));
    recordOrigin(d.playerId, country, { season: d.discoveredSeason, week: d.discoveredWeek });
  }
  for (const [id, origin] of origins) {
    if (inPeriod(origin)) rowFor(origin.country).discoveries.push({ id, name: resolvePlayerDisplayName(state, id) });
  }
  function recordCallback(countryId: string | undefined, clubId: string, responded: GameDate) {
    const country = normalizeCountryKey(countryId);
    const club = state.clubs[clubId];
    if (!country || !club || !inPeriod(responded)) return;
    const row = rowFor(country);
    if (!row.callbacks.some(item => item.id === club.id)) row.callbacks.push({ id: club.id, name: club.name });
  }
  for (const decision of Object.values(state.clubDecisions ?? {})) {
    const id = state.scoutingCases?.[decision.caseId]?.playerId;
    if (id && decision.outcome !== "rejected") recordCallback(origins.get(state.unsignedYouth?.[id]?.player.id ?? id)?.country,
      decision.clubId, { season: decision.decidedSeason, week: decision.decidedWeek });
  }
  for (const introduction of Object.values(state.seniorIntroductions ?? {})) {
    if (introduction.status === "registered" && introduction.resolved)
      recordCallback(origins.get(introduction.playerId)?.country, introduction.clubId, introduction.resolved);
  }
  const costsByRef = new Map<string, string>();
  const incomeByRef = new Map<string, string>();
  for (const m of [...(f.goalkeeperMandateHistory ?? []), ...(f.goalkeeperMandate ? [f.goalkeeperMandate] : [])]) {
    if (m.advice && (m.callback || m.visits.some(v => v.purpose === "trial")))
      recordCallback(m.country, m.clubId, { season: m.season, week: m.advice.week });
    incomeByRef.set(m.id + "/assessment", m.country);
    for (const visit of m.visits) {
      costsByRef.set(visit.id + "/trip", visit.country);
      costsByRef.set("fixture-coverage:" + visit.id, visit.country);
      incomeByRef.set(visit.id + "/expenses-received", visit.country);
    }
  }
  for (const job of f.clientFieldwork ?? []) {
    if (job.visit?.ground.country) incomeByRef.set("fieldwork:" + job.id, job.visit.ground.country);
  }
  for (const event of Object.values(state.youthTournaments ?? {})) {
    costsByRef.set(`competition-visit:${event.id}:travel`, event.country);
    costsByRef.set(`competition-visit:${event.id}:organisation`, event.country);
  }
  const receipts = new Map<string, number>();
  for (const tx of f.transactions) {
    if (!inPeriod(tx)) continue;
    if (tx.amount > 0 && tx.referenceId) {
      receipts.set(tx.referenceId, tx.amount);
      const country = normalizeCountryKey(incomeByRef.get(tx.referenceId));
      if (country) rowFor(country).clientReceipts += tx.amount;
    }
    if (tx.amount >= 0) continue;
    if (tx.territoryCosts?.length) {
      for (const cost of tx.territoryCosts) {
        const country = normalizeCountryKey(cost.country);
        if (country) rowFor(country).directCosts += cost.amount;
      }
    } else {
      const event = tx.territoryEventId && state.youthTournaments?.[tx.territoryEventId];
      const country = normalizeCountryKey((event && event.country) || costsByRef.get(tx.referenceId ?? ""));
      if (country) rowFor(country).directCosts -= tx.amount;
    }
  }
  if (receipts.size && origins.size) {
    const counted = new Set<string>();
    for (const player of selectPlayerPortfolioEarnings(state, true).players) {
      const origin = origins.get(player.playerId);
      if (!origin) continue;
      for (const placement of player.placements) for (const payment of placement.payments ?? []) {
        if (counted.has(payment.referenceId) || receipts.get(payment.referenceId) !== payment.amount || !inPeriod(payment.date)) continue;
        counted.add(payment.referenceId);
        rowFor(origin.country).placementReceipts += payment.amount;
      }
    }
  }
  if (!rows.size) return state;
  const statements = [...rows.values()].sort((a, b) => a.country.localeCompare(b.country));
  const finances = { ...f, territoryStatements: [...(f.territoryStatements ?? []), ...statements] };
  const hasBusinessActivity = !!f.satelliteOffices?.length
    || statements.some(row => row.directCosts > 0 || row.placementReceipts > 0 || row.clientReceipts > 0);
  if (!hasBusinessActivity) return { ...state, finances };
  const body = statements.map(r => `${getCountryDisplayName(r.country)} · £${r.directCosts.toLocaleString("en-GB")} in direct costs, £${(r.placementReceipts + r.clientReceipts).toLocaleString("en-GB")} received. ${r.discoveries.length} discoveries and ${r.callbacks.length} clubs called back.`).join("\n");
  return { ...state, finances,
    inbox: [...state.inbox, { id: noticeId, season: state.currentSeason, week: state.currentWeek, type: "feedback", read: false,
      actionRequired: false, title: `Territory accounts · S${date.season} W${fromWeek}–${date.week}`,
      body: body + "\nOpen Agency → Territories for players, clubs and receipts." }] };
}
