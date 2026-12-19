// Compare independent, completed seed exports after a sharded run. Never
// refresh the historical reference or silently discard missing observations.
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";

const read=f=>JSON.parse(readFileSync(f,"utf8"));
const ref=read(new URL("../BASELINE.json",import.meta.url));
const expected={city:ref.city,citySeed:ref.citySeed,plan:null,months:ref.months,where:true};
const samples=new Map();
const metrics=new Set(Object.keys(ref.metrics));
for(const f of process.argv.slice(2)){
  const {scenario,seeds,rows}=read(f);
  assert.deepEqual(scenario,expected,"unexpected scenario "+f);
  assert(seeds.length>0 && Object.keys(rows).length>0,"empty shard");
  for(const [k,values] of Object.entries(rows)){
    assert(Array.isArray(values) && values.length===seeds.length && values.every(Number.isFinite),"invalid "+k);
    metrics.add(k);
  }
  seeds.forEach((s,i)=>{
    assert(!samples.has(s),"duplicate seed "+s);
    samples.set(s,Object.fromEntries(Object.entries(rows).map(([k,v])=>[k,v[i]])));
  });
}
assert.deepEqual([...samples.keys()].sort(),[...ref.seeds].sort(),"incomplete reference cohort");
console.log("metric\treference\tmeasured\tchange_percent\tstatus");
for(const k of metrics){
  const vals=ref.seeds.map(s=>samples.get(s)[k]).sort((a,b)=>a-b);
  assert(vals.every(Number.isFinite),"missing metric "+k);
  const measured=+vals[Math.floor((vals.length-1)/2)].toFixed(4);
  const old=ref.metrics[k];
  if(old===undefined){console.log([k,"",measured,"","new"].join("\t")); continue;}
  assert(Number.isFinite(old),"invalid reference "+k);
  const d=old===0 ? (measured===0 ? 0 : null) : (measured-old)/Math.abs(old);
  console.log([k,old,measured,d===null?"undefined":(100*d).toFixed(4),d===null||Math.abs(d)>=0.005?"review":"within band"].join("\t"));
}
