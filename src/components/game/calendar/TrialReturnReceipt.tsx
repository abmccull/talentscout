import type { TrialReturnReceipt } from "@/engine/finance/trialReturnReceiptTypes";

export function TrialReturnReceiptNote({ receipt }: { receipt?: TrialReturnReceipt }) {
  if (!receipt) return null;
  const { nominee, before, after } = receipt;
  return <details className="my-2 min-w-0 border-l-2 border-[var(--border)] pl-3 text-sm">
    <summary className="min-h-11 cursor-pointer py-3 font-medium">Evidence when you chose {nominee.name}</summary>
    {receipt.compared && <p>Compared for the place · {receipt.compared.map(row => row.name).join(", ")}</p>}
    <p>Before the return · {before ? before.name + " led on the available evidence." : "There was no clear leader."}</p>
    <p>At nomination · {after ? after.name + " led on the available evidence." : "The available evidence left the choice open."}</p>
    <ul className="mt-2 space-y-2 pb-2">{receipt.evidence.map(row => <li key={row.playerId + "/" + row.sourceId}>
      <strong>{row.playerName}</strong> · {row.observer} · S{row.season} W{row.week}. {row.detail}
    </li>)}</ul>
  </details>;
}
