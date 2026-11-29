import { RETAINER_TIERS } from "@/engine/finance/retainers";

export const pounds = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 });

export const retainerRows = Object.values(RETAINER_TIERS).map(tier => [
  tier.name, tier.monthlyFeeRange.map(amount => pounds.format(amount)).join(" – "),
  `${tier.requiredReports} per month`,
]);
