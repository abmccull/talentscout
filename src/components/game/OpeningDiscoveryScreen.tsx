"use client";

import { useEffect, useState } from "react";
import { Clock3, LockKeyhole, Phone, Sparkles, Users } from "lucide-react";
import { ChoiceCard } from "@/components/ui/ChoiceCard";
import { YouthPortraitWithFallback } from "@/components/game/YouthPortrait";
import { TacticalAmbientBackdrop } from "@/components/game/TacticalAmbientBackdrop";
import { ScoutCardSurface, type ScoutCardValues } from "@/components/game/new-game/ScoutCardSignOverlay";
import {
  applyScoutCardToGameState,
  isPendingScoutCard,
  markPendingScoutCard,
} from "@/components/game/new-game/scoutCardPresets";
import { buildPlayerTouchlineLedger } from "@/engine/finance/tapeReview";
import { useGameStore } from "@/stores/gameStore";
import {
  buildOpeningCaseProjection,
  getOpeningCaseChoices,
  type OpeningCaseChoiceId,
} from "@/engine/youth/openingCase";

const CHOICE_ICONS = {
  protect: LockKeyhole,
  callClub: Phone,
  verify: Users,
} as const;

export function OpeningDiscoveryScreen() {
  const gameState = useGameStore((state) => state.gameState);
  const resolveChoice = useGameStore((state) => state.resolveOpeningDiscoveryChoice);
  const setScreen = useGameStore((state) => state.setScreen);
  const activeSession = useGameStore((state) => state.activeSession);
  const [pendingChoice, setPendingChoice] = useState<OpeningCaseChoiceId | null>(null);
  const [showSignScoutCard, setShowSignScoutCard] = useState(false);
  const [chosenAction, setChosenAction] = useState<OpeningCaseChoiceId | null>(null);
  const projection = gameState ? buildOpeningCaseProjection(gameState) : null;
  const choices = gameState ? getOpeningCaseChoices(gameState) : [];
  const veteranPrologue = gameState?.veteranPrologue;
  const visit = gameState?.openingCase?.witnessedVisit;
  const youth = gameState?.openingCase
    ? gameState.unsignedYouth[gameState.openingCase.youthId]
    : undefined;
  const entries = gameState && projection ? Object.values(gameState.reflectionJournal ?? {})
    .filter(entry => entry.playerIds.includes(projection.playerId)) : [];
  const latestJournal = visit
    ? entries.find(entry => entry.eyeTestMarks?.some(mark => mark.id === visit.markId))
    : entries.sort((left, right) => right.createdAt - left.createdAt)[0];
  const witnessedMark = visit && latestJournal?.eyeTestMarks?.find(mark => mark.id === visit.markId);
  const breakthrough = latestJournal?.flaggedMoments
    ?.find((moment) => moment.playerId === projection?.playerId);
  const hypothesis = latestJournal?.hypotheses
    ?.find((entry) => entry.playerId === projection?.playerId);

  useEffect(() => {
    if (!gameState?.openingCase || showSignScoutCard) return;
    if (gameState.openingCase.stage === "report") {
      useGameStore.getState().setScreen("reportWriter");
    }
  }, [gameState?.openingCase, showSignScoutCard]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [showSignScoutCard]);

  if (!gameState || !projection || !youth) return null;

  const ledger = buildPlayerTouchlineLedger(gameState, projection.playerId);
  const stampedBadges: Array<{ key: string; label: string; kind: "strength" | "redFlag" | "retest" }> = [
    ...ledger.strengths.slice(0, 3).map((item) => ({
      key: `str:${item.attribute}`,
      label: `+ ${item.label}`,
      kind: "strength" as const,
    })),
    ...ledger.redFlags.slice(0, 2).map((item) => ({
      key: `flg:${item.attribute}`,
      label: `− ${item.label}`,
      kind: "redFlag" as const,
    })),
    ...ledger.retests.slice(0, 1).map((item) => ({
      key: `ret:${item.attribute}`,
      label: `? ${item.label}`,
      kind: "retest" as const,
    })),
  ];
  if (stampedBadges.length === 0) {
    stampedBadges.push({ key: "eyewitness", label: "Live Eyewitness", kind: "strength" });
  }

  const handleChoice = (choiceId: OpeningCaseChoiceId) => {
    if (pendingChoice) return;
    setPendingChoice(choiceId);
    void import("@/lib/mobile/haptics")
      .then(({ triggerHaptic }) => triggerHaptic("success"))
      .catch(() => {});

    if (isPendingScoutCard()) {
      setChosenAction(choiceId);
      setShowSignScoutCard(true);
      return;
    }

    resolveChoice(choiceId);
  };

  const handleSignScoutCard = (values: ScoutCardValues) => {
    const current = useGameStore.getState().gameState;
    if (current) {
      const updated = applyScoutCardToGameState(current, values);
      useGameStore.setState({ gameState: updated });
    }
    markPendingScoutCard(false);
    setShowSignScoutCard(false);
    if (chosenAction) {
      resolveChoice(chosenAction);
    }
  };

  if (showSignScoutCard) {
    return (
      <ScoutCardSurface
        eyebrow="Step 2 of 2 · Almost Ready"
        title="Sign Your Scout Card"
        subtitle="The academy wants to know who sent the tip."
        ctaLabel="Start My Career"
        initialValues={{
          firstName: gameState.scout.firstName,
          lastName: gameState.scout.lastName,
          avatarId: gameState.scout.avatarId ?? 1,
          age: gameState.scout.age,
          nationality: gameState.scout.nationality,
          presetId: "potential",
        }}
        onBack={() => {
          setShowSignScoutCard(false);
          setPendingChoice(null);
          setChosenAction(null);
        }}
        onSubmit={handleSignScoutCard}
      />
    );
  }

  return (
    <main
      className="relative min-h-dvh overflow-x-hidden bg-[var(--background)] text-[var(--foreground)]"
      aria-labelledby="opening-discovery-heading"
      data-testid="opening-discovery"
    >
      <TacticalAmbientBackdrop />

      <div className="relative z-10 mx-auto w-full max-w-5xl px-4 pb-[calc(2rem+var(--safe-bottom,env(safe-area-inset-bottom)))] pt-[calc(1.5rem+var(--safe-top,env(safe-area-inset-top)))] sm:px-8 sm:py-8">
        <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="dossier-eyebrow">{projection.eyebrow}</p>
            <p className="mt-0.5 text-xs font-medium text-[var(--muted-foreground)]">
              {projection.venueLabel} · S{gameState.currentSeason} W{gameState.currentWeek}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (gameState.openingCase?.stage === "report") {
                setScreen("reportWriter");
                return;
              }
              setScreen(activeSession ? "observation" : "dashboard");
            }}
            className="atelier-pill min-h-10 px-3.5 text-xs font-semibold transition hover:border-[var(--primary)]/50 hover:text-white"
          >
            {gameState.openingCase?.stage === "report"
              ? "To Report"
              : activeSession
                ? "Back to Pitch"
                : "Back to Desk"}
          </button>
        </header>

        <section className="grid items-start gap-5 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:gap-8">
          {/* Prospect Spotlight Frosted Card */}
          <div className="atelier-card-active p-5">
            <div className="flex items-center gap-4">
              <YouthPortraitWithFallback
                playerId={projection.playerId}
                nationality={youth.player.nationality}
                age={projection.age}
                size={84}
                className="shrink-0"
                alt={projection.playerName}
              />
              <div className="min-w-0">
                <p className="dossier-eyebrow">Lead Discovered</p>
                <h1 id="opening-discovery-heading" className="mt-1 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                  {projection.playerName}
                </h1>
                <p className="mt-0.5 text-xs font-semibold uppercase tracking-[0.12em] text-[#b8c8bc]">
                  {projection.position} · Age {projection.age}
                </p>
              </div>
            </div>

            {/* Real Logged Strength / Red Flag Badges */}
            <div className="mt-4 flex flex-wrap gap-2">
              {stampedBadges.map((badge) => (
                <span
                  key={badge.key}
                  className={
                    badge.kind === "redFlag"
                      ? "inline-flex items-center gap-1 rounded-full border border-rose-400/50 bg-rose-500/18 px-3 py-1 text-xs font-bold text-rose-100"
                      : badge.kind === "retest"
                        ? "inline-flex items-center gap-1 rounded-full border border-[var(--accent)]/50 bg-[var(--accent)]/16 px-3 py-1 text-xs font-bold text-[#f5dba1]"
                        : "atelier-pill-active inline-flex items-center gap-1 px-3 py-1 text-xs font-bold"
                  }
                >
                  {badge.label}
                </span>
              ))}
            </div>

            <p className="mt-4 text-base font-bold leading-snug text-white">
              {projection.headline}
            </p>
            <p className="mt-2 text-sm leading-relaxed text-[#c2cfc5]">
              {witnessedMark?.note
                ? `${witnessedMark.note} — ${witnessedMark.description}`
                : witnessedMark?.description
                  ?? breakthrough?.description
                  ?? veteranPrologue?.evidenceBeats[1].focused
                  ?? projection.uncertainty}
            </p>

            {(hypothesis?.text || projection.deadline) && (
              <div className="mt-4 space-y-2 border-t border-[var(--border)] pt-3.5 text-xs text-[var(--muted-foreground)]">
                {hypothesis?.text && (
                  <p className="flex items-start gap-2">
                    <Sparkles size={14} className="mt-0.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                    <span>{hypothesis.text}</span>
                  </p>
                )}
                {projection.deadline && (
                  <p className="flex items-start gap-2 text-[#f0d39a]">
                    <Clock3 size={14} className="mt-0.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                    <span>{projection.deadline}</span>
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Decision Stack */}
          <div className="min-w-0">
            <div className="mb-4">
              <p className="dossier-eyebrow">Your Next Move</p>
              <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-white">
                {projection.questionLabel}
              </h2>
              <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                Shapes access, discretion, and club trust.
              </p>
            </div>
            <div
              className="space-y-3"
              role="group"
              aria-label="Choose what to do with the lead"
              data-tutorial-id="opening-discovery-choices"
            >
              {choices.map((choice) => {
                const Icon = CHOICE_ICONS[choice.id];
                const sourceContact = gameState.openingCase?.sourceContactId
                  ? gameState.contacts[gameState.openingCase.sourceContactId]
                  : undefined;
                const sourceRoleLabel = sourceContact?.organization
                  ? `local contact · ${sourceContact.organization}`
                  : "local contact";
                const choiceLabel = !veteranPrologue && choice.id === "verify"
                  ? `Ask ${projection.sourceContactName} (${sourceRoleLabel}) to verify`
                  : choice.label;
                return (
                  <ChoiceCard
                    key={choice.id}
                    selected={pendingChoice === choice.id}
                    pending={pendingChoice === choice.id}
                    disabled={pendingChoice !== null && pendingChoice !== choice.id}
                    disabledReason={pendingChoice && pendingChoice !== choice.id ? "Choice committed." : undefined}
                    onSelect={() => handleChoice(choice.id)}
                    className="p-4"
                  >
                    <span className="flex items-start gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--primary)]/35 bg-[var(--primary)]/12 text-[var(--primary)]">
                        <Icon size={18} aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-base font-bold text-white">{choiceLabel}</span>
                        <span className="mt-1 block text-xs leading-relaxed text-[#c2cfc5]">{choice.description}</span>
                        {choice.effect && (
                          <span className="mt-2 inline-flex rounded-full border border-[var(--primary)]/35 bg-[var(--primary)]/12 px-2.5 py-0.5 text-xs font-bold text-[var(--primary)]">
                            {choice.effect}
                          </span>
                        )}
                        {choice.knownTradeoffs.length > 0 && (
                          <span className="mt-1.5 block text-xs text-[var(--muted-foreground)]">
                            {choice.knownTradeoffs.slice(0, 2).join(" · ")}
                          </span>
                        )}
                      </span>
                    </span>
                  </ChoiceCard>
                );
              })}
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
