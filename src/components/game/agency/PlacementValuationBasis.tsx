import type { AgencyPlacementQuote } from "@/engine/core/types/agencyPlacement";

const money = (value: number) => `£${value.toLocaleString("en-GB")}`;

export function PlacementValuationBasis({ basis }: { basis?: AgencyPlacementQuote["valuationBasis"] }) {
  if (!basis) return null;
  const source = basis.kind === "transferFee" ? "Recorded transfer fee"
    : basis.kind === "reportFloor" ? "Low end of your filed valuation" : "Your filed valuation";
  return <p className="my-1 text-xs leading-5 text-[var(--muted-foreground)]">
    {source} in S{basis.season} W{basis.week} · {money(basis.value)}.
    {" "}{basis.guaranteeIncrease > 0
      ? `This added ${money(basis.guaranteeIncrease)} to the full registration guarantee.`
      : "This added £0 to the full registration guarantee at the club’s available budget and fee rounding."}
  </p>;
}
