import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";

const {values} = parseArgs({options:{dir:{type:"string"},ffmpeg:{type:"string",default:"ffmpeg"}}});
if (!values.dir) throw Error("Supply --dir with the deliverable containing baseline/ and candidate/");
const root=path.resolve(values.dir);
const cases = [
  ["irwell-turn","Irwell turning pass"],["fen-common","Fen Common recovery"],["red-willow","Red Willow reception"],
  ["irwell-catch","Irwell goalkeeper catch"],["irwell-parry","Irwell paired parry"],["lockhouse","Lockhouse Hall shot"],
  ["unseen-147031","Held-out career 147031"],
];
function packetTimes(media) {
  // FFmpeg demuxes presentation timestamps in the original video timebase. VP8 has
  // one coded picture per packet; H.264 B-frames require presentation ordering.
  const rows=execFileSync(values.ffmpeg,["-loglevel","error","-i",media,"-map","0:v:0","-c","copy","-f","framecrc","-"],{encoding:"utf8",windowsHide:true}).split(/\r?\n/);
  const tb=rows.find(r=>r.startsWith("#tb 0:"))?.match(/(\d+)\/(\d+)/);
  if (!tb) throw Error("Video timebase missing in "+media);
  const pts=rows.filter(r=>/^\s*0,/.test(r)).map(row=>Number(row.split(",")[2])*Number(tb[1])/Number(tb[2])).sort((a,b)=>a-b);
  if (!pts.length || pts.some((t,i)=>!Number.isFinite(t)||(i>0&&t<=pts[i-1]))) throw Error("Invalid frame index in "+media);
  return pts;
}
const report={};
for(const [id,title] of cases) {
  report[id] = {title};
  for(const rev of ["baseline","candidate"]) {
    const take=rev === "baseline" && id === "irwell-parry" ? "irwell-catch" : id;
    const dir=path.join(root,rev,take), file=path.join(dir,"receipt.json");
    if(!existsSync(file)) continue;
    const receipt=JSON.parse(readFileSync(file));
    const info={commit:receipt.commit,version:receipt.version,clipId:receipt.clipId,basis:receipt.fixtureBasis,
      access:receipt.wholePlayAccess,ground:receipt.ground,shirt:receipt.actor.shirt,side:receipt.actor.side,views:{}};
    for(const [label,view] of Object.entries(receipt.views)) {
      const media=path.join(dir,view.file);
      const digest=createHash("sha256").update(readFileSync(media)).digest("hex");
      if(digest!==view.mediaSha256) throw Error("Media fingerprint mismatch: "+media);
      const frames=packetTimes(media);
      if(label==="close" && frames.length!==480) throw Error("Incomplete diagnostic sequence in "+media);
      info.views[label] = {file:[rev,take,view.file].join("/"),frames,wallMs:view.wallMs};
    }
    report[id][rev]=info;
  }
}
const template=readFileSync(fileURLToPath(new URL("./lib/observation-watch-viewer.html", import.meta.url)),"utf8");
const html=template.replace("/*__WATCH_DATA__*/null",JSON.stringify(report).replace(/</g,"\\u003c"));
writeFileSync(path.join(root,"Frame-review.html"),html);
console.log("Indexed",Object.values(report).reduce((n,v)=>n+["baseline","candidate"].reduce((s,r)=>s+Object.keys(v[r]?.views??{}).length,0),0),"film views");
