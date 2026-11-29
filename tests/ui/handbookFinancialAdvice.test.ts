import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { WikiArticle } from "@/components/game/wiki/wikiTypes";
import { agencyArticles } from "@/data/wiki/agency";
import { achievementsArticles } from "@/data/wiki/achievements";
import { financesArticles } from "@/data/wiki/finances";
import { OFFICE_TIERS } from "@/engine/finance/agency";
import { STARTING_CASH } from "@/engine/finance/expenses";
import { isAchievementAvailableForBuild } from "@/stores/gameScreenScope";

function articleText(articles: WikiArticle[], slug: string): string {
  const article = articles.find(item => item.slug === slug)!;
  return renderToStaticMarkup(article.content).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
}

describe("Handbook advice for the active edition", () => {
  it("shows the rent and staff lead bonus applied by an office upgrade", () => {
    const text = articleText(agencyArticles, "agency-overview");
    for (const tier of [OFFICE_TIERS.professional, OFFICE_TIERS.hq]) {
      expect(text).toContain(`£${tier.monthlyCost.toLocaleString("en-GB")} ${tier.maxEmployees} +${tier.qualityBonus * 100} points`);
    }
  });

  it("shows each difficulty's actual opening balance", () => {
    const text = articleText(financesArticles, "financial-health");
    for (const cash of Object.values(STARTING_CASH)) expect(text).toContain(`£${cash.toLocaleString("en-GB")}`);
  });

  it("shows the firing hint only in editions with that achievement", () => {
    const text = articleText(achievementsArticles, "hidden-achievements");
    expect(text.includes("Losing a job")).toBe(isAchievementAvailableForBuild("survived-firing"));
  });
});
