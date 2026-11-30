import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TacticalPitchSurface } from "@/components/game/observation/touchline/TacticalPitchSurface";
import { resolveGroundBooking, type GroundSetting } from "@/engine/world/observationGrounds";

function makeGround(setting: GroundSetting) {
  return resolveGroundBooking({
    setting,
    country: "brazil",
    subRegionName: "São Paulo",
    seed: "board-accuracy",
    week: 8,
    season: 1,
  });
}
describe("recorded tactical pitch", () => {
  it("shows the actual five-a-side court, six-metre arcs, spots, surface and wider runoff", () => {
    const court = makeGround("futsal");
    const markup = renderToStaticMarkup(createElement(TacticalPitchSurface, { ground: court }));
    expect(markup).toContain(`data-surface="${court.surface}"`);
    expect(markup).toContain(`viewBox="0 0 ${court.lengthM} ${court.widthM}"`);
    expect(markup.match(/data-pitch-area="futsal"/g)).toHaveLength(2);
    expect(markup).toContain("A 6 6");
    expect(markup).toContain('cx="6"');
    expect(markup).toContain('cx="10"');
    expect(markup).not.toContain('data-pitch-area="football"');
  });
  it("rotates surface and goals into the same orientation as the recorded actors", () => {
    const court = makeGround("street");
    const markup = renderToStaticMarkup(createElement(TacticalPitchSurface, { ground: court, goalEnd: true }));
    expect(markup).toContain(`viewBox="0 0 ${court.widthM} ${court.lengthM}"`);
    expect(markup).toContain(`matrix(0 -1 1 0 0 ${court.lengthM})`);
    expect(markup).toContain('data-pitch-area="small-sided"');
    expect(markup).not.toContain('data-pitch-area="futsal"');
  });
  it("keeps the two goal and penalty areas on a full football pitch", () => {
    const pitch = makeGround("academy");
    const markup = renderToStaticMarkup(createElement(TacticalPitchSurface, { ground: pitch }));
    expect(markup.match(/data-pitch-area="football"/g)).toHaveLength(2);
    expect(markup).toContain('width="92%"');
  });
});
