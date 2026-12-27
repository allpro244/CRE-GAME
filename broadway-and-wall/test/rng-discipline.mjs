import {inventory,rustFiles,root,code} from "../tools/rust-scan.mjs";
import {readFileSync} from "node:fs";
import {join} from "node:path";
// A fixed fact of one lot, hashed from its id: the same on every read, so it is no draw.
const LOT_HASHES=new Set(['holderfloor: owners::hash01(&format!("{bbl}:cpn"))']);
// THE ONE CLOCK THE ENGINE MAY READ: how long a helper thread with nothing to do stays awake before it sleeps
// (month/lanes.rs `lane`). It decides when a thread sleeps, never what is worked out: each answer goes to its item's
// own place in the list, whichever thread works it out and whenever. Turns counted instead of time would wait longer
// on a slow PC. The allowance is these lines word for word, once each, and every use of the time they keep: any other
// clock read, here or elsewhere, or another use of `since`, fails.
const WAIT_FILE="month/lanes.rs";
const WAIT_CLOCK=[
  "let (mut done, mut turns, mut since) = (0u64, 0u32, std::time::Instant::now());",
  "(done, turns, since) = (now / NUMBER, 0, std::time::Instant::now());",
  "(turns, since) = (0, std::time::Instant::now());",
];
const WAIT_USE="if turns % 128 != 0 || since.elapsed() < WAIT { std::hint::spin_loop(); continue; }";
const left=[...WAIT_CLOCK,WAIT_USE];
const waits=code(readFileSync(join(root,WAIT_FILE),"utf8")).split("\n").map((raw,i)=>({file:WAIT_FILE,line:i+1,code:raw.trim()}))
  .filter(x=>/\bsince\b|\bInstant\b|\belapsed\b/.test(x.code));
const notWait=waits.filter(x=>{ const i=left.indexOf(x.code); if(i>=0) left.splice(i,1); return i<0; });
for(const gone of left) notWait.push({file:WAIT_FILE,line:0,code:"allowed here and no longer in the file, take it off the list: "+gone});
const bad=[...inventory().filter(x=>x.kind==="entropy"&&x.file!==WAIT_FILE),...notWait];
// the scan's own words for a clock or entropy, for a read in this file that is not an Instant
for(const x of inventory()) if(x.file===WAIT_FILE&&x.kind==="entropy"&&!WAIT_CLOCK.includes(x.code)&&!notWait.some(y=>y.line===x.line)) bad.push(x);
for(const file of ["negotiation","holderfloor","holderlife","holderevents","firmdeals"]){
  const path="month/"+file+".rs";
  const src=code(readFileSync(join(root,path),"utf8"));
  src.split("\n").forEach((raw,i)=>{
    let line=raw;
    for(const t of LOT_HASHES) if(t.startsWith(file+": ")) line=line.replace(t.slice(file.length+2),"fixed");
    if(/\b(?:draw|rng|rrange|hash01|hash_normal|gumbel|gauss|mulberry32_step|market_rng|news_chance)\b|\.streams\b/.test(line))
      bad.push({file:path,line:i+1,code:line.trim()});
  });
}
for(const x of bad) console.error(x.file,x.line,x.code);
console.log(rustFiles.length,"Rust files,",bad.length,"clock, entropy or prohibited RNG sites");
if(bad.length) process.exitCode=1;
