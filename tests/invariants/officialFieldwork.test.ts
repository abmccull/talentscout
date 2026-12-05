import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import { useGameStore } from "@/stores/gameStore";
import { saveGame, loadGame } from "@/lib/db";
import { recordedMarks } from "@/engine/finance/colleagueFilm";
import { IS_YOUTH_EARLY_ACCESS } from "@/lib/demo";
import { fixturesIn } from "../release/openVacancyFieldwork";
import { filedPublicSheetContext, isOfficialFieldworkAccount, isOfficialFieldworkProgress } from "@/engine/match/officialFieldworkTypes";
import { officialLineup } from "@/engine/match/officialFieldwork";

const store = useGameStore.getState;
const match = () => store().activeMatch!;
const world = () => store().gameState!;

it.skipIf(IS_YOUTH_EARLY_ACCESS)("pins the witness before play, saves one physical source per player, and resumes without revealing the alternative view",async () => {
  await store().startNewGame({scoutFirstName:"Jo",scoutLastName:"Walker",scoutAge:29,specialization:"firstTeam",
    difficulty:"normal",selectedCountries:["england"],startingCountry:"england",openingMode:"desk",worldSeed:"fieldwork-official-v1",
    skillAllocations:{technicalEye:2,psychologicalRead:2,playerJudgment:2,potentialAssessment:2}});
  const opening = world();
  const fixture = fixturesIn("england")[0];
  store().startMatch(fixture.id);
  const source = match();
  const phase = source.phases.findIndex((p,i) => i > 0 && p.events.some(e => e.rolePassage?.fieldwork &&
    source.officialResult!.playerRatings[e.playerId]?.started));
  expect(phase).toBeGreaterThan(0);
  const incident = source.phases[phase].events.find(e => e.rolePassage?.fieldwork && source.officialResult!.playerRatings[e.playerId]?.started)!;
  const actorId=incident.playerId;
  const partnerId=incident.rolePassage!.fieldwork!.partnerId;
  const run = async (focus:string) => {
    const withKit = focus===actorId && opening.finances ? {...opening,finances:{...opening.finances,
      touchlineCamera:{week:opening.currentWeek,season:opening.currentSeason}}} : opening;
    store().loadGame(withKit);
    expect(store().scheduleMatch(fixture.id)).toBe(true);
    store().startMatch(fixture.id);
    for (let i=1;i<phase;i++) store().advancePhase();
    const before=match().fieldwork!.spells.at(-1)!;
    const sourceId=fixture.id+"/"+phase+"/"+source.phases[phase].events.indexOf(incident);
    store().markMatchAccount(sourceId);
    expect(match().fieldwork!.marks).toEqual([]);
    const lineup=officialLineup(match().homeStarterIds!,match().awayStarterIds!,match().phases,match().currentPhase);
    expect(lineup.home.has(focus)||lineup.away.has(focus)).toBe(true);
    store().chooseMatchVantage(focus);
    expect(match().fieldwork!.spells.at(-1)).toEqual(before);
    store().advancePhase();
    const witnessed=match().fieldwork!.spells.at(-1)!.accounts.find(a => a.id === sourceId)!;
    expect(witnessed.playerId).toBe(focus);
    expect(witnessed.vantage).toBe(focus===actorId?"actor":"partner");
    store().markMatchAccount(sourceId);
    const marked=world();
    store().markMatchAccount(sourceId);
    expect(world()).toBe(marked);
    store().undoMatchMark(sourceId);
    expect(match().fieldwork!.spells.at(-1)!.accounts.find(a=>a.id===sourceId)).toEqual(witnessed);
    expect(Object.values(world().observations).filter(o=>o.matchId===fixture.id && o.playerId===focus)).toHaveLength(0);
    store().markMatchAccount(sourceId);
    const file = Object.values(world().observations).find(o => o.playerId === focus && o.matchId === fixture.id)!;
    expect(file.notes[0]).toContain(witnessed.detail);
    expect(!!file.rolePassage).toBe(focus===actorId);
    store().interpretMatchMark(sourceId,{reaction:"interesting", note:"The spare teammate shaped the action.",nextTest:"Watch the same task under earlier pressure."});
    expect(world().observations[file.id].notes).toContain("Your reading · The spare teammate shaped the action.");
    const progress=match().fieldwork!;
    expect(isOfficialFieldworkProgress(progress,fixture.id,phase)).toBe(true);
    expect(isOfficialFieldworkProgress({...progress,marks:["unseen"]},fixture.id,phase)).toBe(false);
    await saveGame(4,"During the spell",world());
    store().loadGame((await loadGame(4))!);
    expect(match().fieldwork).toEqual(progress);
    store().chooseMatchVantage(null);
    expect(match().fieldwork!.spells.at(-1)!.accounts.find(a => a.id === sourceId)).toEqual(witnessed);
    store().endMatch();
    expect(world().fixtures[fixture.id].fieldworkAccount!.marks).toEqual([sourceId]);
    expect(isOfficialFieldworkAccount(world().fixtures[fixture.id].fieldworkAccount,fixture.id)).toBe(true);
    expect(Object.values(world().observations).filter(o => o.playerId===focus && o.matchId===fixture.id)).toHaveLength(1);
    expect(world().fixtures[fixture.id].attendedFilm).toBeUndefined();
    const paid=recordedMarks(world()).filter(m=>m.entry.watchSourceId===fixture.id);
    expect(paid).toHaveLength(focus===actorId ? 1 : 0);
    if(paid.length) expect(paid[0].mark.factId).toBe(sourceId);
    return {text:witnessed.detail, score:[world().fixtures[fixture.id].homeGoals,world().fixtures[fixture.id].awayGoals]};
  };
  const actor=await run(actorId), partner=await run(partnerId);
  expect(actor.text).not.toBe(partner.text);
  expect(actor.score).toEqual(partner.score);
  expect(actor.score).toEqual([source.officialResult!.homeGoals,source.officialResult!.awayGoals]);
},90000);


it.skipIf(IS_YOUTH_EARLY_ACCESS)("keeps the public match sheet out of firsthand and staff evidence and preserves the recording switch across reload", async () => {
  await store().startNewGame({ scoutFirstName:"Jo",scoutLastName:"Walker",scoutAge:29,specialization:"firstTeam",
    difficulty:"normal",selectedCountries:["england"],startingCountry:"england",openingMode:"desk",worldSeed:"fieldwork-official-v1",
    skillAllocations:{technicalEye:2,psychologicalRead:2,playerJudgment:2,potentialAssessment:2} });
  const original=world();
  const initial={...original,finances:{...original.finances!,touchlineCamera:{week:original.currentWeek,season:original.currentSeason}}};
  const fixture=fixturesIn("england")[0];
  store().loadGame(initial);
  store().startMatch(fixture.id);
  const opened=world(), official=match().officialResult!;
  vi.stubEnv("NEXT_PUBLIC_FIELDWORK_WRITES","false");
  try {
    store().loadGame(opened);
    expect(match().fieldwork).toEqual(opened.activeFixtureWatch!.fieldwork);
    let fact=match().fieldwork!.spells.at(-1)!.accounts.find(a=>a.publicSheet);
    while(!fact && match().currentPhase<match().phases.length-1) {
      store().chooseMatchVantage(null,"general","central");
      store().advancePhase();
      fact=match().fieldwork!.spells.at(-1)!.accounts.find(a=>a.publicSheet);
    }
    expect(fact).toBeDefined();
    store().markMatchAccount(fact!.id);
    expect(filedPublicSheetContext(world(),fact!.playerId)[0]).toMatchObject({factId:fact!.id,minute:fact!.minute});
    expect(Object.values(world().observations).filter(o=>o.matchId===fixture.id)).toHaveLength(0);
    store().interpretMatchMark(fact!.id,{reaction:"needs_more_data",note:"Only the score sheet.",nextTest:"Watch in person."});
    store().endMatch();
    expect(filedPublicSheetContext(world(),fact!.playerId)).toHaveLength(1);
    expect(recordedMarks(world()).filter(m=>m.entry.watchSourceId===fixture.id)).toHaveLength(0);
    expect(Object.values(world().observations).filter(o=>o.matchId===fixture.id)).toHaveLength(0);

    store().loadGame(initial);
    store().startMatch(fixture.id);
    expect(match().commentaryOnly).toBe(true);
    expect(match().fieldwork).toBeUndefined();
    store().chooseMatchVantage(match().homeStarterIds![0]);
    store().advancePhase();
    const paused=world();
    vi.stubEnv("NEXT_PUBLIC_FIELDWORK_WRITES","true");
    store().loadGame(paused);
    expect(match().commentaryOnly).toBe(true);
    expect(match().currentPhase).toBe(1);
    expect(match().fieldwork).toBeUndefined();
    store().endMatch();
    expect(world().fixtures[fixture.id]).toMatchObject({homeGoals:official.homeGoals,awayGoals:official.awayGoals});
    expect(world().fixtures[fixture.id].fieldworkAccount).toBeUndefined();
    expect(world().fixtures[fixture.id].attendedFilm).toBeUndefined();
  } finally { vi.unstubAllEnvs(); }
},90000);
