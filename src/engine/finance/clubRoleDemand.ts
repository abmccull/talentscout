import type { Club, GameDate, GameState, PlayerRole, Position, TacticalIdentity } from "../core/types";

export interface ClubRoleDemand {
  position: Position;
  issued: GameDate;
  clubId: string;
  formation?: string;
  briefId?: string;
  label?: string;
  expires: GameDate;
}

export interface VacancyRoleReply {
  playerId: string;
  sourceId: string;
  observationId?: string;
  workProductId?: string;
  witnessName?: string;
  evidenceId: string;
  evidenceDetail?: string;
  reportId?: string;
  briefId: string;
  label: string;
  evidenceDate: GameDate;
  submitted: GameDate;
  demand: ClubRoleDemand;
  response: "consider" | "seekEvidence";
}

type Duty = readonly [id: string, label: string];
type Style = Partial<Record<TacticalIdentity, Duty>>;
const jobs: Record<Position, Style> = {
  GK: { possessionBased: ["gk-distributor", "Build-up distributor"], highPress: ["gk-sweeper", "Sweeper keeper"], directPlay: ["gk-area", "Penalty-area keeper"], counterAttacking: ["gk-stopper", "Shot stopper"] },
  CB: { possessionBased: ["cb-passer", "Ball-playing centre-back"], highPress: ["cb-stopper", "Front-foot stopper"], counterAttacking: ["cb-cover", "Cover defender"] },
  LB: { possessionBased: ["lb-inverted", "Inverted fullback"], wingPlay: ["lb-overlap", "Overlapping fullback"], directPlay: ["lb-back-post", "Back-post defender"], counterAttacking: ["lb-back-three", "Fullback forming a back three"] },
  RB: { possessionBased: ["rb-underlap", "Underlapping fullback"], wingPlay: ["rb-wingback", "Wingback providing width"], highPress: ["rb-presser", "Pressing fullback"], counterAttacking: ["rb-dueller", "One-on-one defender"] },
  CDM: { highPress: ["cdm-winner", "Ball-winning midfielder"], directPlay: ["cdm-screen", "Positional screen"], possessionBased: ["cdm-distributor", "Deep distributor"] },
  CM: { highPress: ["cm-shuttler", "Pressing shuttler"], possessionBased: ["cm-tempo", "Tempo setter"], counterAttacking: ["cm-carrier", "Press-resistant carrier"], wingPlay: ["cm-box-runner", "Late box runner"] },
  CAM: { highPress: ["cam-presser", "Pressing ten"], possessionBased: ["cam-between-lines", "Playmaker between the lines"], counterAttacking: ["cam-channel", "Channel creator"], directPlay: ["cam-box-runner", "Late box runner"] },
  LW: { wingPlay: ["lw-dribbler", "Touchline dribbler"], possessionBased: ["lw-creator", "Wide playmaker"], highPress: ["lw-tracker", "Two-way wide midfielder"], counterAttacking: ["lw-inside", "Inside scorer"] },
  RW: { wingPlay: ["rw-far-post", "Far-post runner"], highPress: ["rw-presser", "Winger setting the press"], directPlay: ["rw-outlet", "Wide target for an outlet"], counterAttacking: ["rw-depth", "Runner behind the line"] },
  ST: { directPlay: ["st-target", "Target forward"], counterAttacking: ["st-channel", "Channel runner"], possessionBased: ["st-false-nine", "False nine"], wingPlay: ["st-finisher", "Penalty-box finisher"] },
};

const requestedRole: Partial<Record<PlayerRole, string>> = {
  shotStopper: "gk-stopper", sweeper: "gk-sweeper", ballPlayingDefender: "cb-passer", noNonsenseCB: "cb-stopper",
  anchorMan: "cdm-screen", halfBack: "cdm-third-back", deepLyingPlaymaker: "cdm-distributor",
  boxToBox: "cm-box-runner", carrilero: "cm-shuttler", shadowStriker: "cam-box-runner", enganche: "cam-between-lines",
  insideForward: "lw-inside", poacher: "st-finisher", targetMan: "st-target", advancedForward: "st-channel",
};

/** A director's published job at the time of the vacancy. Internal attributes and future results never enter it. */
export function makeClubRoleDemand(club: Club, position: Position, issued: GameDate, expires: GameDate,
  formation?: string, directive?: PlayerRole): ClubRoleDemand {
  const style = club.tacticalStyle?.tacticalIdentity;
  let duty = style && jobs[position][style];
  if (position === "RB" && duty?.[0] === "rb-wingback" && !/^[35]-/.test(formation ?? "")) duty = undefined;
  if (position === "CB" && /^[35]-/.test(formation ?? "") && style === "wingPlay") duty = ["cb-outside-three", "Outside centre-back in a three"];
  if (position === "CDM" && formation) {
    if (formation === "4-2-3-1") duty = ["cdm-distributor", "Deep distributor"];
    if (["4-3-3", "4-1-4-1", "5-3-2", "3-5-2", "4-5-1", "4-3-2-1"].includes(formation)) duty = ["cdm-screen", "Positional screen"];
  }
  if (directive) {
    const id = requestedRole[directive];
    const match = Object.values(jobs[position]).find(job => job[0] === id);
    if (match) duty = match;
    else if (position === "CDM" && directive === "halfBack") duty = ["cdm-third-back", "Third defender in buildup"];
  }
  return { clubId: club.id, position, issued: { ...issued }, expires: { ...expires }, ...(formation && { formation }), ...(duty && { briefId: duty[0], label: duty[1] }) };
}

export function currentClubRoleDemand(state: GameState, club: Club, position: Position, issued: GameDate, expires: GameDate) {
  const directive = state.managerDirectives?.find(row => row.clubId === club.id && !row.fulfilled && row.season === issued.season && row.position === position);
  return makeClubRoleDemand(club, position, issued, expires, state.managerProfiles?.[club.id]?.preferredFormation, directive?.preferredRole);
}
