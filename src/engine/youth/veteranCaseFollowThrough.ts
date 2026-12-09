import { addGameWeeks, gameWeeksBetween } from "@/engine/core/gameDate";
import type { GameState } from "@/engine/core/types";
import {
  registerDecision,
  type ConsequenceEffect,
  type DecisionOption,
  type DecisionRecord,
  type EntityRef,
} from "@/engine/consequences";
import { getScoutingCaseId } from "@/engine/reports/scoutingCases";
import { resolvePlayerEntity } from "@/lib/playerResolution";
import type { ProfessionalCaseWorkKind } from "./caseWork";
import { buildProfessionalCaseOpportunityLockMetadata } from "./professionalCaseOpportunities";
import type { VeteranPrologueTemplateId } from "./veteranPrologueTypes";

interface PromiseTerms {
  kind: ProfessionalCaseWorkKind;
  terms: string;
  weeks: number;
}

interface Approach {
  id: string;
  label: string;
  tradeoffs: string[];
  callback: string;
  promises?: PromiseTerms[];
  secondWatch?: boolean;
  creditor?: EntityRef;
  creditorName?: string;
}

interface FollowThrough {
  title: string;
  premise: string;
  centralQuestion: string;
  approaches: Approach[];
}

function defineFollowThrough(
  templateId: VeteranPrologueTemplateId,
  name: string,
  club?: { id: string; name: string },
): FollowThrough | undefined {
  switch (templateId) {
    case "family-discretion":
      return {
        title: "The family's terms",
        premise: `With ${name}'s first report on file, the family wants to know how you intend to use it.`,
        centralQuestion: "Do you give them space or spend time finding out what a move would cost?",
        approaches: [
          {
            id: "keep-private",
            label: "Keep the dossier private",
            tradeoffs: ["Keep the report out of club and market circulation for three more weeks", "No meeting to schedule"],
            callback: "You gave the family a three-week promise to keep the dossier private. Your casebook records when the agreed window closes.",
            promises: [{ kind: "confidentiality", terms: "Keep the dossier private for three more weeks", weeks: 3 }],
          },
          {
            id: "welfare-first",
            label: "Arrange a private welfare check",
            tradeoffs: ["Book a parent/coach meeting within two weeks", "Keep the dossier private during that window"],
            callback: "You committed to a private meeting about school and training. Your casebook tracks the welfare check and the privacy window you agreed to.",
            promises: [
              { kind: "confidentiality", terms: "Keep the dossier private during the welfare discussions", weeks: 2 },
              { kind: "welfareUpdate", terms: "Discuss school and training in a private welfare check", weeks: 2 },
            ],
          },
        ],
      };
    case "released-academy-player":
      return {
        title: "After the release",
        premise: `You have put your own assessment of ${name} on file. The release decision still follows the player into every new setting.`,
        centralQuestion: "Do you test the assessment again or work out which level would give the player a chance to develop?",
        approaches: [
          {
            id: "second-watch",
            label: "Take a second watch",
            tradeoffs: ["Open a two-week booking window for a follow-up session", "A new placement proposal waits for more evidence"],
            callback: "The second-watch window is open. Use a follow-up session to test the first report in another setting.",
            secondWatch: true,
          },
          {
            id: "rebuild-pathway",
            label: "Draft a new development pathway",
            tradeoffs: ["Spend a report-writing block on a revised pathway within two weeks"],
            callback: "You committed to a written development pathway comparing the levels where the player could realistically get minutes. The writing commitment is in the casebook.",
            promises: [{ kind: "pathwayRebuild", terms: "Prepare a realistic development pathway after the release", weeks: 2 }],
          },
        ],
      };
    case "rival-already-watching":
      return {
        title: "Who gets the dossier?",
        premise: `The rival knows ${name}'s name. Your first report offers a different read, and your source wants to know where it might go.`,
        centralQuestion: "How much of your assessment are you prepared to share while the rival is still watching?",
        approaches: [
          {
            id: "protect-source",
            label: "Hold the dossier for your source",
            tradeoffs: ["Keep the report out of all club and market circulation for two more weeks"],
            callback: "Your source knows you agreed to keep the dossier private. The rival can still pursue the player while that promise stands.",
            promises: [{ kind: "confidentiality", terms: "Keep the dossier away from any club or public listing", weeks: 2 }],
          },
          club ? {
            id: "one-club",
            label: `Allow only ${club.name} to receive it`,
            tradeoffs: [`You may deliver it privately to ${club.name}`, "Hold back all listings and other club deliveries for two more weeks"],
            callback: `You reserved private disclosure for ${club.name} during the agreed window. The club only gets the dossier if you send it.`,
            promises: [{ kind: "confidentiality", terms: `Keep any disclosure private to ${club.name}`, weeks: 2 }],
            creditor: { kind: "club", id: club.id },
            creditorName: club.name,
          } : {
            id: "compare-the-read",
            label: "Write up the evidence you can stand behind",
            tradeoffs: ["Use a report-writing block to prepare a private current-role assessment within two weeks"],
            callback: "You committed to a private account of what you witnessed. Your casebook tracks the current-role assessment for your source.",
            promises: [{ kind: "currentRoleReport", terms: "Write an independent account of the player's current role", weeks: 2 }],
          },
        ],
      };
    default:
      return undefined;
  }
}

/** An authored opening report leads to one reply from the same stakeholder. */
export function offerVeteranCaseFollowThrough(state: GameState): GameState {
  const { openingCase: opening, veteranPrologue: prologue } = state;
  if (opening?.stage !== "complete" || prologue?.openingCase.id !== opening.id) return state;

  const decisionId = `decision:veteran-follow-through:${opening.id}`;
  if (state.consequenceState.decisions[decisionId]) return state;
  const now = { season: state.currentSeason, week: state.currentWeek };
  if (now.season > opening.startedSeason + 1 || gameWeeksBetween(state.fixtures, {
    season: opening.startedSeason, week: opening.startedWeek,
  }, now) > 6) return state;

  const target = resolvePlayerEntity(state, opening.playerId);
  if (!target || target.isRetired || target.unsignedYouth?.placed) return state;
  const playerName = `${target.player.firstName} ${target.player.lastName}`.trim();
  const club = state.clubs[opening.calledClubId ?? opening.clubId ?? ""];
  const story = defineFollowThrough(prologue.templateId, playerName, club);
  if (!story) return state;

  const report = Object.values(state.reports).filter((candidate) =>
    candidate.playerId === opening.playerId && candidate.scoutId === state.scout.id,
  ).sort((left, right) => right.submittedSeason - left.submittedSeason
    || right.submittedWeek - left.submittedWeek || (right.revision ?? 1) - (left.revision ?? 1))[0];
  if (!report || report.recommendedAction === "pass" || report.evidenceAssessment?.recommendation === "pass"
    || gameWeeksBetween(state.fixtures, { season: report.submittedSeason, week: report.submittedWeek }, now) < 1) return state;
  const caseId = report.caseId ?? getScoutingCaseId(state.scout.id, opening.playerId, report.briefId);
  const scoutingCase = state.scoutingCases[caseId];
  if (!scoutingCase || scoutingCase.status === "closed" || scoutingCase.status === "placed") return state;

  const familyId = `veteran-opening:${prologue.templateId}`;
  const openingSource: EntityRef = opening.sourceContactId
    ? { kind: "contact", id: opening.sourceContactId }
    : { kind: "mentor", id: "tommy-reyes" };
  const source: EntityRef = prologue.templateId === "family-discretion"
    ? { kind: "family", id: opening.playerId }
    : openingSource;
  const actorName = opening.sourceContactName;
  const scout = { kind: "scout", id: state.scout.id };
  const player = { kind: "player", id: opening.playerId };
  const callbackAt = addGameWeeks(state.fixtures, now, 1);
  const metadata = { caseId, familyId, playerId: opening.playerId };
  const options: DecisionOption[] = story.approaches.map((approach) => {
    const optionKey = `${decisionId}:${approach.id}`;
    const promises: ConsequenceEffect[] = (approach.promises ?? []).map((promise) => {
      const promiseKey = `${optionKey}:${promise.kind}`;
      return {
        id: `effect:${promiseKey}`,
        type: "createObligation",
        obligation: {
          id: `obligation:${promiseKey}`, kind: promise.kind, terms: promise.terms,
          status: "active", debtor: scout, creditor: approach.creditor ?? source,
          createdAt: now, dueAt: addGameWeeks(state.fixtures, now, promise.weeks),
          sourceDecisionId: decisionId,
          metadata: { ...metadata, actorName: approach.creditorName ?? actorName },
        },
      };
    });
    const callbackEffects: ConsequenceEffect[] = [{
      id: `effect:${optionKey}:callback`, type: "recordFact",
      fact: {
        id: `fact:${optionKey}:callback`, kind: "professionalCaseCallback", subject: player,
        value: "opening", visibility: "stakeholders", observedAt: callbackAt,
        sourceDecisionId: decisionId,
        metadata: { ...metadata, veteranOpening: true, title: story.title, detail: approach.callback },
      },
    }];
    if (approach.secondWatch) {
      callbackEffects.push({
        id: `effect:${optionKey}:second-watch`, type: "createOpportunityLock",
        lock: {
          id: `opportunity:${optionKey}`, opportunityId: `professional-case:${caseId}:${familyId}`,
          exclusiveSetId: `professional-case:${caseId}:${familyId}`,
          owner: scout, status: "active", createdAt: callbackAt,
          expiresAt: addGameWeeks(state.fixtures, callbackAt, 1), sourceDecisionId: decisionId,
          metadata: {
            ...buildProfessionalCaseOpportunityLockMetadata({
              ...metadata, label: "Second watch after academy release", actorName, playerName,
              countryId: target.unsignedYouth?.country ?? prologue.player.country,
            }),
            eligibleActivityTypes: ["followUpSession"],
          },
        },
      });
    }
    return {
      id: approach.id, label: approach.label, knownTradeoffs: approach.tradeoffs,
      immediateEffects: promises,
      scheduledConsequences: [{ id: "opening-reply", dueAt: callbackAt, effects: callbackEffects }],
    };
  });

  const openingChoice = prologue.choices.find((choice) => choice.id === opening.selectedChoiceId);
  const premise = openingChoice
    ? `${story.premise} Your opening choice was “${openingChoice.label}.”`
    : story.premise;
  const stakeholders = [source, player, ...story.approaches.flatMap((approach) => approach.creditor ? [approach.creditor] : [])];
  const decision: DecisionRecord = {
    id: decisionId, source: { kind: "professionalCase", id: caseId },
    offeredAt: now, deadlineAt: now, status: "offered", visibility: "stakeholders",
    stakeholders, options, outcomeRoll: 0, consequenceIds: [],
    metadata: {
      ...metadata, title: story.title, premise,
      centralQuestion: story.centralQuestion, relatedPlayerId: opening.playerId,
      semanticSignature: familyId, openingDecisionId: opening.decisionId ?? null,
    },
  };
  const registered = registerDecision(state.consequenceState, decision);
  if (!registered.changed) return state;

  const context = scoutingCase.professionalContext ?? {
    modeId: "youth-scout" as const, familyId, title: story.title, premise,
    centralQuestion: story.centralQuestion, stakeholderRefs: [], judgmentDecisionIds: [],
  };
  return {
    ...state,
    consequenceState: registered.state,
    scoutingCases: { ...state.scoutingCases, [caseId]: {
      ...scoutingCase, lastUpdatedSeason: now.season, lastUpdatedWeek: now.week,
      professionalContext: {
        ...context,
        stakeholderRefs: [...new Set([...context.stakeholderRefs, ...stakeholders.map((actor) => `${actor.kind}:${actor.id}`)])],
        judgmentDecisionIds: [...context.judgmentDecisionIds, decisionId],
      },
    } },
    inbox: [...state.inbox, {
      id: `inbox:${decisionId}`, ...now, type: "assignment", title: story.title,
      body: `${premise} ${story.centralQuestion} Reply this week if you want to make a commitment.`,
      read: false, actionRequired: true, relatedId: decisionId, relatedEntityType: "narrative",
    }],
  };
}
