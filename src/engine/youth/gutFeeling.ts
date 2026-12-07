/**
 * Gut Feeling mechanic — narrative flash moments during youth scouting.
 *
 * When observing unsigned youth, scouts occasionally get an instinctive
 * "flash" — a gut feeling about a player's visible upside signals. These are
 * not data-driven assessments but narrative moments that make youth
 * scouting feel magical and rewarding.
 *
 * All functions are pure: no side effects, no mutation.
 */

import type { RNG } from "@/engine/rng";
import { readUpsideHunch } from "@/engine/scout/upsideHunch";
import { readArchivedMovements } from "@/engine/world/archivedMovements";
import { findArchivedPlayerSeason, readArchivedClubSeason, readArchivedPlayerSeason } from "@/engine/world/archivedSeasonSnapshots";
import type {
  GameState,
  GutFeeling,
  InboxMessage,
  UnsignedYouth,
  Scout,
  ObservationContext,
  WonderkidTier,
  AttributeDomain,
} from "@/engine/core/types";

const HUNCH_TIERS: readonly WonderkidTier[] = ["journeyman", "qualityPro", "worldClass", "generational"];
const HUNCH_TIER_LABEL: Record<WonderkidTier, string> = {
  journeyman: "a journeyman professional",
  qualityPro: "a quality professional",
  worldClass: "a world-class player",
  generational: "a generational player",
};

function achievedTier(currentAbility: number): WonderkidTier {
  if (currentAbility >= 180) return "generational";
  if (currentAbility >= 150) return "worldClass";
  if (currentAbility >= 100) return "qualityPro";
  return "journeyman";
}

/** Review the season that just ended, using the achieved level and senior record archived at that date. */
export function evaluateMatureGutFeelings(state: GameState, completedSeason: number): GameState {
  if (!state.gutFeelings?.some((hunch) => hunch.perceivedTier && hunch.wasAccurate === undefined && !hunch.reviewOutcome)) return state;
  const archive = state.worldHistory?.seasons.find((season) => season.season === completedSeason);
  const players = new Map((archive?.players ?? []).map(readArchivedPlayerSeason).map((player) => [player.playerId, player]));
  const upperLeagues = new Set((archive?.leagues ?? []).filter((league) => league.tier > 0 && league.tier <= 2)
    .map((league) => league.leagueId));
  const upperClubs = new Set((archive?.clubs ?? []).map(readArchivedClubSeason)
    .filter((club) => upperLeagues.has(club.leagueId)).map((club) => club.clubId));
  const signingWeeks = new Map<string, number>();
  for (const move of (archive ? readArchivedMovements(archive) : [])) {
    if (move.toClubId && upperClubs.has(move.toClubId)
      && (move.type === "youthSigning" || move.type === "permanentTransfer" || move.type === "freeAgentSigning" || move.type === "loanBuyOption")) {
      signingWeeks.set(move.playerId, Math.max(signingWeeks.get(move.playerId) ?? 0, move.week));
    }
  }
  const messages: InboxMessage[] = [];
  const existingMessages = new Set(state.inbox.map((message) => message.id));
  const gutFeelings = state.gutFeelings.map((hunch) => {
    if (!hunch.perceivedTier || hunch.wasAccurate !== undefined || hunch.reviewOutcome
      || hunch.season < 1 || hunch.week < 1 || hunch.season > completedSeason) return hunch;
    const record = players.get(hunch.playerId);
    const retired = state.retiredPlayers?.[hunch.playerId];
    if (record?.status === "retired" || retired) {
      const seasons = state.worldHistory?.seasons.filter((s) =>
        s.season >= hunch.season && s.season <= completedSeason) ?? [];
      const samples = seasons.flatMap((s) => {
        const row = findArchivedPlayerSeason(s.players, hunch.playerId);
        return row?.performance && Number.isFinite(row.currentAbility) ? [{ season: s.season, row }] : [];
      });
      const fullRecord = new Set(samples.map((sample) => sample.season)).size === completedSeason - hunch.season + 1;
      const playing = samples.filter(({ season, row }) =>
        (season > hunch.season || hunch.week === 1) && (row.performance?.appearances ?? 0) >= 5);
      const peak = playing.length ? achievedTier(Math.max(...playing.map(({row}) => row.currentAbility))) : undefined;
      const confirmedNoAppearances = fullRecord && samples.every(({row}) => row.performance?.appearances === 0);
      const observedMiss = peak && HUNCH_TIERS.indexOf(peak) > HUNCH_TIERS.indexOf(hunch.perceivedTier);
      let outcome: NonNullable<GutFeeling["reviewOutcome"]> = "inconclusive";
      if (peak && (fullRecord || observedMiss)) outcome = peak === hunch.perceivedTier ? "vindicated" : "missed";
      else if (confirmedNoAppearances && hunch.perceivedTier !== "journeyman") outcome = "missed";
      const name = [record?.firstName ?? retired?.firstName, record?.lastName ?? retired?.lastName].filter(Boolean).join(" ") || "Your former prospect";
      const id = `hunch-review-${hunch.id}-${hunch.playerId}-s${hunch.season}w${hunch.week}`;
      if (!existingMessages.has(id)) {
        existingMessages.add(id);
        const detail = outcome === "inconclusive" ? "The surviving senior records are too limited to grade your prediction."
          : peak ? `The best documented senior season showed the level of ${HUNCH_TIER_LABEL[peak]}.`
          : "The complete season records show no senior appearances after your call.";
        messages.push({ id, week: state.currentWeek, season: state.currentSeason, type: "feedback",
          title: `${outcome === "vindicated" ? "Vindicated Hunch" : outcome === "missed" ? "Missed Call" : "Hunch closed"}: ${name}`,
          body: `${name} has retired. In Season ${hunch.season}, Week ${hunch.week}, you saw ${HUNCH_TIER_LABEL[hunch.perceivedTier]}. ${detail}`,
          read: false, actionRequired: false, relatedId: hunch.playerId, relatedEntityType: "player" });
      }
      return outcome === "inconclusive" ? { ...hunch, reviewOutcome: outcome } :
        { ...hunch, reviewOutcome: outcome, wasAccurate: outcome === "vindicated" };
    }
    if (!record || !Number.isFinite(record.currentAbility)) return hunch;
    const elapsed = completedSeason - hunch.season;
    const signingWeek = signingWeeks.get(hunch.playerId);
    const signed = signingWeek !== undefined && (elapsed > 0 || signingWeek > hunch.week);
    // A same-season aggregate can include matches from before the hunch.
    const appearances = elapsed > 0 ? record.performance?.appearances ?? 0 : 0;
    if ((!signed && appearances === 0) || (elapsed < 2 && record.age < 20 && !signed)) return hunch;
    const tier = achievedTier(record.currentAbility);
    const fellShort = HUNCH_TIERS.indexOf(tier) < HUNCH_TIERS.indexOf(hunch.perceivedTier);
    // A new contract or a handful of games is not the end of a teenager's development.
    if (fellShort && (record.age < 20 || appearances < 5)) return hunch;
    const source = state.players[hunch.playerId] ?? state.retiredPlayers?.[hunch.playerId];
    const name = [record.firstName ?? source?.firstName, record.lastName ?? source?.lastName].filter(Boolean).join(" ");
    if (!name) return hunch;
    const accurate = tier === hunch.perceivedTier;
    const id = `hunch-review-${hunch.id}-${hunch.playerId}-s${hunch.season}w${hunch.week}`;
    if (!existingMessages.has(id)) {
      existingMessages.add(id);
      const evidence = appearances > 0
        ? `${name} made ${appearances} senior appearance${appearances === 1 ? "" : "s"} in Season ${completedSeason}.`
        : `${name} signed for a first- or second-division club in Season ${completedSeason}.`;
      messages.push({
        id, week: state.currentWeek, season: state.currentSeason, type: "feedback",
        title: `${accurate ? "Vindicated Hunch" : "Missed Call"}: ${name}`,
        body: `${evidence} In Season ${hunch.season}, you saw ${HUNCH_TIER_LABEL[hunch.perceivedTier]}. At this review, the player showed the level of ${HUNCH_TIER_LABEL[tier]}.`,
        read: false, actionRequired: false, relatedId: hunch.playerId, relatedEntityType: "player",
      });
    }
    return { ...hunch, wasAccurate: accurate };
  });
  if (gutFeelings.every((hunch, index) => hunch === state.gutFeelings[index])) return state;
  return { ...state, gutFeelings, inbox: [...state.inbox, ...messages] };
}

// =============================================================================
// NARRATIVE TEMPLATES
// =============================================================================

/**
 * Rich narrative templates indexed by wonderkid tier and attribute domain.
 * Each cell has 2–3 distinct templates so repeated gut feelings feel fresh.
 * The `hidden` domain falls back to `mental` templates.
 */
export const GUT_FEELING_TEMPLATES: Record<
  WonderkidTier,
  Record<AttributeDomain, string[]>
> = {
  generational: {
    technical: [
      "There's something in the way he caresses the ball... I've seen this only twice before in thirty years. This boy has hands for feet.",
      "Watch the first touch. Every time. It's not just good — it's different. The ball obeys him like it knows what he wants before he does.",
      "The technique is not from here. At this age, with this control — I'm struggling to explain what I'm seeing. It's extraordinary.",
    ],
    physical: [
      "The way he moves through space... it's not running, it's gliding. I've never seen a teenager cover ground like this without looking like he's trying.",
      "Raw power and grace in equal measure. When he accelerates, defenders don't just get beaten — they look like they're standing still.",
      "There's a physical presence here that transcends development. He's built for another level entirely.",
    ],
    mental: [
      "He sees passes that don't exist yet. At fourteen. I had to check my notes three times to believe what I was watching.",
      "The composure is eerie for his age. When the ball comes to him in tight spaces, time seems to slow down.",
      "His reading of the game is decades ahead of his years. I've been doing this job a long time — and I'm genuinely shaken.",
    ],
    tactical: [
      "His positioning is instinctive — he finds pockets of space that experienced professionals miss. This is not coached, this is innate.",
      "The way he shapes the press before the ball even moves... at his age that simply shouldn't be possible. This is something special.",
      "He understands structure the way a chess grandmaster understands the board. It's frightening how naturally it comes to him.",
    ],
    hidden: [
      "He sees passes that don't exist yet. At fourteen. I had to check my notes three times to believe what I was watching.",
      "The composure is eerie for his age. When the ball comes to him in tight spaces, time seems to slow down.",
      "His reading of the game is decades ahead of his years. I've been doing this job a long time — and I'm genuinely shaken.",
    ],
  },

  worldClass: {
    technical: [
      "Lovely technique. Clean, efficient, repeatable. He'll be a very good player — the question is just how good.",
      "The touch is well above this level. Give him two years and he'll be too good for anyone here.",
      "There's a clarity to the way he executes — no wasted movement, no hesitation. Top clubs will come for him.",
    ],
    physical: [
      "Strong and quick for his age. Not generational movement, but he has the physical tools for a top-flight career.",
      "The engine is impressive. Covers every blade of grass and still has quality on the ball at the end of it.",
      "Physically, he's already at a different level from his teammates. That gap only grows when professionals start taking care of their bodies.",
    ],
    mental: [
      "Smart player. Makes the right decision more often than not, which at this age is impressive. Could go far.",
      "There's a calmness under pressure that you can't coach. He'll thrive when the stakes get bigger.",
      "His awareness is excellent — always knows where the pressure is coming from, always has an answer ready.",
    ],
    tactical: [
      "He's already thinking like a professional. The positional discipline, the press-triggers — he's ahead of the curriculum.",
      "Tactically mature beyond his years. A top academy will polish what's already there into something very good.",
      "His understanding of shape and compactness is striking. Most pros take years to develop this instinctively.",
    ],
    hidden: [
      "Smart player. Makes the right decision more often than not, which at this age is impressive. Could go far.",
      "There's a calmness under pressure that you can't coach. He'll thrive when the stakes get bigger.",
      "His awareness is excellent — always knows where the pressure is coming from, always has an answer ready.",
    ],
  },

  qualityPro: {
    technical: [
      "Decent technique, well coached. He'll make a living in the game, but I'm not seeing anything that screams top level.",
      "Solid fundamentals. A sensible signing for a mid-table club looking to build depth.",
      "The execution is consistent, if not spectacular. There's a professional career in there for someone who works hard.",
    ],
    physical: [
      "Good engine on him. Covers ground well and wins his share of physical duels. Professional career written all over him.",
      "The physicality is there for the lower reaches of the top flight. Won't blow you away, but won't let you down either.",
      "Strong lad, decent pace. Nothing that makes you stop and stare, but you'd take him in a squad without hesitation.",
    ],
    mental: [
      "Steady head. Nothing flashy, but reliable. The kind of player a coach trusts.",
      "Makes sensible decisions. Won't unlock defences on his own, but won't give it away cheaply either.",
      "Mentally consistent. That's rarer than it sounds at this level, and it'll carry him further than his talent alone might suggest.",
    ],
    tactical: [
      "Positionally sound. He knows where to be and when to be there — the basics are well-drilled.",
      "Good understanding of his defensive responsibilities. A coach who organises well will get solid value from him.",
      "His positioning keeps him out of trouble more often than not. At the professional level, that's half the battle.",
    ],
    hidden: [
      "Steady head. Nothing flashy, but reliable. The kind of player a coach trusts.",
      "Makes sensible decisions. Won't unlock defences on his own, but won't give it away cheaply either.",
      "Mentally consistent. That's rarer than it sounds at this level, and it'll carry him further than his talent alone might suggest.",
    ],
  },

  journeyman: {
    technical: [
      "He's trying hard, but the technical ceiling feels limited. Might find a home in the lower leagues.",
      "Workmanlike. Gets the job done without frills. There's a club out there for him, just not at the top.",
      "The effort is admirable, the execution less so. Good attitude can take a player a long way — he'll need every bit of it.",
    ],
    physical: [
      "Nothing stands out physically. He's competing, but the gap in raw athleticism is visible.",
      "Average athlete at this level. Won't cause problems for opponents, won't get dominated either — just middle of the road.",
      "The physical tools are limited. He compensates with effort, which buys him a career, but not a long one at the top.",
    ],
    mental: [
      "Willing runner but the decision-making is slow. Football intelligence might hold him back.",
      "Tries his hardest, reads the game a beat behind. A patient coach and the right environment could unlock something.",
      "Mentally, he's not quite there yet. Some players grow into it; others don't. I'd be cautious.",
    ],
    tactical: [
      "Positionally naive. Could be coached out of it, but at this age the instincts should be sharper.",
      "He's still learning the basic patterns. Not unworkable, but he's behind where you'd want him to be at this stage.",
      "Lacks tactical awareness. Gets caught out of position more than once — that's a fundamental concern.",
    ],
    hidden: [
      "Willing runner but the decision-making is slow. Football intelligence might hold him back.",
      "Tries his hardest, reads the game a beat behind. A patient coach and the right environment could unlock something.",
      "Mentally, he's not quite there yet. Some players grow into it; others don't. I'd be cautious.",
    ],
  },
};

// =============================================================================
// HELPER: DETERMINE PRIMARY DOMAIN
// =============================================================================

/**
 * Infer an attention domain from the player's visible position and stable id.
 * Hidden player attributes are deliberately not consulted.
 */
export function getPlayerPrimaryDomain(youth: UnsignedYouth): AttributeDomain {
  const position = youth.player.position;
  const roleDomains: Partial<Record<typeof position, AttributeDomain[]>> = {
    GK: ["mental", "tactical"],
    CB: ["tactical", "physical"],
    LB: ["physical", "tactical"],
    RB: ["physical", "tactical"],
    CDM: ["tactical", "mental"],
    CM: ["tactical", "technical"],
    CAM: ["technical", "tactical"],
    LW: ["technical", "physical"],
    RW: ["technical", "physical"],
    ST: ["technical", "mental"],
  };
  const candidates = roleDomains[position] ?? ["technical", "tactical"];
  const idHash = [...youth.player.id].reduce(
    (total, character) => total + character.charCodeAt(0),
    0,
  );
  return candidates[idHash % candidates.length];
}

// =============================================================================
// PERK MODIFIERS TYPE
// =============================================================================

export interface GutFeelingPerkModifiers {
  /** Multiplier applied when the observed youth is below the configured max age. */
  gutFeelingMultiplier?: number;
  /** Exclusive age ceiling for the gut-feeling multiplier. */
  gutFeelingMaxAge?: number;
  /** Appends a broad, evidence-bounded projection signal to the narrative. */
  paEstimate?: boolean;
}

// =============================================================================
// MAIN: ROLL GUT FEELING
// =============================================================================

/**
 * Attempt to generate a gut feeling during an unsigned youth observation.
 *
 * Returns a `GutFeeling` if the roll succeeds, or `null` if the scout has
 * no flash of instinct this session.
 *
 * Chance calculation:
 *   base = 10%
 *   + 2% per point of scout.attributes.intuition above 10
 *   + 1% per specializationLevel when scout.primarySpecialization === "youth"
 *   × context multiplier  (followUpSession = 2×, streetFootball = 1.5×, else 1×)
 *   × perkModifiers.gutFeelingMultiplier if youth.player.age < gutFeelingMaxAge
 *
 * Reliability weights intuition and potential assessment equally (40% each),
 * with up to 20% from youth specialization. Even an expert remains fallible.
 */
export function rollGutFeeling(
  rng: RNG,
  scout: Scout,
  youth: UnsignedYouth,
  context: ObservationContext,
  perkModifiers?: GutFeelingPerkModifiers,
  /** Fractional bonus to gut feeling trigger rate from equipment (e.g. 0.20 = +20%). */
  equipmentGutFeelingBonus?: number,
): GutFeeling | null {
  // --- Compute raw chance ---
  const intuitionBonus = Math.max(0, scout.attributes.intuition - 10) * 0.02;
  const isYouthSpec = scout.primarySpecialization === "youth";
  const specBonus = isYouthSpec ? scout.specializationLevel * 0.01 : 0;

  let chance = 0.10 + intuitionBonus + specBonus;

  // Context multiplier
  if (context === "followUpSession") {
    chance *= 2;
  } else if (context === "streetFootball") {
    chance *= 1.5;
  }

  // Perk multiplier for very young players
  if (
    (perkModifiers?.gutFeelingMultiplier ?? 1) > 1
    && youth.player.age < (perkModifiers?.gutFeelingMaxAge ?? 0)
  ) {
    chance *= perkModifiers?.gutFeelingMultiplier ?? 1;
  }

  // Equipment gut feeling bonus (multiplicative with base chance)
  if (equipmentGutFeelingBonus && equipmentGutFeelingBonus > 0) {
    chance *= 1 + equipmentGutFeelingBonus;
  }

  // Stacked progression, context, perk, and equipment modifiers can exceed a
  // certainty threshold in long careers. RNG.chance intentionally rejects
  // invalid probabilities, so saturate the derived gameplay chance here.
  chance = Math.max(0, Math.min(1, chance));

  // --- Roll ---
  if (!rng.chance(chance)) {
    return null;
  }

  // --- Determine trigger domain ---
  const triggerDomain = getPlayerPrimaryDomain(youth);

  // --- Calculate reliability ---
  const youthSpecLevel = isYouthSpec ? scout.specializationLevel : 0;
  const reliability = Math.min(
    0.85,
    0.4 * Math.min(20, scout.attributes.intuition) / 20
      + 0.4 * Math.min(20, scout.skills.potentialAssessment) / 20
      + 0.2 * Math.min(20, youthSpecLevel) / 20,
  );

  const visibleSignal = youth.buzzLevel * 0.6 + youth.visibility * 0.4;
  const perceivedTier = readUpsideHunch(rng, youth.player, reliability, visibleSignal);
  const templates = GUT_FEELING_TEMPLATES[perceivedTier][triggerDomain];
  const instinctCaveat = reliability >= 0.65
    ? "It is still an instinct, and it needs repeat evidence."
    : "It is only a flash of instinct; I could be reading too much into it.";
  const narrative = `${rng.pick(templates)} ${instinctCaveat}`;

  // --- Build and return GutFeeling ---
  const gutFeeling: GutFeeling = {
    id: `gf_${rng.nextInt(100000, 999999)}`,
    playerId: youth.player.id,
    narrative,
    triggerDomain,
    reliability,
    perceivedTier,
    // wasAccurate is set retroactively — omit here
    week: 0,   // caller is responsible for setting week/season from GameState
    season: 0, // caller is responsible for setting week/season from GameState
  };

  return gutFeeling;
}

// =============================================================================
// FORMAT: GUT FEELING WITH OPTIONAL PROJECTION SIGNAL
// =============================================================================

/**
 * Return the gut feeling narrative, optionally appended with a rough projection
 * signal when the scout holds the `paEstimate` perk.
 *
 * The signal is expressed as a broad, fallible star range derived from the
 * perceived tier and never reads the hidden potential value.
 */
export function formatGutFeelingWithPA(
  gutFeeling: GutFeeling,
  _youth: UnsignedYouth,
  perkModifiers?: GutFeelingPerkModifiers,
  /** Fractional equipment bonus to projection-signal stability (e.g. 0.10 = +10%). */
  accuracyBonus?: number,
): string {
  if (perkModifiers?.paEstimate !== true) {
    return gutFeeling.narrative;
  }

  const hash = [...gutFeeling.id].reduce(
    (total, character) => total + character.charCodeAt(0),
    0,
  );
  const tierCenter: Record<WonderkidTier, number> = {
    journeyman: 1.75,
    qualityPro: 2.75,
    worldClass: 3.75,
    generational: 4.5,
  };
  const drift = ((hash % 5) - 2) * (1 - gutFeeling.reliability) * 0.25;
  const center = Math.max(0.5, Math.min(5, tierCenter[gutFeeling.perceivedTier ?? "qualityPro"] + drift));
  const uncertainty = Math.max(
    1,
    1.75 - gutFeeling.reliability * 0.6 - Math.min(0.25, (accuracyBonus ?? 0)),
  );
  const low = Math.max(0.5, Math.floor((center - uncertainty) * 2) / 2);
  const high = Math.min(5, Math.ceil((center + uncertainty) * 2) / 2);

  return `${gutFeeling.narrative} Rough upside signal: ${low.toFixed(1)}–${high.toFixed(1)} stars. Treat that as a hypothesis, not a measurement.`;
}
