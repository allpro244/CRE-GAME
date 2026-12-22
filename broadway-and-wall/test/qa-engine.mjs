// Read-only Rust helpers omitted from the page interface. Keep this build
// separate so a stock RS_TYPED never impersonates a QA build or vice versa.
import { execFileSync } from "node:child_process";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { rsEngine } from "./rs-engine.mjs";

export function qaDir() {
  if (process.env.RS_QA) return resolve(process.env.RS_QA);
  const cwd = fileURLToPath(new URL("../engine-rs/", import.meta.url));
  const out = join(cwd, "target/qa/node");
  execFileSync(process.execPath,["../tools/engine-rs.mjs","--typed-state",out,"--qa"],{cwd,stdio:"inherit"});
  return process.env.RS_QA = out;
}

export async function qaEngine(options) {
  const E = await rsEngine(qaDir(), options);
  if (typeof E.rs.qa_read !== "function") throw Error("RS_QA must point to the QA build");
  const read = (name, key="", ...args) => {
    let result;
    try { result = JSON.parse(E.rs.qa_read(name,key,JSON.stringify(args))); }
    catch (cause) { throw Error(`QA read failed: ${name} parcel ${key}`,{cause}); }
    if (result == null) throw Error("invalid Rust observation " + name + " " + key);
    return result;
  };
  let products;
  Object.defineProperty(E,"PRODUCTS",{get:()=>products ??= read("products")});
  return Object.assign(E,{
    qaRead:read,
    saleTaxQuote:(h,p)=>read("tax",h.bbl,p,h),
    holdingValue:r=>read("value",r.bbl),
    conveyedValue:(s,r,b,distress)=>read("conveyed",b,!!distress),
    noiYr:(r,e,c)=>read("noi",r.bbl,c),
    noiAfterTaxYr:(r,e,c,p)=>read("after",r.bbl,c,p),
    genRentRoll(g,r,h){ h.tenants=read("roll",r.bbl,h.condition); },
    residenceVac:(e,k)=>read("vac",k),
    liveSpread:(key,cls)=>read("spread",key,cls),
    addStock(g,k,n){
      E.touched(g); E.checkpoint(g);
      [g.econ.stock,g.econ.darkSf]=read("stock",k,n);
      E.touched(g); E.checkpoint(g);
    }
  });
}
