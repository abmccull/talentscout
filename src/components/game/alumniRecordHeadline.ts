import { describeAlumniHistory } from "@/engine/youth/alumniEvidence";
import { gameDateOrdinal } from "@/engine/core/gameDate";
import type { AlumniRecord, GameDate } from "@/engine/core/types";
import { formatSeasonWeekLabel } from "./player-profile/playerProfileFormatting";

function hasRecordedDate({ season, week }: GameDate): boolean {
  return Number.isInteger(season) && season > 0 && Number.isInteger(week) && week > 0;
}

export function alumniRecordHeadline(
  record: Pick<AlumniRecord, "careerUpdates" | "milestones" | "currentStatus">,
): string | null {
  const update = record.careerUpdates?.at(-1);
  const milestone = record.milestones.at(-1);
  let event = update ?? milestone;
  if (update && milestone && hasRecordedDate(update) && hasRecordedDate(milestone)
    && gameDateOrdinal(milestone) > gameDateOrdinal(update)) {
    event = milestone;
  }
  if (!event) return null;

  const label = record.currentStatus === "retired" ? "Archived update" : "Latest update";
  const date = hasRecordedDate(event) ? formatSeasonWeekLabel(event.season, event.week) : "Date unknown";
  return [label, date, describeAlumniHistory(event)].join(" · ");
}
