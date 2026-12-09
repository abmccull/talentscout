import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Club, JobOffer, League, Scout } from "@/engine/core/types";
import type { CareerRoleProfile } from "@/engine/career/roleProfile";
import { buildCareerWorkspaceViewModel } from "@/components/game/career/careerWorkspaceModel";
import { getOverseasEmploymentContext } from "@/components/game/career/careerScreenModel";
import { JobOfferCard, OverseasEmploymentNotice } from "@/components/game/career/CareerScreenShared";

const ROLE_PROFILE: CareerRoleProfile = {
  operatingModel: "club",
  tier: 3,
  title: "Senior Youth Scout",
  authorityLevel: "portfolio",
  responsibilities: [],
  authorities: [],
  failureModes: [],
  employerNeeds: [],
  minimumTrustForRole: 35,
  promotion: {
    nextRole: "Head of Youth Scouting",
    requirements: ["Turn trusted judgments into remembered outcomes."],
    changes: [],
  },
};

function scout(overrides: Partial<Scout> = {}): Scout {
  return {
    id: "scout-1",
    firstName: "Jamie",
    lastName: "Vale",
    careerPath: "club",
    careerTier: 3,
    clubTrust: 32,
    currentClubId: "club-1",
    contractEndSeason: 3,
    specializationLevel: 12,
    ...overrides,
  } as Scout;
}

describe("career workspace model", () => {
  it("shows the legacy signing bonus even when the imported offer has no objectives", () => {
    const offer: JobOffer = {
      id: "legacy-offer", clubId: "club-1", tier: 3, role: "Senior Youth Scout",
      salary: 900, contractLength: 2, expiresWeek: 12,
    };
    function renderOffer(terms: JobOffer) {
      return renderToStaticMarkup(createElement(JobOfferCard, {
        clubName: "Rive Sporting", offer: terms, onAccept() {}, onDecline() {},
      }));
    }

    expect(renderOffer(offer)).toContain("£2,000 signing bonus");
    expect(renderOffer({ ...offer, signingBonus: 0 })).not.toContain("signing bonus");
  });

  it("builds a command bridge with security, recurring cast, and historical callback context", () => {
    const viewModel = buildCareerWorkspaceViewModel({
      scout: scout(),
      finances: {
        balance: 12_000,
        retainerContracts: [],
      } as never,
      currentSeason: 2,
      currentWeek: 6,
      roleProfile: ROLE_PROFILE,
      roleBase: "Northbridge FC",
      monthlyIncome: 2_500,
      monthlyExpenses: 3_400,
      latestReview: {
        season: 1,
        outcome: "warning",
        reportsSubmitted: 14,
        averageQuality: 71,
        successfulRecommendations: 4,
      } as never,
      showPathChoice: false,
      jobOffers: [],
      timelinePreview: [{
        id: "timeline-1",
        label: "Placement",
        title: "Milo Hart",
        description: "Placed into a better academy environment.",
        when: "S2 W4",
      }],
      managerProfile: {
        clubId: "club-1",
        managerName: "R. Ortega",
        preference: "evidenceLed",
      } as never,
      boardProfile: {
        satisfactionLevel: 58,
        personality: "demanding",
      } as never,
      latestTrackedPlayerTitle: "Milo Hart",
    });

    expect(viewModel.pathLabel).toBe("Club command bridge");
    expect(viewModel.signals[0]).toMatchObject({
      label: "Security",
      value: "At risk",
      tone: "red",
    });
    expect(viewModel.signals[2].value).toBe("Earn the next contract");
    expect(viewModel.recurringCast.map((item) => item.title)).toContain("R. Ortega");
    expect(viewModel.highlights[2]).toMatchObject({
      label: "Historical callback",
      title: "Milo Hart",
    });
    expect(viewModel.timelinePreview).toHaveLength(1);
  });

  it("shows the foreign employer, home base, exact remaining allowance and World action", () => {
    const clubs = { "club-1": { leagueId: "league-1" } as Club };
    const leagues = { "league-1": { country: "Cameroon" } as League };
    const employmentContract = { clubId: "club-1", status: "active", travelBudget: 1_425 } as Scout["employmentContract"];
    const state = { scout: scout({ homeCountry: "england", employmentContract }), clubs, leagues };
    const employment = getOverseasEmploymentContext(state);
    expect(employment).toEqual({ employerCountry: "Cameroon", homeCountry: "England", remainingTravelBudget: 1_425 });
    const markup = renderToStaticMarkup(createElement(OverseasEmploymentNotice, { employment: employment!, onOpenWorld() {} }));
    expect(markup).toContain("Employer in Cameroon · Based in England · £1,425 club travel allowance remaining");
    expect(markup).toMatch(/<button[^>]*type="button"[^>]*>Open World<\/button>/);

    expect(getOverseasEmploymentContext({ ...state, scout: scout({ homeCountry: "England" }) })).toEqual({
      employerCountry: "Cameroon", homeCountry: "England", remainingTravelBudget: null,
    });
    expect(getOverseasEmploymentContext({ ...state, scout: scout({ homeCountry: "cameroon" }) })).toBeNull();
    expect(getOverseasEmploymentContext({ ...state, leagues: {} })).toBeNull();
  });
});
