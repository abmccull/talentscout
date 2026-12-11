/**
 * High-Stakes Touchline Encounters — rare, state-grounded field moments that
 * interrupt routine weekly simulation with real, permanent consequences.
 *
 * Pure engine module (no React/store imports). Every encounter binds to real
 * players, rivals, contacts, or tournaments in the live GameState and records
 * permanent changes (hidden-trait reveals, trust, exposure, cash, discoveries,
 * and consequence-ledger entries).
 */

import type {
  Activity,
  GameState,
  Observation,
  Player,
  UnsignedYouth,
} from "./types";
import { createRNG } from "../rng";
import { careerDate, recordReputationChange } from "../career/reputationJournal";
import { applyBalanceTransaction } from "../finance/expenses";
import { recordDiscovery } from "../career/discoveryTracking";
import { addGameWeeks, gameWeeksBetween } from "./gameDate";
import type { ConsequenceEffect, ConsequenceRecord, ScheduledCallback } from "../consequences/types";

export type TouchlineEncounterKind =
  | "rival_two_rows_behind"
  | "off_record_medical_whisper"
  | "parent_touchline_gate"
  | "driving_rain_temperament_test"
  | "academy_director_sidebar"
  | "disgruntled_rival_informant"
  | "late_sub_impact"
  | "tournament_scout_whisper"
  | "coach_tactical_role_dispute"
  | "agent_exclusivity_pressure"
  | "injured_starter_opportunity"
  | "scout_network_pitchside_tip";

export type RevealableHiddenTrait =
  | "injuryProneness"
  | "bigGameTemperament"
  | "consistency"
  | "professionalism"
  | "composure";

export interface TouchlineDelayedConsequenceSpec {
  /** Number of weeks later the ripple fires through the consequence processor. */
  delayWeeks: number;
  /** Concrete causal explanation surfaced in inbox and Story Archive. */
  summary: string;
  reputationDelta?: number;
  contactTrustDelta?: { contactId: string; delta: number };
  tags?: string[];
}

export interface TouchlineEncounterEffect {
  reputationDelta?: number;
  fatigueDelta?: number;
  cashDelta?: number;
  contactTrustDelta?: { contactId: string; delta: number };
  revealHiddenTrait?: { playerId: string; trait: RevealableHiddenTrait };
  exposureDelta?: { playerId: string; delta: number };
  discoverPlayerId?: string;
  extraObservationNote?: { playerId: string; note: string };
  delayedConsequence?: TouchlineDelayedConsequenceSpec;
}

export interface TouchlineEncounterOption {
  id: string;
  label: string;
  description: string;
  knownTradeoffs: string[];
  cost?: number;
  effects: TouchlineEncounterEffect;
}

export interface TouchlineEncounterState {
  id: string;
  kind: TouchlineEncounterKind;
  headline: string;
  scene: string;
  stakes: string;
  relatedPlayerId?: string;
  relatedPlayerName?: string;
  relatedContactId?: string;
  relatedContactName?: string;
  relatedRivalId?: string;
  relatedRivalName?: string;
  options: TouchlineEncounterOption[];
  selectedOptionId?: string;
  outcomeSummary?: string;
}

const TOUCHLINE_GLOBAL_SPACING_WEEKS = 5;
const TOUCHLINE_KIND_COOLDOWN_WEEKS = 30;
const TOUCHLINE_KIND_CAREER_CAP = 2;

const FIELD_ACTIVITIES = new Set<Activity["type"]>([
  "attendMatch",
  "schoolMatch",
  "grassrootsTournament",
  "streetFootball",
  "academyTrialDay",
  "youthFestival",
  "youthTournament",
  "academyVisit",
  "trainingVisit",
  "reserveMatch",
  "trialMatch",
  "followUpSession",
  "parentCoachMeeting",
  "agentShowcase",
  "agencyShowcase",
]);

function fullName(player: Pick<Player, "firstName" | "lastName">): string {
  return `${player.firstName} ${player.lastName}`.trim();
}

function resolveCandidatePlayer(
  state: GameState,
  activity: Activity,
  observedPlayerIds: readonly string[],
): Player | undefined {
  const candidates = [
    activity.targetId,
    ...(activity.identifiableYouthIds ?? []),
    ...observedPlayerIds,
    ...(state.watchlist ?? []),
  ].filter((id): id is string => Boolean(id));

  for (const id of candidates) {
    const active = state.players[id];
    if (active) return active;
    const youth = state.unsignedYouth?.[id]?.player
      ?? Object.values(state.unsignedYouth ?? {}).find((u) => u.player.id === id)?.player;
    if (youth) return youth;
  }
  const fallbackYouth = Object.values(state.unsignedYouth ?? {}).find(
    (u) => !u.placed && !u.retired,
  );
  return fallbackYouth?.player ?? Object.values(state.players)[0];
}

function resolveUndiscoveredYouth(state: GameState): UnsignedYouth | undefined {
  return Object.values(state.unsignedYouth ?? {}).find(
    (u) => !u.placed && !u.retired && !u.discoveredBy.includes(state.scout.id),
  );
}

function hiddenTraitValue(player: Player, trait: RevealableHiddenTrait): number {
  const attrVal = player.attributes?.[trait];
  if (typeof attrVal === "number" && Number.isFinite(attrVal)) return attrVal;
  if (trait === "injuryProneness") return player.injuryHistory?.injuryProneness ?? 10;
  return 10;
}

function formatHiddenTraitReading(trait: RevealableHiddenTrait, value: number): string {
  if (trait === "injuryProneness") {
    if (value >= 15) return `High injury proneness (${value}/20) — chronic load red flag`;
    if (value >= 11) return `Moderate injury proneness (${value}/20) — manage minutes carefully`;
    return `Low injury proneness (${value}/20) — durable physical profile`;
  }
  const labelMap: Record<Exclude<RevealableHiddenTrait, "injuryProneness">, string> = {
    bigGameTemperament: "Big-game temperament",
    consistency: "Match-to-match consistency",
    professionalism: "Professional habits",
    composure: "On-ball composure",
  };
  const band = value >= 15 ? "standout" : value >= 11 ? "reliable" : "volatile";
  return `${labelMap[trait]}: ${value}/20 (${band})`;
}

function readTouchlineEncounterHistory(state: GameState): {
  minWeeksSinceAny: number;
  kindCounts: Map<string, number>;
  kindLastAge: Map<string, number>;
} {
  const now = { season: state.currentSeason, week: state.currentWeek };
  let minWeeksSinceAny = Number.POSITIVE_INFINITY;
  const kindCounts = new Map<string, number>();
  const kindLastAge = new Map<string, number>();

  const persisted = state.eventDirector?.touchlineEncounterHistory;
  if (persisted) {
    if (persisted.lastDate) {
      const age = gameWeeksBetween(state.fixtures, persisted.lastDate, now);
      if (age >= 0 && age < minWeeksSinceAny) minWeeksSinceAny = age;
    }
    for (const [kind, count] of Object.entries(persisted.kindCounts ?? {})) {
      if (count > 0) kindCounts.set(kind, count);
    }
    for (const [kind, date] of Object.entries(persisted.kindLastDate ?? {})) {
      const age = gameWeeksBetween(state.fixtures, date, now);
      if (age >= 0) kindLastAge.set(kind, age);
    }
  }

  const decisionCounts = new Map<string, number>();
  for (const decision of Object.values(state.consequenceState?.decisions ?? {})) {
    if (decision.metadata?.sourceKind !== "touchlineEncounter" && !decision.id.startsWith("touchline:")) {
      continue;
    }
    const age = gameWeeksBetween(state.fixtures, decision.offeredAt, now);
    if (age >= 0 && age < minWeeksSinceAny) {
      minWeeksSinceAny = age;
    }
    const kind = typeof decision.metadata?.kind === "string"
      ? decision.metadata.kind
      : decision.id.split(":").at(-1);
    if (!kind) continue;
    decisionCounts.set(kind, (decisionCounts.get(kind) ?? 0) + 1);
    const prevAge = kindLastAge.get(kind);
    if (age >= 0 && (prevAge === undefined || age < prevAge)) {
      kindLastAge.set(kind, age);
    }
  }
  for (const [kind, count] of decisionCounts.entries()) {
    kindCounts.set(kind, Math.max(kindCounts.get(kind) ?? 0, count));
  }
  return { minWeeksSinceAny, kindCounts, kindLastAge };
}

/**
 * Deterministically roll at most one high-stakes touchline encounter for a
 * scheduled field day. Enforces global spacing (5 weeks) and persistent per-kind
 * career cap (2) / cooldown (30 weeks) so every interruption stays fresh.
 */
export function rollTouchlineEncounterForDay(input: {
  state: GameState;
  activity: Activity | null;
  dayIndex: number;
  observedPlayerIds?: readonly string[];
  alreadyTriggeredKindsThisWeek?: ReadonlySet<TouchlineEncounterKind>;
  allowOpeningDay?: boolean;
}): TouchlineEncounterState | undefined {
  const { state, activity, dayIndex, observedPlayerIds = [], alreadyTriggeredKindsThisWeek, allowOpeningDay = false } = input;
  if (!activity || !FIELD_ACTIVITIES.has(activity.type)) return undefined;
  if (!allowOpeningDay && dayIndex < 1) return undefined;
  // Cap at 1 high-stakes encounter per week so every interruption feels rare and sharp.
  if (alreadyTriggeredKindsThisWeek && alreadyTriggeredKindsThisWeek.size >= 1) return undefined;

  const history = readTouchlineEncounterHistory(state);
  if (history.minWeeksSinceAny < TOUCHLINE_GLOBAL_SPACING_WEEKS) return undefined;

  const rng = createRNG(
    `${state.seed}:touchline:s${state.currentSeason}:w${state.currentWeek}:d${dayIndex}:${activity.type}`,
  );
  // Throttled rare rates (~8% ordinary field days, ~16% high-stakes venues) -> ~10-16 per 6-season career.
  const isHighStakesVenue = activity.type === "youthTournament"
    || activity.type === "grassrootsTournament"
    || activity.type === "youthFestival"
    || activity.type === "attendMatch"
    || activity.type === "academyTrialDay";
  if (!rng.chance(isHighStakesVenue ? 0.16 : 0.08)) return undefined;

  const player = resolveCandidatePlayer(state, activity, observedPlayerIds);
  const rivals = Object.values(state.rivalScouts ?? {});
  const rival = rivals.length > 0 ? rng.pick(rivals) : undefined;
  const activeContacts = Object.values(state.contacts ?? {}).filter((c) => !c.dormant);
  const contact = activeContacts.length > 0 ? rng.pick(activeContacts) : undefined;
  const undiscovered = resolveUndiscoveredYouth(state);
  const balance = state.finances?.balance ?? 0;

  const eligibleKinds: TouchlineEncounterKind[] = [];
  if (player && rival) eligibleKinds.push("rival_two_rows_behind");
  if (player) eligibleKinds.push("off_record_medical_whisper");
  if (player && (player.age <= 18 || activity.type === "schoolMatch" || activity.type === "parentCoachMeeting")) {
    eligibleKinds.push("parent_touchline_gate");
  }
  if (player && (activity.type === "attendMatch" || activity.type === "schoolMatch" || activity.type === "grassrootsTournament")) {
    eligibleKinds.push("driving_rain_temperament_test");
  }
  if (contact && player) eligibleKinds.push("academy_director_sidebar");
  if (rival && balance >= 350) eligibleKinds.push("disgruntled_rival_informant");
  if (undiscovered && (activity.type === "schoolMatch" || activity.type === "grassrootsTournament" || activity.type === "streetFootball" || activity.type === "youthFestival")) {
    eligibleKinds.push("late_sub_impact");
  }
  if (contact && player && isHighStakesVenue) eligibleKinds.push("tournament_scout_whisper");
  if (player && (activity.type === "attendMatch" || activity.type === "schoolMatch" || activity.type === "academyTrialDay" || activity.type === "trainingVisit")) {
    eligibleKinds.push("coach_tactical_role_dispute");
  }
  if (player && (balance >= 300 || isHighStakesVenue)) {
    eligibleKinds.push("agent_exclusivity_pressure");
  }
  if (player && (activity.type === "attendMatch" || activity.type === "schoolMatch" || activity.type === "grassrootsTournament" || activity.type === "youthTournament")) {
    eligibleKinds.push("injured_starter_opportunity");
  }
  if (contact && player) {
    eligibleKinds.push("scout_network_pitchside_tip");
  }

  const filtered = eligibleKinds.filter((k) => {
    if (alreadyTriggeredKindsThisWeek?.has(k)) return false;
    if ((history.kindCounts.get(k) ?? 0) >= TOUCHLINE_KIND_CAREER_CAP) return false;
    const lastAge = history.kindLastAge.get(k);
    if (lastAge !== undefined && lastAge < TOUCHLINE_KIND_COOLDOWN_WEEKS) return false;
    return true;
  });
  if (filtered.length === 0) return undefined;

  const kind = rng.pick(filtered);
  const id = `touchline:s${state.currentSeason}w${state.currentWeek}d${dayIndex}:${kind}`;
  const playerName = player ? fullName(player) : "the prospect";

  switch (kind) {
    case "rival_two_rows_behind": {
      const rivalName = rival!.name;
      return {
        id,
        kind,
        headline: `${rivalName} Is Sitting Two Rows Behind You`,
        scene: `Halfway through the first half you catch ${rivalName} circling ${playerName}'s shirt number and muttering into a voice recorder. If they file tonight, your quiet lead turns into a bidding war.`,
        stakes: "Protect your early-mover window, trade notes for hidden mental intel, or absorb extra workload to verify temperament.",
        relatedPlayerId: player!.id,
        relatedPlayerName: playerName,
        relatedRivalId: rival!.id,
        relatedRivalName: rivalName,
        options: [
          {
            id: "misdirect",
            label: "Feed a cold trail at half-time",
            description: `Chat casually about another winger to cool ${rivalName}'s urgency on ${playerName}.`,
            knownTradeoffs: ["Slows market exposure on this prospect", "Small ethical reputation risk if noticed (-1 rep)", "Delayed rival backlash risk in 8 weeks"],
            effects: {
              reputationDelta: -1,
              exposureDelta: { playerId: player!.id, delta: -18 },
              extraObservationNote: {
                playerId: player!.id,
                note: `Touchline misdirection kept ${rivalName} off the scent temporarily.`,
              },
              delayedConsequence: {
                delayWeeks: 8,
                summary: `${rivalName} realized you steered them onto a cold trail around ${playerName}, sparking wary talk on the circuit (-1 reputation).`,
                reputationDelta: -1,
                tags: ["touchline-callback", "rival-friction"],
              },
            },
          },
          {
            id: "trade_notes",
            label: "Swap brief notes with them",
            description: `Compare impressions openly to cross-check ${playerName}'s big-match composure.`,
            knownTradeoffs: ["Reveals true big-match composure", "Raises market exposure (+14)"],
            effects: {
              revealHiddenTrait: { playerId: player!.id, trait: "bigGameTemperament" },
              exposureDelta: { playerId: player!.id, delta: 14 },
            },
          },
          {
            id: "deep_verify",
            label: "Stay silent and shadow every touch",
            description: `Ignore ${rivalName} and chart ${playerName}'s off-ball body language until the final whistle.`,
            knownTradeoffs: ["Reveals true temperament", "+3 scout fatigue"],
            effects: {
              fatigueDelta: 3,
              revealHiddenTrait: { playerId: player!.id, trait: "composure" },
            },
          },
        ],
      };
    }

    case "off_record_medical_whisper": {
      return {
        id,
        kind,
        headline: "Off-the-Record Physio Whisper",
        scene: `A club physio leaving the touchline quietly warns you that ${playerName} has been strapping the same hamstring for six weeks—nothing in public reports yet.`,
        stakes: "Pay for a private medical screen to learn the exact durability truth before backing them, or save your budget.",
        relatedPlayerId: player!.id,
        relatedPlayerName: playerName,
        options: [
          {
            id: "private_screen",
            label: "Commission private physio screen (£250)",
            description: `Get a clean independent read on ${playerName}'s true injury proneness.`,
            cost: 250,
            knownTradeoffs: ["Costs £250", "Reveals exact injury proneness rating", "Delayed due-diligence credit in 10 weeks"],
            effects: {
              cashDelta: -250,
              revealHiddenTrait: { playerId: player!.id, trait: "injuryProneness" },
              delayedConsequence: {
                delayWeeks: 10,
                summary: `Recruitment medical leads praised your early independent physio check on ${playerName}, raising trust in your risk screening (+2 reputation).`,
                reputationDelta: 2,
                tags: ["touchline-callback", "medical-diligence"],
              },
            },
          },
          {
            id: "ask_directly",
            label: "Ask the coaching staff straight",
            description: "Test their candor directly after the match without paying for a private file.",
            knownTradeoffs: ["Free", "Reveals durability trend", "+2 scout fatigue"],
            effects: {
              fatigueDelta: 2,
              revealHiddenTrait: { playerId: player!.id, trait: "injuryProneness" },
              extraObservationNote: {
                playerId: player!.id,
                note: "Direct touchline conversation confirmed workload history.",
              },
            },
          },
          {
            id: "log_caution",
            label: "Flag caution in your notebook and move on",
            description: "Keep your cash and energy; monitor future minutes instead.",
            knownTradeoffs: ["No cost or fatigue", "Durability stays unverified"],
            effects: {
              extraObservationNote: {
                playerId: player!.id,
                note: "Unverified physio whisper regarding recurring hamstring load.",
              },
            },
          },
        ],
      };
    }

    case "parent_touchline_gate": {
      return {
        id,
        kind,
        headline: `A Quiet Word With ${playerName}'s Family`,
        scene: `By the car park gate, ${playerName}'s parent asks you point-blank whether to keep them focused on school for another term or push for an immediate club trial while clubs are calling.`,
        stakes: "Shape the player's pathway pace, family loyalty, and how quickly rivals hear about them.",
        relatedPlayerId: player!.id,
        relatedPlayerName: playerName,
        options: [
          {
            id: "counsel_patience",
            label: "Counsel patience and school stability",
            description: "Advise waiting for the right environment instead of rushing the first offer.",
            knownTradeoffs: ["+2 reputation", "Keeps market exposure low (-15)", "Reveals professionalism", "Delayed family goodwill in 12 weeks"],
            effects: {
              reputationDelta: 2,
              exposureDelta: { playerId: player!.id, delta: -15 },
              revealHiddenTrait: { playerId: player!.id, trait: "professionalism" },
              delayedConsequence: {
                delayWeeks: 12,
                summary: `${playerName}'s family remembered your steady school-first counsel and recommended your name to other parents in the region (+2 reputation).`,
                reputationDelta: 2,
                tags: ["touchline-callback", "family-trust"],
              },
            },
          },
          {
            id: "push_trial",
            label: "Push for an immediate trial window",
            description: "Encourage striking while form is hot, accepting louder market chatter.",
            knownTradeoffs: ["Fast-tracks club momentum", "Raises market exposure (+18)", "+2 scout fatigue", "Delayed scrutiny in 8 weeks"],
            effects: {
              fatigueDelta: 2,
              exposureDelta: { playerId: player!.id, delta: 18 },
              extraObservationNote: {
                playerId: player!.id,
                note: "Family open to immediate club trial showcase.",
              },
              delayedConsequence: {
                delayWeeks: 8,
                summary: `Pushing ${playerName} into an early trial drew extra eyes quickly; families noted your urgency-first style on the youth circuit (+1 reputation).`,
                reputationDelta: 1,
                tags: ["touchline-callback", "trial-rush"],
              },
            },
          },
        ],
      };
    }

    case "driving_rain_temperament_test": {
      return {
        id,
        kind,
        headline: "Driving Rain Exposes True Nerve",
        scene: `Sideways rain turns the pitch into a bog and the home touchline turns hostile. Half the players hide from the ball—this is the exact moment hidden mental traits show up.`,
        stakes: "Decide whether to spend the miserable second half logging mental composure, physical resilience, or staff relationships.",
        relatedPlayerId: player!.id,
        relatedPlayerName: playerName,
        relatedContactId: contact?.id,
        relatedContactName: contact?.name,
        options: [
          {
            id: "track_nerve",
            label: "Chart every touch under pressure",
            description: `Stay pitch-side in the downpour to verify ${playerName}'s consistency and composure.`,
            knownTradeoffs: ["Reveals true consistency", "+3 scout fatigue", "Delayed touchline respect in 6 weeks"],
            effects: {
              fatigueDelta: 3,
              revealHiddenTrait: { playerId: player!.id, trait: "consistency" },
              delayedConsequence: {
                delayWeeks: 6,
                summary: `Coaches noticed you stayed pitch-side through the downpour charting ${playerName}, earning quiet respect for your work ethic (+1 reputation).`,
                reputationDelta: 1,
                tags: ["touchline-callback", "work-ethic"],
              },
            },
          },
          {
            id: "track_durability",
            label: "Monitor heavy-turf recovery",
            description: `Watch how ${playerName} holds up physically after 70 heavy minutes.`,
            knownTradeoffs: ["Reveals true injury proneness", "+1 scout fatigue"],
            effects: {
              fatigueDelta: 1,
              revealHiddenTrait: { playerId: player!.id, trait: "injuryProneness" },
            },
          },
          ...(contact ? [{
            id: "awning_talk",
            label: `Step under the awning with ${contact.name}`,
            description: "Trade weather-proof football talk and deepen your relationship.",
            knownTradeoffs: [`+6 trust with ${contact.name}`, "No hidden trait revealed"],
            effects: {
              contactTrustDelta: { contactId: contact.id, delta: 6 },
            },
          }] : []),
        ],
      };
    }

    case "academy_director_sidebar": {
      const contactName = contact!.name;
      return {
        id,
        kind,
        headline: `${contactName} Asks for an Off-the-Record Verdict`,
        scene: `${contactName} catches you near the tunnel and asks plainly whether ${playerName} has the temperament for the next level before their committee meets Monday.`,
        stakes: "Share an honest read to earn lasting institutional trust, or guard your private evaluation.",
        relatedPlayerId: player!.id,
        relatedPlayerName: playerName,
        relatedContactId: contact!.id,
        relatedContactName: contactName,
        options: [
          {
            id: "give_candid_verdict",
            label: "Give an honest, detailed read",
            description: `Back your judgment openly with ${contactName}.`,
            knownTradeoffs: [`+7 trust with ${contactName}`, "+1 reputation", "Raises prospect exposure (+10)", "Delayed boardroom echo in 10 weeks"],
            effects: {
              reputationDelta: 1,
              contactTrustDelta: { contactId: contact!.id, delta: 7 },
              exposureDelta: { playerId: player!.id, delta: 10 },
              delayedConsequence: {
                delayWeeks: 10,
                summary: `${contactName} cited your candid tunnel assessment on ${playerName} during committee follow-up, elevating your standing (+2 reputation).`,
                reputationDelta: 2,
                tags: ["touchline-callback", "boardroom-echo"],
              },
            },
          },
          {
            id: "hold_cards",
            label: "Keep your assessment private",
            description: "Protect your competitive edge on the player without tipping off their committee.",
            knownTradeoffs: ["Keeps prospect exposure down (-12)", `-3 trust with ${contactName}`],
            effects: {
              contactTrustDelta: { contactId: contact!.id, delta: -3 },
              exposureDelta: { playerId: player!.id, delta: -12 },
            },
          },
          {
            id: "joint_watch",
            label: "Offer to review the second half together",
            description: "Put in the extra work alongside them to verify temperament firsthand.",
            knownTradeoffs: [`+4 trust with ${contactName}`, "Reveals true temperament", "+2 scout fatigue"],
            effects: {
              fatigueDelta: 2,
              contactTrustDelta: { contactId: contact!.id, delta: 4 },
              revealHiddenTrait: { playerId: player!.id, trait: "composure" },
            },
          },
        ],
      };
    }

    case "disgruntled_rival_informant": {
      const rivalName = rival!.name;
      const target = undiscovered?.player ?? player;
      return {
        id,
        kind,
        headline: `A Former Associate of ${rivalName} Offers a Leak`,
        scene: `Outside the ground, a disgruntled fixer who recently fell out with ${rivalName} offers to sell their private shortlist notes on ${target ? fullName(target) : "an emerging prospect"} for £350.`,
        stakes: "Buy dirty intel for an immediate edge, or walk away clean to protect your reputation.",
        relatedRivalId: rival!.id,
        relatedRivalName: rivalName,
        relatedPlayerId: target?.id,
        relatedPlayerName: target ? fullName(target) : undefined,
        options: [
          {
            id: "buy_leak",
            label: "Pay £350 for the leaked dossier",
            description: "Acquire the rival's hidden notes and surface the prospect immediately.",
            cost: 350,
            knownTradeoffs: ["Costs £350", "Ethical standing hit (-2 rep)", "Reveals hidden professionalism & surfaces lead", "Delayed leak fallout in 14 weeks"],
            effects: {
              cashDelta: -350,
              reputationDelta: -2,
              ...(target ? {
                discoverPlayerId: undiscovered ? undiscovered.player.id : undefined,
                revealHiddenTrait: { playerId: target.id, trait: "professionalism" as const },
              } : {}),
              delayedConsequence: {
                delayWeeks: 14,
                summary: `Rumors traced the leaked shortlist back to your desk fourteen weeks later, costing you standing with rival directors (-2 reputation).`,
                reputationDelta: -2,
                tags: ["touchline-callback", "leak-fallout"],
              },
            },
          },
          {
            id: "refuse_clean",
            label: "Turn it down flat",
            description: "Refuse stolen notes and keep your scouting desk above reproach.",
            knownTradeoffs: ["+2 reputation", "No leaked intel", "Delayed integrity dividend in 12 weeks"],
            effects: {
              reputationDelta: 2,
              delayedConsequence: {
                delayWeeks: 12,
                summary: `Word reached senior recruitment circles that you turned away stolen shortlist notes cleanly, strengthening your reputation (+2 reputation).`,
                reputationDelta: 2,
                tags: ["touchline-callback", "integrity-dividend"],
              },
            },
          },
        ],
      };
    }

    case "late_sub_impact": {
      const sub = undiscovered!.player;
      const subName = fullName(sub);
      return {
        id,
        kind,
        headline: `Unlisted 70th-Minute Sub Changes the Match`,
        scene: `${subName} (${sub.position}, age ${sub.age}) wasn't on any pre-match sheet, yet within ten minutes of coming on they've split the back line twice and drawn gasps from the touchline.`,
        stakes: "Pivot your notebook right now to claim a true first-mover discovery, or stay locked on your original brief.",
        relatedPlayerId: sub.id,
        relatedPlayerName: subName,
        options: [
          {
            id: "pivot_to_sub",
            label: `Pivot immediately to ${subName}`,
            description: "Log an immediate live discovery and lock in an early-mover read before anyone else writes the name down.",
            knownTradeoffs: [`Discovers ${subName} with low exposure`, "Reveals big-match composure", "+2 scout fatigue", "Delayed first-mover echo in 12 weeks"],
            effects: {
              fatigueDelta: 2,
              discoverPlayerId: sub.id,
              revealHiddenTrait: { playerId: sub.id, trait: "bigGameTemperament" },
              exposureDelta: { playerId: sub.id, delta: -10 },
              delayedConsequence: {
                delayWeeks: 12,
                summary: `Your live 70th-minute pivot onto ${subName} stood out twelve weeks later as clubs scrambled to catch up with your early file (+2 reputation).`,
                reputationDelta: 2,
                tags: ["touchline-callback", "first-mover"],
              },
            },
          },
          {
            id: "stick_to_brief",
            label: "Stay disciplined on your original target",
            description: "Finish your scheduled evaluation without chasing a 20-minute cameo.",
            knownTradeoffs: ["+1 reputation for discipline", `${subName} remains undiscovered`],
            effects: {
              reputationDelta: 1,
            },
          },
        ],
      };
    }

    case "tournament_scout_whisper": {
      const contactName = contact!.name;
      return {
        id,
        kind,
        headline: `${contactName} Flags a Breakout Showcase Performer`,
        scene: `${contactName} pulls you aside between fixtures: "${playerName} has looked a level above all week, and two regional clubs are sending directors for the next round."`,
        stakes: "Act early to lock down hidden consistency intel before the touchline fills up, or preserve your energy.",
        relatedPlayerId: player!.id,
        relatedPlayerName: playerName,
        relatedContactId: contact!.id,
        relatedContactName: contactName,
        options: [
          {
            id: "early_check",
            label: "Run an immediate side-pitch check",
            description: `Watch ${playerName}'s warm-up and second match closely while the touchline is still quiet.`,
            knownTradeoffs: ["Reveals true consistency", "+4 trust with contact", "+2 scout fatigue", "Delayed tournament echo in 8 weeks"],
            effects: {
              fatigueDelta: 2,
              contactTrustDelta: { contactId: contact!.id, delta: 4 },
              revealHiddenTrait: { playerId: player!.id, trait: "consistency" },
              delayedConsequence: {
                delayWeeks: 8,
                summary: `${contactName} credited your early side-pitch work on ${playerName} when regional directors compared tournament notes (+2 reputation).`,
                reputationDelta: 2,
                tags: ["touchline-callback", "tournament"],
              },
            },
          },
          {
            id: "save_energy",
            label: "Thank them and keep your normal schedule",
            description: "Protect your fatigue and let the bracket narrow the field.",
            knownTradeoffs: ["No fatigue cost", "Prospect market exposure rises (+12)"],
            effects: {
              exposureDelta: { playerId: player!.id, delta: 12 },
            },
          },
        ],
      };
    }

    case "coach_tactical_role_dispute": {
      return {
        id,
        kind,
        headline: `Touchline Debate Over ${playerName}'s Best Role`,
        scene: `At full-time, the youth head coach bristles at your position notes: "You've got ${playerName} down as a ${player!.position}, but we're converting them inside this spring—judge them on the new brief or don't file."`,
        stakes: "Back the coach's conversion to win staff access, defend your own read on the record, or grind extra analysis to test consistency.",
        relatedPlayerId: player!.id,
        relatedPlayerName: playerName,
        relatedContactId: contact?.id,
        relatedContactName: contact?.name,
        options: [
          {
            id: "back_conversion",
            label: "Adopt the coach's tactical role frame",
            description: `Align your evaluation notes with the coaching staff's conversion plan for ${playerName}.`,
            knownTradeoffs: [
              contact ? `+5 trust with ${contact.name}` : "+1 reputation with coaching staff",
              "Delayed role-fit review in 10 weeks",
            ],
            effects: {
              ...(contact
                ? { contactTrustDelta: { contactId: contact.id, delta: 5 } }
                : { reputationDelta: 1 }),
              extraObservationNote: {
                playerId: player!.id,
                note: "Evaluated in converted tactical role per coaching staff plan.",
              },
              delayedConsequence: {
                delayWeeks: 10,
                summary: `Ten weeks on, the coaching staff's role conversion on ${playerName} held up in competitive fixtures, reflecting well on your collaborative touchline call (+2 reputation).`,
                reputationDelta: 2,
                tags: ["touchline-callback", "tactical-role"],
              },
            },
          },
          {
            id: "defend_independent_read",
            label: "Stand by your independent position read",
            description: `Politely hold your ground that ${playerName}'s natural instincts belong at ${player!.position}.`,
            knownTradeoffs: [
              "Reveals true composure",
              "+2 reputation for independent judgment",
              contact ? `-2 trust with ${contact.name}` : "+1 scout fatigue",
              "Delayed staff callback in 8 weeks",
            ],
            effects: {
              reputationDelta: 2,
              revealHiddenTrait: { playerId: player!.id, trait: "composure" },
              ...(contact
                ? { contactTrustDelta: { contactId: contact.id, delta: -2 } }
                : { fatigueDelta: 1 }),
              delayedConsequence: {
                delayWeeks: 8,
                summary: `Word circulated on the touchline that you refused to rubber-stamp a rushed role switch on ${playerName}, reinforcing your reputation for independent eyes (+1 reputation).`,
                reputationDelta: 1,
                tags: ["touchline-callback", "independent-eye"],
              },
            },
          },
          {
            id: "chart_heat_movement",
            label: "Stay late to chart off-ball zones yourself",
            description: "Put in extra touchline legwork to test how consistently they adapt across both roles.",
            knownTradeoffs: ["Reveals true consistency", "+3 scout fatigue"],
            effects: {
              fatigueDelta: 3,
              revealHiddenTrait: { playerId: player!.id, trait: "consistency" },
            },
          },
        ],
      };
    }

    case "agent_exclusivity_pressure": {
      return {
        id,
        kind,
        headline: `Intermediary Demands Early Exclusivity on ${playerName}`,
        scene: `An assertive player representative corners you behind the dugout: "Two bigger agencies are circling ${playerName} before the next window. Put down £300 for formal family hospitality and introductions tonight, or we take the dossier elsewhere."`,
        stakes: "Spend cash to quiet rival noise and lock in goodwill, refuse on principle to protect your standing, or step back cleanly.",
        relatedPlayerId: player!.id,
        relatedPlayerName: playerName,
        options: [
          {
            id: "fund_hospitality",
            label: "Fund formal family introduction (£300)",
            description: `Secure early access around ${playerName} and cool market chatter before rivals arrive.`,
            cost: 300,
            knownTradeoffs: ["Costs £300", "Cools market exposure (-20)", "Reveals professionalism", "Delayed mandate ripple in 12 weeks"],
            effects: {
              cashDelta: -300,
              exposureDelta: { playerId: player!.id, delta: -20 },
              revealHiddenTrait: { playerId: player!.id, trait: "professionalism" },
              delayedConsequence: {
                delayWeeks: 12,
                summary: `Twelve weeks after funding the early family introduction for ${playerName}, the intermediary steered warm follow-up access back to your desk (+2 reputation).`,
                reputationDelta: 2,
                tags: ["touchline-callback", "exclusivity"],
              },
            },
          },
          {
            id: "refuse_pressure",
            label: "Refuse the ultimatum and compete on merit",
            description: "Decline pay-to-play gatekeeping and let your actual scouting record speak.",
            knownTradeoffs: ["+2 reputation", "Raises prospect exposure (+14)", "Delayed market echo in 6 weeks"],
            effects: {
              reputationDelta: 2,
              exposureDelta: { playerId: player!.id, delta: 14 },
              delayedConsequence: {
                delayWeeks: 6,
                summary: `Club recruitment heads respected your refusal to bow to agent gatekeeping around ${playerName}, even as rival interest picked up (+1 reputation).`,
                reputationDelta: 1,
                tags: ["touchline-callback", "merit-stance"],
              },
            },
          },
          {
            id: "defer_politely",
            label: "Keep the conversation polite and non-committal",
            description: "Save your cash and energy without burning the bridge.",
            knownTradeoffs: ["No cash or fatigue cost", "Modest exposure rise (+6)"],
            effects: {
              exposureDelta: { playerId: player!.id, delta: 6 },
            },
          },
        ],
      };
    }

    case "injured_starter_opportunity": {
      const replacement = undiscovered?.player ?? player!;
      const replacementName = fullName(replacement);
      return {
        id,
        kind,
        headline: `Warm-Up Injury Thrusts ${replacementName} Into the XI`,
        scene: `Ten minutes before kick-off, the regular starter pulls up clutching their calf in the warm-up. ${replacementName} (${replacement.position}, age ${replacement.age}) is handed a surprise start in front of a quiet touchline.`,
        stakes: "Shadow the emergency starter for an early-mover breakthrough, inspect the injured starter's durability, or use the pause to network.",
        relatedPlayerId: replacement.id,
        relatedPlayerName: replacementName,
        relatedContactId: contact?.id,
        relatedContactName: contact?.name,
        options: [
          {
            id: "shadow_surprise_starter",
            label: `Shadow ${replacementName} from kick-off`,
            description: `Track every high-pressure decision ${replacementName} makes with zero warm-up preparation.`,
            knownTradeoffs: [
              undiscovered ? `Discovers ${replacementName}` : `Cools exposure on ${replacementName}`,
              "Reveals big-game temperament",
              "+2 scout fatigue",
              "Delayed breakthrough check in 10 weeks",
            ],
            effects: {
              fatigueDelta: 2,
              ...(undiscovered
                ? { discoverPlayerId: undiscovered.player.id }
                : { exposureDelta: { playerId: replacement.id, delta: -12 } }),
              revealHiddenTrait: { playerId: replacement.id, trait: "bigGameTemperament" },
              delayedConsequence: {
                delayWeeks: 10,
                summary: `Your warm-up pivot to ${replacementName} aged well—other scouts only began filing on them two months later (+2 reputation).`,
                reputationDelta: 2,
                tags: ["touchline-callback", "surprise-starter"],
              },
            },
          },
          {
            id: "check_medical_prognosis",
            label: "Check the injured starter's load history",
            description: `Confirm whether ${playerName}'s warm-up tweak signals a deeper physical pattern.`,
            knownTradeoffs: ["Reveals true injury proneness", "+1 scout fatigue"],
            effects: {
              fatigueDelta: 1,
              revealHiddenTrait: { playerId: player!.id, trait: "injuryProneness" },
            },
          },
          ...(contact ? [{
            id: "work_touchline_network",
            label: `Debrief the reshuffle with ${contact.name}`,
            description: "Use the pre-match disruption to deepen your contact relationship.",
            knownTradeoffs: [`+5 trust with ${contact.name}`, "No hidden trait revealed"],
            effects: {
              contactTrustDelta: { contactId: contact.id, delta: 5 },
            },
          }] : []),
        ],
      };
    }

    case "scout_network_pitchside_tip": {
      const contactName = contact!.name;
      return {
        id,
        kind,
        headline: `${contactName} Passes a Quiet Pitchside Tip`,
        scene: `Between halves, ${contactName} slips you a folded team sheet: "Word from the backroom is ${playerName}'s current club underestimated their contract leverage—check their habits carefully before anyone else spots the opening."`,
        stakes: "Act quietly on the tip to uncover hidden professionalism and keep exposure low, share credit openly, or stay focused on your planned brief.",
        relatedPlayerId: player!.id,
        relatedPlayerName: playerName,
        relatedContactId: contact!.id,
        relatedContactName: contactName,
        options: [
          {
            id: "act_quietly_on_tip",
            label: "Verify the tip quietly after full-time",
            description: `Stay discreet and cross-check ${playerName}'s professionalism before the market wakes up.`,
            knownTradeoffs: ["Reveals professionalism", "Cools exposure (-14)", "+2 scout fatigue", "Delayed network payback in 9 weeks"],
            effects: {
              fatigueDelta: 2,
              exposureDelta: { playerId: player!.id, delta: -14 },
              revealHiddenTrait: { playerId: player!.id, trait: "professionalism" },
              delayedConsequence: {
                delayWeeks: 9,
                summary: `Keeping ${contactName}'s pitchside tip discreet paid off nine weeks later—your quiet dossier on ${playerName} drew respect across your network (+2 reputation).`,
                reputationDelta: 2,
                tags: ["touchline-callback", "network-tip"],
              },
            },
          },
          {
            id: "share_credit_openly",
            label: `Credit ${contactName} and compare dossiers`,
            description: "Strengthen your alliance openly, accepting a little more market attention.",
            knownTradeoffs: [`+6 trust with ${contactName}`, "+1 reputation", "Exposure rises (+8)"],
            effects: {
              reputationDelta: 1,
              contactTrustDelta: { contactId: contact!.id, delta: 6 },
              exposureDelta: { playerId: player!.id, delta: 8 },
            },
          },
          {
            id: "pocket_tip_for_later",
            label: "Pocket the sheet and stick to your plan",
            description: "Avoid extra fatigue today while keeping the note in your file.",
            knownTradeoffs: ["No fatigue or trust cost", "Unverified tip logged"],
            effects: {
              extraObservationNote: {
                playerId: player!.id,
                note: `Pitchside tip from ${contactName} noted for future follow-up.`,
              },
            },
          },
        ],
      };
    }
  }
}

/**
 * Apply a player's chosen Touchline Encounter option cleanly to GameState.
 */
export function applyTouchlineEncounterChoice(
  state: GameState,
  encounter: TouchlineEncounterState,
  optionId: string,
): { state: GameState; encounter: TouchlineEncounterState } {
  if (encounter.selectedOptionId) return { state, encounter };
  const option = encounter.options.find((opt) => opt.id === optionId);
  if (!option) return { state, encounter };

  const cost = option.cost ?? 0;
  if (cost > 0 && state.finances && state.finances.balance < cost) {
    return { state, encounter };
  }

  let updatedScout = { ...state.scout };
  let updatedFinances = state.finances;
  let updatedContacts = state.contacts;
  let updatedObservations = state.observations;
  let updatedUnsignedYouth = state.unsignedYouth;
  let updatedDiscoveryRecords = state.discoveryRecords;
  let updatedExposure = { ...(state.prospectMarketExposure ?? {}) };
  const summaryParts: string[] = [];

  const eff = option.effects;

  if (eff.cashDelta && updatedFinances) {
    updatedFinances = applyBalanceTransaction(
      updatedFinances,
      eff.cashDelta,
      state.currentWeek,
      state.currentSeason,
      `${encounter.headline}: ${option.label}`,
      `touchline:${encounter.id}:${option.id}`,
      undefined,
      eff.cashDelta < 0 ? "operatingCost" : "bonus",
    );
    summaryParts.push(`${eff.cashDelta < 0 ? "-" : "+"}£${Math.abs(eff.cashDelta)}`);
  }

  if (eff.reputationDelta) {
    updatedScout = recordReputationChange(
      updatedScout,
      {
        ...careerDate(state),
        id: `touchline:${encounter.id}`,
        label: encounter.headline,
      },
      eff.reputationDelta,
    );
    summaryParts.push(`${eff.reputationDelta > 0 ? "+" : ""}${eff.reputationDelta} reputation`);
  }

  if (eff.fatigueDelta) {
    updatedScout = {
      ...updatedScout,
      fatigue: Math.max(0, Math.min(100, updatedScout.fatigue + eff.fatigueDelta)),
    };
    summaryParts.push(`${eff.fatigueDelta > 0 ? "+" : ""}${eff.fatigueDelta} fatigue`);
  }

  if (eff.contactTrustDelta && updatedContacts[eff.contactTrustDelta.contactId]) {
    const c = updatedContacts[eff.contactTrustDelta.contactId];
    const nextRel = Math.max(0, Math.min(100, c.relationship + eff.contactTrustDelta.delta));
    updatedContacts = {
      ...updatedContacts,
      [c.id]: { ...c, relationship: nextRel },
    };
    summaryParts.push(`${c.name} trust ${eff.contactTrustDelta.delta > 0 ? "+" : ""}${eff.contactTrustDelta.delta}`);
  }

  if (eff.discoverPlayerId) {
    const youthEntry = Object.values(updatedUnsignedYouth ?? {}).find(
      (u) => u.player.id === eff.discoverPlayerId || u.id === eff.discoverPlayerId,
    );
    if (youthEntry) {
      const discoveredBy = youthEntry.discoveredBy.includes(updatedScout.id)
        ? youthEntry.discoveredBy
        : [...youthEntry.discoveredBy, updatedScout.id];
      updatedUnsignedYouth = {
        ...updatedUnsignedYouth,
        [youthEntry.id]: { ...youthEntry, discoveredBy },
      };
      if (!updatedDiscoveryRecords.some((d) => d.playerId === youthEntry.player.id)) {
        updatedDiscoveryRecords = [
          ...updatedDiscoveryRecords,
          {
            ...recordDiscovery(youthEntry.player, updatedScout, state.currentWeek, state.currentSeason),
            discoveryCountry: youthEntry.country,
          },
        ];
      }
      summaryParts.push(`Discovered ${fullName(youthEntry.player)}`);
    }
  }

  const recordTraitOrNote = (playerId: string, note: string, traitReading?: { attribute: RevealableHiddenTrait; value: number }) => {
    const obsId = `touchline-obs:${encounter.id}:${playerId}`;
    const existing = updatedObservations[obsId];
    const obs: Observation = existing
      ? {
          ...existing,
          notes: [...existing.notes, note],
        }
      : {
          id: obsId,
          playerId,
          scoutId: updatedScout.id,
          week: state.currentWeek,
          season: state.currentSeason,
          context: "liveMatch",
          attributeReadings: traitReading
            ? [{
                attribute: traitReading.attribute as Observation["attributeReadings"][number]["attribute"],
                perceivedValue: traitReading.value,
                confidence: 0.9,
                observationCount: 1,
                rangeLow: Math.max(1, traitReading.value - 1),
                rangeHigh: Math.min(20, traitReading.value + 1),
              }]
            : [],
          notes: [note],
          flaggedMoments: [],
        };
    updatedObservations = { ...updatedObservations, [obsId]: obs };
  };

  if (eff.revealHiddenTrait) {
    const targetPlayer = state.players[eff.revealHiddenTrait.playerId]
      ?? Object.values(updatedUnsignedYouth ?? {}).find((u) => u.player.id === eff.revealHiddenTrait!.playerId)?.player;
    if (targetPlayer) {
      const value = hiddenTraitValue(targetPlayer, eff.revealHiddenTrait.trait);
      const readingText = formatHiddenTraitReading(eff.revealHiddenTrait.trait, value);
      recordTraitOrNote(targetPlayer.id, `Touchline insight: ${readingText}`, {
        attribute: eff.revealHiddenTrait.trait,
        value,
      });
      summaryParts.push(readingText);
    }
  }

  if (eff.extraObservationNote) {
    recordTraitOrNote(eff.extraObservationNote.playerId, eff.extraObservationNote.note);
  }

  if (eff.exposureDelta) {
    const pid = eff.exposureDelta.playerId;
    const prev = updatedExposure[pid] ?? 20;
    const nextVal = Math.max(0, Math.min(100, prev + eff.exposureDelta.delta));
    updatedExposure = { ...updatedExposure, [pid]: nextVal };
    summaryParts.push(
      eff.exposureDelta.delta < 0
        ? `Market exposure cooled (${nextVal}/100)`
        : `Market exposure rose (${nextVal}/100)`,
    );
  }

  const outcomeSummary = summaryParts.length > 0
    ? `${option.label}: ${summaryParts.join(" · ")}.`
    : `${option.label} recorded.`;

  // Record in consequenceState so memorable touchline moments surface in Career Story Archive
  const decisionId = `touchline:${encounter.id}`;
  const consequenceIds: string[] = [];
  let updatedConsequences = state.consequenceState.consequences;
  let updatedCallbacks = state.consequenceState.callbacks;

  if (eff.delayedConsequence) {
    const delayed = eff.delayedConsequence;
    const dueAt = addGameWeeks(
      state.fixtures,
      { season: state.currentSeason, week: state.currentWeek },
      Math.max(2, delayed.delayWeeks),
    );
    const consequenceId = `consequence:${decisionId}:${option.id}`;
    const callbackId = `callback:${consequenceId}`;
    const delayedEffects: ConsequenceEffect[] = [
      {
        id: `effect:${consequenceId}:fact`,
        type: "recordFact",
        fact: {
          id: `fact:${consequenceId}`,
          kind: "TouchlineEncounterCallback",
          subject: encounter.relatedPlayerId
            ? { kind: "player" as const, id: encounter.relatedPlayerId }
            : { kind: "scout" as const, id: updatedScout.id },
          value: {
            title: encounter.headline,
            summary: delayed.summary,
            optionLabel: option.label,
            kind: encounter.kind,
            ...(delayed.reputationDelta !== undefined ? { reputationDelta: delayed.reputationDelta } : {}),
            ...(delayed.contactTrustDelta ? { trustDelta: delayed.contactTrustDelta.delta } : {}),
          },
          observedAt: dueAt,
          sourceDecisionId: decisionId,
          sourceConsequenceId: consequenceId,
          visibility: "stakeholders",
        },
      },
      ...(delayed.reputationDelta
        ? [{
            id: `effect:${consequenceId}:reputation`,
            type: "adjustMetric" as const,
            metricKey: "scout:reputation",
            delta: delayed.reputationDelta,
            min: 0,
            max: 100,
          }]
        : []),
    ];
    const consequenceRecord: ConsequenceRecord = {
      id: consequenceId,
      decisionId,
      optionId: option.id,
      templateId: `touchline:${encounter.kind}:${option.id}`,
      dueAt,
      status: "pending",
      effects: delayedEffects,
      conditions: [],
      probability: 1,
      outcomeRoll: 0,
      tags: ["touchline-callback", encounter.kind, ...(delayed.tags ?? [])],
    };
    const scheduledCallback: ScheduledCallback = {
      id: callbackId,
      consequenceId,
      callbackKey: "applyConsequence",
      dueAt,
      status: "pending",
    };
    consequenceIds.push(consequenceId);
    updatedConsequences = { ...updatedConsequences, [consequenceId]: consequenceRecord };
    updatedCallbacks = { ...updatedCallbacks, [callbackId]: scheduledCallback };
  }

  const consequenceDecisions = {
    ...state.consequenceState.decisions,
    [decisionId]: {
      id: decisionId,
      source: { kind: "scout" as const, id: updatedScout.id },
      offeredAt: { season: state.currentSeason, week: state.currentWeek },
      deadlineAt: { season: state.currentSeason, week: state.currentWeek },
      status: "resolved" as const,
      visibility: "stakeholders" as const,
      stakeholders: [
        ...(encounter.relatedPlayerId ? [{ kind: "player" as const, id: encounter.relatedPlayerId }] : []),
        ...(encounter.relatedContactId ? [{ kind: "contact" as const, id: encounter.relatedContactId }] : []),
        ...(encounter.relatedRivalId ? [{ kind: "rival" as const, id: encounter.relatedRivalId }] : []),
      ],
      options: encounter.options.map((opt) => ({
        id: opt.id,
        label: opt.label,
        summary: opt.description,
        knownTradeoffs: opt.knownTradeoffs,
        immediateEffects: [],
        scheduledConsequences: [],
      })),
      selectedOptionId: option.id,
      selectedAt: { season: state.currentSeason, week: state.currentWeek },
      resolvedAt: { season: state.currentSeason, week: state.currentWeek },
      selectionKind: "player" as const,
      outcomeRoll: 0,
      consequenceIds,
      metadata: {
        sourceKind: "touchlineEncounter",
        kind: encounter.kind,
        title: encounter.headline,
        prompt: encounter.scene,
      },
    },
  };
  const factId = `fact:${decisionId}`;
  const consequenceFacts = {
    ...state.consequenceState.facts,
    [factId]: {
      id: factId,
      kind: "TouchlineEncounterOutcome",
      subject: encounter.relatedPlayerId
        ? { kind: "player" as const, id: encounter.relatedPlayerId }
        : { kind: "scout" as const, id: updatedScout.id },
      value: {
        title: encounter.headline,
        summary: outcomeSummary,
        optionLabel: option.label,
        kind: encounter.kind,
      },
      observedAt: { season: state.currentSeason, week: state.currentWeek },
      sourceDecisionId: decisionId,
      visibility: "stakeholders" as const,
    },
  };

  const prevTouchlineHistory = state.eventDirector?.touchlineEncounterHistory;
  const nowDate = { season: state.currentSeason, week: state.currentWeek };
  const updatedEventDirector = state.eventDirector
    ? {
        ...state.eventDirector,
        touchlineEncounterHistory: {
          lastDate: nowDate,
          kindCounts: {
            ...(prevTouchlineHistory?.kindCounts ?? {}),
            [encounter.kind]: (prevTouchlineHistory?.kindCounts?.[encounter.kind] ?? 0) + 1,
          },
          kindLastDate: {
            ...(prevTouchlineHistory?.kindLastDate ?? {}),
            [encounter.kind]: nowDate,
          },
        },
      }
    : state.eventDirector;

  return {
    state: {
      ...state,
      scout: updatedScout,
      finances: updatedFinances,
      contacts: updatedContacts,
      observations: updatedObservations,
      unsignedYouth: updatedUnsignedYouth,
      discoveryRecords: updatedDiscoveryRecords,
      prospectMarketExposure: updatedExposure,
      eventDirector: updatedEventDirector,
      consequenceState: {
        ...state.consequenceState,
        decisions: consequenceDecisions,
        consequences: updatedConsequences,
        callbacks: updatedCallbacks,
        facts: consequenceFacts,
      },
    },
    encounter: {
      ...encounter,
      selectedOptionId: option.id,
      outcomeSummary,
    },
  };
}
