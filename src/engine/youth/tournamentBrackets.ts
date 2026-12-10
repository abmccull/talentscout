/**
 * Multi-Round Showcase Tournament Brackets — real 8-team knockout/group
 * youth competitions populated by live unsigned youth and academy prospects.
 *
 * Pure engine module (zero store/React imports).
 */

import type {
  GameState,
  InboxMessage,
  Player,
  TournamentEvent,
  UnsignedYouth,
} from "../core/types";
import { createRNG } from "../rng";

export type TournamentRoundName =
  | "group"
  | "quarterfinal"
  | "semifinal"
  | "final"
  | "completed";

export interface TournamentBracketTeam {
  id: string;
  name: string;
  region: string;
  playerIds: string[];
  rating: number;
  eliminated: boolean;
  groupPoints: number;
  groupGoalDiff: number;
}

export interface TournamentMatchScorer {
  playerId: string;
  playerName: string;
  goals: number;
}

export interface TournamentBracketMatch {
  id: string;
  round: Exclude<TournamentRoundName, "completed">;
  weekPlayed: number;
  homeTeamId: string;
  awayTeamId: string;
  homeTeamName: string;
  awayTeamName: string;
  homeScore: number;
  awayScore: number;
  winnerTeamId: string;
  scorers: TournamentMatchScorer[];
  standoutPlayerId?: string;
  standoutPlayerName?: string;
  standoutRating: number;
}

export interface TournamentGoldenBootEntry {
  playerId: string;
  playerName: string;
  teamName: string;
  position: string;
  age: number;
  goals: number;
  avgRating: number;
  matchesPlayed: number;
}

export interface TournamentBracketState {
  initialized: true;
  currentRound: TournamentRoundName;
  teams: TournamentBracketTeam[];
  matches: TournamentBracketMatch[];
  goldenBoot: TournamentGoldenBootEntry[];
  championTeamId?: string;
  championTeamName?: string;
  mvpPlayerId?: string;
  mvpPlayerName?: string;
  attendingRivalIds: string[];
  breakoutPlayerIds: string[];
}

const TEAM_PREFIXES: Record<string, readonly string[]> = {
  england: ["Midlands Select", "North West XI", "London Schools", "Yorkshire Colts", "South Coast Academy", "East Anglian Youth", "Tyne & Wear XI", "Severn Valley Colts"],
  spain: ["Cantera Norte", "Selección Sur", "Cataluña Sub-18", "Madrid Juvenil", "Levante Promesas", "Galicia Select", "Euskadi Cadete", "Andalucía XI"],
  germany: ["Bayern Jugend", "NRW Auswahl", "Hanseaten U18", "Rhein-Main XI", "Baden Talente", "Niedersachsen Colts", "Sachsen Select", "Berlin Nachwuchs"],
  france: ["Île-de-France XI", "Bretagne Espoirs", "Provence U18", "Lyon Vallée", "Normandie Jeunes", "Aquitaine Select", "Nord-Pas Colts", "Alsace Académie"],
  brazil: ["Paulista Sub-17", "Carioca Select", "Minas Promessas", "Gaúcho XI", "Nordeste Craques", "Baiano Juvenil", "Paraná Base", "Cerrado Talento"],
  argentina: ["Buenos Aires Sub-17", "Córdoba Select", "Rosario Juvenil", "Mendoza XI", "Litoral Promesas", "Patagonia Base", "Tucumán Colts", "La Plata Select"],
};

const DEFAULT_TEAM_NAMES = [
  "Northern Select XI",
  "Metropolitan Colts",
  "Coastal Academy",
  "Highland Youth",
  "Central District XI",
  "River Valley Select",
  "Harbour Schools",
  "Southern Region U18",
] as const;

function fullName(player: Pick<Player, "firstName" | "lastName">): string {
  return `${player.firstName} ${player.lastName}`.trim();
}

function resolvePlayerById(
  state: GameState,
  playerId: string,
  youthByPlayerId?: ReadonlyMap<string, UnsignedYouth>,
): Player | undefined {
  if (state.players[playerId]) return state.players[playerId];
  if (youthByPlayerId) return youthByPlayerId.get(playerId)?.player;
  for (const youth of Object.values(state.unsignedYouth ?? {})) {
    if (youth.player.id === playerId) return youth.player;
  }
  return undefined;
}

function pickParticipantPool(tournament: TournamentEvent, state: GameState): Player[] {
  const countryKey = (tournament.countryKey ?? tournament.country ?? "").toLowerCase();
  const domestic: Player[] = [];
  const otherUnsigned: Player[] = [];
  for (const u of Object.values(state.unsignedYouth ?? {})) {
    if (u.placed || u.retired || u.player.injured) continue;
    if (u.country.toLowerCase() === countryKey) {
      domestic.push(u.player);
      if (domestic.length >= 24) return domestic;
    } else if (otherUnsigned.length < 24) {
      otherUnsigned.push(u.player);
    }
  }

  const combined: Player[] = [];
  const seen = new Set<string>();
  const append = (list: readonly Player[]) => {
    for (let i = 0; i < list.length && combined.length < 24; i += 1) {
      const p = list[i];
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      combined.push(p);
    }
  };
  append(domestic);
  append(otherUnsigned);
  if (combined.length < 24) {
    for (const p of Object.values(state.players ?? {})) {
      if (p.age <= 19 && !p.injured && !seen.has(p.id)) {
        seen.add(p.id);
        combined.push(p);
        if (combined.length >= 24) break;
      }
    }
  }
  return combined;
}

/**
 * Build an 8-team showcase tournament bracket populated with live players.
 */
export function createTournamentBracket(
  tournament: TournamentEvent,
  state: GameState,
): TournamentBracketState {
  const rng = createRNG(`${state.seed}:bracket:init:${tournament.id}:s${tournament.season}`);
  const countryKey = (tournament.countryKey ?? tournament.country ?? "").toLowerCase();
  const names = [...(TEAM_PREFIXES[countryKey] ?? DEFAULT_TEAM_NAMES)];
  const pool = rng.shuffle(pickParticipantPool(tournament, state));

  const teams: TournamentBracketTeam[] = names.slice(0, 8).map((name, idx) => {
    const teamPlayers = pool.filter((_, pIdx) => pIdx % 8 === idx).slice(0, 3);
    const avgCa = teamPlayers.length > 0
      ? Math.round(teamPlayers.reduce((sum, p) => sum + (p.currentAbility || 65), 0) / teamPlayers.length)
      : 62 + rng.nextInt(0, 14);
    return {
      id: `${tournament.id}:team:${idx + 1}`,
      name,
      region: tournament.country,
      playerIds: teamPlayers.map((p) => p.id),
      rating: avgCa,
      eliminated: false,
      groupPoints: 0,
      groupGoalDiff: 0,
    };
  });

  const activeRivals = Object.values(state.rivalScouts ?? {})
    .slice(0, tournament.prestige === "international" ? 3 : tournament.prestige === "national" ? 2 : 1)
    .map((r) => r.id);

  return {
    initialized: true,
    currentRound: "group",
    teams,
    matches: [],
    goldenBoot: [],
    attendingRivalIds: activeRivals,
    breakoutPlayerIds: [],
  };
}

function simulateBracketMatch(
  tournament: TournamentEvent,
  round: Exclude<TournamentRoundName, "completed">,
  matchIndex: number,
  home: TournamentBracketTeam,
  away: TournamentBracketTeam,
  state: GameState,
  knockout: boolean,
  youthByPlayerId?: ReadonlyMap<string, UnsignedYouth>,
): TournamentBracketMatch {
  const rng = createRNG(
    `${state.seed}:bracket:${tournament.id}:${round}:${matchIndex}:s${state.currentSeason}w${state.currentWeek}`,
  );
  const diff = (home.rating - away.rating) / 14;
  let homeScore = Math.max(0, Math.min(5, Math.round(rng.nextFloat(0.2, 2.7) + Math.max(-0.7, Math.min(0.9, diff)))));
  let awayScore = Math.max(0, Math.min(5, Math.round(rng.nextFloat(0.2, 2.5) - Math.max(-0.7, Math.min(0.9, diff)))));
  if (knockout && homeScore === awayScore) {
    if (rng.chance(0.5 + Math.max(-0.2, Math.min(0.2, diff * 0.25)))) {
      homeScore += 1;
    } else {
      awayScore += 1;
    }
  }
  const winnerTeamId = homeScore >= awayScore ? home.id : away.id;

  const scorersMap = new Map<string, TournamentMatchScorer>();
  const assignGoals = (team: TournamentBracketTeam, goals: number) => {
    if (goals <= 0 || team.playerIds.length === 0) return;
    for (let g = 0; g < goals; g++) {
      const pid = rng.pick(team.playerIds);
      const p = resolvePlayerById(state, pid, youthByPlayerId);
      if (!p) continue;
      const existing = scorersMap.get(pid);
      if (existing) {
        existing.goals += 1;
      } else {
        scorersMap.set(pid, { playerId: pid, playerName: fullName(p), goals: 1 });
      }
    }
  };
  assignGoals(home, homeScore);
  assignGoals(away, awayScore);

  const scorers = [...scorersMap.values()].sort((a, b) => b.goals - a.goals);
  const winnerTeam = winnerTeamId === home.id ? home : away;
  const standoutPlayerId = scorers[0]?.playerId ?? winnerTeam.playerIds[0] ?? home.playerIds[0];
  const standoutPlayer = standoutPlayerId ? resolvePlayerById(state, standoutPlayerId, youthByPlayerId) : undefined;
  const standoutRating = Math.min(
    9.8,
    Math.round((7.1 + (scorers[0]?.goals ?? 0) * 0.65 + rng.nextFloat(0.1, 0.9)) * 10) / 10,
  );

  return {
    id: `${tournament.id}:${round}:${matchIndex}`,
    round,
    weekPlayed: state.currentWeek,
    homeTeamId: home.id,
    awayTeamId: away.id,
    homeTeamName: home.name,
    awayTeamName: away.name,
    homeScore,
    awayScore,
    winnerTeamId,
    scorers,
    standoutPlayerId,
    standoutPlayerName: standoutPlayer ? fullName(standoutPlayer) : undefined,
    standoutRating,
  };
}

function recomputeGoldenBoot(
  teams: readonly TournamentBracketTeam[],
  matches: readonly TournamentBracketMatch[],
  state: GameState,
  youthByPlayerId?: ReadonlyMap<string, UnsignedYouth>,
): TournamentGoldenBootEntry[] {
  const teamByPlayer = new Map<string, string>();
  const teamById = new Map<string, TournamentBracketTeam>();
  for (const t of teams) {
    teamById.set(t.id, t);
    for (const pid of t.playerIds) teamByPlayer.set(pid, t.name);
  }
  const stats = new Map<string, { goals: number; ratingSum: number; matches: number }>();

  for (const m of matches) {
    const playedTeams = [m.homeTeamId, m.awayTeamId];
    for (const tid of playedTeams) {
      const team = teamById.get(tid);
      if (!team) continue;
      for (const pid of team.playerIds) {
        const entry = stats.get(pid) ?? { goals: 0, ratingSum: 0, matches: 0 };
        entry.matches += 1;
        entry.ratingSum += m.standoutPlayerId === pid ? m.standoutRating : 6.7;
        stats.set(pid, entry);
      }
    }
    for (const s of m.scorers) {
      const entry = stats.get(s.playerId) ?? { goals: 0, ratingSum: 0, matches: 1 };
      entry.goals += s.goals;
      stats.set(s.playerId, entry);
    }
  }

  const rows: TournamentGoldenBootEntry[] = [];
  for (const [playerId, s] of stats.entries()) {
    const p = resolvePlayerById(state, playerId, youthByPlayerId);
    if (!p) continue;
    rows.push({
      playerId,
      playerName: fullName(p),
      teamName: teamByPlayer.get(playerId) ?? "Select XI",
      position: p.position,
      age: p.age,
      goals: s.goals,
      avgRating: Math.round((s.ratingSum / Math.max(1, s.matches)) * 10) / 10,
      matchesPlayed: s.matches,
    });
  }
  return rows
    .sort((a, b) => b.goals - a.goals || b.avgRating - a.avgRating || a.playerName.localeCompare(b.playerName))
    .slice(0, 8);
}

function runRound(
  tournament: TournamentEvent,
  bracket: TournamentBracketState,
  round: Exclude<TournamentRoundName, "completed">,
  state: GameState,
  youthByPlayerId?: ReadonlyMap<string, UnsignedYouth>,
): TournamentBracketState {
  const teams = bracket.teams.map((t) => ({ ...t }));
  const matches = [...bracket.matches];
  const breakoutSet = new Set(bracket.breakoutPlayerIds);

  if (round === "group") {
    // 4 opening group clashes (0v1, 2v3, 4v5, 6v7)
    for (let i = 0; i < 4; i++) {
      const home = teams[i * 2];
      const away = teams[i * 2 + 1];
      if (!home || !away) continue;
      const m = simulateBracketMatch(tournament, "group", i, home, away, state, false, youthByPlayerId);
      matches.push(m);
      const gd = m.homeScore - m.awayScore;
      home.groupGoalDiff += gd;
      away.groupGoalDiff -= gd;
      if (m.homeScore > m.awayScore) home.groupPoints += 3;
      else if (m.awayScore > m.homeScore) away.groupPoints += 3;
      else {
        home.groupPoints += 1;
        away.groupPoints += 1;
      }
      if (m.standoutPlayerId) breakoutSet.add(m.standoutPlayerId);
    }
    const goldenBoot = recomputeGoldenBoot(teams, matches, state, youthByPlayerId);
    return {
      ...bracket,
      currentRound: "quarterfinal",
      teams,
      matches,
      goldenBoot,
      breakoutPlayerIds: [...breakoutSet],
    };
  }

  if (round === "quarterfinal") {
    // Seed QF pairs by group standing (1v8, 2v7, 3v6, 4v5)
    const seeded = [...teams].sort((a, b) => b.groupPoints - a.groupPoints || b.groupGoalDiff - a.groupGoalDiff || b.rating - a.rating);
    const pairs: [TournamentBracketTeam, TournamentBracketTeam][] = [
      [seeded[0], seeded[7]],
      [seeded[1], seeded[6]],
      [seeded[2], seeded[5]],
      [seeded[3], seeded[4]],
    ];
    for (let i = 0; i < pairs.length; i++) {
      const [home, away] = pairs[i];
      if (!home || !away) continue;
      const m = simulateBracketMatch(tournament, "quarterfinal", i, home, away, state, true, youthByPlayerId);
      matches.push(m);
      const loserId = m.winnerTeamId === home.id ? away.id : home.id;
      const loser = teams.find((t) => t.id === loserId);
      if (loser) loser.eliminated = true;
      if (m.standoutPlayerId) breakoutSet.add(m.standoutPlayerId);
    }
    const goldenBoot = recomputeGoldenBoot(teams, matches, state, youthByPlayerId);
    return {
      ...bracket,
      currentRound: "semifinal",
      teams,
      matches,
      goldenBoot,
      breakoutPlayerIds: [...breakoutSet],
    };
  }

  if (round === "semifinal") {
    const alive = teams.filter((t) => !t.eliminated);
    for (let i = 0; i < Math.floor(alive.length / 2); i++) {
      const home = alive[i * 2];
      const away = alive[i * 2 + 1];
      if (!home || !away) continue;
      const m = simulateBracketMatch(tournament, "semifinal", i, home, away, state, true, youthByPlayerId);
      matches.push(m);
      const loserId = m.winnerTeamId === home.id ? away.id : home.id;
      const loser = teams.find((t) => t.id === loserId);
      if (loser) loser.eliminated = true;
      if (m.standoutPlayerId) breakoutSet.add(m.standoutPlayerId);
    }
    // Rival scouts converge on the Semifinals & Final
    const rivalIds = new Set(bracket.attendingRivalIds);
    for (const r of Object.values(state.rivalScouts ?? {})) {
      if (rivalIds.size >= 4) break;
      rivalIds.add(r.id);
    }
    const goldenBoot = recomputeGoldenBoot(teams, matches, state, youthByPlayerId);
    return {
      ...bracket,
      currentRound: "final",
      teams,
      matches,
      goldenBoot,
      attendingRivalIds: [...rivalIds],
      breakoutPlayerIds: [...breakoutSet],
    };
  }

  // Final
  const finalists = teams.filter((t) => !t.eliminated);
  const home = finalists[0] ?? teams[0];
  const away = finalists[1] ?? teams[1];
  let champion = home;
  if (home && away) {
    const m = simulateBracketMatch(tournament, "final", 0, home, away, state, true, youthByPlayerId);
    matches.push(m);
    champion = m.winnerTeamId === home.id ? home : away;
    const runnerUp = m.winnerTeamId === home.id ? away : home;
    const loser = teams.find((t) => t.id === runnerUp.id);
    if (loser) loser.eliminated = true;
    if (m.standoutPlayerId) breakoutSet.add(m.standoutPlayerId);
  }
  const goldenBoot = recomputeGoldenBoot(teams, matches, state, youthByPlayerId);
  const mvp = goldenBoot[0];
  return {
    ...bracket,
    currentRound: "completed",
    teams,
    matches,
    goldenBoot,
    championTeamId: champion?.id,
    championTeamName: champion?.name,
    mvpPlayerId: mvp?.playerId,
    mvpPlayerName: mvp?.playerName,
    breakoutPlayerIds: [...breakoutSet],
  };
}

/**
 * Advance all active seasonal youth tournament brackets by the current week.
 * Raises market exposure & buzz for breakout standouts and logs inbox bulletins
 * for discovered tournaments entering finals or crowning champions.
 */
export function advanceTournamentBrackets(state: GameState): {
  youthTournaments: Record<string, TournamentEvent>;
  unsignedYouth: Record<string, UnsignedYouth>;
  prospectMarketExposure: Record<string, number>;
  inbox: InboxMessage[];
} {
  const tournaments = state.youthTournaments ?? {};
  const eligibleTournaments: TournamentEvent[] = [];
  for (const tournament of Object.values(tournaments)) {
    if (tournament.season !== state.currentSeason) continue;
    if (state.currentWeek < tournament.startWeek) continue;
    if (tournament.bracket?.currentRound === "completed") continue;
    eligibleTournaments.push(tournament);
  }

  if (eligibleTournaments.length === 0) {
    return {
      youthTournaments: tournaments,
      unsignedYouth: state.unsignedYouth,
      prospectMarketExposure: state.prospectMarketExposure ?? {},
      inbox: state.inbox,
    };
  }

  const youthByPlayerId = new Map<string, UnsignedYouth>();
  for (const y of Object.values(state.unsignedYouth ?? {})) {
    youthByPlayerId.set(y.player.id, y);
  }

  let updatedTournaments: Record<string, TournamentEvent> | null = null;
  let updatedUnsignedYouth: Record<string, UnsignedYouth> | null = null;
  let updatedExposure: Record<string, number> | null = null;
  const newMessages: InboxMessage[] = [];
  let existingInboxIds: Set<string> | null = null;

  for (const tournament of eligibleTournaments) {
    let bracket = tournament.bracket ?? createTournamentBracket(tournament, state);
    const prevRound = bracket.currentRound;
    const span = Math.max(1, tournament.endWeek - tournament.startWeek);
    const elapsed = state.currentWeek - tournament.startWeek;
    const progress = elapsed / span;

    // Advance rounds deterministically according to tournament calendar window
    if (bracket.currentRound === "group" && elapsed >= 0) {
      bracket = runRound(tournament, bracket, "group", state, youthByPlayerId);
    }
    if (bracket.currentRound === "quarterfinal" && (progress >= 0.45 || state.currentWeek >= tournament.endWeek)) {
      bracket = runRound(tournament, bracket, "quarterfinal", state, youthByPlayerId);
    }
    if (bracket.currentRound === "semifinal" && (progress >= 0.75 || state.currentWeek >= tournament.endWeek)) {
      bracket = runRound(tournament, bracket, "semifinal", state, youthByPlayerId);
    }
    if (bracket.currentRound === "final" && state.currentWeek >= tournament.endWeek) {
      bracket = runRound(tournament, bracket, "final", state, youthByPlayerId);
    }

    if (bracket.currentRound === prevRound && tournament.bracket) continue;
    if (!updatedTournaments) updatedTournaments = { ...tournaments };
    updatedTournaments[tournament.id] = { ...tournament, bracket };

    // Apply real buzz, visibility, and market-exposure boosts to newly played standouts
    const newlyPlayed = bracket.matches.filter((m) => m.weekPlayed === state.currentWeek);
    for (const m of newlyPlayed) {
      const spotlightIds = new Set<string>();
      if (m.standoutPlayerId) spotlightIds.add(m.standoutPlayerId);
      for (const s of m.scorers) spotlightIds.add(s.playerId);

      for (const pid of spotlightIds) {
        const isFinalStage = m.round === "semifinal" || m.round === "final";
        const exposureGain = isFinalStage ? 18 : 10;
        if (!updatedExposure) updatedExposure = { ...(state.prospectMarketExposure ?? {}) };
        const prevExp = updatedExposure[pid] ?? 22;
        updatedExposure[pid] = Math.min(100, prevExp + exposureGain);

        const y = youthByPlayerId.get(pid);
        if (y && !y.placed && !y.retired) {
          const boosted: UnsignedYouth = {
            ...y,
            buzzLevel: Math.min(100, y.buzzLevel + (isFinalStage ? 12 : 6)),
            visibility: Math.min(100, y.visibility + (isFinalStage ? 14 : 7)),
          };
          if (!updatedUnsignedYouth) updatedUnsignedYouth = { ...state.unsignedYouth };
          updatedUnsignedYouth[y.id] = boosted;
          youthByPlayerId.set(pid, boosted);
        }
      }
    }

    // Inbox bulletin for discovered tournaments reaching Final or Completed
    if (tournament.discovered && bracket.currentRound === "completed") {
      const msgId = `tournament-final:${tournament.id}:s${state.currentSeason}`;
      if (!existingInboxIds) existingInboxIds = new Set(state.inbox.map((m) => m.id));
      if (!existingInboxIds.has(msgId)) {
        existingInboxIds.add(msgId);
        const leader = bracket.goldenBoot[0];
        newMessages.push({
          id: msgId,
          week: state.currentWeek,
          season: state.currentSeason,
          type: "news",
          title: `${tournament.name} Final: ${bracket.championTeamName ?? "Champions"} lift trophy`,
          body: leader
            ? `${bracket.championTeamName ?? "The champions"} won the ${tournament.name}. Golden Boot & Tournament Standout: ${leader.playerName} (${leader.position}, age ${leader.age}) with ${leader.goals} goal${leader.goals === 1 ? "" : "s"} and a ${leader.avgRating} average rating. Rival scout attention has spiked sharply.`
            : `${bracket.championTeamName ?? "The champions"} completed a strong run to win the ${tournament.name}.`,
          read: false,
          actionRequired: false,
          relatedId: leader?.playerId,
          relatedEntityType: leader ? "player" : undefined,
        });
      }
    }
  }

  return {
    youthTournaments: updatedTournaments ?? tournaments,
    unsignedYouth: updatedUnsignedYouth ?? state.unsignedYouth,
    prospectMarketExposure: updatedExposure ?? (state.prospectMarketExposure ?? {}),
    inbox: newMessages.length > 0 ? [...state.inbox, ...newMessages] : state.inbox,
  };
}
