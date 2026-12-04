import type { AwardRecord } from "@/engine/core/types";
import { signedStanding } from "@/engine/career/standingDisplay";

export function IndustryAwardList({ awards }: { awards: AwardRecord[] }) {
  return (
    <ul className="divide-y divide-[var(--border)]">
      {awards.map((award) => (
        <li key={award.season + "/" + award.type} className="py-3 text-sm">
          <h4 className="font-semibold">{award.title}</h4>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
            Season {award.season} · £{award.cashBonus.toLocaleString("en-GB")} awarded
            {award.standingChange !== undefined && ` · ${signedStanding(award.standingChange)} reputation`}
          </p>
          {award.citation && <p className="mt-2 leading-relaxed">{award.citation}</p>}
        </li>
      ))}
    </ul>
  );
}
