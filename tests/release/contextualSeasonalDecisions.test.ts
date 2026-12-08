import { describe, expect, it } from "vitest";
import type { Contact, GameState, ScoutReport, SeasonalDecisionType } from "@/engine/core/types";
import { generateSeasonEvents } from "@/engine/core/seasonEvents";
import { getSeasonEventChoiceOptions, offerSeasonEventDecisions, resolveSeasonEventChoice } from "@/engine/core/seasonEventEffects";
import { chooseContextualSeasonEvent } from "./autonomousYouthCareerDriver";

function atDecision(type: SeasonalDecisionType, season = 1): GameState {
  const event = generateSeasonEvents(season, 46).find(item => item.type === type)!;
  return {
    currentSeason: season, currentWeek: event.startWeek, seasonEvents: [event], inbox: [], fixtures: {},
    scout: { id: "owner", reputation: 35, fatigue: 20, primarySpecialization: "youth" },
    finances: { balance: 300, transactions: [] }, reports: {}, contacts: {}, observations: {},
    players: { known: { firstName: "Riley", lastName: "Vale" } }, unsignedYouth: {},
  } as unknown as GameState;
}

function withEvidence(state: GameState, watches: string[]) {
  const report = {
    id: "filed", playerId: "known", scoutId: "owner", submittedSeason: state.currentSeason,
    submittedWeek: state.currentWeek - 1, recommendedAction: "inviteForTrial",
    forecastWatchSourceIds: watches,
  } as ScoutReport;
  const contact = {
    id: "mina", name: "Mina Cole", type: "academyCoach", relationship: 60, trustLevel: 56,
    knownPlayerIds: ["known"], lastInteractionAt: { season: state.currentSeason, week: state.currentWeek - 2 },
  } as Contact;
  return { ...state, reports: { filed: report }, contacts: { mina: contact } };
}

describe("contextual seasonal decisions", () => {
  it("changes Injury Crisis terms and the same policy's choice when evidence changes", () => {
    const start = atDecision("injuryCrisisPeriod");
    const unfiled = offerSeasonEventDecisions(start);
    const thin = offerSeasonEventDecisions(withEvidence(start, ["one", "one"]));
    const supported = offerSeasonEventDecisions(withEvidence(start, ["one", "two"]));
    const options = supported.seasonEvents[0];
    expect(thin.seasonEvents[0].decisionContext?.evidence?.independentWatches).toBe(1);
    expect(options.decisionContext?.evidence).toMatchObject({ name: "Riley Vale", independentWatches: 2 });
    expect(options.decisionContext?.contact).toEqual({ id: "mina", name: "Mina Cole" });
    expect(chooseContextualSeasonEvent(unfiled, unfiled.seasonEvents[0], "cautious")?.choice.label).toBe("Protect time for replacements");
    expect(chooseContextualSeasonEvent(supported, options, "cautious")?.choice.label).toBe("Prepare an availability brief");
    expect(chooseContextualSeasonEvent(thin, thin.seasonEvents[0], "commercial")?.choice.label).not.toBe(
      chooseContextualSeasonEvent(thin, thin.seasonEvents[0], "cautious")?.choice.label,
    );
    const supportedChoice = getSeasonEventChoiceOptions(options)[0].choice;
    expect(supportedChoice).toMatchObject({
      effects: [{ type: "reputationBonus", value: 3 }, { type: "fatigueModifier", value: 0.1 }],
      contactTrust: { contactId: "mina", delta: 3 },
    });
  });

  it("uses the latest owned filed action and treats an open counterexample as work", () => {
    const start = withEvidence(atDecision("earlySeasonAssessment"), ["one", "two"]);
    const existing = start.reports.filed;
    const latest = {
      ...existing, id: "new-pass", submittedWeek: start.currentWeek, recommendedAction: "pass",
      evidenceAssessment: { frameComparison: { challenge: { id: "challenge" }, verdict: "open" } },
    } as unknown as ScoutReport;
    const foreign = { ...latest, id: "foreign", scoutId: "another scout" };
    const delegated = { ...latest, id: "zz-staff", staffVacancySource: { workProductId: "staff", callId: "call" } };
    const offered = offerSeasonEventDecisions({ ...start, reports: { ...start.reports, latest, foreign, delegated } }).seasonEvents[0];
    expect(offered.decisionContext?.evidence?.reportId).toBe("new-pass");
    expect(offered.decisionContext?.notes.join(" ")).toMatch(/call was to pass.*counterevidence/);
    expect(offered.choices?.[0].effects).toContainEqual({ type: "fatigueModifier", value: 0.5 });
  });

  it("freezes the quote, changes cash and trust once, and rejects a stale contact", () => {
    const offered = offerSeasonEventDecisions(withEvidence(atDecision("midSeasonReview"), ["one", "two"]));
    const event = offered.seasonEvents[0];
    const paid = event.choices!.findIndex(option => option.label === "Hire a second reader");
    expect(event.choices?.[paid].commitCost).toBe(90);
    const later = { ...offered, reports: {} };
    expect(offerSeasonEventDecisions(later)).toBe(later);
    const missingContact = { ...later, contacts: {} };
    expect(resolveSeasonEventChoice(missingContact, event.id, paid)).toBe(missingContact);
    const dormant = { ...later, contacts: { mina: { ...offered.contacts.mina, dormant: true } } };
    expect(resolveSeasonEventChoice(dormant, event.id, paid)).toBe(dormant);
    expect(offerSeasonEventDecisions({ ...atDecision("midSeasonReview"), contacts: dormant.contacts })
      .seasonEvents[0].decisionContext?.contact).toBeUndefined();
    const committed = resolveSeasonEventChoice(later, event.id, paid);
    expect(committed.finances?.balance).toBe(210);
    expect(committed.finances?.transactions).toMatchObject([{ amount: -90, referenceId: "season-decision:" + event.id }]);
    expect(committed.contacts.mina.trustLevel).toBe(55);
    expect(committed.contacts.mina.lastInteractionAt).toEqual(offered.contacts.mina.lastInteractionAt);
    expect(committed.seasonEvents[0]).toMatchObject({ choiceSelected: paid, appliedContactTrust: -1 });
    expect(committed.inbox.at(-1)?.body).toMatch(/£90.*Mina Cole's trust changed by -1/);
    expect(resolveSeasonEventChoice(committed, event.id, paid)).toBe(committed);
  });

  it("carries a real prior call into the next season and raises the cost of narrowing the brief", () => {
    const early = offerSeasonEventDecisions(withEvidence(atDecision("earlySeasonAssessment"), ["one", "two"]));
    const before = resolveSeasonEventChoice(early, early.seasonEvents[0].id, 0);
    const next = atDecision("earlySeasonAssessment", 2);
    const then = offerSeasonEventDecisions({ ...next, seasonalDecisionMemory: before.seasonalDecisionMemory });
    expect(then.seasonEvents[0]?.decisionContext?.prior).toMatchObject({ season: 1, label: "Defend your scouting calls" });
    expect(then.seasonEvents[0]?.choices?.[1].effects).not.toContainEqual({ type: "reputationBonus", value: 1 });
    expect(Object.keys(then.seasonalDecisionMemory ?? {})).toHaveLength(1);
  });
});
