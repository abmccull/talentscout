import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";

const {values} = parseArgs({options:{dir:{type:"string"},ffmpeg:{type:"string",default:"ffmpeg"}}});
if (!values.dir) throw Error("Supply --dir with the deliverable containing baseline/ and candidate/");
const root=path.resolve(values.dir);
const cases = [
  ["irwell-turn","Irwell turning pass"],["fen-common","Fen Common recovery"],["red-willow","Red Willow reception"],
  ["irwell-catch","Irwell goalkeeper catch"],["irwell-parry","Irwell paired parry"],["lockhouse","Lockhouse Hall shot"],
  ["unseen-147031","Career 147031"],
];
function packetTimes(media) {
  // FFmpeg demuxes presentation timestamps in the original video timebase. VP8 has
  // one coded picture per packet; H.264 B-frames require presentation ordering.
  const rows=execFileSync(values.ffmpeg,["-loglevel","error","-i",media,"-map","0:v:0","-c","copy","-f","framecrc","-"],{encoding:"utf8",windowsHide:true}).split(/\r?\n/);
  const tb=rows.find(r=>r.startsWith("#tb 0:"))?.match(/(\d+)\/(\d+)/);
  if (!tb) throw Error("Video timebase missing in "+media);
  // Hardware VP8 encoders can emit distinct pictures with the same millisecond PTS.
  // Keep each ordinal so a scout can step both decoded images.
  const pts=rows.filter(r=>/^\s*0,/.test(r)).map(row=>Number(row.split(",")[2])*Number(tb[1])/Number(tb[2])).sort((a,b)=>a-b);
  if (!pts.length || pts.some((t,i)=>!Number.isFinite(t)||(i>0&&t<pts[i-1]))) throw Error("Invalid frame index in "+media);
  return pts;
}
function indexPictures(media, digest, count, panelWidth, panelHeight) {
  // Some browsers snap even a mid-frame seek to a neighbouring VP8 picture.
  // Step decoded stills to make paused inspection independent of playback heuristics.
  const relative = "frames/" + digest.slice(0,20);
  const folder=path.join(root,relative), done=path.join(folder,"index.json");
  if (!existsSync(done)) {
    mkdirSync(folder,{recursive:true});
    execFileSync(values.ffmpeg,["-hide_banner","-loglevel","error","-y","-threads","2","-i",media,
      "-vf","scale="+panelWidth+":"+panelHeight+",tile=4x4","-fps_mode","passthrough","-an","-threads","2",
      "-q:v","3","-start_number","0",path.join(folder,"%03d.jpg")],{windowsHide:true});
    const sheets=readdirSync(folder).filter(name=>/^[0-9]+\.jpg$/.test(name));
    if(sheets.length!==Math.ceil(count/16)) throw Error("Missing decoded frames in "+media);
    writeFileSync(done,JSON.stringify({digest,count,panelWidth,panelHeight,sheets:sheets.length}));
  }
  return {directory:relative,width:panelWidth,height:panelHeight};
}
const report={};
for(const [id,title] of cases) {
  report[id] = {title};
  for(const rev of ["baseline","candidate"]) {
    // The original v2 audit only has the catch. Later comparisons include
    // an actual baseline parry, which belongs beside the new parry.
    const take=rev === "baseline" && id === "irwell-parry" && !existsSync(path.join(root,rev,id,"receipt.json")) ? "irwell-catch" : id;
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
      const width=label==="close"?640:Math.min(view.width,832);
      const height=label==="close"?432:2*Math.round(width*view.height/view.width/2);
      const stills=indexPictures(media,digest,frames.length,width,height);
      info.views[label] = {stills,file:[rev,take,view.file].join("/"),frames,wallMs:view.wallMs};
    }
    report[id][rev]=info;
  }
}
const template=readFileSync(fileURLToPath(new URL("./lib/observation-watch-viewer.html", import.meta.url)),"utf8");
const html=template.replace("/*__WATCH_DATA__*/null",JSON.stringify(report).replace(/</g,"\\u003c"));
writeFileSync(path.join(root,"Frame-review.html"),html);
console.log("Indexed",Object.values(report).reduce((n,v)=>n+["baseline","candidate"].reduce((s,r)=>s+Object.keys(v[r]?.views??{}).length,0),0),"film views");
