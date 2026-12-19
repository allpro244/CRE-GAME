import { readdirSync,readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
export const root=fileURLToPath(new URL("../engine-rs/src/",import.meta.url));
export const rustFiles=readdirSync(root,{recursive:true}).map(f=>f.replaceAll("\\","/"))
  .filter(f=>f.endsWith(".rs")&&!f.startsWith("bin/")).sort();
if(!rustFiles.includes("month/runner.rs")||!rustFiles.includes("actions/mod.rs")) throw Error("incomplete Rust source tree");
export function code(text){
  return text.replace(/"(?:[^"\\]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,m=>m[0]==='"'?m:m.replace(/[^\n]/g," "));
}
export function findings(text){
  const out=[];
  code(text).split("\n").forEach((line,i)=>{
    const add=kind=>out.push({line:i+1,kind,code:line.trim()});
    if (/\b(?:thread_rng|random|random_range|rand::rng|SystemTime::now|Instant::now|from_entropy|getrandom|Utc::now)\s*\(/.test(line)) add("entropy");
    if (/\b(?:max|min|clamp)\s*\([^;]*?\d/.test(line)) add("rail");
    if (/(?:[*/]=?\s*-?\d[\d_.]*|\b\d[\d_.]*\s*\*)/.test(line)) add("coefficient");
    if (/\b(?:draw|rng|rrange|hash01|hash_normal|gumbel|gauss|mulberry32_step|market_rng)\s*\(/.test(line.replace(/fn\s+\w+\s*\(/g,"("))) add("random");
  });
  return out;
}
export function inventory(){
  return rustFiles.flatMap(file=>findings(readFileSync(join(root,file),"utf8")).map(r=>({...r,file})));
}
