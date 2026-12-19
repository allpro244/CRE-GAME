// BW_SIZE=hamlet BW_SEED=22 YEARS=30 node test/campaign.mjs
// One process per city, to isolate Rust's held game and the lot table.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync,writeFileSync} from "node:fs";
import {harnessEngine} from "./rs-engine.mjs";
import {loadCity,appWhere} from "./city.mjs";
import {audit,coverage} from "./month-audit.mjs";

process.env.BW_SIZE ??= "hamlet";
process.env.BW_SEED ??= "22";
const seed=Number(process.env.BW_SEED), months=Number(process.env.YEARS??30)*12;
assert(Number.isInteger(seed) && seed>0 && seed<=0xffffffff && Number.isSafeInteger(months) && months>0);
import {qaEngine} from "./qa-engine.mjs";
import {observe,distributionChecks} from "./journal.mjs";
const journal=process.argv.includes("--journal");
const E=journal?await qaEngine():await harnessEngine();
let postings=0;
const city=loadCity(0,E.normalizeParcels);
const {parcels:P,bbls:B,adjacency:A}=city;
// Keep the earlier competitor experiment reproducible. Desktop setup
// additionally passes lot count and the preset to size the capital market.
const desktop=process.argv.includes("--desktop-setup");
if(desktop && process.env.WHERE==="0") throw Error("desktop setup requires the map preset");
let g=E.firstListings(E.newGame(seed,P,20_000_000,{inherit:4},desktop?appWhere(city):undefined),P,B);
assert.equal(Object.keys(g.holdings).length,4);
const c={months:0,loans:0,projects:0,trades:0,rivals:0,banks:0}, seen=new Map();
const ref=process.env.EXPECT && readFileSync(process.env.EXPECT,"utf8").trim().split("\n");
if(ref) assert.equal(ref.length,months+1);
const hashes=[];
let differences=0;
for(let i=0;i<=months;i++){
  const prev=i?g:null;
  if(i && journal){
    const {value,legs}=observe(E,seed+"/"+i,()=>E.advanceMonth(g,P,B,A));
    assert(legs.length,"empty journal at "+i);
    distributionChecks(legs);
    postings+=legs.length;
    g=value;
  } else if(i) g=E.advanceMonth(g,P,B,A);
  assert.equal(g.month,i,`seed ${seed} clock at M${i}`);
  const line=i+" "+createHash("sha256").update(E.heldText()).digest("hex");
  hashes.push(line);
  if(ref && ref[i]!==line && !differences++) console.error("first divergence",seed,line,ref[i]);
  for(const e of audit(g,prev,P)) if(!seen.has(e)) seen.set(e,i);
  c.months=i; c.loans+=Object.keys(g.cityLoans??{}).length; c.projects+=g.cityJobs?.length??0;
  c.trades+=(g.comps??[]).filter(t=>t.m===i && i>0).length;
  c.rivals+=g.rivals.filter(r=>r.failedM==null).length; c.banks+=g.lenders.length;
}
if(process.env.TRACE) writeFileSync(process.env.TRACE,hashes.join("\n")+"\n",{flag:"wx"});
console.log(JSON.stringify({seed,desktop,size:city.size,...c,postings,differences,first:[...seen]}));
assert.equal(differences,0);
coverage(c);
assert.equal(seen.size,0,"campaign invariant violations");
