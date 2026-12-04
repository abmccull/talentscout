import {afterEach,expect,it,vi} from "vitest";
import {useGameStore} from "@/stores/gameStore";
import {resetGameplayAutosaveWatermark} from "@/stores/actions/persistGameplayAutosave";

vi.mock("@/lib/activeSaveProvider",()=>({
  getActiveSaveProvider:async()=>({save:async()=>undefined}), isSupabaseCloudSaveActive:async()=>false,
}));
vi.mock("@/lib/db",()=>({AUTOSAVE_SLOT:0,migrateSaveState:(state:unknown)=>state,
  db:{mods:{toArray:async()=>[]},leaderboard:{put:async()=>undefined,clear:async()=>undefined}}}));
const store=useGameStore.getState;
const start=()=>store().startNewGame({scoutFirstName:"Rollback",scoutLastName:"Scout",scoutAge:24,
  specialization:"youth",difficulty:"normal",worldSeed:"opening-identity-0",selectedCountries:["england"],
  startingCountry:"england",nationality:"English",skillAllocations:{technicalEye:2,psychologicalRead:2,playerJudgment:2,potentialAssessment:2},
  originId:"academy-apprentice",flawId:"fragile-network",doctrineIds:["evidence-first"],openingMode:"tutorial",guideFirstHour:false});
afterEach(()=>{vi.unstubAllEnvs();resetGameplayAutosaveWatermark();useGameStore.setState({gameState:null,activeSession:null,lastReflectionResult:null});});

it("a fresh opening under recording rollback uses playable prose, files its lead and makes no recording",async()=>{
  vi.stubEnv("NEXT_PUBLIC_FIELDWORK_WRITES","false");
  vi.stubEnv("NEXT_PUBLIC_OBSERVATION_RECORDING_VERSION","3");
  await start();
  const session=store().activeSession!;
  const target=store().gameState!.openingCase!.playerId;
  expect(session.fieldAccount).toBeUndefined();
  expect(session.recordedFilm).toBeUndefined();
  expect(session.eyeTestVersion).toBeUndefined();
  store().beginSession();
  for(let i=0;i<session.phases.length;i++){
    const live=store().activeSession!;
    const phase=live.phases[live.currentPhaseIndex];
    const moment=phase.moments?.find(m=>m.playerId===target);
    if(moment){
      store().allocateSessionFocus(target,"technical");
      store().flagSessionMoment(moment.id,"interesting");
    }
    store().setSessionHalftimeApproach("confirm");
    store().advanceSessionPhase();
  }
  expect(store().activeSession!.state).toBe("reflection");
  expect(store().activeSession!.flaggedMoments.some(m=>m.moment.playerId===target)).toBe(true);
  const cue=store().activeSession!.cueReadings!.find(c=>c.playerId===target)!;
  store().classifySessionEvidence(cue.id,"noConclusion");
  store().endObservationSession();
  expect(store().currentScreen).toBe("openingDiscovery");
  const entry=store().gameState!.reflectionJournal[session.id];
  expect(entry.playerIds).toContain(target);
  expect(entry.fieldAccounts).toBeUndefined();
  expect(entry.eyeTestClips).toBeUndefined();
},20_000);

it("pausing new fieldwork writing preserves and continues a saved fieldwork visit",async()=>{
  await start();
  store().beginSession();
  const current=store().activeSession!.fieldAccount!;
  const before=structuredClone(current.witnessed);
  const saved=structuredClone(store().gameState!);
  vi.stubEnv("NEXT_PUBLIC_FIELDWORK_WRITES","false");
  store().loadGame(saved);
  expect(store().activeSession!.fieldAccount!.witnessed).toEqual(before);
  store().advanceSessionPhase();
  expect(store().activeSession!.fieldAccount!.witnessed).toHaveLength(before.length+1);
  expect(store().activeSession!.fieldAccount!.sourceId).toBe(current.sourceId);
},20_000);
