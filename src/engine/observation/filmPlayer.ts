import type { GameState, Player } from "../core/types";
import type { SessionPlayer } from "./types";

/** Internal inputs used at kick-off. The recorder exposes only the scout's recognized shirts. */
export function filmPlayer(player: Player, clubs: GameState["clubs"]): SessionPlayer {
  const style = clubs?.[player.clubId]?.tacticalStyle;
  const a = player.attributes;
  return { playerId: player.id, name: player.firstName + " " + player.lastName, position: player.position,
    age: player.age, clubId: player.clubId, playingFoot: player.preferredFoot, runningPace: a.pace, matchForm: player.form,
    receivingCraft: (a.firstTouch + a.decisionMaking + a.anticipation) / 3,
    footballSkills: {
      firstTouch: a.firstTouch, anticipation: a.anticipation, decisionMaking: a.decisionMaking,
      passing: a.passing, finishing: a.finishing, marking: a.marking, tackling: a.tackling, agility: a.agility,
    },
    ...(style ? { clubStyle: { pressingIntensity: style.pressingIntensity, width: style.width } } : {}),
    isFocused: false, focusedPhases: [], focusHistory: [] };
}
