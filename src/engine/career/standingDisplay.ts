const display = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 3 });

const fine = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 6 });

export function formatStanding(value: number): string {
  const rounded = Number(value.toFixed(3));
  // Preserve a small real change and avoid showing a threshold as met just below it.
  return (Number.isInteger(rounded) && rounded !== value ? fine : display).format(value);
}

export function signedStanding(value: number): string {
  return (value > 0 ? "+" : "") + formatStanding(value);
}
