import { expect, it } from "vitest";
import type { Player } from "@/engine/core/types";
import { ALL_ATTRIBUTES, ALL_POSITIONS } from "@/engine/core/types/player";
import { assessTrialFootball, trialRoutes } from "@/engine/reports/trialFootball";

const subject = { id: "trialist", firstName: "Sam", attributes: Object.fromEntries(ALL_ATTRIBUTES.map(k => [k, 3])) } as Player;
const incumbent = { ...subject, id: "incumbent", attributes: Object.fromEntries(ALL_ATTRIBUTES.map(k => [k, 12])) } as Player;

it.each(ALL_POSITIONS)("can earn the %s shirt through either coaching exercise route, or fail both", position => {
  for (const academy of [true, false]) {
    const settle = (player: Player) => assessTrialFootball("session", "dated-visit", position, player, [incumbent], academy);
    const baseline = settle(subject);
    expect(baseline.passed).toBe(false);
    const messages = new Set<string>();
    for (const path of trialRoutes[position]) {
      const player = { ...subject, attributes: { ...subject.attributes, [path.skills[0]]: 19, [path.skills[1]]: 19 } };
      const verdict = settle(player);
      expect(verdict).toEqual({ passed: true, detail: "In the coaching exercise, Sam " + path.success + "." });
      expect(settle({ ...player, currentAbility: 1, potentialAbility: 2, attributes: { ...player.attributes, professionalism: 1 } })).toEqual(verdict);
      expect(settle(JSON.parse(JSON.stringify(player)))).toEqual(verdict);
      messages.add(verdict.detail);
    }
    expect(messages.size).toBe(2);
    expect(settle({ ...subject, injured: true }).detail).toMatch(/unavailable/);
  }
});
