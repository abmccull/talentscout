import { careerAttemptIdOf, isCareerAttemptId } from "@/engine/career/careerAttempt";
import { restoreConfirmedFieldNotes } from "@/engine/fieldwork/confirmedNotes";
import { reconcileSavedYouthOpportunities } from "./migrations/youthOpportunities";
import { validateFieldworkSave } from "./fieldworkSaveValidation";
import { validSettledBidArchive } from "@/engine/finance/settledBids";
import { isPackedSeasonRating } from "@/engine/players/seasonRatings";
import { isValidLoanWageArchiveState } from "@/engine/world/loanWageArchive";
import { isValidArchivedSeasonSnapshots } from "@/engine/world/archivedSeasonSnapshots";
import { isValidArchivedObservationText } from "@/engine/observation/archivedSituationText";
import { isValidArchivedDecisionEvidence } from "@/engine/reports/archivedDecisionEvidence";
import { readObservationSnapshot, type ObservationSaveSnapshot } from "./observationSaveSnapshot";
import { WATCHLIST_TAGS } from "@/engine/core/types";
import { validPrivateRatingBook } from "@/types/privateProspectRating";
import { FOLLOW_UP_QUESTIONS, validFollowUpQuestions, validFollowUpWatchHistory } from "@/engine/observation/watchQuestionDefinitions";
import { validTrialComparisons } from "@/engine/finance/trialComparisonRecords";
import { validTrialEnquiries } from "@/engine/finance/trialEnquiryRecords";
import { validReputationJournal } from "@/engine/career/reputationJournalValidation";
import { validVerifiedScoutFinds } from "@/engine/core/types/discovery";
import { validUrgentAssessment } from "@/engine/core/types/urgentAssessment";
import { validProspectBacking } from "@/engine/reports/prospectBackingRecords";
import { isTrialReturnReceipt } from "@/engine/finance/trialReturnReceiptTypes";
import { isPlacementFollowThroughBook } from "@/engine/finance/placementFollowThroughValidation";
import { ALL_POSITIONS } from "@/engine/core/types/player";
import { getSeasonLength } from "@/engine/core/gameDate";
import { reconcileScenarioAuthority } from "@/engine/scenarios/scenarioAuthority";
import { captureLegacyPlacementMandates } from "@/engine/youth/placementOffers";
import { closeOrphanedWorldConditionArcDecisions, reconcileWorldConditionArcDecisions } from "@/engine/world/worldConditionArcs";
import { RUN_MANIFEST_VERSION, validateRunManifest } from "@/engine/run";
import { unpackRatingState } from "../../electron/save-rating-codec";
import type { GameState } from "@/engine/core/types";
import { createSaveEnvelope, assertSaveSchemaVersion, assertSaveStateSchema, migrateSaveEnvelope, SaveMigrationError, type SaveEnvelope } from "./saveEnvelope";
import { gunzipBytes } from "./saveCompression";
import { areEquivalentSaveMetadata, areEquivalentSaveStates } from "./saveStateComparison";
import { encodeSaveStateDirect } from "./saveStateEncoding";
import type { PlayerExperienceRecord } from "./playerExperience";

export interface SaveRecord extends SaveEnvelope<GameState> {
  slot: number; // 0 = autosave, 1-5 = manual saves
  name: string;
  season: number;
  week: number;
  scoutName: string;
  specialization: string;
  reputation: number;
  /** Monotonic local journal revision. Legacy and cloud records may omit it. */
  storageRevision?: number;
}

export type StoredSaveRecord = Omit<SaveRecord, "state"> & { compressedState: Uint8Array; logicalBytes: number; headToken?: string; fieldworkSlot?: number };
export const MAX_MANUAL_SLOTS = 5;

export function createSaveRecord(
  slot: number,
  name: string,
  persistedState: GameState,
  savedAt = Date.now(),
  playerExperience?: PlayerExperienceRecord,
): SaveRecord {
  // This clone is owned by the persistence boundary. Keeping the timestamp
  // here makes `lastSaved` truthful for direct DB callers as well as the UI.
  persistedState.lastSaved = savedAt;
  const envelope = createSaveEnvelope(persistedState, savedAt, playerExperience);
  return {
    ...envelope,
    slot,
    name,
    season: persistedState.currentSeason,
    week: persistedState.currentWeek,
    scoutName: `${persistedState.scout.firstName} ${persistedState.scout.lastName}`,
    specialization: persistedState.scout.primarySpecialization,
    reputation: persistedState.scout.reputation,
    state: persistedState,
  };
}

export async function decodeSave(raw: StoredSaveRecord): Promise<SaveRecord> {
  assertSaveSchemaVersion(raw.schemaVersion);
  if (!(raw.compressedState instanceof Uint8Array) || !Number.isSafeInteger(raw.logicalBytes) || raw.logicalBytes < 1) {
    throw new SaveMigrationError("CORRUPT_SAVE", "Invalid compressed save payload.");
  }
  const { compressedState, logicalBytes, headToken: _headToken, fieldworkSlot: _key, ...metadata } = raw;
  const bytes = await gunzipBytes(compressedState, logicalBytes);
  if (bytes.length !== logicalBytes) throw new SaveMigrationError("CORRUPT_SAVE", "The save length does not match its metadata.");
  // JSON.parse owns the entire tree. Preserve validation and normalization without
  // copying a mature career a second time just to read or journal it.
  return normalizeSaveRecord({ ...metadata, state: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) }, true);
}

export function recordsHaveEquivalentPersistentContent(
  current: SaveRecord,
  candidate: SaveRecord,
): boolean {
  return current.name === candidate.name
    && current.schemaVersion === candidate.schemaVersion
    && current.rulesVersion === candidate.rulesVersion
    && current.buildVersion === candidate.buildVersion
    && areEquivalentSaveMetadata(current.playerExperience, candidate.playerExperience)
    && areEquivalentSaveStates(current.state, candidate.state);
}

/** Validate a supported career record and derive its display metadata from the career. */
export function migrateSaveRecord(raw: unknown): SaveRecord {
  return normalizeSaveRecord(raw, false);
}

function normalizeSaveRecord(raw: unknown, ownsData: boolean): SaveRecord {
  const envelope = migrateSaveEnvelope(raw);
  const requiredMetadata = [
    "slot",
    "name",
    "season",
    "week",
    "scoutName",
    "specialization",
    "reputation",
  ] as const;

  for (const key of requiredMetadata) {
    if (!(key in envelope)) {
      throw new SaveMigrationError("CORRUPT_SAVE", `Invalid save data: missing record metadata ${key}`);
    }
  }

  const record = envelope as unknown as SaveRecord;
  if (!Number.isInteger(record.slot) || record.slot < 0 || record.slot > MAX_MANUAL_SLOTS) {
    throw new SaveMigrationError("CORRUPT_SAVE", "Invalid save data: slot must be between 0 and 5");
  }
  if (typeof record.name !== "string" || record.name.length === 0) {
    throw new SaveMigrationError("CORRUPT_SAVE", "Invalid save data: missing save name");
  }
  if (!Number.isInteger(record.season) || record.season < 1) {
    throw new SaveMigrationError("CORRUPT_SAVE", "Invalid save data: season must be a positive integer");
  }
  if (!Number.isInteger(record.week) || record.week < 1) {
    throw new SaveMigrationError("CORRUPT_SAVE", "Invalid save data: week must be a positive integer");
  }
  if (typeof record.scoutName !== "string" || record.scoutName.length === 0) {
    throw new SaveMigrationError("CORRUPT_SAVE", "Invalid save data: missing scout name");
  }
  if (
    typeof record.specialization !== "string" ||
    !["youth", "firstTeam", "regional", "data"].includes(record.specialization)
  ) {
    throw new SaveMigrationError("CORRUPT_SAVE", "Invalid save data: unsupported specialization");
  }
  if (typeof record.reputation !== "number" || !Number.isFinite(record.reputation)) {
    throw new SaveMigrationError("CORRUPT_SAVE", "Invalid save data: reputation must be finite");
  }
  if (
    record.storageRevision !== undefined
    && (!Number.isInteger(record.storageRevision) || record.storageRevision < 0)
  ) {
    throw new SaveMigrationError("CORRUPT_SAVE", "Invalid save data: storageRevision must be a non-negative integer");
  }

  const state = normalizeSaveState(record.state, ownsData, record.schemaVersion);
  return {
    ...record,
    season: state.currentSeason,
    week: state.currentWeek,
    scoutName: `${state.scout.firstName} ${state.scout.lastName}`,
    specialization: state.scout.primarySpecialization,
    reputation: state.scout.reputation,
    state,
  };
}

const recordFields = [
  "scout", "runManifest", "schedule", "leagues", "clubs", "players", "fixtures",
  "observations", "reports", "reportWorkItems", "scoutingCases", "reportDeliveries",
  "clubDecisions", "youthRecruitmentBriefs", "recommendationReviews", "contacts",
  "npcScouts", "npcReports", "npcDelegations", "territories", "eventDirector",
  "consequenceState", "rivalScouts", "rivalOrganizationState", "managerProfiles",
  "contactIntel", "unsignedYouth", "placementReports", "reflectionJournal", "legacyScore",
  "subRegions", "youthTournaments", "retiredPlayers", "systemFitCache", "statisticalProfiles",
  "analystReports", "regionalKnowledge", "matchRatings", "disciplinaryRecords", "freeAgentPool",
] as const satisfies readonly (keyof GameState)[];
const listFields = [
  "countries", "jobOffers", "performanceReviews", "inbox", "narrativeEvents", "activeStorylines",
  "unlockedTools", "seasonEvents", "completedScenarioIds", "discoveryRecords", "performanceHistory",
  "playedFixtures", "completedInteractiveSessions", "watchlist", "gutFeelings", "alumniRecords",
  "internationalAssignments", "retiredPlayerIds", "playerMovementHistory", "managerDirectives",
  "clubResponses", "transferRecords", "predictions", "dataAnalysts", "anomalyFlags", "eventChains",
  "activeNegotiations", "rivalActivities", "boardReactions", "satisfactionHistory", "freeAgentNegotiations",
] as const satisfies readonly (keyof GameState)[];

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validPlacementSupport(pitch: unknown): boolean {
  if (!isObjectRecord(pitch) || pitch.supportCommitment === undefined) return true;
  const promise = pitch.supportCommitment;
  const date = (v: unknown): v is { week: number; season: number } => isObjectRecord(v)
    && Number.isSafeInteger(v.week) && Number(v.week) > 0 && Number(v.week) < 1000
    && Number.isSafeInteger(v.season) && Number(v.season) > 0;
  if (!isObjectRecord(promise) || pitch.clubResponse !== "accepted"
    || !["educationPlan", "playingPathway", "familySupport"].includes(String(promise.condition))
    || typeof promise.playerId !== "string" || !promise.playerId || !date(promise.acceptedAt) || !date(promise.dueAt)
    || promise.dueAt.season < promise.acceptedAt.season || promise.dueAt.season > promise.acceptedAt.season + 1
    || (promise.dueAt.season === promise.acceptedAt.season && promise.dueAt.week < promise.acceptedAt.week)
    || (promise.preAcceptanceObservationIds !== undefined && (!Array.isArray(promise.preAcceptanceObservationIds)
      || promise.preAcceptanceObservationIds.some(id => typeof id !== "string")))
    || (promise.reminderSent !== undefined && typeof promise.reminderSent !== "boolean")) return false;
  if (promise.status === "open") return promise.resolvedAt === undefined && promise.evidenceId === undefined;
  return date(promise.resolvedAt) && (promise.status === "fulfilled"
    ? typeof promise.evidenceId === "string" && !!promise.evidenceId
    : promise.status === "missed" && promise.evidenceId === undefined);
}

function validPassBook(value: unknown): boolean {
  const date = (v: unknown): v is Record<string, unknown> => isObjectRecord(v)
    && Number.isSafeInteger(v.season) && Number(v.season) > 0 && Number.isSafeInteger(v.week) && Number(v.week) > 0;
  return isObjectRecord(value) && Object.entries(value).every(([id, row]) => {
    if (!id || !isObjectRecord(row)) return false;
    const { passed, handled, callbackPassId } = row;
    if (callbackPassId !== undefined && typeof callbackPassId !== "string") return false;
    if (passed !== undefined && (!date(passed)
      || passed.note !== undefined && (typeof passed.note !== "string" || passed.note.length > 2000)
      || passed.journalId !== undefined && typeof passed.journalId !== "string"
      || passed.priorReportId !== undefined && typeof passed.priorReportId !== "string"
      || passed.position !== undefined && !ALL_POSITIONS.some(p => p === passed.position))) return false;
    if (handled !== undefined && (!date(handled) || typeof handled.passId !== "string" || typeof handled.changeKey !== "string"
      || (handled.choice !== "track" && handled.choice !== "stand"))) return false;
    return !!(passed || handled || callbackPassId);
  });
}

function invalidState(reason: string): never {
  throw new SaveMigrationError("CORRUPT_SAVE", `Invalid save data: ${reason}`);
}

/** Validate an already-decoded v5 state and give the caller a private copy. */
export function migrateSaveState(raw: unknown): GameState {
  return normalizeSaveState(raw, false);
}

function normalizeSaveState(raw: unknown, ownsData: boolean, schemaVersion?: number): GameState {
  try {
    raw = unpackRatingState(raw);
  } catch {
    return invalidState("invalid compressed match ratings");
  }
  if (schemaVersion !== undefined) assertSaveStateSchema(schemaVersion, raw);
  if (!isObjectRecord(raw)) return invalidState("expected an object game state");
  if (!Number.isInteger(raw.currentSeason) || (raw.currentSeason as number) < 1
    || !Number.isInteger(raw.currentWeek) || (raw.currentWeek as number) < 1) {
    return invalidState("currentSeason and currentWeek must be positive integers");
  }
  if (!isObjectRecord(raw.scout)) return invalidState("scout must be an object");
  if (typeof raw.seed !== "string" || !raw.seed.trim()) return invalidState("missing simulation seed");
  for (const key of recordFields) {
    if (!isObjectRecord(raw[key])) return invalidState(`expected object ${key}`);
  }
  for (const key of listFields) {
    if (!Array.isArray(raw[key])) return invalidState(`expected array ${key}`);
  }
  const state = raw as unknown as GameState;
  if (!isValidLoanWageArchiveState(state)) return invalidState("invalid archived loan wage obligation");
  if (!isValidArchivedDecisionEvidence(state.reports)) return invalidState("invalid archived decision evidence");
  if (!isValidArchivedSeasonSnapshots(state.worldHistory)) return invalidState("invalid archived world history snapshot");
  if (!isValidArchivedObservationText(state.observations, state.archivedObservationText)) {
    return invalidState("invalid archived observation text");
  }
  for (const player of [...Object.values(state.players), ...Object.values(state.retiredPlayers),
    ...Object.values(state.unsignedYouth).map(youth => youth?.player)]) {
    const ratings = player?.seasonRatings;
    if (Array.isArray(ratings) && ratings.some(row => Array.isArray(row) && !isPackedSeasonRating(row))) {
      return invalidState("invalid archived season rating");
    }
  }
  if (!Object.values(state.placementReports).every(validPlacementSupport)) return invalidState("invalid placement support commitment");
  const reportListings = state.finances?.reportListings;
  if (reportListings !== undefined && !Array.isArray(reportListings)) return invalidState("expected array reportListings");
  for (const listing of reportListings ?? []) {
    if (listing?.settledBidArchive && listing.settledBidArchive.version > 1) {
      throw new SaveMigrationError("FUTURE_VERSION", "This report bid archive was created by a newer game version.");
    }
    if (listing?.settledBidArchive !== undefined && !validSettledBidArchive(listing)) {
      return invalidState("invalid archived report bids");
    }
  }
  validateFieldworkSave(state);
  const watch = state.activeFixtureWatch;
  if (watch !== undefined && (!isObjectRecord(watch) || typeof watch.fixtureId !== "string"
    || !Number.isInteger(watch.currentPhase) || watch.currentPhase < 0 || !Array.isArray(watch.focusSelections)
    || watch.focusSelections.length > 3 || watch.focusSelections.some(focus => !isObjectRecord(focus)
      || typeof focus.playerId !== "string" || !["technical","physical","mental","tactical","general"].includes(focus.lens)
      || !Array.isArray(focus.phases) || focus.phases.some(i => !Number.isInteger(i) || i < 0 || i > watch.currentPhase)))) {
    return invalidState("invalid match watch");
  }
  if (!state.countries.length || !state.countries.every((country) => typeof country === "string" && country.length > 0)) {
    return invalidState("invalid country list");
  }
  if (!["casual", "normal", "hard", "ironman"].includes(state.difficulty)) return invalidState("invalid difficulty");
  if (state.careerAttemptId !== undefined && !isCareerAttemptId(state.careerAttemptId)) {
    return invalidState("invalid career attempt identity");
  }
  if (state.difficulty === "ironman" && state.careerAttemptId === undefined
    && (!Number.isSafeInteger(state.createdAt) || state.createdAt < 0)) {
    return invalidState("missing legacy Ironman career creation date");
  }
  const scout = state.scout;
  if (raw.regionalYouthCountries !== undefined && (!isObjectRecord(raw.regionalYouthCountries)
    || Object.entries(raw.regionalYouthCountries).some(([key, profile]) => {
      if (!isObjectRecord(profile) || profile.key !== key || typeof profile.name !== "string"
        || typeof profile.nativeNationality !== "string" || !isObjectRecord(profile.nativeNamePool)) return true;
      return [profile.nativeNamePool.firstNames, profile.nativeNamePool.lastNames].some(names =>
        !Array.isArray(names) || !names.length || !names.every(name => typeof name === "string" && name.trim()));
    }))) return invalidState("invalid youth country name pool");
  if (typeof scout.id !== "string" || !scout.id || typeof scout.firstName !== "string" || !scout.firstName.trim()
    || typeof scout.lastName !== "string" || !scout.lastName.trim()
    || !["youth", "firstTeam", "data", "regional"].includes(scout.primarySpecialization)
    || !Number.isFinite(scout.reputation) || !isObjectRecord(scout.skills)) {
    return invalidState("invalid scout identity or skills");
  }
  if (scout.reputationJournal !== undefined && !validReputationJournal(scout.reputationJournal)) return invalidState("invalid reputation journal");
  if (scout.verifiedFinds !== undefined && !validVerifiedScoutFinds(scout.verifiedFinds, scout.id)) return invalidState("invalid credited discoveries");
  if ("assistantScouts" in raw) return invalidState("obsolete staff roster");
  if (raw.fieldworkPlans !== undefined && (!Array.isArray(raw.fieldworkPlans) || raw.fieldworkPlans.some(plan =>
    !isObjectRecord(plan) || typeof plan.sessionId !== "string" || !isObjectRecord(plan.activity)
    || !["followUpSession", "watchVideo", "study"].includes(String(plan.activity.type))
    || plan.activity.slots !== 1 || typeof plan.activity.description !== "string"))) return invalidState("invalid fieldwork planner options");
  if (raw.fieldVisitRosters !== undefined && (!isObjectRecord(raw.fieldVisitRosters)
    || Object.entries(raw.fieldVisitRosters).some(([id, visit]) =>
      !isObjectRecord(visit) || visit.id !== id || typeof visit.activityInstanceId !== "string"
      || typeof visit.activityType !== "string" || typeof visit.groundName !== "string"
      || !Number.isInteger(visit.week) || !Number.isInteger(visit.season)
      || typeof visit.day !== "number" || !Number.isInteger(visit.day) || visit.day < 0 || visit.day > 6
      || !Array.isArray(visit.playerIds) || visit.playerIds.some((playerId) => typeof playerId !== "string" || !playerId)))) {
    return invalidState("invalid field visit roster");
  }
  if (raw.watchlistNotes !== undefined && (!isObjectRecord(raw.watchlistNotes)
    || Object.values(raw.watchlistNotes).some((note) => typeof note !== "string" || note.length > 2000))) {
    return invalidState("invalid watchlist note");
  }
  if (raw.followUpQuestions !== undefined && !validFollowUpQuestions(raw.followUpQuestions)) return invalidState("invalid follow-up questions");
  if (raw.followUpWatchHistory !== undefined && !validFollowUpWatchHistory(raw.followUpWatchHistory)) return invalidState("invalid return watch history");
  if (raw.trialEnquiries !== undefined && !validTrialEnquiries(raw.trialEnquiries)) return invalidState("invalid trial enquiries");
  if (raw.trialComparisons !== undefined && !validTrialComparisons(raw.trialComparisons)) return invalidState("invalid trial comparisons");
  if (raw.urgentAssessment !== undefined && !validUrgentAssessment(raw.urgentAssessment)) return invalidState("invalid urgent assessment");
  if (raw.prospectBacking !== undefined && !validProspectBacking(raw.prospectBacking)) return invalidState("invalid prospect follow-up");
  if (Array.isArray(state.schedule.activities) && state.schedule.activities.some(activity => {
    if (!activity || activity.backingWatch === undefined) return false;
    const visit = activity.backingWatch;
    return activity.type !== "attendMatch" || !activity.watchQuestionPlayerId ||
      !isObjectRecord(visit) || typeof visit.caseId !== "string" || !visit.caseId ||
      typeof visit.clubId !== "string" || !visit.clubId || !Object.hasOwn(FOLLOW_UP_QUESTIONS, visit.question);
  })) return invalidState("invalid booked prospect follow-up");
  if (Object.values(state.youthRecruitmentBriefs).some(brief => {
    const choice = brief?.employerChoice;
    return choice?.returnEvidence !== undefined && !isTrialReturnReceipt(choice.returnEvidence, choice.playerId);
  })) return invalidState("invalid academy return evidence");
  if (raw.placementFollowThrough !== undefined && !isPlacementFollowThroughBook(raw.placementFollowThrough)) return invalidState("invalid placement follow-through");
  if (raw.prospectPassBook !== undefined && !validPassBook(raw.prospectPassBook)) {
    return invalidState("invalid prospect pass book");
  }
  if (raw.privateProspectRatings !== undefined && !validPrivateRatingBook(raw.privateProspectRatings)) {
    return invalidState("invalid private prospect ratings");
  }
  if (raw.watchlistTags !== undefined && (!isObjectRecord(raw.watchlistTags)
    || Object.values(raw.watchlistTags).some((tag) => !WATCHLIST_TAGS.some((allowed) => allowed === tag)))) {
    return invalidState("invalid watchlist tag");
  }
  if (raw.shadowSquad !== undefined && (!isObjectRecord(raw.shadowSquad)
    || Object.entries(raw.shadowSquad).some(([position, choices]) => !ALL_POSITIONS.some((p) => p === position)
      || !isObjectRecord(choices) || Object.entries(choices).some(([slot, id]) =>
        (slot !== "firstChoice" && slot !== "cover") || typeof id !== "string" || !id)))) {
    return invalidState("invalid shadow squad");
  }
  if (state.careerEraDirectorState !== undefined && (!isObjectRecord(state.careerEraDirectorState) || state.careerEraDirectorState.version !== 1)) {
    return invalidState("unsupported career era state");
  }
  if (state.finances !== undefined && (!isObjectRecord(state.finances) || !Array.isArray(state.finances.employees)
    || !Array.isArray(state.finances.transactions) || !Number.isFinite(state.finances.balance))) {
    return invalidState("invalid agency roster or financial ledger");
  }
  const manifest = state.runManifest;
  if (manifest.manifestVersion !== RUN_MANIFEST_VERSION
    || !["standard", "ironman"].includes(manifest.integrity)) {
    return invalidState("unsupported run identity");
  }
  let errors: string[];
  try {
    errors = validateRunManifest(manifest, state.seed);
  } catch {
    return invalidState("malformed run identity");
  }
  if (errors.length) return invalidState(errors.join(", "));
  let loaded: GameState;
  try {
    loaded = ownsData ? state : structuredClone(state);
  } catch {
    return invalidState("game state is not cloneable");
  }
  if (loaded.difficulty === "ironman" && loaded.careerAttemptId === undefined) {
    loaded.careerAttemptId = careerAttemptIdOf(loaded);
  }
  // Legacy windows issued advisory mail without a stored recipient, deadline or settlement.
  for (const message of loaded.inbox) {
    if (typeof message?.id === "string" && message.id.startsWith("urgent-ua_")
      && message.title === "Urgent Assessment Request" && typeof message.body === "string") {
      message.title = "Archived assessment enquiry";
      message.body = message.body.split(" by day ")[0] + ". This earlier enquiry closed without an assessment agreement.";
      message.actionRequired = false;
    }
  }
  const session = loaded.activeObservationSession;
  if (session && (session.state === "complete"
    || loaded.completedInteractiveSessions.includes(session.activityInstanceId ?? session.id))) {
    loaded.activeObservationSession = null;
  }
  if (loaded.activeScenarioId || loaded.completedScenarioIds.length) {
    loaded = reconcileScenarioAuthority(loaded);
  }
  if (loaded.worldConditionArcState) {
    if (!isObjectRecord(loaded.consequenceState.decisions)
      || !isObjectRecord(loaded.worldConditionArcState.active)
      || !Array.isArray(loaded.worldConditionArcState.completed)) {
      return invalidState("invalid world arc decisions");
    }
    const now = { week: loaded.currentWeek, season: loaded.currentSeason };
    const repair = closeOrphanedWorldConditionArcDecisions({
      state: loaded.worldConditionArcState, decisions: loaded.consequenceState.decisions, now,
    });
    if (repair.closedDecisionIds.length > 0) {
      loaded.consequenceState.decisions = repair.decisions;
      const closed = new Set(repair.closedDecisionIds);
      loaded.inbox = loaded.inbox.map((message) =>
        message.relatedId && closed.has(message.relatedId) ? { ...message, actionRequired: false } : message,
      );
    }
    if (Object.keys(loaded.worldConditionArcState.active).length > 0) {
      loaded.worldConditionArcState = reconcileWorldConditionArcDecisions({
        state: loaded.worldConditionArcState, decisions: repair.decisions, now,
        seasonLength: getSeasonLength(loaded.fixtures, loaded.currentSeason),
      });
    }
  }
  loaded = captureLegacyPlacementMandates(restoreConfirmedFieldNotes(loaded));
  return reconcileSavedYouthOpportunities(loaded);
}


export type SaveHeadMetadata = Omit<SaveRecord, "state">;

export interface PreparedSave<RecordType extends SaveHeadMetadata = SaveHeadMetadata> {
  record: RecordType;
  previousValid: boolean;
  packed?: StoredSaveRecord;
}

/** Verify cross-schema promotions against the full career before replacing the original bytes. */
export async function verifyEncodedMigration(candidate: SaveRecord, packed: StoredSaveRecord): Promise<void> {
  const verified = await decodeSave(packed);
  if (candidate.savedAt !== verified.savedAt || !recordsHaveEquivalentPersistentContent(candidate, verified)) {
    throw new SaveMigrationError("CORRUPT_SAVE", "The fieldwork upgrade could not verify the encoded career.");
  }
}

export interface GameplaySavePreparation {
  snapshot: ObservationSaveSnapshot;
  slot: number;
  name: string;
  savedAt: number;
  playerExperience: PlayerExperienceRecord;
  previous?: StoredSaveRecord;
}

function metadataOf(record: SaveRecord): SaveHeadMetadata {
  const { state: _state, ...metadata } = record;
  return metadata;
}

/** Pure preparation. A worker timeout can safely retry this exact snapshot. Only the renderer commits. */
export async function prepareGameplaySave(input: GameplaySavePreparation): Promise<PreparedSave> {
  const state = normalizeSaveState(await readObservationSnapshot(input.snapshot), true);
  const candidate = createSaveRecord(input.slot, input.name, state, input.savedAt, input.playerExperience);
  candidate.schemaVersion = Math.max(candidate.schemaVersion, input.previous?.schemaVersion ?? 0);
  let previous: SaveRecord | undefined;
  if (input.previous) {
    try {
      previous = await decodeSave(input.previous);
    } catch (error) {
      if (error instanceof SaveMigrationError && error.code === "FUTURE_VERSION") throw error;
      if (input.previous.schemaVersion === 5) throw new SaveMigrationError("CORRUPT_SAVE",
        "The original career could not be verified for upgrade. Use another slot or restore a verified backup.");
      // Only a fully decoded, valid head may enter the recovery journal.
    }
  }
  if (input.previous?.schemaVersion === candidate.schemaVersion && previous && recordsHaveEquivalentPersistentContent(previous, candidate)) {
    return { record: metadataOf(previous), previousValid: true };
  }
  const payload = await encodeSaveStateDirect(state);
  candidate.schemaVersion = Math.max(candidate.schemaVersion, payload.schemaVersion);
  const record = metadataOf(candidate);
  const packed = { ...payload, ...record };
  if (input.previous && input.previous.schemaVersion < record.schemaVersion) {
    if (!previous) throw new SaveMigrationError("CORRUPT_SAVE", "The existing career could not be verified for upgrade.");
    await verifyEncodedMigration(candidate, packed);
  }
  return { record, previousValid: previous !== undefined, packed };
}
