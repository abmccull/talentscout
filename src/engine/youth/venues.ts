/**
 * Youth venue processing — pool selection, observation processing, and
 * venue-specific mechanics for discovering unsigned youth.
 *
 * Each venue type exposes different pools of youth and different
 * observation conditions. Street football rewards intuition,
 * academy trial days reward networking, and follow-up sessions
 * provide the widest attribute window.
 *
 * All functions are pure: no side effects, no mutation.
 */

import { pickFreshNarrative } from "../core/narrativeDedupe";
import type { RNG } from "@/engine/rng";
import type {
  UnsignedYouth,
  Scout,
  Observation,
  ObservationContext,
  PersonalityTrait,
  HiddenIntel,
  GameDate,
  YouthVenueType,
  TournamentEvent,
} from "@/engine/core/types";
import {
  observePlayerLight,
  type LightObservationEvidenceOptions,
} from "@/engine/scout/perception";
import { isScoutAbroad } from "@/engine/world/travel";
import { checkPersonalityReveal, recordPersonalityReveal } from "@/engine/players/personalityReveal";
import { countryKeyFromNationality, normalizeCountryKey } from "@/lib/country";

// =============================================================================
// VENUE POOL CONFIGURATION
// =============================================================================

interface VenueConfig {
  minPoolSize: number;
  maxPoolSize: number;
}

const VENUE_POOL_SIZES: Record<YouthVenueType, VenueConfig> = {
  schoolMatch:          { minPoolSize: 3,  maxPoolSize: 6  },
  grassrootsTournament: { minPoolSize: 5,  maxPoolSize: 10 },
  streetFootball:       { minPoolSize: 2,  maxPoolSize: 5  },
  academyTrialDay:      { minPoolSize: 4,  maxPoolSize: 8  },
  youthFestival:        { minPoolSize: 8,  maxPoolSize: 15 },
  followUpSession:      { minPoolSize: 1,  maxPoolSize: 1  },
  parentCoachMeeting:   { minPoolSize: 1,  maxPoolSize: 1  },
};

// =============================================================================
// HIDDEN ATTRIBUTE INTEL POOLS
// =============================================================================

const HIDDEN_INTEL_POOLS = {
  injuryProneness: {
    low: ["The coach cannot remember the player missing a session through injury.", "The coach struggles to recall a week lost to a knock.", "The family say the kit bag is packed almost every week.", "Long absences barely feature in the attendance book."],
    medium: ["There have been a few minor knocks, but no clear injury pattern yet.", "There are gaps in the training log, usually just a day or two.", "The coach recalls an occasional knock after a busy spell.", "There have been short spells on the sidelines between full training blocks."],
    high: ["The family and coach both mention recurring physical problems.", "Another interrupted training block worries the coach.", "The family describe several spells spent watching from the rail.", "Staff keep revising the training plan around recurring knocks."],
  },
  consistency: {
    low: ["Performance levels swing noticeably from one week to the next.", "A strong weekend can be followed by a very quiet one.", "The coach hesitates to predict which version will turn up.", "Two observers a week apart could come away with very different notes."],
    medium: ["The coach sees a normal mix of strong and quiet performances.", "The coach can point to good stretches and the odd flat outing.", "Most weeks sit near the middle of the coach's expectations.", "The player usually settles after an uneven opening spell."],
    high: ["The player delivers much the same standard in training and matches every week.", "Away from home or on the training ground, the coach sees the same level.", "The coach knows what to expect before putting the name on the team sheet.", "The baseline holds even on a quiet afternoon."],
  },
  professionalism: {
    low: ["The coach has repeatedly challenged the player's preparation and punctuality.", "Staff have had several conversations about arriving ready to train.", "Preparation drops away without close supervision, according to the coach.", "The coach wants to see the same application between fixtures."],
    medium: ["Training habits are acceptable, though the player still needs reminders.", "An occasional prompt keeps the player on track in training.", "The coach says the habits are forming, with reminders still useful.", "The player follows a routine most weeks but needs help when it changes."],
    high: ["The player arrives early, listens closely, and takes development seriously.", "The coach describes a player who comes prepared with a question.", "The staff rarely have to repeat an individual training assignment.", "The family describe a regular routine around training and recovery."],
  },
  bigGameTemperament: {
    low: ["The player has tended to withdraw when matches become emotionally demanding.", "The coach recalls the player going quiet late in tight fixtures.", "The player has looked hesitant once a bigger crowd takes interest.", "When a result hangs in the balance, the coach wants more involvement."],
    medium: ["Big occasions still bring nerves, but the player usually settles into the game.", "The first few touches can look tense before the usual rhythm returns.", "The coach gives one familiar task to settle nerves on big days.", "The family notice more nerves before kickoff than after it."],
    high: ["The coach trusts the player most when the pressure and stakes rise.", "Late in a tight match, this is someone the coach trusts on the ball.", "The coach says pressure brings the player's voice out.", "Staff keep finding the player volunteering for responsibility in close games."],
  },
} as const;

const CHARACTER_NOTE_POOL = [
  "The coach recommends watching a training session as well as a match.",
  "The family suggest coming back after the next run of fixtures.",
  "A quieter session would give the scout a chance to ask further questions.",
  "The coach offered to compare notes after the next away game.",
  "The family would like to hear what the scout saw on the pitch.",
  "The coach suggests watching from the other side of the pitch next time.",
  "The family ask how a second visit would work.",
  "The coach wants to see how the youngster handles a new opponent.",
  "The family ask about travel and the demands of a trial.",
  "The coach leaves space for a follow-up after the next training block.",
  "The player was within earshot, so the coach kept this conversation brief.",
  "Staff suggest a midweek visit to see the player in a smaller group.",
] as const;

const PERSONALITY_CHARACTER_NOTES: Partial<Record<PersonalityTrait, readonly string[]>> = {
  ambitious: ["The family describes a player who constantly asks what the next level requires.", "The player asks what separates this group from the next age band.", "A bigger training challenge seems to bring out the best work.", "The coach gets a question about the next squad after almost every review."],
  loyal: ["The coach says the player forms strong bonds and does not chase every new offer.", "The family want to keep the current coach involved in any decision.", "The coach describes a player who stays to help the younger group.", "Continuity with familiar teammates matters to the player."],
  professional: ["Training habits and preparation are unusually mature for this age.", "The coach rarely needs to check that the individual work was done.", "The training diary comes back filled in each week.", "Preparation starts well before the rest of the group arrives."],
  temperamental: ["Emotions can run hot when sessions or decisions go against the player.", "One disputed decision can affect the next few minutes.", "Staff work on a reset routine after frustrating moments.", "The coach notices quick changes of mood during competitive drills."],
  determined: ["Setbacks tend to produce extra work rather than excuses.", "After losing a starting place, the player asked for extra work.", "Staff recall repeated attempts at a drill others had left behind.", "A difficult afternoon tends to sharpen the next week's preparation."],
  easygoing: ["The player is relaxed and well liked, though occasionally needs pushing.", "The coach sometimes needs to raise the challenge to sustain attention.", "Teammates describe an even mood through selection changes.", "A gentle prompt usually brings the player back into a demanding drill."],
  leader: ["Teammates naturally look to the player for direction and reassurance.", "Instructions seem to travel through this player in small-sided games.", "The coach notices quieter teammates checking in with the player.", "After conceding, the player usually brings the group together."],
  introvert: ["The player is quiet away from the pitch and takes time to trust new people.", "One-to-one conversations reveal more than the team talk does.", "The family say it takes a few sessions to feel at home.", "The coach gives the player time to think before a review."],
  flair: ["The coach actively gives the player freedom to improvise and try difficult actions.", "The coach leaves room for an improvised touch in the final third.", "Predictable drills rarely show the student's whole game.", "The family remember the unexpected passes more than the finishes."],
  controversialCharacter: ["Staff have needed to manage friction around the player more than once.", "Staff have had to mediate more than one dressing-room disagreement.", "The coach wants a clear plan for how feedback will land.", "A change in team selection can bring difficult conversations."],
  modelCitizen: ["School, family, and coaching staff all describe an exceptionally grounded youngster.", "Staff trust the player to help new arrivals settle.", "The family and school give a consistent account of dependable habits.", "The coach puts younger trainees alongside this player by choice."],
  pressurePlayer: ["The player appears to enjoy responsibility when a match becomes tense.", "The tightest passages tend to draw the player into the game.", "Staff hear the player asking for the ball after a setback.", "The family notice a calmer player once a match is on the line."],
  bigGamePlayer: ["The strongest performances have tended to arrive in the biggest fixtures.", "The coach remembers the strongest display against the strongest opponent.", "Difficult trips appear to sharpen concentration.", "The family suggest checking the next cup fixture for a better look."],
  inconsistent: ["Staff are still trying to understand the gap between the player's best and quietest days.", "The coach advises arranging two visits before forming a view.", "The same exercise can look very different across consecutive sessions.", "Staff have yet to find a routine that smooths out the quiet spells."],
  injuryProne: ["The development plan has repeatedly been interrupted by physical complaints.", "The family count progress in full weeks of training.", "The staff keep a close eye on how the player handles a second fixture.", "The coach worries about another interrupted stretch."],
  lateDeveloper: ["The coach believes the player is physically and technically behind the eventual timeline.", "The coach asks scouts to check the player again next season.", "Staff describe a late start to the player's physical development.", "The family talk about recent progress that peers made earlier."],
};

const HIDDEN_ATTRIBUTE_KEYS = Object.keys(HIDDEN_INTEL_POOLS) as Array<keyof typeof HIDDEN_INTEL_POOLS>;

function canonicalizeCountry(value?: string): string | undefined {
  return normalizeCountryKey(value);
}

function resolveScoutHomeCountry(scout: Scout): string {
  const pinned = canonicalizeCountry(scout.homeCountry);
  if (pinned) return pinned;
  for (const [key, reputation] of Object.entries(scout.countryReputations ?? {})) {
    const countryId = canonicalizeCountry(reputation.country) ?? canonicalizeCountry(key);
    if (countryId && reputation.familiarity >= 50) {
      return countryId;
    }
  }

  const nationalityCountry = countryKeyFromNationality(scout.nationality);
  if (nationalityCountry) {
    return nationalityCountry;
  }

  for (const [key, reputation] of Object.entries(scout.countryReputations ?? {})) {
    const countryId = canonicalizeCountry(reputation.country) ?? canonicalizeCountry(key);
    if (countryId) {
      return countryId;
    }
  }

  return "england";
}

function resolveEffectiveScoutCountry(scout: Scout, currentWeek?: number, currentSeason?: number): string {
  const abroadCountry = currentWeek != null && isScoutAbroad(scout, currentWeek, currentSeason)
    ? canonicalizeCountry(scout.travelBooking?.destinationCountry)
    : undefined;

  return abroadCountry ?? resolveScoutHomeCountry(scout);
}

// =============================================================================
// SCOUT QUALITY DATA FOR POOL WEIGHTING
// =============================================================================

/** Scout attributes that influence the quality of youth surfaced in venue pools. */
export interface ScoutQualityData {
  /** Scout's intuition attribute (1–20). */
  intuition: number;
  /** Regional knowledge level for the venue's country (0–100). */
  regionalKnowledge: number;
  /** Scout's specialization level (0–50). */
  specializationLevel: number;
  /** Whether the scout is a youth specialist. */
  isYouthSpecialist: boolean;
  /** Access-driven breadth. This changes who can be reached, not player truth. */
  presenceDiscoveryMultiplier?: number;
}

/**
 * Compute a 0–1 quality weight that determines how much the pool
 * favours publicly knowable kids (buzz, visibility, prior contact).
 * It must never read hidden ability.
 */
function computeQualityWeight(data: ScoutQualityData): number {
  // Early-career scouts should still see a mixed pool. Keep the bias toward
  // top-end prospects modest until intuition, knowledge, and specialization
  // are genuinely strong.
  let weight = 0.08 + ((data.intuition - 1) / 19) * 0.28;

  // Regional knowledge bonus
  if (data.regionalKnowledge >= 80) weight += 0.12;
  else if (data.regionalKnowledge >= 50) weight += 0.06;

  // Youth specialization bonus: up to +0.14 at level 50
  if (data.isYouthSpecialist) {
    weight += (data.specializationLevel / 50) * 0.14;
  }

  return Math.min(0.65, Math.max(0.05, weight));
}

interface WeightedVenueCandidate {
  youth: UnsignedYouth;
  score: number;
  index: number;
}

/** Public-signal score in [0, 1]. Never reads currentAbility or potentialAbility. */
export function scoreYouthVenuePublicSignal(
  youth: UnsignedYouth,
  scoutId: string,
): number {
  const buzz = Math.max(0, Math.min(100, youth.buzzLevel)) / 100;
  const visibility = Math.max(0, Math.min(100, youth.visibility)) / 100;
  const known = youth.discoveredBy.includes(scoutId) ? 1 : 0;
  return buzz * 0.45 + visibility * 0.35 + known * 0.2;
}

function compareWeightedVenueCandidatesDesc(
  a: WeightedVenueCandidate,
  b: WeightedVenueCandidate,
): number {
  const scoreDelta = b.score - a.score;
  return scoreDelta !== 0 ? scoreDelta : a.index - b.index;
}

function findWorstWeightedVenueCandidateIndex(
  candidates: WeightedVenueCandidate[],
): number {
  let worstIndex = 0;

  for (let i = 1; i < candidates.length; i += 1) {
    const current = candidates[i];
    const worst = candidates[worstIndex];
    if (
      current.score < worst.score ||
      (current.score === worst.score && current.index > worst.index)
    ) {
      worstIndex = i;
    }
  }

  return worstIndex;
}

/**
 * Deterministically selects the same score-desc slice a stable full sort would
 * return, while only retaining the top k candidates in memory.
 */
function selectWeightedTopK(
  rng: RNG,
  pool: UnsignedYouth[],
  qualityWeight: number,
  count: number,
  scoutId: string,
): UnsignedYouth[] {
  const selected: WeightedVenueCandidate[] = [];

  for (let index = 0; index < pool.length; index += 1) {
    const youth = pool[index];
    const candidate: WeightedVenueCandidate = {
      youth,
      index,
      score:
        scoreYouthVenuePublicSignal(youth, scoutId) * qualityWeight
        + rng.next() * (1 - qualityWeight),
    };

    if (selected.length < count) {
      selected.push(candidate);
      continue;
    }

    const worstIndex = findWorstWeightedVenueCandidateIndex(selected);
    if (candidate.score > selected[worstIndex].score) {
      selected[worstIndex] = candidate;
    }
  }

  selected.sort(compareWeightedVenueCandidatesDesc);
  return selected.map((candidate) => candidate.youth);
}

// =============================================================================
// PUBLIC FUNCTIONS
// =============================================================================

/**
 * Returns the pool of unsigned youth available at a given venue event.
 *
 * For followUpSession and parentCoachMeeting, pass the specific youth ID as
 * targetYouthId. If not provided for these venues, an empty array is returned.
 *
 * @param rng            - Seeded RNG instance.
 * @param venueType      - The type of venue event.
 * @param unsignedYouth  - All unsigned youth in the world, keyed by ID.
 * @param scout          - The observing scout (location/country context).
 * @param subRegionId    - Optional sub-region filter (used by streetFootball).
 * @param targetYouthId  - Optional specific youth ID (required by followUpSession
 *                         and parentCoachMeeting).
 * @param youthDiscoveryBonus - Fractional bonus to discovery pool size from equipment.
 * @param currentWeek    - Current game week, used to determine if scout is abroad.
 */
export function getYouthVenuePool(
  rng: RNG,
  venueType: YouthVenueType,
  unsignedYouth: Record<string, UnsignedYouth>,
  scout: Scout,
  subRegionId?: string,
  targetYouthId?: string,
  /** Fractional bonus to discovery pool size from equipment (e.g. 0.10 = +10% more youth visible). */
  youthDiscoveryBonus?: number,
  currentWeek?: number,
  /** Tournament context — applies pool size multiplier when attending a named tournament. */
  tournament?: TournamentEvent,
  /** Scout quality data for quality-weighted pool selection. */
  scoutQualityData?: ScoutQualityData,
  extraCandidates = 0,
  groundRoster?: readonly string[],
  identifiableYouthIds?: readonly string[],
): UnsignedYouth[] {
  const roster = groundRoster && new Set(groundRoster);
  if (identifiableYouthIds) {
    // The day is already booked. A different scout decision, RNG state or later visibility gain
    // can change the attention paid to an entrant, but cannot put someone else on this field sheet.
    const people = new Map(Object.values(unsignedYouth).map(youth => [youth.player.id, youth]));
    return identifiableYouthIds.flatMap(id => {
      const youth = people.get(id);
      return youth && !youth.placed && !youth.retired && (!roster || roster.has(id)) ? [youth] : [];
    });
  }
  // Step 1: base pool — active (not placed, not retired) youth
  const activeYouth = Object.values(unsignedYouth).filter(
    (y) => !y.placed && !y.retired && (!roster || roster.has(y.player.id)) && y.sourceLeagueId === tournament?.sourceLeagueId
      && (!tournament?.sourceLeagueId || y.generatedSeason === tournament.season),
  );

  // Step 2: targeted venues — return immediately with specific youth if found
  if (venueType === "followUpSession" || venueType === "parentCoachMeeting" || (venueType === "academyTrialDay" && targetYouthId)) {
    if (!targetYouthId) return [];
    const target = unsignedYouth[targetYouthId] ?? Object.values(unsignedYouth).find(youth => youth.player.id === targetYouthId);
    if (!target || target.placed || target.retired || (roster && !roster.has(target.player.id))) return [];
    return [target];
  }

  // Step 3: apply venue-specific filters
  // Use the scout's effective location: if abroad, use destination country;
  // otherwise use home country. This ensures scouting in Brazil finds
  // Brazilian youth, not English youth.
  const scoutCountry = resolveEffectiveScoutCountry(scout, currentWeek, tournament?.season);
  const tournamentCountries = new Set(
    (tournament?.participantCountries ?? [])
      .map((country) => canonicalizeCountry(country))
      .filter((country): country is string => !!country),
  );
  if (tournament?.sourceLeagueId && canonicalizeCountry(tournament.country) !== scoutCountry) return [];
  const allowedCountries = tournamentCountries.size > 0
    ? tournamentCountries
    : new Set([scoutCountry]);
  let filtered: UnsignedYouth[];

  switch (venueType) {
    case "schoolMatch":
      // Same country as scout's location, age 14-16, low visibility
      filtered = activeYouth.filter(
        (y) =>
          canonicalizeCountry(y.country) === scoutCountry &&
          y.player.age >= 14 &&
          y.player.age <= 16 &&
          y.visibility < 30,
      );
      break;

    case "grassrootsTournament":
      // Domestic grassroots by default; tournament context can override host/participant country.
      filtered = activeYouth.filter((y) =>
        allowedCountries.has(canonicalizeCountry(y.country) ?? ""),
      );
      break;

    case "streetFootball":
      // Same country as scout's location, specific sub-region (if provided), age 14-17, lower visibility
      filtered = activeYouth.filter(
        (y) =>
          canonicalizeCountry(y.country) === scoutCountry &&
          y.player.age >= 14 &&
          y.player.age <= 17 &&
          y.visibility < 50,
      );
      if (subRegionId) {
        filtered = filtered.filter((y) => y.regionId === subRegionId);
      }
      break;

    case "academyTrialDay":
      // Same country as scout's location, youth with buzz
      filtered = activeYouth.filter(
        (y) => canonicalizeCountry(y.country) === scoutCountry && y.buzzLevel > 30,
      );
      break;

    case "youthFestival":
      // Domestic by default; explicit tournaments can widen the participant country set.
      filtered = activeYouth.filter(
        (y) =>
          allowedCountries.has(canonicalizeCountry(y.country) ?? "") &&
          y.player.age >= 14 &&
          y.player.age <= 17,
      );
      break;
  }

  // Step 4: quality-weighted selection + slice to venue pool size
  const config = VENUE_POOL_SIZES[venueType];
  const bonusMultiplier = 1 + (youthDiscoveryBonus ?? 0);
  const tournamentMultiplier = tournament?.poolSizeMultiplier ?? 1.0;
  const presenceMultiplier = Math.max(
    0.75,
    Math.min(1.35, scoutQualityData?.presenceDiscoveryMultiplier ?? 1),
  );
  const poolSize = Math.max(0, extraCandidates + Math.round(
    rng.nextInt(config.minPoolSize, config.maxPoolSize)
      * bonusMultiplier
      * tournamentMultiplier
      * presenceMultiplier,
  ));

  // Weighted shuffle uses public buzz, visibility, and prior contact — never hidden ability.
  const sorted = scoutQualityData
    ? selectWeightedTopK(
      rng,
      filtered,
      computeQualityWeight(scoutQualityData),
      poolSize,
      scout.id,
    )
    : rng.shuffle(filtered);
  return sorted.slice(0, poolSize);
}

/**
 * Processes a single youth observation at a venue.
 *
 * Calls the perception engine to generate an observation, then calculates
 * venue-specific buzz and visibility increases, and returns an updated
 * UnsignedYouth snapshot (no mutation of the input).
 */
export function processVenueObservation(
  rng: RNG,
  scout: Scout,
  youth: UnsignedYouth,
  context: ObservationContext,
  existingObservations: Observation[],
  week: number,
  season: number,
  /** Extra attributes to observe per session (e.g. focus passes reveal more). */
  extraAttributes?: number,
  /** Tournament context — applies observation and buzz bonuses. */
  tournament?: TournamentEvent,
  evidenceOptions?: LightObservationEvidenceOptions,
): {
  observation: Observation;
  buzzIncrease: number;
  visibilityIncrease: number;
  updatedYouth: UnsignedYouth;
} {
  // Generate the observation via the light perception pipeline
  const totalExtraAttributes = (extraAttributes ?? 0) + (tournament?.extraAttributes ?? 0);
  const observation = observePlayerLight(
    rng,
    youth.player,
    scout,
    context,
    existingObservations,
    totalExtraAttributes > 0 ? totalExtraAttributes : undefined,
    evidenceOptions,
  );

  // Stamp week and season (perception engine leaves these as 0)
  const stampedObservation: Observation = {
    ...observation,
    week,
    season,
  };

  // Buzz increase: base 3-8, with venue + tournament bonuses
  let buzzIncrease = rng.nextInt(3, 8);
  if (context === "followUpSession") buzzIncrease += 3;
  else if (context === "youthFestival") buzzIncrease += 2;
  else if (context === "grassrootsTournament") buzzIncrease += 1;
  buzzIncrease += tournament?.observationBonus ?? 0;

  // Visibility increase: base 2-5, with venue + tournament bonuses
  let visibilityIncrease = rng.nextInt(2, 5);
  if (context === "academyTrialDay") visibilityIncrease += 3;
  else if (context === "youthFestival") visibilityIncrease += 2;
  visibilityIncrease += Math.floor((tournament?.observationBonus ?? 0) * 0.5);

  const updatedYouth = applyYouthVenueVisit(youth, scout.id, context, buzzIncrease, visibilityIncrease,
    observation.revealedPersonalityTrait);

  return {
    observation: stampedObservation,
    buzzIncrease,
    visibilityIncrease,
    updatedYouth,
  };
}

/** Apply only this visit to the current record, preserving concurrent live discoveries. */
export function applyYouthVenueVisit(
  youth: UnsignedYouth, scoutId: string, context: ObservationContext,
  buzzIncrease: number, visibilityIncrease: number,
  revealedTrait?: PersonalityTrait,
): UnsignedYouth {
  // Build updated youth — no mutation
  const alreadyDiscovered = youth.discoveredBy.includes(scoutId);
  const alreadyHasVenue = youth.venueAppearances.includes(
    context as YouthVenueType,
  );

  return {
    ...youth,
    player: recordPersonalityReveal(youth.player, revealedTrait),
    buzzLevel: Math.min(100, youth.buzzLevel + buzzIncrease),
    visibility: Math.min(100, youth.visibility + visibilityIncrease),
    discoveredBy: alreadyDiscovered
      ? youth.discoveredBy
      : [...youth.discoveredBy, scoutId],
    venueAppearances: alreadyHasVenue
      ? youth.venueAppearances
      : [...youth.venueAppearances, context as YouthVenueType],
  };
}

/**
 * Simulates a parent/coach meeting that reveals hidden intel about a youth.
 *
 * Returns qualitative text descriptions of 1-2 hidden attributes and a
 * character note drawn from a curated pool. No numeric attribute values are
 * revealed — only narrative hints, matching how scouts actually gather
 * this kind of intelligence.
 */
export function processParentCoachMeeting<T extends Pick<UnsignedYouth, "player" | "buzzLevel">>(
  rng: RNG,
  scout: Scout,
  youth: T,
  date?: GameDate,
  source?: { id?: string; name: string },
  recentLines: readonly string[] = [],
) {
  // Pick 1-2 hidden attributes to reveal
  const attributeCount = rng.nextInt(1, 2);
  const availableKeys = rng.shuffle(HIDDEN_ATTRIBUTE_KEYS);
  const selectedKeys = availableKeys.slice(0, attributeCount);

  const reliability = Math.max(
    0,
    Math.min(
      1,
      (scout.skills.psychologicalRead + scout.attributes.intuition) / 40,
    ),
  );
  const bands = ["low", "medium", "high"] as const;

  // Each statement is grounded in the hidden value, with an adjacent-band
  // misread still possible for inexperienced scouts.
  const contactIntel: HiddenIntel[] = selectedKeys.map((key) => {
    const value = youth.player.attributes[key];
    let bandIndex = value <= 7 ? 0 : value >= 14 ? 2 : 1;
    if (rng.chance(0.3 * (1 - reliability))) {
      bandIndex = Math.max(0, Math.min(2, bandIndex + (rng.chance(0.5) ? 1 : -1)));
    }
    const pool = HIDDEN_INTEL_POOLS[key];
    const bandPool = pool[bands[bandIndex]];
    return {
      playerId: youth.player.id,
      attribute: key,
      hint: pickFreshNarrative(bandPool, recentLines, rng.nextInt(0, bandPool.length - 1)),
      reliability,
      sourceName: source?.name ?? `${youth.player.lastName} family and coaching staff`,
      sourceContactId: source?.id,
      recordedWeek: date?.week,
      recordedSeason: date?.season,
    };
  });

  const groundedCharacterNotes = youth.player.personalityTraits
    .flatMap((trait) => PERSONALITY_CHARACTER_NOTES[trait] ?? []);
  if (youth.buzzLevel >= 70) {
    groundedCharacterNotes.push(
      "The family is aware of interest from several clubs and wants a clear development plan.",
    );
  }
  const characterPool = groundedCharacterNotes.length > 0
    ? groundedCharacterNotes
    : [...CHARACTER_NOTE_POOL];
  const characterNote = pickFreshNarrative(characterPool, recentLines, rng.nextInt(0, characterPool.length - 1));

  const trait = checkPersonalityReveal(rng, scout, youth.player, { activityType: "parentCoachMeeting" });
  const updatedYouth = trait ? { ...youth, player: recordPersonalityReveal(youth.player, trait) } : youth;
  return {
    hiddenIntel: contactIntel.map((item) => item.hint),
    contactIntel,
    updatedYouth,
    characterNotes: [characterNote],
  };
}

/**
 * Maps a YouthVenueType to its corresponding ObservationContext.
 *
 * The venue types and observation contexts share string values; this function
 * makes the mapping explicit and intent-clear rather than relying on
 * implicit type casting at call sites.
 */
export function mapVenueTypeToContext(
  venueType: YouthVenueType,
): ObservationContext {
  switch (venueType) {
    case "schoolMatch":
      return "schoolMatch";
    case "grassrootsTournament":
      return "grassrootsTournament";
    case "streetFootball":
      return "streetFootball";
    case "academyTrialDay":
      return "academyTrialDay";
    case "youthFestival":
      return "youthFestival";
    case "followUpSession":
      return "followUpSession";
    case "parentCoachMeeting":
      return "parentCoachMeeting";
  }
}
