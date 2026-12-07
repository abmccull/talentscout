import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PromotionReceiptList } from "@/components/game/career/PromotionReceiptList";
import type { GameState } from "@/engine/core/types";
import type { CareerPromotionReceipt } from "@/engine/career/promotionPortfolio";

describe("promotion receipt list", () => {
  it("links owned work and keeps an unavailable receipt without exposing a hidden player", () => {
    const gameState = {
      scout: { id: "reviewed-scout", discoveryCredits: [] },
      players: {
        known: { id: "known", firstName: "Mara", lastName: "Shaw" },
        unknown: { id: "unknown", firstName: "Private", lastName: "Prospect" },
      },
      reports: {
        owned: { id: "owned", scoutId: "reviewed-scout", playerId: "known" },
        commission: { id: "commission", scoutId: "reviewed-scout", playerId: "known" },
        other: { id: "other", scoutId: "another-scout", playerId: "unknown" },
      },
      unsignedYouth: {},
      clubs: {},
    } as unknown as GameState;
    const receipts: CareerPromotionReceipt[] = [
      { playerId: "known", kind: "judgment", source: "review", sourceId: "review-record", date: { season: 2, week: 6 }, points: 2, reportId: "owned",
        breadth: { playerId: "known", kind: "commission", source: "delivery", sourceId: "breadth-record",
          date: { season: 2, week: 2 }, reportId: "commission" },
      },
      { playerId: "unknown", kind: "commission", source: "delivery", sourceId: "prior-record", date: { season: 2, week: 5 }, points: 1, reportId: "other" },
    ];
    const html = renderToStaticMarkup(createElement(PromotionReceiptList, {
      gameState, receipts, onOpenPlayer: () => undefined, onOpenReport: () => undefined,
    }));

    expect(html).toContain("Open dossier for Mara Shaw");
    expect(html).toContain("Open filed report for Mara Shaw");
    expect(html).toContain("Judgment upheld on review · Season 2, week 6");
    expect(html).toContain("Commissioned work");
    expect(html).toContain("Season 2, week 2");
    expect(html).toContain("Open report counted for breadth");
    expect(html).toContain("Prospect details unavailable");
    expect(html).toContain("Completed delivery · Season 2, week 5");
    expect(html).not.toContain("Private Prospect");
    expect(html).not.toContain("prior-record");
    expect(html.match(/Open filed report for/g)).toHaveLength(1);
  });
});
