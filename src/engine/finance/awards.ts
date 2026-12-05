/**
 * Industry awards — annual ceremony at season end for tier 5 agencies.
 */

import type { RNG } from "../rng/index";
import type { FinancialRecord, AwardRecord, GameState, Scout, ScoutReport } from "../core/types";
import type { SigningCredit } from "../core/types/signingCredit";
import { LEGACY_SEASON_LENGTH_WEEKS } from "../core/gameDate";

import { registrationCredits } from "../reports/registrationCreditRecords";
import { resolvePlayerDisplayName } from "@/lib/playerResolution";

interface IndustryEvidence {
  registrations: SigningCredit[];
  reports: Record<string, ScoutReport>;
  playerName?: (id: string) => string;
}

export function industryAwardEvidence(state: GameState): IndustryEvidence {
  return {
    registrations: registrationCredits(state),
    reports: state.reports,
    playerName: (id) => resolvePlayerDisplayName(state, id),
  };
}

export function eligibleForIndustryAwards(scout: Scout) {
  return scout.careerPath === "independent" && (scout.independentTier ?? 1) >= 5;
}

function paidScoutingService(tx: FinancialRecord["transactions"][number]) {
  const id = tx.referenceId;
  if (tx.category !== "clientRevenue" || tx.amount <= 0 || !tx.counterpartyId || !id) return false;
  return id.startsWith("retainer-close:") || id.startsWith("fieldwork:") ||
    (id.startsWith("consulting:") && id.endsWith(":completion")) ||
    (id.startsWith("marketplace:") && id.endsWith(":buyer:" + tx.counterpartyId)) ||
    (id.startsWith("goalkeeper-mandate/") && id.endsWith("/assessment"));
}

/** The ceremony and the agency desk read the same dated receipts and competitive appearances. */
export function industryAwardProgress(
  finances: FinancialRecord,
  scout: Scout,
  season: number,
  awardWeek: number,
  evidence?: IndustryEvidence,
) {
  const owned = (evidence?.registrations ?? []).filter(
    (credit) =>
      credit.scoutId === scout.id && (credit.season < season || (credit.season === season && credit.week <= awardWeek)),
  );
  const seasonCredits = owned.filter((credit) => credit.season === season && credit.week <= awardWeek);
  const placed = [...new Map(seasonCredits.map((credit) => [credit.playerId, credit])).values()];
  const matured = owned.flatMap((credit) => {
    const report = credit.reportId && evidence?.reports[credit.reportId];
    return report && report.id === credit.reportId && report.scoutId === scout.id && report.playerId === credit.playerId &&
      report.accuracyReviewDate?.season === season && report.accuracyReviewDate.week <= awardWeek &&
      (report.attributeAccuracyRating ?? 0) >= 85 ? [{ credit, report }] : [];
  });
  const paidClients = finances.transactions.filter((tx) => tx.season === season && tx.week <= awardWeek && paidScoutingService(tx));
  const staff: { id: string; name: string; player: string; subject: string }[] = [];
  for (const credit of seasonCredits) {
    if (credit.staffId && credit.staffName && credit.staffWorkId)
      staff.push({ id: credit.staffId, name: credit.staffName, player: credit.playerId, subject: credit.playerName });
  }
  const products = new Map((finances.staffWorkProducts ?? []).map((p) => [p.id, p]));
  const jobs = new Map((finances.clientFieldwork ?? []).map((job) => ["fieldwork:" + job.id, job]));
  for (const tx of paidClients) {
    const job = jobs.get(tx.referenceId!);
    const advice = job?.advice;
    const note = job?.staffNote;
    if (job?.status === "delivered" && advice && note?.employeeId && note.sourceId && note.employeeName &&
      tx.counterpartyId === job.clubId && tx.employeeCredit?.kind === "clientFee" && tx.employeeCredit.employeeId === note.employeeId &&
      advice.feePaid === tx.amount && advice.date.season === tx.season && advice.date.week === tx.week &&
      advice.qualityScore >= 75 && advice.citations.some((citation) =>
        citation.playerId === job.playerId && citation.sourceId === note.sourceId &&
        citation.id === "staff:" + note.sourceId + ":" + note.employeeId)) {
      const subject = note.subjectName ?? evidence?.playerName?.(job.playerId);
      if (subject && subject !== "Unknown Player") {
        staff.push({ id: note.employeeId, name: note.employeeName, player: job.playerId, subject });
      }
    }
    const workIds = (tx.employeeShares ?? []).flatMap((share) => share.amount > 0
      ? share.sources.filter((id) => products.get(id)?.employeeId === share.employeeId) : []);
    for (const id of tx.contributingWorkIds ?? []) {
      if (products.get(id)?.clientClubId === tx.counterpartyId) workIds.push(id);
    }
    for (const id of new Set(workIds)) {
      const product = products.get(id);
      if (product?.status === "delivered" && product.reviewerId === scout.id &&
        (product.signedOffQualityScore ?? 0) >= 75 && product.subjectName) {
        staff.push({ id: product.employeeId, name: product.employeeName, player: product.playerId, subject: product.subjectName });
      }
    }
  }
  const first = staff.find((a) => staff.some((b) => b.id !== a.id && b.player !== a.player));
  const second = first && staff.find((b) => b.id !== first.id && b.player !== first.player);
  const staffPair = first && second ? [first, second] : staff.slice(0, 1);
  const wonDiscovery = new Set(finances.awards.filter((award) => award.type === "discoveryOfYear" && award.season < season)
    .map((award) => award.playerId));
  const finds = Object.values(scout.verifiedFinds ?? {}).filter((find) => find.scoutId === scout.id &&
    !wonDiscovery.has(find.playerId) && find.seasonForm.season === season && find.firstAppearance.season <= season &&
    (find.firstAppearance.season < season || find.firstAppearance.week <= awardWeek));
  const nominees = finds.filter(
      (find) =>
        find.awardEvidence?.season === season &&
        find.awardEvidence.week <= awardWeek &&
        find.awardEvidence.appearances >= 5 &&
        find.awardEvidence.minutes >= 450 &&
        find.awardEvidence.averageRating >= 7.2,
    )
    .sort(
      (a, b) =>
        b.awardEvidence!.averageRating - a.awardEvidence!.averageRating ||
        b.awardEvidence!.minutes - a.awardEvidence!.minutes ||
        a.playerId.localeCompare(b.playerId),
    );
  return { placed, matured, paidClients, staff, staffPair, finds, nominees };
}

/** Post each industry prize once in the closing season's ledger. */
export function processAnnualAwards(
  _rng: RNG,
  finances: FinancialRecord,
  scout: Scout,
  season: number,
  awardWeek = LEGACY_SEASON_LENGTH_WEEKS,
  evidence?: IndustryEvidence,
): { finances: FinancialRecord; wonAwards: AwardRecord[] } {
  if (!eligibleForIndustryAwards(scout)) return { finances, wonAwards: [] };
  const { placed, matured: [matured], paidClients, staffPair: [first, second], nominees: [discovery] } =
    industryAwardProgress(finances, scout, season, awardWeek, evidence);
  const awards: AwardRecord[] = [];
  const existingAwardTypes = new Set(finances.awards.filter((award) => award.season === season).map((award) => award.type));
  if (!existingAwardTypes.has("scoutOfYear") && placed.length >= 2 && matured?.report) {
    awards.push({
      season,
      type: "scoutOfYear",
      title: "Scout of the Year",
      reputationBonus: 3,
      cashBonus: 10000,
      playerId: matured.credit.playerId,
      clubId: matured.credit.clubId,
      citation: `Registered ${placed.map((row) => row.playerName)
        .slice(0, 2)
        .join(
          " and ",
        )} this season. The original report on ${matured.credit.playerName} scored ${matured.report.attributeAccuracyRating}/100 at review.`,
    });
  }

  if (!existingAwardTypes.has("bestAgency") && paidClients.length && first && second) {
    awards.push({
      season,
      type: "bestAgency",
      title: "Best Scouting Agency",
      reputationBonus: 2,
      cashBonus: 15000,
      citation: `The agency earned fees on completed client work. ${first.name} contributed the scouting on ${first.subject}, and ${second.name} on ${second.subject}.`,
    });
  }

  if (!existingAwardTypes.has("discoveryOfYear") && discovery) {
    awards.push({
      season,
      type: "discoveryOfYear",
      title: "Discovery of the Year · " + discovery.playerName,
      reputationBonus: 3,
      cashBonus: 5000,
      playerId: discovery.playerId,
      clubId: discovery.clubId,
      fixtureId: discovery.awardEvidence!.fixtureId,
      citation: `${discovery.playerName} played ${discovery.awardEvidence!.minutes} minutes for ${discovery.clubName}, averaging ${discovery.awardEvidence!.averageRating.toFixed(1)} over ${discovery.awardEvidence!.appearances} competitive appearances.`,
    });
  }

  // Apply all awards to finances
  let updated = finances;
  const posted: AwardRecord[] = [];
  for (const award of awards) {
    const referenceId = `industry-award:${award.type}:s${season}`;
    if (updated.transactions.some((transaction) => transaction.referenceId === referenceId)) {
      continue;
    }
    posted.push(award);
    updated = {
      ...updated,
      balance: updated.balance + award.cashBonus,
      bonusRevenue: updated.bonusRevenue + award.cashBonus,
      awards: [...updated.awards, award],
      transactions: [
        ...updated.transactions,
        {
          week: awardWeek,
          season,
          amount: award.cashBonus,
          description: `Award: ${award.title}`,
          referenceId,
          category: "bonus",
        },
      ],
    };
  }

  return { finances: updated, wonAwards: posted };
}
