import { describe, expect, it } from "vitest";
import { createTrainingFilm, TOUCHLINE_FAMILIES } from "@/engine/observation/eyeTestPossessions";
import { rounded, trackPosition } from "@/engine/observation/touchlineTracks";
import { pickUpRunner, receivingCheck, returningRunReception } from "@/engine/observation/returningOutsideRun";
import { recordedGlance } from "@/components/game/observation/touchline/outfieldGaze";
import type { RunTrack } from "@/engine/observation/touchlineFilmTypes";

const runner: RunTrack = [[0,0],[2,0],[4,0],[6,0],[8,0]];
const marker: RunTrack = [[0,10],[2,10],[4,10],[6,10],[8,10]];

describe("ordinary receiving checks", () => {
  const film = createTrainingFilm("receiving-check",TOUCHLINE_FAMILIES.indexOf("decoyRun"),3);
  it("changes the defensive arrival while preserving the opening station and closing naturally", () => {
    const close = pickUpRunner(marker,runner,4);
    expect(trackPosition(close,0)).toEqual(marker[0]);
    expect(trackPosition(close,4)[1]).toBeCloseTo(1.55,2);
    expect(trackPosition(close,8)).toEqual(marker[4]);
    const feed = {...film,v:2 as const,tracks:{...film.tracks,runner,marker}};
    const early = receivingCheck(feed,"runner","marker",4)!;
    const late = receivingCheck({...feed,tracks:{...feed.tracks,marker:close}},"runner","marker",4)!;
    expect(early.at+early.span/2).toBeLessThan(late.at-late.span/2);
    expect(late.at+late.span/2).toBeLessThan(4);
    expect(late.lookAtId).toBe("marker");
    expect(receivingCheck({...feed,tracks:{...feed.tracks,marker:runner.map(([x,z])=>[x+5,z]) as unknown as RunTrack}},"runner","marker",4)).toBeUndefined();
  });

  it("steers independently of the striking side, returns to neutral and preserves the archived curve", () => {
    const event = {actorId:"runner",kind:"scan" as const,at:3,span:.9,turn:1.1,description:"",classifications:[]};
    for (const side of [-1,1]) {
      const peak = recordedGlance({...event,turn:side},3,0,side*1.8,true);
      expect(peak.check?.side).toBe(side);
      expect(peak.chest).toBeGreaterThan(.65);
      expect(peak.eyes).toBeGreaterThan(.95);
      for (const edge of [2.55,3.45]) {
        const stop = recordedGlance(event,edge,0,side*1.8,true);
        expect(rounded(stop.chest+stop.neck+stop.eyes)).toBe(0);
      }
    }
    expect(recordedGlance(event,3,0,1.8)).toMatchObject({chest:.42,heading:1.65});
    expect(returningRunReception([])).toBeUndefined();
    expect(returningRunReception([film,film])).toBeUndefined();
  });
});
