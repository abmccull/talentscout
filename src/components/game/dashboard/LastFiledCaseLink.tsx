import type { GameState } from "@/engine/core/types";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import { Button } from "@/components/ui/button";

export function LastFiledCaseLink({ state, exceptPlayerId, onOpen }: { state: GameState; exceptPlayerId?: string; onOpen: (id: string) => void }) {
  const last = Object.values(state.reports ?? {}).filter(report => report.scoutId === state.scout.id)
    .reverse().sort((a,b) => b.submittedSeason-a.submittedSeason || b.submittedWeek-a.submittedWeek)[0];
  const person = last && resolvePlayerEntity(state, last.playerId)?.player;
  if (!person || person.id === exceptPlayerId) return null;
  return <div className="my-2 flex flex-wrap items-center gap-x-3 text-sm">
    <span className="text-quiet">Last filed · Week {last.submittedWeek}, season {last.submittedSeason}</span>
    <Button variant="link" className="max-w-full whitespace-normal px-0 text-left" onClick={() => onOpen(person.id)}>Open {person.firstName} {person.lastName}’s case</Button>
  </div>;
}
