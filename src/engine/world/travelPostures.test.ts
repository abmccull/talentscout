import { describe, expect, it } from "vitest";

import type { Scout } from "@/engine/core/types";
import { bookTravel, getTravelPostureEffects } from "./travel";

describe("travel postures", () => {
  it("trades lead volume for better evidence or stronger local contacts", () => {
    const assignment = getTravelPostureEffects("assignmentFirst");
    const dive = getTravelPostureEffects("deepDive");
    const network = getTravelPostureEffects("networkBuild");
    const blitz = getTravelPostureEffects("opportunityBlitz");

    expect(dive.observationSignalMultiplier).toBeGreaterThan(assignment.observationSignalMultiplier);
    expect(dive.observationUncertaintyMultiplier).toBeLessThan(assignment.observationUncertaintyMultiplier);
    expect(dive.regionalKnowledgeMultiplier).toBeGreaterThan(network.regionalKnowledgeMultiplier);
    expect(network.contactQualityMultiplier).toBeGreaterThan(assignment.contactQualityMultiplier);
    expect(network.opportunityMultiplier).toBeGreaterThan(assignment.opportunityMultiplier);
    expect(network.observationUncertaintyMultiplier).toBeGreaterThan(assignment.observationUncertaintyMultiplier);
    expect(blitz.discoveryMultiplier).toBeGreaterThan(network.discoveryMultiplier);
    expect(blitz.opportunityMultiplier).toBeGreaterThan(network.opportunityMultiplier);
    expect(blitz.contactQualityMultiplier).toBeLessThan(dive.contactQualityMultiplier);
    expect(blitz.fatigueMultiplier).toBeGreaterThan(dive.fatigueMultiplier);
  });

  it("prices an unquoted trip by posture and honors a confirmed fare", () => {
    const scout = { homeCountry: "england" } as Scout;
    const assignment = bookTravel(scout, "brazil", 9, 2).travelBooking!;
    const dive = bookTravel(scout, "brazil", 9, 2, undefined, undefined, "deepDive").travelBooking!;
    const quoted = bookTravel(scout, "brazil", 9, 2, undefined, 317, "deepDive").travelBooking!;

    expect(assignment.cost).toBeGreaterThan(0);
    expect(dive.cost).toBeGreaterThan(assignment.cost);
    expect(quoted).toMatchObject({ posture: "deepDive", cost: 317 });
  });

  it("adds new regional operating modes with distinct lead, relationship, and knowledge tradeoffs", () => {
    const academyEmbed = getTravelPostureEffects("academyEmbed");
    const communityCircuit = getTravelPostureEffects("communityCircuit");
    const agentTour = getTravelPostureEffects("agentTour");
    const showcaseSweep = getTravelPostureEffects("showcaseSweep");

    expect(academyEmbed.regionalKnowledgeMultiplier).toBeGreaterThan(showcaseSweep.regionalKnowledgeMultiplier);
    expect(academyEmbed.contactQualityMultiplier).toBeGreaterThan(showcaseSweep.contactQualityMultiplier);
    expect(showcaseSweep.discoveryMultiplier).toBeGreaterThan(academyEmbed.discoveryMultiplier);
    expect(agentTour.contactQualityMultiplier).toBeGreaterThan(communityCircuit.contactQualityMultiplier);
    expect(communityCircuit.discoveryMultiplier).toBeGreaterThan(agentTour.discoveryMultiplier);
    expect(agentTour.opportunityMultiplier).toBeGreaterThan(academyEmbed.opportunityMultiplier);
  });
});
