// Each mutation lives only on a fresh clone. Require the exact detector.
import assert from "node:assert/strict";
import {audit,coverage} from "./month-audit.mjs";
import {cashBreak,residual,ledgerTotal} from "./ledger.mjs";
import {findings} from "../tools/rust-scan.mjs";

const parcels={A:{},B:{}};
const g={month:1,cash:10,holdings:{A:{bbl:"A",occ:1,apprV:40}},rivals:[
  {id:"r",bbls:["B"],cash:40,debt:30},{id:"q",bbls:[],cash:10,debt:0}],
  cityLoans:{B:{bbl:"B",balance:20,obligorId:"r"}},
  cityJobs:[{bbl:"B",sf:10,firmId:"r",debt:10,deliverM:2}],
  lenders:[{name:"bank",book:1200,namedOnly:true,namedBook:1200,namedDefault:0,bookYield:5,capital:5,netIncomeYr:3,incYr:{interest:5,funding:1,opex:1,tax:0,losses:0}}],
  fund:{flows:{call:50,purchase:-20},cash:30},built:{C:{bldgArea:10}},cityBuilt:["C"]};
const prev={...g,month:0,lenders:[{...g.lenders[0],netIncomeYr:0,incYr:{interest:0,funding:0,opex:0,tax:0,losses:0}}]};
assert.deepEqual(audit(g,prev,parcels),[]);
for(const [reason,mutate] of [
  ["named loan book",x=>Object.assign(x.lenders[0],{namedOnly:true,namedBook:10})],
  ["owner loan",x=>x.streetLoans={C:{holderId:"h",balance:-1}}],
  ["bank funding",x=>x.lenders[0].dep={total:NaN}],
  ["rival valuation",x=>x.rivals[0].marks={B:{v:-1}}],
  ["missing sponsor deed",x=>x.rivals[0].bbls=[]],
  ["past due project",x=>{x.month=3;}],
  ["duplicate title",x=>x.rivals[0].bbls.push("A")],
  ["mortgage owner",x=>x.cityLoans.B.obligorId="q"],
  ["debt reconciliation",x=>delete x.cityLoans.B],
  ["construction sponsor",x=>{x.rivals[0].bbls=[];x.rivals[1].bbls=["B"];}],
  ["missing receiver frame",x=>{x.cityJobs[0].orphaned=true;x.listings=[{bbl:"B",receiverFor:"r"}];}],
  ["occupancy",x=>x.holdings.A.occ=1.01],
  ["clock",x=>x.month=0],
  ["bank coupon",x=>{x.lenders[0].incYr.interest+=5;x.lenders[0].netIncomeYr+=5;}],
  ["bank income",x=>x.lenders[0].incYr.interest*=2],
  ["fund cash",x=>x.fund.cash+=1000000],
  ["valuation apprV",x=>x.holdings.A.apprV=NaN],
  ["valuation apprV",x=>x.holdings.A.apprV=-1],
  ["building area",x=>x.built.C.bldgArea=-1],
  ["duplicate building",x=>x.cityBuilt.push("C")],
  ["missing building",x=>delete x.built.C],
  ["rival cash",x=>x.rivals[0].cash=Infinity]
]){
  const x=structuredClone(g);
  mutate(x);
  const hits=audit(x,prev,parcels);
  assert(hits.some(h=>h.startsWith(reason+" ")),reason+" missed: "+hits);
  console.log("caught",reason);
}
assert.equal(residual(40,50,10),0);
assert(!cashBreak(residual(40,50,10)));
for(const gap of [0.01,-0.01,1,1000,1000000]) assert(cashBreak(residual(40,50+gap,10)));
console.log("caught cent, dollar, $1,000 and $1M cash errors");
assert.equal(residual(40,1000050,10),1000000);
assert.throws(()=>residual(0,NaN,0),/non-finite/);
const L={bal:{a:-50},slot:{cash:[50],n:1}};
assert.equal(ledgerTotal(L).sum,0);
L.slot.cash[0]+=1000000;
assert.equal(ledgerTotal(L).sum,1000000);
assert.throws(()=>coverage({months:360,projects:1,loans:5,trades:0}),/trades/);
console.log("caught cash gap, nonfinite account, ledger imbalance and empty trade coverage");
assert.deepEqual(findings("// draw(s, x); rent *= 1.77;"),[]);
for(const [kind,source] of Object.entries({coefficient:"rent *= 1.77;",rail:"rent = rent.clamp(1.,10.);",random:"if draw(s, ch) < 0.5 {}",entropy:"rand::random()"})){
  assert(findings(source).some(r=>r.kind===kind));
  console.log("caught",kind);
}

// Exercise the comparison CLI on disposable rows. A drift is reported,
// malformed inputs must stop the comparison instead of dropping a metric.
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
const dir=mkdtempSync(join(tmpdir(),"bw-audit-"));
try{
  const a={seeds:[22,77],scenario:{months:360},rows:{rent:[10,10]}};
  const left=join(dir,"a.json"),right=join(dir,"b.json");
  writeFileSync(left,JSON.stringify(a));
  function compare(d){
    writeFileSync(right,JSON.stringify({...a,...d}));
    return spawnSync(process.execPath,[fileURLToPath(new URL("../tools/baseline-paired.mjs",import.meta.url)),left,right],{encoding:"utf8"});
  }
  assert.match(compare({}).stdout,/up 0\/2/);
  assert.match(compare({rows:{rent:[11,11]}}).stdout,/10\.0%.*up 2\/2/);
  for(const [d,why] of [[{rows:{}},/missing metric/],[{rows:{rent:[null,11]}},/invalid metric/],
     [{seeds:[77,22]},/different seed/],[{scenario:{months:12}},/different city or horizon/]]){
    const result=compare(d);
    assert.equal(result.status,1);assert.match(result.stderr,why);
  }
  console.log("caught rent drift, missing or nonfinite metric, seed order and horizon changes");
} finally { rmSync(dir,{recursive:true,force:true}); }
