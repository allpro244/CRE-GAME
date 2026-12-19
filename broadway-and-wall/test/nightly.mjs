// No early exit on an unrelated failure. Keep the three page build steps
// together so an old bundle cannot be mistaken for a successful rebuild.
import {spawnSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {typedDir} from "./rs-engine.mjs";
import {qaDir} from "./qa-engine.mjs";

const suites=JSON.parse(readFileSync(new URL("./suites.json",import.meta.url)));
const suite=suites[process.argv[2]];
if (!suite?.length) throw Error("unknown or empty suite");
const env={...process.env,RS_TYPED:typedDir(),RS_QA:qaDir()};
const failed=[];
const count=Number(process.env.NIGHTLY_COUNT??1);
const index=Number(process.env.NIGHTLY_SHARD??0);
if(!Number.isSafeInteger(count)||count<1||count>suite.length||
   !Number.isSafeInteger(index)||index<0||index>=count) throw Error("invalid nightly shard");
const selected=suite.filter((_,i)=>i%count===index);
console.log(process.argv[2],"shard",index+1,"of",count,selected.length,"commands out of",suite.length);
for(const cmd of selected){
  const start=performance.now();
  const result=spawnSync(cmd,{shell:true,stdio:"inherit",env});
  const status=result.status??result.signal??String(result.error);
  console.log(cmd,"exit",status,((performance.now()-start)/1000).toFixed(1)+"s");
  if(status!==0) failed.push({cmd,status});
}
if(failed.length){
  console.error("Nightly failures",JSON.stringify(failed));
  process.exitCode=1;
}
