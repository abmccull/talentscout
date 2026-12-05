import type { AgencyPlacementQuote } from "../core/types/agencyPlacement";
import { stableFingerprint } from "../run/runManifest";

export function agencyPlacementQuoteId(quote: Omit<AgencyPlacementQuote, "id" | "label">): string {
  const { sourceId, playerId, clubId, pathway, choice, quoted, clauses, valuationBasis } = quote;
  return "agency-terms:" + stableFingerprint([sourceId, playerId, clubId, pathway, choice, quoted, clauses,
    ...(valuationBasis ? [valuationBasis] : [])]);
}
