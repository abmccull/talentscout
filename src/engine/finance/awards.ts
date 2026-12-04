/**
 * Industry awards — annual ceremony at season end for tier 5 agencies.
 */

import type { RNG } from "../rng/index";
import type { FinancialRecord, AwardRecord, Scout, ScoutReport } from "../core/types";
import type { SigningCredit } from "../core/types/signingCredit";
import { LEGACY_SEASON_LENGTH_WEEKS } from "../core/gameDate";

// ---------------------------------------------------------------------------
// Annual award processing
// ---------------------------------------------------------------------------

/**
 * Process annual industry awards at the end of a season.
 * Only tier 5 independent scouts are eligible.
 *
 * Awards:
 *  - Scout of the Year: two different players placed this season and an excellent newly matured placement report.
 *  - Best Agency: paid client work plus two evidenced contributions from different employees on different players.
 *  - Discovery of the Year: a verified placed player reached a sustained senior performance milestone this season.
 *
 * The finance transaction posts here. The career rollover records the effective personal standing change.
 */
export function processAnnualAwards(
  _rng: RNG,
  finances: FinancialRecord,
  scout: Scout,
  season: number,
  awardWeek = LEGACY_SEASON_LENGTH_WEEKS,
  evidence?: { registrations: SigningCredit[]; reports: Record<string, ScoutReport> },
): { finances: FinancialRecord; wonAwards: AwardRecord[] } {
  // Only tier 5 agencies are eligible
  if (scout.careerPath === "club" || (scout.independentTier ?? 1) < 5) {
    return { finances, wonAwards: [] };
  }

  const awards: AwardRecord[] = [];
  const existingAwardTypes = new Set(finances.awards.filter((award) => award.season === season).map((award) => award.type));

  const owned = (evidence?.registrations ?? []).filter(
    (credit) =>
      credit.scoutId === scout.id && (credit.season < season || (credit.season === season && credit.week <= awardWeek)),
  );
  const seasonCredits = owned.filter((credit) => credit.season === season && credit.week <= awardWeek);
  const placed = new Map(seasonCredits.map((credit) => [credit.playerId, credit]));
  const matured = owned
    .map((credit) => ({ credit, report: credit.reportId && evidence?.reports[credit.reportId] }))
    .find(
      ({ credit, report }) =>
        report &&
        report.scoutId === scout.id &&
        report.playerId === credit.playerId &&
        report.accuracyReviewDate?.season === season &&
        report.accuracyReviewDate.week <= awardWeek &&
        (report.attributeAccuracyRating ?? 0) >= 85,
    );
  if (!existingAwardTypes.has("scoutOfYear") && placed.size >= 2 && matured?.report) {
    awards.push({
      season,
      type: "scoutOfYear",
      title: "Scout of the Year",
      reputationBonus: 3,
      cashBonus: 10000,
      playerId: matured.credit.playerId,
      clubId: matured.credit.clubId,
      citation: `Registered ${Array.from(placed.values(), (row) => row.playerName)
        .slice(0, 2)
        .join(
          " and ",
        )} this season. The original report on ${matured.credit.playerName} scored ${matured.report.attributeAccuracyRating}/100 at review.`,
    });
  }

  const paidClients = finances.transactions.filter(
    (tx) =>
      tx.season === season &&
      tx.week <= awardWeek &&
      tx.amount > 0 &&
      tx.category === "clientRevenue" &&
      !!tx.counterpartyId &&
      (tx.referenceId?.startsWith("retainer-close:") ||
        (tx.referenceId?.startsWith("consulting:") && tx.referenceId.endsWith(":completion"))),
  );
  const staff: { id: string; name: string; player: string; subject: string }[] = [];
  for (const credit of seasonCredits) {
    if (credit.staffId && credit.staffName && credit.staffWorkId)
      staff.push({ id: credit.staffId, name: credit.staffName, player: credit.playerId, subject: credit.playerName });
  }
  const products = new Map((finances.staffWorkProducts ?? []).map((p) => [p.id, p]));
  for (const tx of paidClients) {
    for (const share of tx.employeeShares ?? []) {
      if (share.amount <= 0) continue;
      for (const id of share.sources) {
        const product = products.get(id);
        if (
          product?.employeeId === share.employeeId &&
          product.status === "delivered" &&
          product.reviewerId === scout.id &&
          (product.signedOffQualityScore ?? 0) >= 75 &&
          product.subjectName
        )
          staff.push({
            id: share.employeeId,
            name: product.employeeName,
            player: product.playerId,
            subject: product.subjectName,
          });
      }
    }
  }
  const first = staff.find((a) => staff.some((b) => b.id !== a.id && b.player !== a.player));
  const second = first && staff.find((b) => b.id !== first.id && b.player !== first.player);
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

  // Discovery of the Year
  const discovery = Object.values(scout.verifiedFinds ?? {})
    .filter(
      (find) =>
        find.scoutId === scout.id &&
        find.awardEvidence?.season === season &&
        find.awardEvidence.week <= awardWeek &&
        find.awardEvidence.appearances >= 5 &&
        find.awardEvidence.minutes >= 450 &&
        find.awardEvidence.averageRating >= 7.2 &&
        !finances.awards.some((award) => award.type === "discoveryOfYear" && award.playerId === find.playerId),
    )
    .sort(
      (a, b) =>
        b.awardEvidence!.averageRating - a.awardEvidence!.averageRating ||
        b.awardEvidence!.minutes - a.awardEvidence!.minutes ||
        a.playerId.localeCompare(b.playerId),
    )[0];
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
