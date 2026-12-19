// Compare call sites against the actual parent source. A new draw cannot be
// cancelled out by deleting a different draw in the same file.
import {execFileSync} from "node:child_process";
import {findings,root} from "./rust-scan.mjs";
export function changed(sites,kinds,base=process.env.QA_BASE??"origin/main"){
const git=(...a)=>execFileSync("git",a,{cwd:root,encoding:"utf8",maxBuffer:32*1024*1024});
const paths=new Set(git("ls-tree","-r","--name-only",base,".").trim().split("\n"));
if(!paths.has("month/runner.rs")) throw Error("missing reference Rust tree");
const before=new Map();
const added=[];
for(const x of sites.filter(x=>kinds.includes(x.kind))){
  if(!before.has(x.file)){
    const old=paths.has(x.file)?git("show",base+":./"+x.file):"";
    before.set(x.file,findings(old).filter(r=>kinds.includes(r.kind)).map(r=>r.kind+" "+r.code));
  }
  const lines=before.get(x.file), i=lines.indexOf(x.kind+" "+x.code);
  if(i>=0) lines.splice(i,1);
  else { added.push(x); }
}
return added;
}
