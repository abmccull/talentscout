import { ATTRIBUTE_DOMAINS, type ClientAdviceInput, type ClientAdviceReceipt, type ClientFieldwork, type EyeTestMark, type GameState, type Observation, type PlayerAttribute, type RetainerContract } from "../core/types";
import { gameDateOrdinal } from "../core/gameDate";
import { adviceVisitKey, deliveredRetainerSources, paidFieldworkSources, reportVisitKeys } from "./clientAdviceHistory";
import { isFirsthandVisit } from "../scout/firsthandVisit";
import { getCommissionDisclosureRisk } from "../youth/caseWork";
import { canPitchPlacementReport } from "../youth/placementOffers";
import { conflictsWithGoalkeeperFirstCall } from "./goalkeeperFirstCall";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { normalizeCountryKey } from "@/lib/country";
import { ensureClientRelationship } from "./clientRelationships";
import { isValidYouthRetainerBrief } from "./retainerBriefs";
import { recordRetainerDelivery } from "./retainers";
import { commissionVisitEvidence, isCommissionVisitSource } from "./clientCoverage";

type Citation = ClientAdviceReceipt["citations"][number];
const human = (value: string) => value.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
const today = (state: GameState) => ({ season: state.currentSeason, week: state.currentWeek });
const subjects = (job: ClientFieldwork) => job.comparisonPlayerId ? [job.playerId, job.comparisonPlayerId] : [job.playerId];
const canonical = (state: GameState, id: string) => state.unsignedYouth?.[id]?.player.id ?? id;

function ownCitation(obs: Observation, playerId: string, marks?: Map<string, EyeTestMark>, priorities?: PlayerAttribute[]): Citation | undefined {
  if (!isFirsthandVisit(obs)) return;
  const moments = (obs.flaggedMoments ?? []).filter(item => ATTRIBUTE_DOMAINS[item.attribute] && ATTRIBUTE_DOMAINS[item.attribute] !== "hidden" && item.description?.trim());
  const readings = (obs.attributeReadings ?? []).filter(item => ATTRIBUTE_DOMAINS[item.attribute] && ATTRIBUTE_DOMAINS[item.attribute] !== "hidden"
    && Number.isFinite(item.perceivedValue) && item.perceivedValue >= 1 && item.perceivedValue <= 20 && item.confidence >= 0.25);
  const supported = (obs.eyeTestMarkIds ?? []).flatMap(id => {
    const mark = marks?.get(id);
    return mark && mark.playerId === playerId && !mark.contextual && mark.interpretation !== "noConclusion"
      && mark.supported.includes(mark.interpretation) ? [mark] : [];
  });
  const attributes = [...new Set([...moments, ...readings].map(item => item.attribute))];
  for (const mark of supported) {
    if (mark.interpretation === "decisionMaking") attributes.push("decisionMaking");
    if (mark.interpretation === "offBallMovement") attributes.push("offTheBall");
  }
  const roleMoment = moments.find(item => priorities?.includes(item.attribute));
  const roleReading = readings.find(item => priorities?.includes(item.attribute));
  const moment = roleMoment ?? (!roleReading ? moments[0] : undefined);
  const reading = roleReading ?? readings[0];
  const supportedMark = supported[0]?.description ?? (obs.firsthandSkills?.length && obs.eyeTestMarkIds?.length
    ? "Retained action from your marked watch" : undefined);
  const estimate = reading && (reading.rangeLow !== undefined && reading.rangeHigh !== undefined
    ? `${reading.rangeLow}–${reading.rangeHigh}` : String(reading.perceivedValue));
  const detail = moment?.description ?? (reading ? `${human(reading.attribute)} estimated at ${estimate}/20`
    : supportedMark);
  if (!detail) return;
  return { id: obs.id, playerId, sourceId: adviceVisitKey(obs), attributes,
    label: `Your ${human(obs.context)} · S${obs.season} W${obs.week} · ${detail}` };
}

/** Only recorded sources belonging to the named candidates are available to sign. A private grade is not a source. */
export function clientAdviceEvidence(state: GameState, job: ClientFieldwork): Citation[] {
  if (!job.question || job.status !== "active") return [];
  const allowed = new Set(subjects(job));
  const now = gameDateOrdinal(today(state));
  const citations: Citation[] = [];
  let markIndex: Map<string, EyeTestMark> | undefined;
  for (const obs of Object.values(state.observations ?? {})) {
    const playerId = canonical(state, obs.playerId);
    if (!allowed.has(playerId) || obs.scoutId !== state.scout.id || gameDateOrdinal(obs) > now
      || (job.question.evidenceRule === "commissionVisit" && !isCommissionVisitSource(state, job, obs.id))) continue;
    if (obs.eyeTestMarkIds?.length && !markIndex) {
      markIndex = new Map();
      for (const entry of Object.values(state.reflectionJournal ?? {})) {
        for (const mark of entry.eyeTestMarks ?? []) if (allowed.has(mark.playerId)) markIndex.set(mark.id, mark);
      }
    }
    const citation = ownCitation(obs, playerId, markIndex, job.question.roleAttributes);
    if (citation) citations.push(citation);
  }
  citations.push(...commissionVisitEvidence(state, job));
  return citations;
}

function currentPlayer(state: GameState, id: string) {
  const entity = resolvePlayerEntity(state, canonical(state, id));
  return entity && !entity.isRetired && !entity.unsignedYouth?.placed ? entity : undefined;
}

function fitsCountry(state: GameState, entity: NonNullable<ReturnType<typeof currentPlayer>>, country?: string) {
  if (!country) return true;
  const key = normalizeCountryKey(country);
  const club = state.clubs[entity.player.clubId];
  const location = entity.unsignedYouth?.country ?? (club && state.leagues?.[club.leagueId]?.country);
  return Boolean(key) && key === normalizeCountryKey(location);
}

function sourceConflicts(state: GameState, job: ClientFieldwork, rows: Citation[]) {
  return Object.values(state.reports ?? {}).some(report => {
    const citations = rows.filter(row => canonical(state, report.playerId) === row.playerId);
    if (!citations.length) return false;
    const sources = reportVisitKeys(state, report);
    return citations.some(row => sources.has(row.sourceId)) && !canPitchPlacementReport(state, report, job.clubId);
  });
}

type Assessment = { error: string } | { rows: Citation[]; quality: number };

function assess(state: GameState, job: ClientFieldwork | undefined, input: ClientAdviceInput): Assessment {
  const f = state.finances;
  const now = gameDateOrdinal(today(state));
  if (!job?.question || !f || job.status !== "active" || state.scout.careerPath === "club" || f.careerPath === "club"
    || !state.clubs[job.clubId] || f.blacklistedClubs?.includes(job.clubId)
    || now < gameDateOrdinal(job.opened) || now > gameDateOrdinal(job.due)
    || !Number.isFinite(job.fee) || job.fee <= 0 || f.transactions.some(tx => tx.referenceId === "fieldwork:" + job.id)) {
    return { error: "This commission is unavailable." };
  }
  const ids = subjects(job);
  if (!input || !ids.includes(input.playerId) || !["invite", "watchAgain", "pass", "insufficient"].includes(input.decision)
    || !Array.isArray(input.observationIds)
    || new Set(input.observationIds).size !== input.observationIds.length) return { error: "Choose a valid decision and its sources." };
  // No candidate information is disclosed or billed by returning an unanswered question.
  if (input.decision === "insufficient") return input.retainerContractId
    ? { error: "A retainer requires supported advice." } : { rows: [], quality: 0 };
  const evidence = new Map(clientAdviceEvidence(state, job).map(row => [row.id, row]));
  const rows = input.observationIds.flatMap(id => evidence.get(id) ?? []);
  if (rows.length !== input.observationIds.length) return { error: "One of those sources is unavailable for this commission." };
  for (const id of ids) {
    const entity = currentPlayer(state, id);
    if (!entity || entity.player.clubId === job.clubId || entity.player.contractClubId === job.clubId
      || entity.player.age > job.question.maxAge || (job.question.positions.length && !job.question.positions.includes(entity.player.position))
      || !fitsCountry(state, entity, job.question.country)) return { error: "The prospect is no longer eligible for the agreed brief." };
    if (conflictsWithGoalkeeperFirstCall(state,id,job.clubId)) return {error:"Another club has first call on recommendations for this position."};
    if (getCommissionDisclosureRisk(state, id, job.clubId)) return { error: "A confidentiality commitment protects this candidate." };
    const forPlayer = rows.filter(row => row.playerId === id);
    if (!forPlayer.length) return { error: ids.length > 1 ? "Cite a retained observation for each candidate." : "Cite a retained observation or a completed staff visit." };
    const previous = paidFieldworkSources(state, id);
    for (const key of deliveredRetainerSources(state, id, job.clubId)) previous.add(key);
    if (!forPlayer.some(row => !previous.has(row.sourceId))) {
      return { error: "This player’s evidence has already been paid for. Cite a fresh visit." };
    }
  }
  if (job.verifyingFrom && !rows.some(row => {
    const obs = state.observations[row.id];
    return row.playerId === job.playerId && obs?.scoutId === state.scout.id && gameDateOrdinal(obs) > gameDateOrdinal(job.verifyingFrom!);
  })) return { error: "Cite the later personal watch you agreed to make." };
  const priorities = job.question.roleAttributes;
  if (priorities?.length && !rows.some(row => row.attributes?.some(attr => priorities.includes(attr)))) {
    return { error: "The role question needs a retained reading of at least one of these attributes: " + priorities.map(human).join(", ") + "." };
  }
  if (ids.length === 1 && new Set(rows.map(row => row.sourceId)).size < job.question.minimumSources) {
    return { error: "The trial coordinator needs evidence from two independent watches." };
  }
  if (sourceConflicts(state, job, rows)) return { error: "An agreed audience or exclusive buyer protects one of these sources." };
  // One documented reading supports initial advice. A premium-quality service requires corroborating visits.
  const depth = Math.min(...ids.map(id => new Set(rows.filter(row => row.playerId === id).map(row => row.sourceId)).size));
  return { rows, quality: Math.min(85, 58 + (depth - 1) * 12) };
}

function matchingRetainers(state: GameState, job: ClientFieldwork, playerId: string, quality: number): RetainerContract[] {
  const entity = currentPlayer(state, playerId);
  if (!entity || !quality) return [];
  return (state.finances?.retainerContracts ?? []).filter(contract => {
    const { brief } = contract;
    return contract.clubId === job.clubId && contract.status === "active" && isValidYouthRetainerBrief(brief)
      && contract.reportsDeliveredThisMonth < contract.requiredReportsPerMonth
      && !contract.deliveredReportIds?.includes("advice:" + job.id)
      && (contract.startWeek === undefined || contract.startSeason === undefined || gameDateOrdinal({ season: contract.startSeason, week: contract.startWeek }) <= gameDateOrdinal(today(state)))
      && quality >= brief.minimumReportQuality && brief.targetPositions.includes(entity.player.position)
      && entity.player.age >= brief.ageRange[0] && entity.player.age <= brief.ageRange[1] && fitsCountry(state, entity, brief.country);
  });
}

export function qualifyingAdviceRetainers(state: GameState, jobId: string, input: ClientAdviceInput): RetainerContract[] {
  const job = state.finances?.clientFieldwork?.find(item => item.id === jobId);
  const assessment = assess(state, job, input);
  return job && !("error" in assessment) ? matchingRetainers(state, job, input.playerId, assessment.quality) : [];
}

export function clientAdviceRestriction(state: GameState, jobId: string, input: ClientAdviceInput): string | undefined {
  const job = state.finances?.clientFieldwork?.find(item => item.id === jobId);
  const assessment = assess(state, job, input);
  if ("error" in assessment) return assessment.error;
  if (job && input.retainerContractId && !matchingRetainers(state, job, input.playerId, assessment.quality).some(item => item.id === input.retainerContractId)) {
    return "This advice does not meet that retainer’s open brief.";
  }
}

export function settleClientAdvice(state: GameState, job: ClientFieldwork, input: ClientAdviceInput): GameState {
  const f = state.finances!;
  const assessment = assess(state, job, input);
  if ("error" in assessment) return state;
  const { rows, quality } = assessment;
  if (input.retainerContractId && !matchingRetainers(state, job, input.playerId, quality).some(item => item.id === input.retainerContractId)) return state;
  const date = today(state);
  const person = currentPlayer(state, input.playerId)?.player;
  const name = person ? person.firstName + " " + person.lastName : "this player";
  const actions = {
    invite: ["trialConsideration", `We’ll put ${name} forward for trial consideration. We’ll ask about availability before an invitation.`],
    watchAgain: ["anotherWatch", `We’ll keep ${name} on our list and ask for a fresh look before committing a trial place.`],
    pass: ["seekAlternative", job.comparisonPlayerId ? "We’ll pass on both for this opening. Bring us a different candidate." : `We’ll move on from ${name} for this opening and look at alternatives.`],
    insufficient: ["closedWithoutOpinion", "Thanks for identifying the gap. We’ll leave this question open internally and close the commission without a fee."],
  } as const;
  const [nextStep, clientResponse] = actions[input.decision];
  const feePaid = input.decision === "insufficient" ? 0 : job.fee;
  const advice: ClientAdviceReceipt = { decision: input.decision, playerId: input.playerId,
    observationIds: rows.map(row => row.id), sourceIds: [...new Set(rows.map(row => row.sourceId))],
    citations: rows, date, feePaid, qualityScore: quality, nextStep, retainerContractId: input.retainerContractId };
  let finances = f;
  if (feePaid) {
    const credited = input.retainerContractId ? recordRetainerDelivery(f, job.clubId, { id: "advice:" + job.id, qualityScore: quality }, person, input.retainerContractId) : f;
    const ledger = ensureClientRelationship(credited, job.clubId, date.week, date.season);
    const creditedVisit = job.staffNote?.employeeId && commissionVisitEvidence(state, job).some(note => rows.some(row => row.id === note.id));
    finances = { ...ledger, balance: ledger.balance + feePaid, consultingRevenue: ledger.consultingRevenue + feePaid,
      transactions: [...ledger.transactions, { ...date, amount: feePaid, category: "clientRevenue", counterpartyId: job.clubId,
        referenceId: "fieldwork:" + job.id, description: "Client scouting advice",
        ...(creditedVisit ? { employeeCredit: { employeeId: job.staffNote!.employeeId!, kind: "clientFee",
          label: "Paid advice using the employee’s visit to " + name } } : {}) }],
      clientRelationships: ledger.clientRelationships.map(client => client.clubId === job.clubId ? { ...client,
        totalRevenue: client.totalRevenue + feePaid, totalReportsDelivered: client.totalReportsDelivered + 1,
        satisfaction: Math.min(100, client.satisfaction + (quality >= 70 ? 7 : 5)), status: "active",
        lastInteractionWeek: date.week, lastInteractionSeason: date.season } : client) };
  }
  return { ...state, finances: { ...finances, clientFieldwork: f.clientFieldwork!.map(item => item.id === job.id
    ? { ...item, status: feePaid ? "delivered" : "withdrawn", closed: date, clientResponse, advice } : item) } };
}
