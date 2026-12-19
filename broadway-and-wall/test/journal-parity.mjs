// Run both binaries, including after an invariant failure. Compare complete
// monthly traces, and carry every child failure through to CI independently.
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import assert from "node:assert/strict";
const work=mkdtempSync(join(tmpdir(),"bw-journal-"));
try {
  const years=Number(process.env.YEARS??30);
  assert(Number.isSafeInteger(years)&&years>0);
  const trace=observer=>{
    const path=join(work,observer?"journal":"standard");
    const args=["test/campaign.mjs",...process.argv.slice(2)];
    if(observer) args.push("--journal");
    const env={...process.env,TRACE:path,YEARS:String(years)};
    if(observer) env.EXPECT=join(work,"standard");
    const result=spawnSync(process.execPath,args,{env,stdio:"inherit",timeout:6*60*60*1000,killSignal:"SIGKILL"});
    if(result.error) throw result.error;
    if(result.signal) throw Error("campaign stopped by "+result.signal);
    if(result.status!==0) process.exitCode=1;
    const raw=readFileSync(path,"utf8");
    assert.equal(raw.trim().split("\n").length,years*12+1,"partial campaign");
    return raw;
  };
  const ordinary=trace(false);
  assert(ordinary===trace(true),"journal changed game state");
  console.log("Journal parity",years*12+1,"identical checkpoints. Child status retained.");
} finally {rmSync(work,{recursive:true,force:true});}
