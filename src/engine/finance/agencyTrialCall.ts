import type { GameState } from "../core/types";

/** Both kinds of trial enquiry use the owner's one outgoing call on the career calendar. */
export function agencyTrialCallUsed(state: GameState): string | undefined {
  const { currentSeason, currentWeek } = state;
  const enquiry = Object.values(state.trialEnquiries ?? {}).find(row =>
    row.season === currentSeason && row.week === currentWeek);
  if (enquiry) return enquiry.source;
  for (const item of Object.values(state.prospectBacking ?? {})) {
    const call = item.history.find(event => event.kind === "approach" &&
      event.date.season === currentSeason && event.date.week === currentWeek);
    if (call) return state.clubs[call.clubId ?? ""]?.name ?? item.playerName;
  }
}
