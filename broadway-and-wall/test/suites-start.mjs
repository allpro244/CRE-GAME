// Every nightly command must be able to start: its file exists, and so does every local file it imports. 71 commands
// failed for weeks because the TypeScript engine's test bundle was deleted under them, and a nightly that is always
// red hides the failures that matter. A test that cannot start is ported to the Rust engine or listed in
// test/waiting.json with what it needs; it never sits in a suite pretending to run.
import {existsSync, readFileSync} from "node:fs";
import {dirname, join, resolve} from "node:path";
import {fileURLToPath} from "node:url";
const ROOT=fileURLToPath(new URL("..",import.meta.url)), TEST=join(ROOT,"test");
const suites=JSON.parse(readFileSync(join(TEST,"suites.json"),"utf8"));
const waiting=JSON.parse(readFileSync(join(TEST,"waiting.json"),"utf8"));
const strip=t=>t.replace(/\/\*[\s\S]*?\*\//g,"").replace(/^\s*\/\/.*$/gm,"");
const seen=new Map();
/** The local files `file` needs and does not have, its imports' imports included. */
function missing(file){
  if(seen.has(file)) return seen.get(file);
  const out=[]; seen.set(file,out);
  const src=strip(readFileSync(file,"utf8"));
  const wants=[
    ...[...src.matchAll(/(?:from|import)\s*\(?\s*["'](\.[^"']+)["']/g)].map(m=>resolve(dirname(file),m[1])),
    ...[...src.matchAll(/import\(\s*(?:pathToFileURL\()?\s*join\(\s*HERE\s*,\s*["']([^"']+)["']/g)].map(m=>resolve(dirname(file),m[1])),
  ];
  for(const w of wants){
    if(!existsSync(w)) out.push(w.slice(ROOT.length));
    else if(/\.m?js$/.test(w)) out.push(...missing(w));
  }
  return out;
}
const fileOf=cmd=>cmd.match(/(?:^|\s)((?:test|tools)\/\S+\.m?js)/)?.[1];
let bad=0, commands=0;
for(const [suite,list] of Object.entries(suites)) for(const cmd of list){
  commands++;
  const f=fileOf(cmd); if(!f) continue;
  const gone=existsSync(join(ROOT,f))?[...new Set(missing(join(ROOT,f)))]:[f];
  if(gone.length){ bad++; console.error(`${suite}: "${cmd}" cannot start, no ${gone.join(", ")}`); }
}
for(const f of Object.keys(waiting.tests)) if(!existsSync(join(TEST,f))){ bad++; console.error(`waiting.json names test/${f}, which is gone`); }
console.log(`${commands} suite commands, ${bad} that cannot start; ${Object.keys(waiting.tests).length} tests wait for a port`);
if(bad) process.exitCode=1;
