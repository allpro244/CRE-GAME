import { readFileSync } from "node:fs";
import {parsed,replacer} from "./rs-engine.mjs";
// Disposable fixture operations. Production wrappers return new states. Older
// contract tests also exercise single steps and keep references into the state.
import {qaEngine} from "./qa-engine.mjs";
import {checkInvariants} from "./state-checks.mjs";

/** Write `next` into `into` and keep the objects a test already holds: a firm, a deed or a loan it picked before the
 * step is the same object after it, as when the TypeScript engine edited the state in place. Rows are matched by id. */
export function patch(into,next){
  const id=x=>x&&typeof x==="object"?x.id??x.bbl??null:null;
  const merge=(a,b)=>a&&b&&typeof a==="object"&&typeof b==="object"&&!ArrayBuffer.isView(a)&&!ArrayBuffer.isView(b)&&Array.isArray(a)===Array.isArray(b)?patch(a,b):b;
  if(Array.isArray(into)){
    const ids=into.map(id), keyed=ids.every(x=>x!=null)&&new Set(ids).size===ids.length;
    const old=keyed?new Map(into.map((x,i)=>[ids[i],x])):null;
    const rows=next.map((x,i)=>old?merge(old.get(id(x)),x):merge(into[i],x));
    into.length=0; into.push(...rows);
    return into;
  }
  for(const k of Object.keys(into)) if(!(k in next)) delete into[k];
  for(const k of Object.keys(next)) into[k]=merge(into[k],next[k]);
  return into;
}

export async function creditEngine(options){
  const E=await qaEngine(options);
  const tables=readFileSync(new URL("../engine-rs/src/month/tables.rs",import.meta.url),"utf8");
  E.INCOME_TAX_RATE=Number(tables.match(/pub const INCOME_TAX_RATE: f64 = ([0-9.]+);/)?.[1]);
  if(!Number.isFinite(E.INCOME_TAX_RATE)) throw Error("missing income tax rate");
  function sync(g){ E.touched(g); E.hold(g); }
  function step(g,name,key="",...args){
    sync(g);
    const [next,v]=parsed(E.rs.qa_step(name,key,JSON.stringify(args,replacer)));
    patch(g,next);
    E.touched(g);
    return v;
  }
  let terms;
  for(const name of ["FUND_GP_COINVEST","FUND_INVEST_M","FUND_BORROW_CAP","RING_RAMP","SUCCESSOR_DRY_SHARE"])
    Object.defineProperty(E,name,{get(){terms??=E.qaRead("fundTerms");return terms[name];}});
  const cap=f=>Math.round(E.FUND_BORROW_CAP*f.size);
  const court=name=>(g,p,rec,b,mark,claim)=>{
    E.checkpoint(g);
    return E.qaRead(name,b,mark,claim);
  };
  Object.assign(E,{
    playerEvidence:g=>{sync(g);return E.reputationNow(g).evidence;},
    bankOf:g=>{const live=g.lenders.filter(l=>l.failedM==null&&l.kind!=="conduit");return live.find(l=>l.id===g.bankId)??live[0];},
    checkInvariants:(g,p,prev)=>checkInvariants(E,g,p,prev),
    saleTaxQuote:(h,price,g)=>{if(g)sync(g);return E.qaRead("tax",h.bbl,price,h);},
    depositsOn:h=>E.qaRead("deposits","",h),
    fundDeployment:(f,m)=>E.qaRead("fundRead","deployed",f,m),
    successorBar:(f,m)=>E.qaRead("fundRead","successor",f,m)[0],
    poolLeft:(g,id)=>{sync(g);return E.qaRead("poolLeft",id);},
    openSources:(g,band,ff)=>{
      if(g.reputation?.band!==band || E.ffAvailable(g)!==ff) throw Error("source inputs do not match the sponsor");
      sync(g);return E.qaRead("playerSources").map(([id,left])=>({id,left}));
    },
    ffNetwork:g=>g.ffNetwork??{cap:Math.max(0,Math.round(g.nwHistory[0]))},
    raiseLegalCost:(g,target)=>{sync(g);return E.qaRead("legalCost","",target);},
    totalLiquidity:g=>g.cash+(g.fund?.cash??0),
    moveDeposit:(g,deed,amount)=>step(g,"moveDeposit","",amount,deed.fundOwned),
    pnlYear:g=>g.pnl?.find(y=>y.yr===Math.floor(g.month/12))??{intInc:0},
    locRate:g=>{sync(g);return E.qaRead("locRate");},
    lpWouldEndPeriod:(f,m)=>E.qaRead("fundRead","lpWouldEndPeriod",f,m),
    waterfall:(f,d)=>E.qaRead("fundRead","waterfall",f,d),
    gpCapitalShare:f=>E.qaRead("fundRead","gpCapitalShare",f),
    chargeFundEquity:(g,d)=>step(g,"purchaseEquity","",d),
    settleEstate:(g,id)=>step(g,"settleEstate",id),
    applyDistribute:(g,d)=>step(g,"applyDistribute","",d),
    logBooks:(g,cat,d,b)=>step(g,"logBooks",cat,d,b),
    migrateSaveState:g=>{step(g,"loadSave");return g;},
    deployRamp:(g,r)=>{sync(g);return E.qaRead("deployRamp","",r);},
    packageCanClose:(g,p,r,bb,d)=>{sync(g);return E.qaRead("package","",r,bb,d);},
    rivalCanClose:(g,p,r,rec,price,_distress=false,bound=false)=>{sync(g);return E.qaRead("canClose",rec.bbl,r,price,bound);},
    mixesVehicles:(g,bb)=>{sync(g);return E.qaRead("mixes","",bb);},
    onFundBook:(g,b)=>{sync(g);return E.qaRead("onFund",b);},
    chungSlope:(n=1)=>E.qaRead("chungSlope","",n),
    downsFlow:n=>E.qaRead("downsFlow","",n),
    proRataFill:(...args)=>E.qaRead("proRata","",...args).map(row=>Object.fromEntries(row)),
    recordReturn:(r,m)=>E.qaRead("returns","record",[r],r.record.cm,m)[0]??undefined,
    streetReturn:(s,m)=>E.qaRead("returns","street",s.rivals,s.month,m)[0]??undefined,
    trailingReturn:r=>E.qaRead("returns","trailing",[r],r.record.cm)[0]??undefined,
    coreFlowFactors:rows=>new Map(E.qaRead("returns","factors",rows.map(x=>x.r),Math.max(...rows.map(x=>x.r.record.cm)),rows.map(x=>x.built)).map(([i,v])=>[rows[i].r,v])),

    /** one draw on a random stream of `g` */
    rng(g,channel="econ"){
      const [u,rng,streams]=E.qaRead("draw",channel,g.seed,g.rng,g.streams);
      g.rng=rng;if(streams) g.streams=streams;E.touched(g);
      return u;
    },

    livingRivals:g=>g.rivals.filter(r=>r.failedM==null),
    lenderByName:(g,name)=>g.lenders.find(l=>l.name===name),
    productById:id=>E.PRODUCTS.find(p=>p.id===id),
    fundAdvanceCap:cap,
    fundAdvanceRoom:f=>Math.max(0,cap(f)-(f.gpAdvance??0)),
    gpInterestInFund:(f,nav)=>E.qaRead("gpClaim","",nav,f),
    vehiclePay:(g,amt,kind)=>step(g,"vehiclePay",kind,amt),
    openWorkout:(g,b,cause,cure,junior=false)=>step(g,"openWorkout",b,cure,cause,junior),
    courthouseBid:court("court"),foreclosureSale:court("foreclosure"),
    mezzPayoff:(g,b,m)=>{sync(g);return E.qaRead("mezz",b,m,g.holdings[b]);}
  });
  for (const name of ["updateReputation","settleFund","tickPortfolio","tickFund","tickLenders","tickReceivership","windDownFund","tickFacility"])
    E[name]=g=>step(g,name);
  // Explicitly reload handwritten fixture edits before a state transition.
  for(const name of ["callFundCapital","ffAvailable","fundRaiseQuote","executePurchase","advanceMonth","advanceQuarter","refinance","paydownLoan","respondLOI","netWorth","locLimit","locAvailable","cashSplit","raiseFund","acceptSaleOffer","acceptPortfolioBid","listPortfolio","listForSale","distributeFund","fundReserve","portfolioSettlement","portfolioQuote","saleProceedsToSeller"]){
    const run=E[name];
    E[name]=(g,...args)=>{E.touched(g);return run(g,...args);};
  }
  return Object.assign(E,{sync,step});
}
