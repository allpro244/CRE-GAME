import {inventory,rustFiles,root,code} from "../tools/rust-scan.mjs";
import {readFileSync} from "node:fs";
import {join} from "node:path";
const bad=inventory().filter(x=>x.kind==="entropy");
for(const file of ["negotiation","holderfloor","holderlife","holderevents","firmdeals"]){
  const path="month/"+file+".rs";
  const src=code(readFileSync(join(root,path),"utf8"));
  src.split("\n").forEach((line,i)=>{
    if(/\b(?:draw|rng|rrange|hash01|hash_normal|gumbel|gauss|mulberry32_step|market_rng|news_chance)\b|\.streams\b/.test(line))
      bad.push({file:path,line:i+1,code:line.trim()});
  });
}
for(const x of bad) console.error(x.file,x.line,x.code);
console.log(rustFiles.length,"Rust files,",bad.length,"clock, entropy or prohibited RNG sites");
if(bad.length) process.exitCode=1;
