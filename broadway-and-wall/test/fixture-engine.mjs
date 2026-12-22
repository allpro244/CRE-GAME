// THE ENGINE FOR A TEST THAT BUILDS ITS OWN SITUATION: the QA build with every engine function a test needs by name,
// the ones the page calls (src/iface/gen) and the internal ones (test/qa/<subject>.rs and .mjs, one place each).
// The state is handed to Rust again before every call, so a test can edit it by hand between calls; wrap a long run of
// reads in `E.reading(g, () => ...)` to hand it over once.
import {creditEngine} from "./credit-engine.mjs";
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
  const read=(name,key="",...args)=>E.qaRead(name,key,...args);
  const G={talks,selling,firms,funds,holders,loans,credit,ground,leasing,tenants,town,dev,market,economy},first=G[process.env.QA_FIRST];   // WIP: one group's own answers win
  for(const group of [...Object.values(G),...(first?[first]:[])]) Object.assign(E,group(E,{read,sync:E.sync,step:E.step}));
  return E;
}
