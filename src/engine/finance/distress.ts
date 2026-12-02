/**
 * Financial Distress Cascade — escalating consequences for sustained negative balance.
 */

import type {
  FinancialRecord,
  DistressLevel,
  InboxMessage,
  Scout,
} from "../core/types";
import { adjustCreditScore } from "./creditScore";
import { AGENCY_CASH_FLOOR } from "./agencySolvency";
import { getDefaultLifestyle } from "./lifestyle";
import { transitionToBankruptcyRecovery } from "../career/transitions";
import {
  DEFAULT_LOADOUT,
  DEFAULT_OWNED_ITEMS,
  getEquipmentItem,
  type EquipmentItemId,
} from "./equipmentCatalog";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const DISTRESS_THRESHOLDS: Record<DistressLevel, { balance: number; weeks: number }> = {
  healthy: { balance: 0, weeks: 0 },
  warning: { balance: 0, weeks: 2 },
  distressed: { balance: -500, weeks: 4 },
  critical: { balance: -2000, weeks: 8 },
  bankruptcy: { balance: -5000, weeks: 12 },
};

const DISTRESS_ORDER: DistressLevel[] = [
  "healthy",
  "warning",
  "distressed",
  "critical",
  "bankruptcy",
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function getDistressIndex(level: DistressLevel): number {
  return DISTRESS_ORDER.indexOf(level);
}

function createMessage(
  id: string,
  week: number,
  season: number,
  title: string,
  body: string,
  actionRequired: boolean = false,
): InboxMessage {
  return {
    id,
    week,
    season,
    type: "financial" as any,
    title,
    body,
    read: false,
    actionRequired,
  };
}

// ---------------------------------------------------------------------------
// Core Processing
// ---------------------------------------------------------------------------

export interface DistressResult {
  finances: FinancialRecord;
  scout: Scout;
  messages: InboxMessage[];
  /** Whether a forced rest is triggered (bankruptcy recovery). */
  forcedRest: boolean;
}

function getDistressWeekReferenceId(week: number, season: number): string {
  return `distress-week:s${season}w${week}`;
}

function markDistressWeekProcessed(
  finances: FinancialRecord,
  week: number,
  season: number,
): FinancialRecord {
  const referenceId = getDistressWeekReferenceId(week, season);
  if ((finances.transactions ?? []).some((transaction) => transaction.referenceId === referenceId)) {
    return finances;
  }
  return {
    ...finances,
    transactions: [
      ...(finances.transactions ?? []),
      {
        week,
        season,
        amount: 0,
        description: "Weekly financial distress review",
        referenceId,
      },
    ],
  };
}

/** True while bankruptcy recovery forbids normal scouting work. */
export function isBankruptcyRecoveryActive(
  finances: FinancialRecord | undefined,
): boolean {
  return (finances?.bankruptcyRecoveryCooldown ?? 0) > 0;
}

/**
 * Process financial distress for one week.
 * Called during advanceWeek after financial processing.
 */
export function processDistress(
  finances: FinancialRecord,
  scout: Scout,
  week: number,
  season: number,
): DistressResult {
  const referenceId = getDistressWeekReferenceId(week, season);
  if ((finances.transactions ?? []).some((transaction) => transaction.referenceId === referenceId)) {
    return {
      finances,
      scout,
      messages: [],
      forcedRest: isBankruptcyRecoveryActive(finances),
    };
  }

  const messages: InboxMessage[] = [];
  let updatedFinances = { ...finances };
  let updatedScout = { ...scout };
  let forcedRest = false;

  const currentLevel = updatedFinances.distressLevel ?? "healthy";
  let weeksInDistress = updatedFinances.weeksInDistress ?? 0;

  // Track negative balance weeks
  if (updatedFinances.balance < 0) {
    weeksInDistress++;
  } else {
    // Recovery: reduce distress if balance is positive
    if (weeksInDistress > 0) weeksInDistress = Math.max(0, weeksInDistress - 2);
  }

  // Check bankruptcy recovery cooldown
  const cooldown = updatedFinances.bankruptcyRecoveryCooldown ?? 0;
  if (cooldown > 0) {
    updatedFinances = {
      ...updatedFinances,
      bankruptcyRecoveryCooldown: cooldown - 1,
      weeksInDistress: 0,
      distressLevel: cooldown === 1 ? "warning" : "bankruptcy",
    };
    return {
      finances: markDistressWeekProcessed(updatedFinances, week, season),
      scout: updatedScout,
      messages,
      forcedRest: cooldown > 1,
    };
  }

  // Determine target distress level
  let targetLevel: DistressLevel = "healthy";
  for (const level of DISTRESS_ORDER) {
    const threshold = DISTRESS_THRESHOLDS[level];
    if (updatedFinances.balance <= threshold.balance && weeksInDistress >= threshold.weeks) {
      targetLevel = level;
    }
  }

  // Can only escalate one level at a time (no jumping from healthy to critical)
  const currentIndex = getDistressIndex(currentLevel);
  const targetIndex = getDistressIndex(targetLevel);
  let newLevel = currentLevel;

  if (targetIndex > currentIndex) {
    newLevel = DISTRESS_ORDER[currentIndex + 1];
  } else if (targetIndex < currentIndex && updatedFinances.balance >= 0) {
    // De-escalate if balance is positive
    newLevel = DISTRESS_ORDER[Math.max(0, currentIndex - 1)];
  }

  // Deep independent-agency debt has its own four-close covenant. A discharge
  // here would erase the cash balance before the last receipt and year-end awards settle.
  if (newLevel === "bankruptcy" && currentLevel !== "bankruptcy"
    && scout.careerPath === "independent" && updatedFinances.balance < AGENCY_CASH_FLOOR) {
    newLevel = "critical";
  }

  // Apply consequences for the current level
  if (newLevel !== currentLevel) {
    const result = applyDistressTransition(
      updatedFinances,
      updatedScout,
      currentLevel,
      newLevel,
      week,
      season,
    );
    updatedFinances = result.finances;
    updatedScout = result.scout;
    messages.push(...result.messages);
    forcedRest = result.forcedRest;
  }

  // Ongoing per-week consequences
  const ongoing = applyOngoingDistress(updatedFinances, updatedScout, newLevel, week, season);
  updatedFinances = ongoing.finances;
  updatedScout = ongoing.scout;
  messages.push(...ongoing.messages);

  updatedFinances = {
    ...updatedFinances,
    distressLevel: newLevel,
    weeksInDistress: newLevel === "bankruptcy" ? 0 : weeksInDistress,
  };

  updatedFinances = markDistressWeekProcessed(updatedFinances, week, season);

  return { finances: updatedFinances, scout: updatedScout, messages, forcedRest };
}

// ---------------------------------------------------------------------------
// Transition Effects
// ---------------------------------------------------------------------------

function applyDistressTransition(
  finances: FinancialRecord,
  scout: Scout,
  from: DistressLevel,
  to: DistressLevel,
  week: number,
  season: number,
): DistressResult {
  const messages: InboxMessage[] = [];
  let updatedFinances = { ...finances };
  let updatedScout = { ...scout };
  let forcedRest = false;
  const msgId = `distress_${to}_${week}_${season}`;

  switch (to) {
    case "warning":
      messages.push(
        createMessage(
          msgId, week, season,
          "Financial Warning",
          "Your balance has been negative for over 2 weeks. Continued spending beyond your means will have serious consequences. Consider reducing expenses or taking on additional work.",
        ),
      );
      break;

    case "distressed":
      // Cancel premium data subscription, reduce travel budget
      messages.push(
        createMessage(
          msgId, week, season,
          "Financial Distress — Forced Cutbacks",
          "Your finances are in serious trouble. Premium subscriptions have been cancelled and your travel budget has been reduced. Your reputation is starting to suffer.",
        ),
      );
      break;

    case "critical": {
      // Scouting staff leave and a retainer client departs.
      const assistantCount = updatedFinances.employees.filter(
        (e) => e.role === "scout" || e.role === "mentee",
      ).length;
      if (assistantCount > 0) {
        const employees = updatedFinances.employees.filter((employee) => employee.role !== "scout" && employee.role !== "mentee");
        const retained = new Set(employees.map((employee) => employee.id));
        updatedFinances = {
          ...updatedFinances,
          employees,
          satelliteOffices: (updatedFinances.satelliteOffices ?? []).map((office) => ({
            ...office, employeeIds: office.employeeIds.filter((id) => retained.has(id)),
          })),
        };
        messages.push(
          createMessage(
            `${msgId}_quit`, week, season,
            "Staff Departure",
            `Your scouting staff have left because their wages went unpaid. ${assistantCount} employee(s) have left.`,
          ),
        );
      }
      // Lose one retainer client
      if (updatedFinances.retainerContracts.length > 0) {
        const lostContract = updatedFinances.retainerContracts[0];
        updatedFinances = {
          ...updatedFinances,
          retainerContracts: updatedFinances.retainerContracts.slice(1),
        };
        messages.push(
          createMessage(
            `${msgId}_retainer`, week, season,
            "Contract Terminated",
            `A retainer client has terminated their contract due to your financial instability.`,
          ),
        );
      }
      messages.push(
        createMessage(
          msgId, week, season,
          "Financial Crisis",
          "Your finances are critical. Staff have left and clients are pulling contracts. Immediate action required to prevent bankruptcy.",
        ),
      );
      break;
    }

    case "bankruptcy": {
      // Force to tier 1, lose equipment, halve reputation
      const recovery = transitionToBankruptcyRecovery(updatedScout, updatedFinances, { season, week });
      updatedScout = {
        ...recovery.scout,
        reputation: Math.floor(recovery.scout.reputation / 2),
      };
      updatedFinances = {
        ...recovery.finances,
        equipment: recovery.finances.equipment
          ? {
              ownedItems: [...DEFAULT_OWNED_ITEMS],
              loadout: { ...DEFAULT_LOADOUT },
            }
          : recovery.finances.equipment,
        retainerContracts: [],
        consultingContracts: [],
        balance: 250,
        activeLoan: undefined,
        lifestyle: getDefaultLifestyle(1),
        bankruptcyRecoveryCooldown: 3,
        weeksInDistress: 0,
        transactions: [...recovery.finances.transactions, {
          week, season, referenceId: msgId, amount: 250 - recovery.finances.balance,
          description: "Bankruptcy debt discharge and recovery grant",
        }],
      };
      forcedRest = true;
      messages.push(
        createMessage(
          msgId, week, season,
          "Bankruptcy",
          "You have been declared bankrupt. All equipment has been liquidated, contracts terminated, and your reputation has been severely damaged. You must rebuild from Tier 1. Your debts have been discharged. You have £250 for a fresh start, with operating costs paused for three weeks.",
        ),
      );
      break;
    }

    case "healthy":
      if (from !== "healthy") {
        messages.push(
          createMessage(
            msgId, week, season,
            "Financial Recovery",
            "Your finances have stabilized. Keep maintaining a positive balance to continue improving your credit standing.",
          ),
        );
      }
      break;
  }

  return { finances: updatedFinances, scout: updatedScout, messages, forcedRest };
}

// ---------------------------------------------------------------------------
// Ongoing Per-Week Effects
// ---------------------------------------------------------------------------

function applyOngoingDistress(
  finances: FinancialRecord,
  scout: Scout,
  level: DistressLevel,
  _week: number,
  _season: number,
): { finances: FinancialRecord; scout: Scout; messages: InboxMessage[] } {
  let updatedScout = { ...scout };

  switch (level) {
    case "warning":
      return { finances: adjustCreditScore(finances, -1), scout: updatedScout, messages: [] };

    case "distressed":
      // -2 reputation per week
      updatedScout = {
        ...updatedScout,
        reputation: Math.max(0, updatedScout.reputation - 2),
      };
      break;

    case "critical":
      // -3 reputation per week
      updatedScout = {
        ...updatedScout,
        reputation: Math.max(0, updatedScout.reputation - 3),
      };
      break;

    default:
      break;
  }

  return { finances, scout: updatedScout, messages: [] };
}

// ---------------------------------------------------------------------------
// Recovery Mechanics
// ---------------------------------------------------------------------------

export interface EquipmentLiquidationQuote {
  itemIds: EquipmentItemId[];
  portfolioValue: number;
  cashReceived: number;
  referenceId: string;
}

/**
 * Price the owned inventory once for both the recovery screen and execution.
 * Legacy equipment levels are not saleable assets: save migration must first
 * resolve them to actual inventory. A repeated item ID never creates value.
 */
export function getEquipmentLiquidationQuote(
  finances: FinancialRecord,
  week: number,
  season: number,
): EquipmentLiquidationQuote {
  const referenceId = `equipment-liquidation:s${season}w${week}`;
  const emptyQuote: EquipmentLiquidationQuote = {
    itemIds: [], portfolioValue: 0, cashReceived: 0, referenceId,
  };
  if (finances.transactions.some((transaction) => transaction.referenceId === referenceId)) {
    return emptyQuote;
  }

  const inventory = finances.equipment;
  if (!inventory) return emptyQuote;

  const itemIds = [...new Set(inventory.ownedItems)].filter((itemId) => {
    const item = getEquipmentItem(itemId);
    return item && item.tier > 1 && item.purchaseCost > 0;
  });
  const portfolioValue = itemIds.reduce((sum, itemId) => {
    const item = getEquipmentItem(itemId);
    return sum + (item?.purchaseCost ?? 0);
  }, 0);
  return {
    itemIds,
    portfolioValue,
    cashReceived: Math.round(portfolioValue * 0.4),
    referenceId,
  };
}

/**
 * Sell equipment for emergency cash using the current authoritative inventory.
 * @param _itemValue Deprecated caller quote; ignored in favor of owned assets.
 */
export function sellEquipmentForCash(
  finances: FinancialRecord,
  _itemValue: number,
  week: number,
  season: number,
): FinancialRecord {
  // Retain the old argument for callers without trusting a UI quote.
  const quote = getEquipmentLiquidationQuote(finances, week, season);
  if (quote.cashReceived <= 0) return finances;

  const { cashReceived, referenceId } = quote;
  return {
    ...finances,
    balance: finances.balance + cashReceived,
    equipmentLevel: 1,
    equipment: {
      ownedItems: [...DEFAULT_OWNED_ITEMS],
      loadout: { ...DEFAULT_LOADOUT },
    },
    transactions: [
      ...finances.transactions,
      {
        week,
        season,
        amount: cashReceived,
        description: "Equipment sold (emergency liquidation)",
        referenceId,
        category: "asset",
      },
    ],
  };
}

/**
 * Get recovery suggestions based on current distress level.
 */
export function getRecoverySuggestions(
  finances: FinancialRecord,
): string[] {
  const level = finances.distressLevel ?? "healthy";
  const suggestions: string[] = [];

  if (level === "healthy") return suggestions;

  suggestions.push("Reduce lifestyle tier to lower monthly expenses");

  if (finances.equipment) {
    suggestions.push("Sell equipment for emergency cash (40% of value)");
  }

  if (finances.lifestyle.level > 1) {
    suggestions.push("Downgrade lifestyle to save on monthly costs");
  }

  if (level === "critical" || level === "bankruptcy") {
    suggestions.push("Take on emergency consulting work to generate income");
  }

  return suggestions;
}
