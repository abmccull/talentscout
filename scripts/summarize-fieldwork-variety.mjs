import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const directory = process.argv[2];
const cohort = process.argv[3] ?? "original";
if (!["original","reserve"].includes(cohort)) throw Error("Use original or reserve.");
if (!directory) throw Error("Provide the directory containing the 30 world results.");
const positions=["GK","CB","LB","RB","CDM","CM","CAM","LW","RW","ST"];
const markets=["england","germany","brazil"];
const family=cohort==="reserve"?"fieldwork-specialist-reserve-v1":"fieldwork-specialist-qualification-v1";
const expected=markets.flatMap(country=>Array.from({length:10},(_,i)=>family+"/"+country+"/"+String(i+1).padStart(2,"0")));
const unreadable = [];
const rawFiles = {};
const worlds = [];
for (const [index, seed] of expected.entries()) {
  const name = "world-" + String(index + 1).padStart(2, "0") + ".json";
  let raw;
  try {
    raw = readFileSync(join(directory, name));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    continue;
  }
  try {
    const world = JSON.parse(raw);
    if (world.seed !== seed || world.country !== seed.split("/")[1]) throw Error("Wrong registered seed or country");
    if (world.firstTwelveOnly || !Array.isArray(world.visits) || world.visits.length < 12 ||
        !Number.isInteger(world.firstSeason) || !Number.isInteger(world.weeks) || world.weeks <= 0 ||
        !world.visits.some(v => v.season === world.firstSeason + 4)) throw Error("Five-season follow-up missing");
    const seasons = new Set(world.visits.map(v => v.season));
    if (seasons.size !== 5 || !Array.from({length: 5}, (_, i) => world.firstSeason + i).every(s => seasons.has(s))) {
      throw Error("Incomplete season coverage");
    }
    const fixtures = new Set();
    let previous;
    for (const visit of world.visits) {
      if (typeof visit.fixtureId !== "string" || !visit.fixtureId || fixtures.has(visit.fixtureId)) throw Error("Invalid or repeated physical fixture");
      fixtures.add(visit.fixtureId);
      if (!Number.isInteger(visit.week) || visit.week < 1 || (previous && (visit.season < previous.season ||
          (visit.season === previous.season && visit.week <= previous.week)))) throw Error("Invalid fixture chronology");
      previous = visit;
      if (!Array.isArray(visit.policies)) throw Error("Missing observation policies");
      const policyNames = new Set(visit.policies.map(p => p.position));
      if (!policyNames.has("general") || policyNames.size !== visit.policies.length) throw Error("Missing or duplicate observation policy");
      for (const policy of visit.policies) {
        if (policy.position !== "general" && !positions.includes(policy.position)) throw Error("Unknown specialist");
        if (![policy.seen, policy.briefs].every(ids => Array.isArray(ids) && ids.every(id => typeof id === "string")) ||
            ![policy.eligibleSelections, policy.freshSelections].every(n => Number.isInteger(n) && n >= 0) ||
            policy.freshSelections > policy.eligibleSelections || typeof policy.offersTwo !== "boolean") throw Error("Invalid observation counts");
      }
    }
    if (world.catalogue && (!Number.isInteger(world.catalogue.version) || !positions.every(p => {
      const role = world.catalogue.positions?.[p];
      return role && [role.problems, role.briefs].every(n => Number.isInteger(n) && n > 0) && role.problems >= role.briefs;
    }))) throw Error("Invalid role catalogue");
    rawFiles[name] = createHash("sha256").update(raw).digest("hex");
    worlds.push(world);
  } catch (error) {
    unreadable.push({name, error:String(error)});
  }
}
// Historical worlds predate a recorded catalogue and used the published eight-problem, four-brief positional edition.
const originalCatalogue = {version:1, positions:Object.fromEntries(positions.map(p=>[p,{problems:8, briefs:4}]))};
const catalogues = new Map();
for (const world of worlds) {
  const book = world.catalogue ?? originalCatalogue;
  const canonical = JSON.stringify([book.version, ...positions.map(p => [p, book.positions[p].problems, book.positions[p].briefs])]);
  catalogues.set(canonical,book);
}
if (catalogues.size > 1) throw Error("Mixed role catalogues. Summarize each edition separately.");
const catalogue = [...catalogues.values()][0] ?? originalCatalogue;
const seeds=new Set(worlds.map(w=>w.seed));
const missing=expected.filter(s=>!seeds.has(s));
if(worlds.some(w=>!expected.includes(w.seed)) || worlds.length!==seeds.size) throw Error("Unregistered or duplicate world.");

function summarize(rows) {
  const problems=new Set(), briefs=new Set();
  let eligible=0,fresh=0,two=0,quiet=0;
  let sameVisitEligible=0, sameVisitFresh=0, repeatedHere=0, measured=0;
  for(const row of rows) {
    for(const id of row.seen) problems.add(id);
    for(const id of row.briefs) briefs.add(id);
    eligible+=row.eligibleSelections;
    fresh+=row.freshSelections;
    two+=Number(row.offersTwo);
    quiet+=Number(row.seen.length===0);
    if (Number.isInteger(row.sameVisitEligible)) {
      measured++;
      sameVisitEligible += row.sameVisitEligible;
      sameVisitFresh += row.sameVisitFresh;
      repeatedHere += row.repeatedHere;
    }
  }
  return {visits:rows.length,quiet,
    ...(measured > 0 && {withinVisit:{measured, eligible:sameVisitEligible, fresh:sameVisitFresh, repeated:repeatedHere}}),
    problems:[...problems].sort(),briefs:[...briefs].sort(),two,
    supply:rows.length ? two/rows.length : null,eligible,fresh,freshRate:eligible ? fresh/eligible : null};
}
function rows(world,position,season){
  return world.visits.filter(v=>season===undefined || v.season-world.firstSeason+1===season)
    .flatMap(v=>v.policies.filter(p=>p.position===position));
}
function longestRepeat(visits) {
  let last, length=0,longest=0;
  for(const row of visits) for(const problem of row.seen) {
    length=last===problem ? length+1 : 1;
    longest=Math.max(length,longest);
    last=problem;
  }
  return longest;
}
function repeatIntervals(calendars) {
  const distances=[];
  let firstSightings=0,withinThree=0;
  for(const visits of calendars) {
    const lastVisit=new Map();
    for(const [i,row] of visits.entries()) {
      for(const id of new Set(row.seen)) {
        const previous=lastVisit.get(id);
        if(previous===undefined) firstSightings++;
        else {
          const distance=i-previous;
          distances.push(distance);
          if(distance<=3) withinThree++;
        }
        lastVisit.set(id,i);
      }
    }
  }
  distances.sort((a,b)=>a-b);
  const percentile=p=>distances.length?distances[Math.floor((distances.length-1)*p)]:null;
  return {firstSightings,repeated:distances.length,withinThree,medianVisits:percentile(.5),p90Visits:percentile(.9)};
}
const byPosition={},marketCells=[],careerCells=[],strata=[];
const quietControls={};
for(const position of ["general",...positions]) {
  const all=worlds.flatMap(w=>rows(w,position));
  if(position!=="general" && all.some(row=>row.minutes!==undefined)){
    const count=rs=>({visits:rs.length,quiet:rs.filter(r=>!r.seen.length).length});
    const full=all.filter(r=>r.minutes===90);
    quietControls[position]={
      slotAbsent:worlds.reduce((n,w)=>n+w.visits.length,0)-all.length,
      partial:count(all.filter(r=>r.minutes<90)),fullWithoutCountedActions:count(full.filter(r=>r.involvement===0)),
      fullWithOneToThree:count(full.filter(r=>r.involvement>=1 && r.involvement<=3)),
      fullWithFourPlus:count(full.filter(r=>r.involvement>=4)),
    };
  }
  const firstTwelve=worlds.map(w=>rows(w,position).slice(0,12)).filter(v=>v.length===12);
  const met=firstTwelve.filter(v=>{ const s=summarize(v); return s.problems.length>=4 && s.briefs.length>=2; }).length;
  const total=summarize(all);
  byPosition[position]={...total,repeatIntervals:repeatIntervals(worlds.map(w=>rows(w,position))),
    qualifyingCareers:firstTwelve.length,firstTwelvePass:met,firstTwelveRate:firstTwelve.length?met/firstTwelve.length:null};
  for(const market of markets) {
    const ws=worlds.filter(w=>w.country===market);
    const cell=summarize(ws.flatMap(w=>rows(w,position)));
    marketCells.push({market,position,...cell,coverageStatus:position==="general"?"notApplicable":cell.visits<60?"underSampled":
      cell.problems.length>=Math.ceil(.75*catalogue.positions[position].problems)&&cell.briefs.length===catalogue.positions[position].briefs?"passed":"failed"});
    for(const season of [1,3,5]) {
      const s=summarize(ws.flatMap(w=>rows(w,position,season)));
      strata.push({market,position,season,...s,repeatIntervals:repeatIntervals(ws.map(w=>rows(w,position,season)))});
    }
  }
  for(const world of worlds) {
    const sample=rows(world,position);
    const counts=summarize(sample);
    const first=summarize(sample.slice(0,12));
    careerCells.push({seed:world.seed,market:world.country,clubId:world.clubId,position,visits:sample.length,
      problems:counts.problems.length,briefs:counts.briefs.length,two:counts.two,eligible:counts.eligible,fresh:counts.fresh,
      quiet:counts.quiet,longestRepeat:longestRepeat(sample),firstTwelveProblems:first.problems.length,firstTwelveBriefs:first.briefs.length});
  }
}
const tests={
  completeWorlds:missing.length?"incomplete":"passed",
  generalSupply:byPosition.general.supply===null?"underSampled":byPosition.general.supply>=.7?"passed":"failed",
  generalConditionalFreshness:byPosition.general.freshRate===null?"underSampled":byPosition.general.freshRate>=.9?"passed":"failed",
  byPositionReach:marketCells.filter(c=>c.position!=="general"&&c.coverageStatus!=="passed").map(c=>({market:c.market,position:c.position,status:c.coverageStatus,visits:c.visits,problems:c.problems.length,briefs:c.briefs.length})),
  limitedChoiceCells:marketCells.filter(c => c.visits < 60 || c.supply < 0.5).map(c => ({market:c.market,position:c.position,visits:c.visits,two:c.two})),
  firstTwelveFailures:positions.filter(p=>byPosition[p].firstTwelveRate===null||byPosition[p].firstTwelveRate<.75),
};
const sum=(key)=>worlds.reduce((n,w)=>n+w[key],0);
const files=["src/engine/fieldwork/incidents.ts","src/engine/fieldwork/fixtureIncidents.ts","src/engine/fieldwork/tacticalMatchups.ts",
  "src/engine/fieldwork/keepersAndDefenders.ts","src/engine/fieldwork/midfielders.ts","src/engine/fieldwork/forwards.ts",
  "src/engine/match/officialFieldwork.ts","src/engine/match/officialPassages.ts","scripts/audit-fieldwork-variety.proof.ts"];
const sourceAtSummary=Object.fromEntries(files.map(f=>[f,createHash("sha256").update(readFileSync(f)).digest("hex")]));
const capturedSources = [...new Set(worlds.map(w => w.source?.inputsSha256 ?? "unrecorded"))];
const commitsAtExecution = [...new Set(worlds.map(w => w.source?.commit ?? "unrecorded"))];
const output={suite:"Fieldwork specialist exposure v1",cohort,catalogue,sourceAtSummary,capturedSources,commitsAtExecution,rawFiles,completed:worlds.length,missing,unreadable,totals:{weeks:sum("weeks"),
  developmentUpdates:sum("developed"),intakes:sum("intakes"),transfers:sum("transfers")},tests,byPosition,marketCells,strata,careerCells,quietControls};
writeFileSync(join(directory,"Summary.json"),JSON.stringify(output,null,2)+"\n");
const pct=value=>value===null?"unmeasured":(value*100).toFixed(1)+"%";
const table=positions.map(p=>{
  const a=byPosition[p];
  const reach=markets.map(m=>{
    const c=marketCells.find(v=>v.market===m&&v.position===p);
    return c.problems.length+"/"+catalogue.positions[p].problems;
  });
  return "| "+[p,a.visits,a.quiet,a.firstTwelvePass+"/"+a.qualifyingCareers+" ("+pct(a.firstTwelveRate)+")",...reach].join(" | ")+" |";
});
const report=[
  "# Five-season fieldwork qualification"+(cohort==="reserve"?" — independent reserve":""), "",
  "Completed "+worlds.length+" of 30 registered career worlds across "+sum("weeks")+" evolving career weeks. The generalist and each eligible specialist followed the same weekly fixture through the shipping phase generator and witness projection. The sample includes "+sum("transfers")+" transfers and "+sum("intakes")+" new academy players at season rollover.", "",
  "The generalist saw at least two prospectively followable perspectives in "+byPosition.general.two+" of "+byPosition.general.visits+" ordinary visits ("+pct(byPosition.general.supply)+"). Among optional slots with an equally relevant unfamiliar problem still available, "+byPosition.general.fresh+" of "+byPosition.general.eligible+" selections were fresh ("+pct(byPosition.general.freshRate)+"). A quiet personal appearance counts in the first-12 denominator. The role-specific coverage cells below count only the chosen actor's witnessed problem.", "",
  ...(byPosition.general.withinVisit ? ["Across "+byPosition.general.withinVisit.measured+" generalist visits, "+
    byPosition.general.withinVisit.fresh+" of "+byPosition.general.withinVisit.eligible+" discretionary slots used a problem new to that visit when a previously seen option and a fresh option had the same three-visit priority. All repeated problems, including mandatory repeats, totalled "+byPosition.general.withinVisit.repeated+".",""] : []),
  "| Specialist | Eligible visits | Without a personal role problem | Careers reaching four problems and two briefs in first 12 | England | Germany | Brazil |",
  "|---|---:|---:|---:|---:|---:|---:|", ...table, "",
  "The first-12 target is 75% for each specialist. In each sufficiently sampled position and market, the target is every brief and at least 75% of the problems authored for that position in the measured catalogue. Generalist opportunity supply and conditional freshness target 70% and 90%.", "",
  "First-12 position targets missed: "+(tests.firstTwelveFailures.length?tests.firstTwelveFailures.join(", "):"none")+". Market/position coverage cells below target or short of 60 visits: "+tests.byPositionReach.length+".",
  "", "The audit exercises official career football, lineup choices and the actual reading controls. It does not measure human preferences, club nominations, secondary-source uptake, the finances of attending every fixture or handheld performance. Separate those results from the fixture supply measured here.", "",
  "[Frozen protocol](Protocol.md) · [Raw cells, per-career exposure, repeat intervals and seasons one, three and five](Summary.json)", "",
];
writeFileSync(join(directory,"Results.md"),report.join("\n"));
console.log(JSON.stringify({completed:worlds.length,tests,visits:byPosition.general.visits,
  generalSupply:byPosition.general.supply,generalFreshness:byPosition.general.freshRate,
  firstTwelve:Object.fromEntries(positions.map(p=>[p,[byPosition[p].firstTwelvePass,byPosition[p].qualifyingCareers]]))}));
if (process.argv.includes("--require-complete") && (tests.completeWorlds !== "passed" ||
    tests.generalSupply !== "passed" || tests.generalConditionalFreshness !== "passed" ||
    tests.byPositionReach.length || tests.firstTwelveFailures.length || capturedSources.includes("unrecorded") ||
    capturedSources.length !== 1)) process.exitCode = 1;
