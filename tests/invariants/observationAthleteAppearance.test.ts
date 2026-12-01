import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { SkinnedMesh, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { athleteAppearance, fitAthletePoint } from "@/components/game/observation/touchline/athleteAppearance";
import { createRNG } from "@/engine/rng";
import { revealPortraits } from "@/engine/players/portraits/allocation";
import { bundledPortraitCatalog } from "@/engine/players/portraits/bundledCatalog";
import { filmPortraitAppearance } from "@/engine/observation/filmPortraitAppearance";
import { createSession } from "@/engine/observation/session";
import { recordEyeTestFilm } from "@/engine/observation/eyeTestPossessions";
import { resolveGroundBooking } from "@/engine/world/observationGrounds";
import { buildOfficialFilmSheet } from "@/engine/observation/officialFilmSheet";
import { createRecordedFootballer } from "@/components/game/observation/touchline/touchlineScene";
import { filmBodyFrame } from "@/engine/observation/filmBodyFrame";
import { createFootballer } from "@/components/game/observation/touchline/footballer";
import { footballerBuffers, joints, parts } from "@/components/game/observation/touchline/footballerMesh.mjs";
import { withTiedHair } from "@/components/game/observation/touchline/tiedHair";

const kit = { identity: "scouted-player-28", shirt: 0x275845, shorts: 0x253f36, skin: 0xb07c60 };

describe("footballers at observation distance", () => {
  it("grows the same athlete through adolescence and retains their cut and running habits", () => {
    const adolescent = createFootballer({ ...kit, bodyFrame: "slight" });
    const senior = createFootballer({ ...kit, bodyFrame: "filledOut" });
    const otherSide = createFootballer({ ...kit, shirt: 0xeadfc5, number: 6, bodyFrame: "filledOut" });
    expect(senior.standingHeight - adolescent.standingHeight).toBeGreaterThan(.1);
    const geometry = (player: typeof senior) => (player.root.getObjectByName("matchKit") as SkinnedMesh).geometry;
    expect(geometry(senior).getAttribute("position").array).toEqual(geometry(otherSide).getAttribute("position").array);
    const young = athleteAppearance(54, filmBodyFrame(kit.identity, 12)), old = athleteAppearance(54, filmBodyFrame(kit.identity, 29));
    expect([young.hair, young.armDrive, young.armCarriage, young.forwardLean, young.sockTop])
      .toEqual([old.hair, old.armDrive, old.armCarriage, old.forwardLean, old.sockTop]);
    expect(fitAthletePoint(new Vector3(.20, 1.39, .07), young).x)
      .toBeLessThan(fitAthletePoint(new Vector3(.20, 1.39, .07), old).x);
  });

  it("produces visible shoulder, upper-leg and kit differences at the normal 720p touchline lens", () => {
    // The untracked football lens at a full pitch spans 7.19 metres vertically.
    const pixelsPerMetre = 720 / 7.19;
    const range = (samples: number[]) => Math.max(...samples) - Math.min(...samples);
    const peers = Array.from({ length: 48 }, (_, i) => athleteAppearance(i, "intermediate"));
    const surface = (v: Vector3, axis: "x" | "y", zone = "skin") =>
      peers.map(athlete => fitAthletePoint(v.clone(), athlete, zone)[axis] * pixelsPerMetre);
    expect(range(surface(new Vector3(.20, 1.39, .03), "x")) * 2).toBeGreaterThan(9);
    expect(range(surface(new Vector3(.192, .72, .01), "x")) * 2).toBeGreaterThan(5);
    expect(range(surface(new Vector3(.118, .42, .06), "y", "socks"))).toBeGreaterThan(11);
    expect(range(surface(new Vector3(.25, 1.30, .04), "y"))).toBeGreaterThan(7);
    for (const athlete of peers) {
      // Choosing low socks must never pull a patch of knee skin down the shin.
      for (const y of [.32, .42, .46, .49, .512, .72]) {
        expect(fitAthletePoint(new Vector3(.118, y, .056), athlete, "skin").y).toBe(y);
      }
      // Ball control is authored in boot-local space. A heavier thigh cannot enlarge the striking surface.
      expect(fitAthletePoint(new Vector3(.122, .04, .115), athlete).toArray()).toEqual([.122, .04, .115]);
    }
  });

  it("preserves every rendered shirt when two scouts recognise different players at the same fixture", () => {
    const cast = Array.from({ length: 8 }, (_, i) => ({
      playerId: "fixture-player-" + i, name: "Player " + i, age: i < 4 ? 13 : 23,
      position: i % 4 === 0 ? "GK" : "CM", clubId: i < 4 ? "home" : "away",
      isFocused: false, focusedPhases: [], focusHistory: [],
    }));
    const fixture = { id: "shared-fixture", homeClubId: "home", awayClubId: "away", leagueId: "l", week: 2, played: false };
    const profiles = Object.fromEntries(cast.map(p => [p.playerId, p]));
    const sheet = buildOfficialFilmSheet(fixture, undefined, cast.slice(0,4).map(p => p.playerId),
      cast.slice(4).map(p => p.playerId), profiles);
    const ground = resolveGroundBooking({ setting: "academy", country: "england", subRegionName: "London",
      seed: fixture.id, season: 1, week: 2, day: 1 });
    const session = createSession({ activityType: "schoolMatch", specialization: "youth", playerPool: cast,
      seed: fixture.id, week: 2, season: 1 }, createRNG(fixture.id));
    const observe = (i: number, previous?: Parameters<typeof recordEyeTestFilm>[3]) =>
      recordEyeTestFilm({ ...session, watchSourceId: "fixture:" + fixture.id, players: [cast[i]] },
        ground, undefined, previous, sheet).recordedFilm!;
    const first = observe(1);
    const portraits = revealPortraits({ players: Object.fromEntries(cast.map(p => [p.playerId, { id:p.playerId, age:p.age }])) },
      [cast[1].playerId], { season:1, week:2 }, "observed", bundledPortraitCatalog).playerPortraits;
    const known = { ...session, watchSourceId: "fixture:" + fixture.id, players: [cast[1]] };
    const source = recordEyeTestFilm(known, ground, undefined, [], sheet, 3).recordedFilm!;
    expect(recordEyeTestFilm(known, ground, undefined, source, sheet, 3, portraits).recordedFilm).toEqual(source);
    expect(recordEyeTestFilm(known, ground, undefined, [], sheet, 2, portraits).recordedFilm).toEqual(first);
    expect(filmPortraitAppearance(portraits, cast[2].playerId, cast[2].age)).toBeUndefined();
    const arrived = recordEyeTestFilm(known, ground, undefined, [], sheet, 3, portraits).recordedFilm!;
    const appearance = filmPortraitAppearance(portraits, cast[1].playerId, cast[1].age);
    expect(appearance).toBeDefined();
    expect(arrived.map(c => c.actors.find(a => a.id === cast[1].playerId)?.appearance)).toEqual(arrived.map(() => appearance));
    expect(arrived.flatMap(c => c.actors).filter(a => a.contextual).every(a => !a.appearance)).toBe(true);
    for (const second of [observe(6), observe(6, first)]) {
      for (const actor of first[0].actors) {
        const other = second[0].actors.find(a => a.id === actor.id)!;
        expect(other.bodyFrame).toBe(actor.bodyFrame);
        expect(createRecordedFootballer(other).standingHeight).toBe(createRecordedFootballer(actor).standingHeight);
      }
      const previouslyUnknown = first[0].actors.find(a => a.id === cast[6].playerId)!;
      const nowKnown = second[0].actors.find(a => a.id === cast[6].playerId)!;
      expect(previouslyUnknown.age).toBeUndefined();
      expect(previouslyUnknown.name).toMatch(/shirt/);
      expect(previouslyUnknown.bodyFrame).toBe("filledOut");
      expect(nowKnown.age).toBe(23);
      // Old receipts predate the recorded frame. Even an age change on identification
      // must not stretch the body that the first observer saw.
      expect(createRecordedFootballer({ ...previouslyUnknown, bodyFrame: undefined }).standingHeight)
        .toBe(createRecordedFootballer({ ...nowKnown, bodyFrame: undefined }).standingHeight);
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

  it("uses the recorded scalp and pigments while preserving the rest of the fitted mesh", () => {
    const actor = { id: kit.identity, name: "Recorded shirt", shirt: 2, side: "dark" as const, position: "ST", stride: 0 };
    const make = (skin: number, hair: number, cut: number, v3 = true) => {
      const footballer = createRecordedFootballer({ ...actor, appearance: { skin, hair, cut } }, v3);
      return (footballer.root.getObjectByName("matchKit") as SkinnedMesh).geometry;
    };
    const geometry = make(3, 2, 2), alternate = make(4, 1, 0);
    const a = geometry.getAttribute("position"), b = alternate.getAttribute("position");
    const { zones } = footballerBuffers();
    let changedHair = 0, changedBody = 0;
    for (let i = 0; i < zones.length; i++) {
      if (a.getX(i) === b.getX(i) && a.getY(i) === b.getY(i) && a.getZ(i) === b.getZ(i)) continue;
      if (parts[zones[i]] === "hair") changedHair++; else changedBody++;
    }
    expect(changedHair).toBeGreaterThan(20);
    expect(changedBody).toBe(0);
    expect(geometry.getAttribute("color").array).not.toEqual(alternate.getAttribute("color").array);
    const old = make(3, 2, 2, false), other = make(4, 1, 0, false);
    expect(old.getAttribute("position").array).toEqual(other.getAttribute("position").array);
    expect(old.getAttribute("color").array).toEqual(other.getAttribute("color").array);
  });

  it("seeks to the same identifiable arm carriage without changing the lower-body gait", () => {
    const a = createFootballer({ ...kit, identity: "role-a", bodyFrame: "intermediate" });
    const peers = Array.from({ length: 12 }, (_, i) => createFootballer({ ...kit, identity: "role-" + i, bodyFrame: "intermediate" }));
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
