// THE ENGINE FOR A LONG MEASURING RUN (tools/shocks, proof, town-mix): the QA build with the reads that sum over a whole
// town in one call (test/qa/shocks.rs). Rust keeps the state from month to month, so nothing crosses unless the tool
// edits it: after an edit in place say E.touched(g). For a test that builds its own situation use fixture-engine.mjs.
import {qaEngine} from "./qa-engine.mjs";
import {patch} from "./credit-engine.mjs";
import {parsed} from "./rs-engine.mjs";
import {readerOf} from "./qa/shared.mjs";
import tenants from "./qa/tenants.mjs";
import shocks from "./qa/shocks.mjs";

export async function measureEngine(){
  const E=await qaEngine();
  const sync=g=>{E.touched(g);E.hold(g);};
  const step=subject=>(g,name,key="",...args)=>{
    sync(g);
    const [next,v]=parsed(E.rs.qa_step(`${subject}.${name}`,key,JSON.stringify(args)));
    patch(g,next);
    E.touched(g);
    return v;
  };
  for(const [subject,group] of Object.entries({tenants,shocks}))
    Object.defineProperties(E,Object.getOwnPropertyDescriptors(group(E,{read:readerOf(E,subject),sync,step:step(subject)})));
  return E;
}
