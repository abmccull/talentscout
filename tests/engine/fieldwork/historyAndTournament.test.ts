import { describe, expect, it } from "vitest";
import type { GameState, TournamentEvent } from "@/engine/core/types";
import { chooseFieldworkCandidate, recentFieldworkProblems, recordFieldworkExposure } from "@/engine/fieldwork/history";
import { buildTournamentPitchPlan } from "@/engine/fieldwork/tournament";
import { bookTournamentGround, createTournamentGroundAssignment } from "@/engine/world/observationGrounds";

describe("a scout's fieldwork history", () => {
  const start = {} as GameState;
  it("remembers the same court rotation across shirts while preserving both dated records", () => {
    const one = recordFieldworkExposure(start, {sourceId:"monday",problemId:"futsal-rotation-cm"});
    const two = recordFieldworkExposure(one, {sourceId:"thursday",problemId:"futsal-rotation-rw"});
    const recent = recentFieldworkProblems(two);
    expect(recent).toEqual(["futsal-rotation-cm", "futsal-rotation-rw"]);
    expect(chooseFieldworkCandidate(["futsal-rotation-st","futsal-pivot-st"], recent)).toBe(1);
    expect(chooseFieldworkCandidate(["local-cover-cb","local-tight-return-cb"], ["local-cover-rb"])).toBe(1);
  });
  it("prefers new problems among equally relevant witnesses and records one physical visit across focuses", () => {
    let state = recordFieldworkExposure(start, { sourceId: "cup", problemId: "offer", subjectIds: ["home-6"] });
    state = recordFieldworkExposure(state, { sourceId: "cup", problemId: "offer", subjectIds: ["away-6"] });
    expect(recordFieldworkExposure(state, { sourceId: "cup", problemId: "offer", subjectIds: ["home-6"] })).toBe(state);
    expect(state.fieldworkExposureHistory?.visits[0].problems[0].subjectIds).toEqual(["home-6","away-6"]);
    const recent = recentFieldworkProblems(state, "home-6");
    expect(chooseFieldworkCandidate(["offer", "screen"], recent)).toBe(1);
    expect(chooseFieldworkCandidate(["offer"], recent)).toBe(0);
    expect(chooseFieldworkCandidate([], recent)).toBe(-1);
  });

  it("remembers the preceding three sources through a resumed visit and breaks optional ties using its witnessed spells", () => {
    let state = start;
    for (const id of ["one", "two", "three", "live"]) state = recordFieldworkExposure(state, {sourceId:id, problemId:id});
    const restored = JSON.parse(JSON.stringify(state)) as GameState;
    const recent = recentFieldworkProblems(restored, undefined, "live");
    expect(recent).toEqual(["one", "two", "three"]);
    expect(chooseFieldworkCandidate(["one", "live"], recent, ["live"])).toBe(1);
    expect(chooseFieldworkCandidate(["live", "unseen"], recent, ["live"])).toBe(1);
    expect(chooseFieldworkCandidate(["one", "two"], recent, ["one"])).toBe(1);
  });

  it("counts quiet visits, remembers a named subject across assignments, and bounds long-career storage", () => {
    let state = recordFieldworkExposure(start, { sourceId: "first", problemId: "screen", subjectIds: ["six"] });
    for (let i = 0; i < 3; i++) state = recordFieldworkExposure(state, { sourceId: "quiet" + i });
    expect(recentFieldworkProblems(state)).toEqual([]);
    expect(recentFieldworkProblems(state, "six")).toEqual(["screen"]);
    for (let i = 0; i < 80; i++) state = recordFieldworkExposure(state, { sourceId: String(i) });
    expect(state.fieldworkExposureHistory?.visits).toHaveLength(64);
    expect(recentFieldworkProblems(state, "six")).toEqual([]);
  });
});

describe("two pitches at a dated youth tournament", () => {
  const date = { season: 2, week: 9, day: 0, country: "england", setting: "tournament", seed: "county-cup" } as const;
  const edition = { id: date.seed, country: date.country, season: 2, startWeek: 9, endWeek: 10,
    groundAssignment: createTournamentGroundAssignment(date) } as TournamentEvent;
  const pool = Array.from({ length: 40 }, (_, i) => "entrant-" + i);
  const roster = (_ground: unknown, used: ReadonlySet<string>) => pool.filter(id => !used.has(id)).slice(0, 8);
  it("freezes two disjoint physical contests independent of the owner's initial pitch", () => {
    const day = bookTournamentGround(edition.groundAssignment!, { ...date, stage: "group" });
    const names = (_ground: unknown, people: string[]) => [people[0], "never-present"];
    const original = buildTournamentPitchPlan(day, edition, roster, names)!;
    const reverse = buildTournamentPitchPlan(original.pitches[1].ground, edition, roster, names)!;
    expect(reverse.pitches).toEqual([...original.pitches].reverse());
    const [a,b] = original.pitches;
    expect(a.ground.groundId).toBe(b.ground.groundId);
    expect(a.ground.pitchId).not.toBe(b.ground.pitchId);
    expect(a.participantIds.every(id => !b.participantIds.includes(id))).toBe(true);
    expect(a.identifiableIds).toEqual(a.participantIds.slice(0,1));
    expect(b.identifiableIds).toEqual(b.participantIds.slice(0,1));
  });
  it("offers a single match at the final and when only one group can field entrants", () => {
    const final = bookTournamentGround(edition.groundAssignment!, { ...date, stage: "final" });
    expect(buildTournamentPitchPlan(final, edition, roster, () => [])).toBeUndefined();
    const group = bookTournamentGround(edition.groundAssignment!, { ...date, stage: "group" });
    expect(buildTournamentPitchPlan(group, edition, () => ["a","b"], () => [])).toBeUndefined();
  });
});
