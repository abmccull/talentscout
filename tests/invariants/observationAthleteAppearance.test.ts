import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { SkinnedMesh, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { athleteAppearance, fitAthletePoint } from "@/components/game/observation/touchline/athleteAppearance";
import { createFootballer } from "@/components/game/observation/touchline/footballer";
import { footballerBuffers, joints, parts } from "@/components/game/observation/touchline/footballerMesh.mjs";
import { withTiedHair } from "@/components/game/observation/touchline/tiedHair";

const kit = { identity: "scouted-player-28", shirt: 0x275845, shorts: 0x253f36, skin: 0xb07c60 };

describe("footballers at observation distance", () => {
  it("grows the same athlete through adolescence and retains their cut and running habits", () => {
    const adolescent = createFootballer({ ...kit, age: 13 });
    const senior = createFootballer({ ...kit, age: 22 });
    const otherSide = createFootballer({ ...kit, shirt: 0xeadfc5, number: 6, age: 22 });
    expect(senior.standingHeight - adolescent.standingHeight).toBeGreaterThan(.1);
    const geometry = (player: typeof senior) => (player.root.getObjectByName("matchKit") as SkinnedMesh).geometry;
    expect(geometry(senior).getAttribute("position").array).toEqual(geometry(otherSide).getAttribute("position").array);
    const young = athleteAppearance(54, 14), old = athleteAppearance(54, 29);
    expect([young.hair, young.armDrive, young.armCarriage, young.forwardLean, young.sockTop])
      .toEqual([old.hair, old.armDrive, old.armCarriage, old.forwardLean, old.sockTop]);
    expect(fitAthletePoint(new Vector3(.20, 1.39, .07), young).x)
      .toBeLessThan(fitAthletePoint(new Vector3(.20, 1.39, .07), old).x);
  });

  it("produces visible shoulder, upper-leg and kit differences at the normal 720p touchline lens", () => {
    // The untracked football lens at a full pitch spans 7.19 metres vertically.
    const pixelsPerMetre = 720 / 7.19;
    const range = (samples: number[]) => Math.max(...samples) - Math.min(...samples);
    const peers = Array.from({ length: 48 }, (_, i) => athleteAppearance(i, 16));
    const surface = (v: Vector3, axis: "x" | "y") =>
      peers.map(athlete => fitAthletePoint(v.clone(), athlete)[axis] * pixelsPerMetre);
    expect(range(surface(new Vector3(.20, 1.39, .03), "x")) * 2).toBeGreaterThan(9);
    expect(range(surface(new Vector3(.192, .72, .01), "x")) * 2).toBeGreaterThan(5);
    expect(range(surface(new Vector3(.118, .42, .06), "y"))).toBeGreaterThan(11);
    expect(range(surface(new Vector3(.25, 1.30, .04), "y"))).toBeGreaterThan(7);
    for (const athlete of peers) {
      // Ball control is authored in boot-local space. A heavier thigh cannot enlarge the striking surface.
      expect(fitAthletePoint(new Vector3(.122, .04, .115), athlete).toArray()).toEqual([.122, .04, .115]);
    }
  });

  it("adds the tied haircut to the original head skin and uses the existing skeleton and draw", () => {
    const fitted = JSON.parse(gunzipSync(readFileSync("scripts/art/touchline-athlete-surfaces.json.gz")).toString());
    const source = footballerBuffers(undefined, fitted);
    const head = joints.findIndex(([name]) => name === "head");
    const hair = parts.indexOf("hair");
    const style = withTiedHair(source, head, hair);
    expect(withTiedHair(source, head, hair)).toBe(style);
    const extra = style.zones.length - source.zones.length;
    expect(extra).toBeGreaterThan(20);
    expect(extra).toBeLessThan(120);
    expect(Math.max(...style.indices)).toBeLessThan(style.zones.length);
    for (let i = source.zones.length; i < style.zones.length; i++) {
      expect(style.zones[i]).toBe(hair);
      expect(style.joints[i * 4]).toBe(head);
      expect(style.weights[i * 4]).toBe(1);
    }
  });

  it("seeks to the same identifiable arm carriage without changing the lower-body gait", () => {
    const a = createFootballer({ ...kit, identity: "role-a", age: 16 });
    const peers = Array.from({ length: 12 }, (_, i) => createFootballer({ ...kit, identity: "role-" + i, age: 16 }));
    const running = { action: "run" as const, seconds: 1.1, phase: 1.62, stride: 1, speed: 4.9 };
    const joint = (player: typeof a, name: string) => player.root.getObjectByName(name)!.quaternion.clone();
    a.pose(running);
    const arm = joint(a, "shoulderL"), leg = joint(a, "kneeL");
    const carriage = peers.map(athlete => {
      athlete.pose(running);
      expect(leg.angleTo(joint(athlete, "kneeL"))).toBeLessThan(.000001);
      return arm.angleTo(joint(athlete, "shoulderL"));
    });
    expect(Math.max(...carriage)).toBeGreaterThan(.14);
    a.pose({ phase: 3, stride: .2, action: "turn", actionProgress: .6 });
    a.pose(running);
    expect(arm.angleTo(joint(a, "shoulderL"))).toBeLessThan(.000001);
  });
});
