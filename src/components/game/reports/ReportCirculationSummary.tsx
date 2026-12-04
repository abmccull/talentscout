import type { ReportCirculation } from "@/engine/reports/reportCirculation";

export function ReportCirculationSummary({ receipt }: { receipt: ReportCirculation }) {
  return (
    <dl aria-label="Report circulation" className="grid min-w-0 gap-2 text-sm leading-5">
      {([["Who knows the name", receipt.disclosure], ["Report recipients", receipt.recipients], ["Next step", receipt.next]] as const).map(([label, value]) => (
        <div key={label} className="grid gap-x-4 gap-y-1 sm:grid-cols-[9rem_minmax(0,1fr)]">
          <dt className="font-semibold text-[var(--foreground)]">{label}</dt>
          <dd className="break-words text-zinc-300">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
