// Read-only Rust helpers omitted from the page interface. Keep this build
// separate so a stock RS_TYPED never impersonates a QA build or vice versa.
import { execFileSync } from "node:child_process";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { rsEngine, replacer } from "./rs-engine.mjs";
import { spaceOf } from "./qa/shared.mjs";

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
    try { result = JSON.parse(E.rs.qa_read(name,key,JSON.stringify(args,replacer))); }
    catch (cause) { throw Error(`QA read failed: ${name} parcel ${key}`,{cause}); }
    if (result == null) throw Error("invalid Rust observation " + name + " " + key);
    return result;
  };
  let products;
  Object.defineProperty(E,"PRODUCTS",{get:()=>products ??= read("products")});
  return Object.assign(E,{
    qaRead:read,
    saleTaxQuote:(h,p)=>read("tax",h.bbl,p,h),
    /** The player's deed: the state's own, or where a test edits rows by hand (`rehold`) the lot, the market and the
     * holding as they are handed over. */
    holdingValue:(r,econ,h,month)=>options?.rehold&&econ?read("value","",r,econ,h,month):read("value",r.bbl),
    /** `grade`: that of the firm that sells it, if one does */
    conveyedValue:(g,r,b,distress=false,grade=null)=>{E.hold(g);return read("conveyed",b,!!distress,grade);},
    noiYr:(r,e,c)=>read("noi",r.bbl,c),
    noiAfterTaxYr:(r,e,c,p)=>read("after",r.bbl,c,p),
    genRentRoll(g,r,h){ h.tenants=read("roll",r.bbl,h.condition); },
    residenceVac:(e,k)=>read("vac",k,spaceOf(e)),
    /** `px`: a desk's own prices, or its name */
    liveSpread:(px,cls,el)=>read("spread",cls,px,el),
    addStock(g,k,n){
      E.touched(g); E.checkpoint(g);
      [g.econ.stock,g.econ.darkSf]=read("stock",k,n);
      E.touched(g); E.checkpoint(g);
    }
  });
}
