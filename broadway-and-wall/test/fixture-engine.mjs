// THE ENGINE FOR A TEST THAT BUILDS ITS OWN SITUATION: the QA build with every engine function a test needs by name,
// the ones the page calls (src/iface/gen) and the internal ones (test/qa/<subject>.rs and .mjs). Each name has one
// answer, in the module of its subject: a second one is an error here. What several modules need is in test/qa/shared.*.
// The state is handed to Rust again before every call, so a test can edit it by hand between calls; wrap a long run of
// reads in `E.reading(g, () => ...)` to hand it over once.
import {creditEngine} from "./credit-engine.mjs";
import {readerOf} from "./qa/shared.mjs";
import talks from "./qa/talks.mjs";
import selling from "./qa/selling.mjs";
import firms from "./qa/firms.mjs";
import funds from "./qa/funds.mjs";
import holders from "./qa/holders.mjs";
import loans from "./qa/loans.mjs";
import credit from "./qa/credit.mjs";
import ground from "./qa/ground.mjs";
import leasing from "./qa/leasing.mjs";
import tenants from "./qa/tenants.mjs";
import town from "./qa/town.mjs";
import dev from "./qa/dev.mjs";
import market from "./qa/market.mjs";
import economy from "./qa/economy.mjs";

export async function fixtureEngine(){
  const E=await creditEngine({rehold:true});
  const SUBJECTS={talks,selling,firms,funds,holders,loans,credit,ground,leasing,tenants,town,dev,market,economy};
  const from=new Map(Object.keys(E).map(name=>[name,"credit-engine.mjs, or an engine under it"]));
  for(const [subject,adapters] of Object.entries(SUBJECTS)){
    const step=(g,name,key="",...args)=>E.step(g,`${subject}.${name}`,key,...args);
    const answers=Object.getOwnPropertyDescriptors(adapters(E,{read:readerOf(E,subject),sync:E.sync,step}));
    for(const name of Object.keys(answers)){
      if(from.has(name)) throw Error(`E.${name} is answered twice: by qa/${subject}.mjs and by ${from.get(name)}`);
      from.set(name,`qa/${subject}.mjs`);
    }
    Object.defineProperties(E,answers);
  }
  return E;
}
