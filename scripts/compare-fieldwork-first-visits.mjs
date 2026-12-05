import assert from "node:assert/strict";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [before, after]=process.argv.slice(2);
if(!before||!after) throw Error("Provide the frozen original worlds and the matched first-12 read-backs.");
const files=directory=>readdirSync(directory).filter(f=>/^world-\d\d\.json$/.test(f)).sort();
assert.equal(files(before).length,30);
const results=[];
for(const file of files(after)) {
  const a=JSON.parse(readFileSync(join(before,file)));
  const b=JSON.parse(readFileSync(join(after,file)));
  assert.equal(a.seed,b.seed);
  assert.equal(a.clubId,b.clubId);
  function personal(world) {return world.visits.flatMap(v=>v.policies.filter(p=>p.position==="ST")
    .map(p=>({fixture:v.fixtureId,subject:p.subject,seen:p.seen,briefs:p.briefs}))).slice(0,12);}
  const original=personal(a), revised=personal(b);
  assert.equal(original.length,12); assert.equal(revised.length,12);
  assert.deepEqual(original.map(r=>[r.fixture,r.subject]),revised.map(r=>[r.fixture,r.subject]));
  const metrics=visits=>{
    const problems=new Set(visits.flatMap(r=>r.seen)).size, briefs=new Set(visits.flatMap(r=>r.briefs)).size;
    return {problems,briefs,quiet:visits.filter(r=>r.seen.length===0).length,passed:problems>=4&&briefs>=2};
  };
  results.push({seed:a.seed,club:a.clubId,original:metrics(original),revised:metrics(revised)});
}
const sum=(kind,key)=>results.reduce((total,r)=>total+Number(r[kind][key]),0);
const summary={careers:results.length,matchedFixturesAndSubjects:results.length*12,
  passedBefore:sum("original","passed"),passedAfter:sum("revised","passed"),
  quietBefore:sum("original","quiet"),quietAfter:sum("revised","quiet"),
  gained:results.filter(r=>!r.original.passed&&r.revised.passed).length,lost:results.filter(r=>r.original.passed&&!r.revised.passed).length};
writeFileSync(join(after,"Matched.json"),JSON.stringify({summary,results},null,2)+"\n");
writeFileSync(join(after,"Results.md"),[
  "# Matched striker visits after opportunity weighting", "",
  "Repeated "+summary.matchedFixturesAndSubjects+" fixture-and-prospect selections over "+summary.careers+" original careers. The IDs of every watched player and fixture match the frozen run.",
  "", "The same four-problem and two-brief threshold within 12 personal striker visits passed in "+summary.passedBefore+" original careers and "+summary.passedAfter+" revised careers. "+summary.gained+" careers gained the target and "+summary.lost+" lost it. Quiet appearances fell from "+summary.quietBefore+" to "+summary.quietAfter+".",
  "", "The comparison isolates an exposure-policy change on the previously measured markets. [Independent reserve](../reserve/Results.md) · [Per-career pairs](Matched.json)","",
].join("\n"));
console.log(summary);
