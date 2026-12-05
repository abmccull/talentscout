import { expect } from "vitest";
import { interpretationsForFieldFact } from "@/engine/fieldwork/account";
import { useGameStore } from "@/stores/gameStore";

/** Stay with a known shirt. A quiet spell contributes no claim to the case. */
export function attendFieldworkSubject(playerId: string, approach: "cautious" | "assertive") {
  const desk = useGameStore.getState;
  if (desk().activeSession?.state === "setup") desk().beginSession();
  const initial = desk().activeSession!;
  const shirt = initial.fieldAccount?.participants.find(person => person.playerId === playerId);
  expect(shirt, "The booked subject must be identifiable on this team sheet").toBeDefined();
  let marked = 0;
  for (let index = initial.currentPhaseIndex; index < initial.phases.length; index++) {
    const visit = desk().activeSession!;
    expect(visit.currentPhaseIndex).toBe(index);
    const window = visit.fieldAccount!.witnessed.find(spell => spell.phaseIndex === index);
    expect(window).toBeDefined();
    for (const fact of window!.facts) {
      if (fact.subject?.playerId !== playerId) continue;
      const supported = interpretationsForFieldFact(fact);
      const interpretation = approach === "cautious" ? "noConclusion"
        : supported.find(domain => domain === "offBallMovement") ?? supported[0] ?? "noConclusion";
      expect(desk().fileFieldFact(fact.factId)).toBe(true);
      expect(desk().addFieldReading(fact.factId, {
        interpretation, reaction: approach === "cautious" ? "needs_more_data" : "interesting",
        note: "", nextTest: "Watch the same player under pressure against another opponent.",
      })).toBe(true);
      marked++;
    }
    if (index + 1 < initial.phases.length) {
      desk().chooseFieldFocus(shirt!.alias);
      desk().advanceSessionPhase();
    }
  }
  expect(desk().finishFieldwork(marked ? playerId : null)).toBe(true);
  expect(desk().activeSession).toBeNull();
  return marked;
}
