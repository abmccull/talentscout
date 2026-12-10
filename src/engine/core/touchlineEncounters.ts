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

export type TouchlineEncounterKind =
  | "rival_two_rows_behind"
  | "off_record_medical_whisper"
  | "parent_touchline_gate"
  | "driving_rain_temperament_test"
  | "academy_director_sidebar"
  | "disgruntled_rival_informant"
  | "late_sub_impact"
  | "tournament_scout_whisper";

export type RevealableHiddenTrait =
  | "injuryProneness"
  | "pressure"
  | "consistency"
  | "professionalism"
  | "temperament";

export interface TouchlineEncounterEffect {
  reputationDelta?: number;
  fatigueDelta?: number;
  cashDelta?: number;
  contactTrustDelta?: { contactId: string; delta: number };
  revealHiddenTrait?: { playerId: string; trait: RevealableHiddenTrait };
  exposureDelta?: { playerId: string; delta: number };
  discoverPlayerId?: string;
  extraObservationNote?: { playerId: string; note: string };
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
  const attrVal = player.attributes?.[trait as keyof typeof player.attributes];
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
    pressure: "Big-match composure",
    consistency: "Match-to-match consistency",
    professionalism: "Professional habits",
    temperament: "Emotional temperament",
  };
  const band = value >= 15 ? "standout" : value >= 11 ? "reliable" : "volatile";
  return `${labelMap[trait]}: ${value}/20 (${band})`;
}

/**
 * Deterministically roll at most one high-stakes touchline encounter for a
 * scheduled field day. Returns undefined on routine days so players are only
 * interrupted when something genuinely consequential happens.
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

  const rng = createRNG(
    `${state.seed}:touchline:s${state.currentSeason}:w${state.currentWeek}:d${dayIndex}:${activity.type}`,
  );
  // ~28% chance on eligible field days (boosted to 42% on tournaments/cup rounds/matches).
  const isHighStakesVenue = activity.type === "youthTournament"
    || activity.type === "grassrootsTournament"
    || activity.type === "youthFestival"
    || activity.type === "attendMatch"
    || activity.type === "academyTrialDay";
  if (!rng.chance(isHighStakesVenue ? 0.42 : 0.26)) return undefined;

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

  const filtered = eligibleKinds.filter((k) => !alreadyTriggeredKindsThisWeek?.has(k));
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
            knownTradeoffs: ["Slows market exposure on this prospect", "Small ethical reputation risk if noticed (-1 rep)"],
            effects: {
              reputationDelta: -1,
              exposureDelta: { playerId: player!.id, delta: -18 },
              extraObservationNote: {
                playerId: player!.id,
                note: `Touchline misdirection kept ${rivalName} off the scent temporarily.`,
              },
            },
          },
          {
            id: "trade_notes",
            label: "Swap brief notes with them",
            description: `Compare impressions openly to cross-check ${playerName}'s big-match composure.`,
            knownTradeoffs: ["Reveals true big-match composure", "Raises market exposure (+14)"],
            effects: {
              revealHiddenTrait: { playerId: player!.id, trait: "pressure" },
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
              revealHiddenTrait: { playerId: player!.id, trait: "temperament" },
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
            knownTradeoffs: ["Costs £250", "Reveals exact injury proneness rating"],
            effects: {
              cashDelta: -250,
              revealHiddenTrait: { playerId: player!.id, trait: "injuryProneness" },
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
            knownTradeoffs: ["+2 reputation", "Keeps market exposure low (-15)", "Reveals professionalism"],
            effects: {
              reputationDelta: 2,
              exposureDelta: { playerId: player!.id, delta: -15 },
              revealHiddenTrait: { playerId: player!.id, trait: "professionalism" },
            },
          },
          {
            id: "push_trial",
            label: "Push for an immediate trial window",
            description: "Encourage striking while form is hot, accepting louder market chatter.",
            knownTradeoffs: ["Fast-tracks club momentum", "Raises market exposure (+18)", "+2 scout fatigue"],
            effects: {
              fatigueDelta: 2,
              exposureDelta: { playerId: player!.id, delta: 18 },
              extraObservationNote: {
                playerId: player!.id,
                note: "Family open to immediate club trial showcase.",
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
            knownTradeoffs: ["Reveals true consistency", "+3 scout fatigue"],
            effects: {
              fatigueDelta: 3,
              revealHiddenTrait: { playerId: player!.id, trait: "consistency" },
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
            knownTradeoffs: [`+7 trust with ${contactName}`, "+1 reputation", "Raises prospect exposure (+10)"],
            effects: {
              reputationDelta: 1,
              contactTrustDelta: { contactId: contact!.id, delta: 7 },
              exposureDelta: { playerId: player!.id, delta: 10 },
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
              revealHiddenTrait: { playerId: player!.id, trait: "temperament" },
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
            knownTradeoffs: ["Costs £350", "Ethical standing hit (-2 rep)", "Reveals hidden professionalism & surfaces lead"],
            effects: {
              cashDelta: -350,
              reputationDelta: -2,
              ...(target ? {
                discoverPlayerId: undiscovered ? undiscovered.player.id : undefined,
                revealHiddenTrait: { playerId: target.id, trait: "professionalism" as const },
              } : {}),
            },
          },
          {
            id: "refuse_clean",
            label: "Turn it down flat",
            description: "Refuse stolen notes and keep your scouting desk above reproach.",
            knownTradeoffs: ["+2 reputation", "No leaked intel"],
            effects: {
              reputationDelta: 2,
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
            knownTradeoffs: [`Discovers ${subName} with low exposure`, "Reveals big-match composure", "+2 scout fatigue"],
            effects: {
              fatigueDelta: 2,
              discoverPlayerId: sub.id,
              revealHiddenTrait: { playerId: sub.id, trait: "pressure" },
              exposureDelta: { playerId: sub.id, delta: -10 },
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
            knownTradeoffs: ["Reveals true consistency", "+4 trust with contact", "+2 scout fatigue"],
            effects: {
              fatigueDelta: 2,
              contactTrustDelta: { contactId: contact!.id, delta: 4 },
              revealHiddenTrait: { playerId: player!.id, trait: "consistency" },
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
      consequenceIds: [],
      metadata: {
        sourceKind: "touchlineEncounter",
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
      consequenceState: {
        ...state.consequenceState,
        decisions: consequenceDecisions,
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
