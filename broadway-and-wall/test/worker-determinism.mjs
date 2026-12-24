// Compare the native API called by engine-gd with the typed Node module,
// including the precise JSON tokens of untyped fields. Exercise CPU affinity
// in separate native processes rather than changing a JS worker count.
import {execFileSync} from "node:child_process";
import {readFileSync,mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {fileURLToPath} from "node:url";
import {gunzipSync} from "node:zlib";
import assert from "node:assert/strict";
import {observe} from "./journal.mjs";
import {harnessEngine} from "./rs-engine.mjs";
const cwd=fileURLToPath(new URL("../engine-rs/",import.meta.url));
const saved=join(cwd,"regress");
const games=JSON.parse(readFileSync(join(saved,"expected.json")));
const gz=name=>gunzipSync(readFileSync(join(saved,name))).toString();
const E=await harnessEngine();
function compare(name,tag,a,b) {
  if(a===b) return;
  let i=0; while(a[i]===b[i]) i++;
  throw Error(name+" "+tag+" first difference at character "+i);
}
const wasm=new Map();
let failures=0;
for(const [name,fixture] of Object.entries(games)){
  for(const [op,arg] of [["parcels_load",fixture.parcels],["adjacency_load",fixture.adjacency],["state_hold",name+".state.json.gz"]]){
    const result=E.rs[op](gz(arg));
    assert(!result.startsWith("error"),result);
  }
  const tick=()=> {
    const r=JSON.parse(E.rs.month_run_held('{"prologue":true}',0));
    assert.equal(r.at,null);
    return E.heldText();
  };
  const before=E.heldText(), state=tick();
  assert.equal(JSON.parse(state).month,JSON.parse(before).month+1);
  assert.equal(E.rs.state_hold(before),"");
  compare(name,"reload",tick(),state);
  if(!wasm.size){
    const corrupted=JSON.parse(state);
    corrupted.cash+=1_000_000;
    assert.throws(()=>compare(name,"fixture",JSON.stringify(corrupted),state),/fixture first difference/);
    console.log("caught divergent snapshot for",name);
  }
  wasm.set(name,state);
}
assert(wasm.size>0);
{
  const {qaEngine}=await import("./qa-engine.mjs");
  const qa=await qaEngine();
  for(const [name,fixture] of Object.entries(games)){
    const rs=qa.rs;
    for(const [op,arg] of [["parcels_load",fixture.parcels],["adjacency_load",fixture.adjacency],["state_hold",name+".state.json.gz"]]){
      const result=rs[op](gz(arg));
      assert(!result.startsWith("error"),result);
    }
    assert.equal(JSON.parse(rs.month_run_held('{"prologue":true}',0)).at,null);
    compare(name,"QA",rs.state_held(),wasm.get(name));
    // Reinstall the town as well as the game so a split cannot leak.
    for(const [op,arg] of [["parcels_load",fixture.parcels],["adjacency_load",fixture.adjacency],["state_hold",name+".state.json.gz"]])
      assert(!rs[op](gz(arg)).startsWith("error"));
    const recording=observe(qa,name,()=>JSON.parse(rs.month_run_held('{"prologue":true}',0)));
    assert.equal(recording.value.at,null);
    assert(recording.legs.length>0,"no posts on "+name);
    compare(name,"recording enabled",rs.state_held(),wasm.get(name));
    console.log(name,"journal matches",recording.legs.length,"posts");
  }
  console.log("QA and typed states match",wasm.size);
}
console.log("Replayed and restored",wasm.size,"typed states");
if(process.platform!=="linux") throw Error("CPU affinity comparison needs Linux taskset. Run in Linux CI.");
const cpus=readFileSync("/proc/self/status","utf8").match(/Cpus_allowed_list:\s*(\S+)/)[1].split(",").flatMap(s=>{
  const [a,b=a]=s.split("-").map(Number);return Array.from({length:b-a+1},(_,i)=>i+a);
});
assert(cpus.length>1,"need two CPUs to exercise affinity");
const dir=mkdtempSync(join(tmpdir(),"bw-cores-"));
try {
  const args=["test","--profile","typed","--locked","--features","typed-state","--test","regress"];
  const meta=process.env.BW_NATIVE_REPLAY ? "" : execFileSync("cargo",[...args,"--no-run","--message-format=json-render-diagnostics"],{cwd,encoding:"utf8",
    env:{...process.env,CARGO_PROFILE_TYPED_PANIC:"unwind"}});   // (one build of the engine, not two in one file: tools/regress-record.mjs)
  const exe=process.env.BW_NATIVE_REPLAY ?? meta.trim().split("\n").map(line=>JSON.parse(line)).find(x=>x.target?.name==="regress"&&x.executable)?.executable;
  assert(exe);
  for(let n=1;n<=cpus.length;n++){
    let status;
    try {
      execFileSync("taskset",["-c",cpus.slice(0,n).join(","),exe,"--nocapture"],{cwd,stdio:"inherit",env:{...process.env,BW_REPLAY_DIR:dir}});
    } catch(e){ status=e.status; failures++; }
    for(const [name,bytes] of wasm) {
      const path=join(dir,name+".json");
      const native=readFileSync(path,"utf8");
      rmSync(path);
      try { compare(name,n+" CPUs",native,bytes); } catch(error){
        console.error(error.message);
        failures++;
      }
    }
    console.log(n,"CPU(s), native fixture exit",status??0);
  }
} finally { rmSync(dir,{recursive:true,force:true}); }
assert.equal(failures,0,"native snapshots or native vs typed mismatch");
