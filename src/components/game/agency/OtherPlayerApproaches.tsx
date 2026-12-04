import { gameDateOrdinal } from "@/engine/core/gameDate";
import type { GameDate } from "@/engine/core/types";
import type { AgencyPlacementQuote } from "@/engine/core/types/agencyPlacement";
import { placementClauseText, placementClauseWindow } from "./PlacementAgreementChoices";

const when = (d: GameDate) => `S${d.season} W${d.week}`;
const money = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 });

type Approach = {
  id: string;
  clubId: string;
  clubName: string;
  sent: GameDate;
  expires: GameDate;
  quoted?: AgencyPlacementQuote;
};

export function ReserveDeadlines({ primary, secondClub, caseEnds, reportEnds, sourceEnds }: {
  primary: Pick<Approach, "clubName" | "expires">; secondClub: string; caseEnds: GameDate; reportEnds?: GameDate; sourceEnds?: GameDate;
}) {
  let deadline = caseEnds;
  let limit = "case";
  if (reportEnds && gameDateOrdinal(reportEnds) < gameDateOrdinal(deadline)) {
    deadline = reportEnds;
    limit = "report";
  }
  if (sourceEnds && gameDateOrdinal(sourceEnds) < gameDateOrdinal(deadline)) {
    deadline = sourceEnds;
    limit = "trial call";
  }
  return <p className="leading-5">
    The {limit} for {secondClub} runs through <strong>{when(deadline)}</strong>. {primary.clubName} can take until {when(primary.expires)}.
    {gameDateOrdinal(deadline) < gameDateOrdinal(primary.expires) && " Waiting could cost you the second option."}
  </p>;
}

/** Only terms already issued for this delivery, player and club belong in the comparison. */
export function OtherPlayerApproaches({ playerId, playerName, approaches }: {
  playerId: string; playerName: string; approaches: Approach[];
}) {
  if (!approaches.length) return null;
  return <section aria-label={`Other open approaches for ${playerName}`} className="min-w-0">
    <h4 className="font-semibold">Other open approaches for {playerName}</h4>
    <ul className="divide-y divide-[var(--border)]">
      {approaches.map(approach => {
        const issued = approach.quoted;
        const quote = issued?.sourceId === approach.id && issued.clubId === approach.clubId &&
          issued.playerId === playerId ? issued : undefined;
        const fee = quote?.clauses.find(clause => clause.kind === "registration");
        const contingent = quote?.clauses.filter(clause => clause.kind !== "registration");
        return <li key={approach.id} className="min-w-0 py-2">
          <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
            <strong className="min-w-0 break-words">{approach.clubName}</strong>
            <span>{fee ? `${money.format(fee.amount)} on registration` : "Registration fee undisclosed"}</span>
          </div>
          <p className="text-xs leading-5 text-[var(--muted-foreground)]">
            Sent {when(approach.sent)} · Open through {when(approach.expires)}
          </p>
          {contingent?.length ? <details>
            <summary className="min-h-11 w-fit cursor-pointer py-3 text-xs underline underline-offset-2">
              Contingent fees<span className="sr-only"> from {approach.clubName}</span>
            </summary>
            <ul className="list-disc space-y-1 pb-2 pl-4 text-xs leading-5">
              {contingent.map(term => <li key={term.id}>{placementClauseText(term)}{placementClauseWindow(term)}</li>)}
            </ul>
          </details> : <p className="text-xs leading-5 text-[var(--muted-foreground)]">
            {quote ? "No contingent fees in the written terms." : "Contingent fees undisclosed."}
          </p>}
        </li>;
      })}
    </ul>
  </section>;
}
