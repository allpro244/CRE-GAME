// THE TOWN WITH NOBODY PLAYING, ONE ROW A MONTH. The long market checks (rent-anchor, supply-answers, industrial-exit,
// late-densify, vac-tape, cycle-dev) ask different questions of the same centuries, and a century is most of an hour of one core,
// so each is played once per engine build and read again by the next check. The book is keyed by the engine's own bytes,
// the town and the seed: a changed engine or town plays anew.
import {createHash} from "node:crypto";
import {existsSync,mkdirSync,readFileSync,renameSync,writeFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {join} from "node:path";
import {qaDir,qaEngine} from "../qa-engine.mjs";
import {loadCity} from "../city.mjs";
import market from "./market.mjs";
import {readerOf} from "./shared.mjs";

const BOOK=fileURLToPath(new URL("../../engine-rs/target/null-town/",import.meta.url));
const CLASSES=["office","retail","multifamily","industrial"];
const each=f=>Object.fromEntries(CLASSES.map(k=>[k,f(k)]));
const officeWork=j=>!j.orphaned&&(j.mix?.office??(j.use==="office"?1:0))>0;
let E,tables,build;

const row=g=>{
  const e=g.econ, last=e.history?.[e.history.length-1];
  return {m:g.month,cycleDev:e.cycleDev,jobs:e.jobs,cpi:e.cpi,wageIdx:e.wageIdx||1,costIdx:e.costIdx,industComp:e.industComp??1,
    stock:each(k=>e.stock[k]),cityVac:each(k=>e.cityVac?.[k]??null),rentIdx:each(k=>e.rentIdx[k]),
    residenceVac:each(k=>E.residenceVac(e,k)),availability:each(k=>E.availability(e,k)),
    subletOffice:e.sublet?.office??0,structTightOffice:e.structTight?.office??0,pipelineOffice:e.pipeline?.office??0,
    officeWork:(g.cityJobs??[]).some(officeWork),demolished:g.demolished??0,availStamped:last?.q===g.month&&!!last.avail};
};

/** {tables, rows}: rows[0] is the opening, rows[m] the town after m months of `seed`; an insolvent player is refunded and the town goes on. */
export async function nullTown(seed,months,run=0){
  if(!E){
    E=await qaEngine();
    build=createHash("sha1").update(readFileSync(join(qaDir(),"engine_rs_bg.wasm"))).update(readFileSync(fileURLToPath(import.meta.url))).digest("hex");
  }
  const {parcels:P0,adjacency,bbls:B0}=loadCity(run,E.normalizeParcels);
  const file=join(BOOK,createHash("sha1").update(build+seed+JSON.stringify(P0)).digest("hex")+".json");
  if(existsSync(file)){
    const kept=JSON.parse(readFileSync(file,"utf8"));
    if(kept.rows.length>months) return {...kept,rows:kept.rows.slice(0,months+1)};
  }
  const parcels=structuredClone(P0), bbls=[...B0];
  let g=E.firstListings(E.newGame(seed,parcels),parcels,bbls);
  E.hold(g);
  tables??=market(E,{read:readerOf(E,"market")}).marketTables();
  const rows=[row(g)];
  for(let m=0;m<months;m++){
    if(g.gameOver) g={...g,gameOver:null,cash:6e6};
    g=E.advanceMonth(g,parcels,bbls,adjacency);
    rows.push(row(g));
  }
  mkdirSync(BOOK,{recursive:true});
  writeFileSync(`${file}.${process.pid}`,JSON.stringify({seed,tables,rows}));
  renameSync(`${file}.${process.pid}`,file);
  return {tables,rows};
}
