import { describe, expect, it } from "vitest";

import {
  buildArchivedDecisionStory,
  buildCareerStoryReel,
  type ConsequenceCinemaSource,
} from "@/components/game/consequence-cinema/consequenceCinemaModel";
import {
  archiveMaterialCareerStories,
} from "@/engine/consequences/careerStoryArchive";
import { createConsequenceEngineState } from "@/engine/consequences/decisionLedger";
import { maintainConsequenceLifecycle } from "@/engine/consequences/lifecycle";
import type { DecisionRecord, JsonValue, Obligation, StakeholderMemory, WorldFact } from "@/engine/consequences/types";

function cinemaSource(
  consequenceState: ConsequenceCinemaSource["consequenceState"],
  careerStoryArchive: NonNullable<ConsequenceCinemaSource["careerStoryArchive"]>,
): ConsequenceCinemaSource {
  return {
    rootSeed: "archive-ui-regression",
    players: {},
    retiredPlayers: {},
    clubs: {},
    contacts: {},
    rivalOrganizations: {},
    reports: {},
    recommendationReviews: {},
    discoveryRecords: [],
    playerMovementHistory: [],
    consequenceState,
    careerStoryArchive,
  };
}

const decision: DecisionRecord = {
  id: "decision:archive-cinema",
  source: { kind: "report", id: "report:archive-cinema" },
  offeredAt: { season: 1, week: 2 },
  deadlineAt: { season: 1, week: 3 },
  status: "resolved",
  visibility: "public",
  stakeholders: [{ kind: "club", id: "club:archive-cinema" }],
  options: [{
    id: "back-player",
    label: "Back the player",
    knownTradeoffs: ["Your reputation is attached", "The club commits resources"],
    immediateEffects: [],
    scheduledConsequences: [],
  }],
  selectedOptionId: "back-player",
  selectedAt: { season: 1, week: 2 },
  selectionKind: "player",
  resolvedAt: { season: 1, week: 4 },
  outcomeRoll: 0.42,
  consequenceIds: [],
  metadata: {
    title: "The Call on Jo Silva",
    relatedPlayerId: "player:jo-silva",
    reportId: "report:archive-cinema",
  },
};

function fixtureFact(kind: string, value: JsonValue, fields: Partial<WorldFact> = {}): WorldFact {
  return {
    id: `fact:${kind}`,
    kind,
    value,
    observedAt: { season: 1, week: 4 },
    visibility: "stakeholders",
    sourceDecisionId: decision.id,
    ...fields,
  };
}

function storyBeforeAndAfter(
  facts: WorldFact[],
  options: { memories?: StakeholderMemory[]; obligations?: Obligation[] } = {},
) {
  const live = createConsequenceEngineState({
    decisions: { [decision.id]: decision },
    facts: Object.fromEntries(facts.map((fact) => [fact.id, fact])),
    memories: Object.fromEntries((options.memories ?? []).map((memory) => [memory.id, memory])),
    obligations: Object.fromEntries((options.obligations ?? []).map((obligation) => [obligation.id, obligation])),
  });
  const archive = archiveMaterialCareerStories({
    state: live,
    rootSeed: "archive-ui-regression",
    resolveEntityName: (entity) => entity.kind === "club" ? "Northbridge Academy" : undefined,
  }).archive;
  const compacted = maintainConsequenceLifecycle(live, { season: 5, week: 1 }).state;
  expect(compacted.decisions[decision.id]).toBeUndefined();
  const liveSource = cinemaSource(live, archive);
  const compactedSource = cinemaSource(compacted, archive);
  return {
    live: buildCareerStoryReel(liveSource)[0],
    archived: buildCareerStoryReel(compactedSource)[0],
    liveSource,
    compactedSource,
    recordId: archive.order[0],
  };
}

describe("career story archive and consequence cinema", () => {
  it("renders a permanent story after the live decision has been compacted", () => {
    const fact = fixtureFact("professionalCaseCallback", "opening", {
      subject: { kind: "player", id: "player:jo-silva" },
    });
    const { archived: story } = storyBeforeAndAfter([fact]);

    expect(story).toMatchObject({
      kind: "resolvedDecision",
      eyebrow: "Career archive",
      title: "The Call on Jo Silva",
      reportId: "report:archive-cinema",
      original: {
        headline: "Back the player",
        details: ["Your reputation is attached", "The club commits resources"],
      },
    });
    expect(story?.outcome.body).toBe("Your approach created a later opportunity in this case.");
    expect(storyBeforeAndAfter([fact]).archived).toEqual(story);
  });

  const knownOutcomes: Array<[kind: string, value: JsonValue, headline: string, body: string]> = [
    ["ScoutingSpecialEventOutcome", { branch: "success", outcomeLabel: "A second visit was offered", delta: 4 }, "Scouting event outcome", "A second visit was offered"],
    ["CareerCrossroadsOutcome", { succeeded: false, reputationDelta: -5 }, "Career crossroads outcome", "The recorded career gamble failed."],
    ["RivalOrganizationOpportunityResolved", { resolution: "success", reputationDelta: 3, fatigueDelta: 2 }, "Counter-scouting move succeeded", "Your move worked and the rival organization lost ground."],
    ["rivalCampaignResolved", { resolution: "success", campaignKind: "territoryLock" }, "Rival campaign contained", "The rival lost traction"],
    ["rivalCampaignResolved", { resolution: "failure" }, "Rival campaign gained ground", "The rival gained ground after your response."],
    ["rivalCampaignResolved", { resolution: "ignored" }, "Rival pressure left unanswered", "The rival kept the initiative"],
    ["rivalCampaignResolved", { resolution: "expired" }, "Rival response window closed", "The window closed before you acted"],
    ["professionalCaseCallback", "opening", "The case opened up", "created a later opportunity"],
    ["professionalCaseCallback", "setback", "The risk came due", "a recorded setback"],
    ["professionalCaseOpportunityResolved", "followUpSession", "Case opportunity used", "A follow-up watch"],
    ["professionalCaseOpportunityResolved", "parentCoachMeeting", "Case opportunity used", "A parent or coach meeting"],
    ["professionalCaseOpportunityResolved", "writePlacementReport", "Case opportunity used", "A placement pitch"],
    ["AgencyDilemmaReckoning", { stage: "reckoning" }, "Agency choice reviewed", "The first follow-up"],
    ["AgencyDilemmaCallback", { stage: "callback" }, "Agency choice revisited", "The later follow-up"],
  ];

  it.each(knownOutcomes)("decodes a saved %s outcome with live parity", (kind, value, headline, body) => {
    const { archived, live } = storyBeforeAndAfter([fixtureFact(kind, value)]);
    expect(archived.outcome.headline).toBe(headline);
    expect(archived.outcome.body).toContain(body);
    expect(archived.outcome.body).toBe(live.outcome.body);
    expect(archived.outcome.details).toEqual(live.outcome.details);
    expect(archived.outcome.dateLabel).toBe("Season 1, week 4");
    if (headline === "Rival campaign contained") expect(archived.outcome.details).toEqual(["Territory access"]);
    if (headline === "Scouting event outcome") expect(archived.outcome.details).toContain("Your response succeeded.");
  });

  it("opens a single compacted record using its archive ID", () => {
    const { archived, liveSource, compactedSource, recordId } = storyBeforeAndAfter([
      fixtureFact("ScoutingSpecialEventOutcome", { branch: "failure", outcomeLabel: "The embargo holds or unravels" }),
    ]);
    expect(archived.outcome.details).toEqual(["Your response failed."]);
    expect(buildArchivedDecisionStory(compactedSource, recordId)).toEqual(archived);
    expect(buildArchivedDecisionStory(compactedSource, "missing archive ID")).toBeUndefined();
    expect(buildArchivedDecisionStory(liveSource, recordId)).toBeUndefined();
  });

  it("keeps dated follow-up outcomes in order and ignores later choice markers, raw fields and private facts", () => {
    const { archived, live } = storyBeforeAndAfter([
      fixtureFact("AgencyDilemmaCallback", { stage: "callback" }, { observedAt: { season: 2, week: 6 } }),
      fixtureFact("AgencyDilemmaSelection", { optionId: "UNEXPOSED_SELECTION" }, { observedAt: { season: 2, week: 8 } }),
      fixtureFact("RivalOrganizationOpportunityResolved", {
        resolution: "failure", reputationDelta: -4, fatigueDelta: 2,
        agendaDelta: 9117, influenceDelta: 9121, resourceDelta: 9122,
      }, { observedAt: { season: 2, week: 2 }, metadata: { detail: "UNEXPOSED_METADATA" } }),
      fixtureFact("AgencyDilemmaReckoning", { stage: "reckoning" }, { observedAt: { season: 2, week: 4 } }),
      fixtureFact("ScoutingSpecialEventOutcome", { outcomeLabel: "UNEXPOSED_PRIVATE_FACT" }, {
        visibility: "private", observedAt: { season: 3, week: 1 },
      }),
    ]);

    expect(archived.outcome).toMatchObject({ headline: "Agency choice revisited", dateLabel: "Season 2, week 6" });
    expect(archived.secondaryEvents.map(({ label, dateLabel }) => ({ label, dateLabel }))).toEqual([
      { label: "Counter-scouting move failed", dateLabel: "Season 2, week 2" },
      { label: "Agency choice reviewed", dateLabel: "Season 2, week 4" },
    ]);
    expect(archived.secondaryEvents[0].summary).toContain("Reputation impact: -4 Fatigue impact: +2");
    expect(archived.secondaryEvents).toEqual(live.secondaryEvents);
    expect(JSON.stringify([live, archived])).not.toMatch(/UNEXPOSED_|9117|9121|9122/);
  });

  it("uses retained reactions and promise outcomes while leaving unknown results unverified", () => {
    const stakeholder = { kind: "club", id: "club:archive-cinema" };
    const memory = (week: number, valence: number, visibility: StakeholderMemory["visibility"] = "stakeholders"): StakeholderMemory => ({
      id: `memory:${week}`,
      stakeholder,
      subject: { kind: "player", id: "player:jo-silva" },
      tags: [visibility === "private" ? "UNEXPOSED_PRIVATE_MEMORY" : "pathway"],
      valence,
      intensity: 30,
      salience: 50,
      visibility,
      createdAt: { season: 1, week },
      sourceDecisionId: decision.id,
    });
    const { archived, live } = storyBeforeAndAfter([
      fixtureFact("NarrativeDecisionSelected", { optionId: "UNEXPOSED_CHOICE" }),
      fixtureFact("rivalCampaignResolved", { resolution: "UNEXPOSED_UNKNOWN" }),
      fixtureFact("professionalCaseCallback", { outcome: "opening", detail: "UNEXPOSED_WRONG_SHAPE" }),
      fixtureFact("ScoutingSpecialEventOutcome", { branch: "UNEXPOSED_OTHER_BRANCH" }),
      fixtureFact("activeCareerFrontReviewDue", "UNEXPOSED_REVIEW"),
      fixtureFact("unrecognizedOutcome", { summary: "UNEXPOSED_RAW_PAYLOAD" }),
    ], {
      memories: [memory(3, -10), memory(6, 18), memory(7, -40, "private")],
      obligations: [{
        id: "promise:academy",
        debtor: { kind: "scout", id: "scout:local" },
        creditor: stakeholder,
        kind: "followUp",
        terms: "Share the next academy update",
        status: "fulfilled",
        resolutionNote: "The club received the update.",
        createdAt: { season: 1, week: 2 },
        resolvedAt: { season: 1, week: 6 },
        sourceDecisionId: decision.id,
      }],
    });

    expect(archived.outcome.body).toContain("The later case result remains unverified.");
    expect(archived.outcome.details).toEqual([
      "Northbridge Academy’s recorded reaction moved from negative to positive by Season 1, week 6.",
      "Promise kept: Share the next academy update",
      "The club received the update.",
    ]);
    expect(archived.secondaryEvents).toEqual([]);
    expect(JSON.stringify([live, archived])).not.toContain("UNEXPOSED_");
  });
});
