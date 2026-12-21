// Run every gate even when an earlier one fails. Build each engine once.
// A child timeout or signal is a failed check. No partial run counts as green.
import {spawn} from "node:child_process";
import {typedDir} from "./rs-engine.mjs";
import {qaDir} from "./qa-engine.mjs";
import {fileURLToPath} from "node:url";

const cwd=fileURLToPath(new URL("../",import.meta.url));
const jobs=[
  ["controls"],["journal-check",{BW_SIZE:"hamlet"}],["settlements"],["owner-contracts"],["career-stress"],["desktop-resume",{BW_SIZE:"hamlet"}],["conserve"],
  ["extleak",{SEEDS:"550991,12007",HZ:"300"}],
  ["city-accept",{CITY_SEEDS:"1"}],
  ["invariants",{HORIZON:"120",SEEDS:"1"}],
  ["vehicles"],["town-identity"],["native-gameplay"],["purchase-terms"],["tax-cutoff"],["fund-principal"],["listing-delivery"],["opening-vacancy"]
];
if(process.argv.includes("--quick")) jobs.splice(6);
const env={...process.env,RS_TYPED:typedDir(),RS_QA:qaDir()};
for(const k of ["SEEDS","HZ","HORIZON","YEARS","CONSERVE_CHILD","BW_SEED"]) delete env[k];
const failures=[];
const timeout=Number(process.env.GATE_TIMEOUT_MS??6*60*60*1000);
if(!Number.isSafeInteger(timeout)||timeout<1||timeout>2147483647) throw Error("invalid GATE_TIMEOUT_MS");
const workers=Number(process.env.GATE_JOBS??1);
if(!Number.isSafeInteger(workers)||workers<1) throw Error("invalid GATE_JOBS");
async function worker(){
  while(jobs.length){
    const [name,opts]=jobs.shift(), start=performance.now();
    const status=await new Promise((resolve,reject)=>{
      const child=spawn(process.execPath,["test/"+name+".mjs"],{cwd,env:{...env,...opts},stdio:"inherit",timeout,killSignal:"SIGKILL"});
      child.on("error",reject);
      child.on("exit",(code,signal)=>resolve(code??signal??1));
    });
    console.log(name,"exit",status,((performance.now()-start)/1000).toFixed(1)+"s");
    if(status!==0) failures.push(name);
  }
}
await Promise.all(Array.from({length:Math.min(workers,jobs.length)},worker));
if(failures.length){console.error("failed checks",failures);process.exitCode=1;}
