// QA readers and steps: funds, pools, partners and firms' deeds. Linked only into the QA build (test/qa.rs).
use super::*;
use engine_rs::state::types::{DeedLedger,DeedResult,ListingCond,ParcelRecord,Rival,RivalJvsEntry};

/// The firm a test handed over, at its place in the state: its id, or its whole row when the test edited a copy or made
/// the firm up (the row takes the place of the state's own, or joins the street, for that one read).
fn with_firm<R>(s:&GameState,v:&Value,f:impl FnOnce(&GameState,usize)->R)->R {
    if let Some(id)=v.as_str() { return f(s,at(s,id)); }
    let r:Rival=serde_json::from_value(v.clone()).expect("a firm's row");
    let mut g=s.clone();
    let i=match g.rivals.iter().position(|x|x.id==r.id) { Some(i)=>{g.rivals[i]=r;i}, None=>{g.rivals.push(r);g.rivals.len()-1} };
    f(&g,i)
}
fn at(s:&GameState,id:&str)->usize { s.rivals.iter().position(|r|r.id==id).unwrap_or_else(||panic!("no firm {id}")) }
fn grade(v:&Value)->Option<&'static str> { v.as_str().map(|g|ListingCond::from_js(g).expect("a grade").as_str()) }
fn f(v:&Value)->f64 { v.as_f64().expect("a number") }
fn nums(v:&Value)->Vec<f64> { serde_json::from_value(v.clone()).expect("numbers") }
/// A number as it is: JSON has no infinity and would read it back as nothing.
fn num(x:f64)->Value { if x.is_finite() {json!(x)} else {json!(if x.is_nan() {"NaN"} else if x>0.0 {"Infinity"} else {"-Infinity"})} }
/// A read on the town as it stands: the land price, the lots resolved, a lot's schemes.
fn town<R>(s:&GameState,key:&str,f:impl for<'l> FnOnce(&value::LandPx,room::Recs,&dyn Fn(&ParcelRecord)->Option<firmplans::Lot<'l>>,&ParcelRecord)->R)->R {
    lots::with_parcels(|p|{
        let t=maturities::Town::new(s,p);
        let rec=t.rec(s,key).expect("a lot in the town");
        t.read(s,|lp,recs,lot_for|f(lp,recs,lot_for,&rec))
    })
}
/// A deed's view as the test described it: its reference price and grade ({p, cond}).
fn view(s:&GameState,lp:&value::LandPx,rec:&ParcelRecord,key:&str,v:&Value)->Option<dealview::DealView> {
    dealview::deal_view(s,lp,rec,key,f(&v["p"]),grade(&v["cond"]),None,false,false,false,false)
}
fn evidence(rows:&Value)->Vec<room::Ev> {
    rows.as_array().expect("evidence").iter().map(|e|room::Ev{m:f(&e["m"]),ev:f(&e["ev"]),size:f(&e["size"]),investor:e["investor"]==true}).collect()
}

/// A read of the held state, or None when this module has no reader of that name.
pub fn read(name:&str,key:&str,a:&Value,s:&GameState)->Option<Result<Value,String>> {
    let name=name.strip_prefix("funds:")?;
    Some(Ok(match name {
        // ── the engine's tables ──
        "capitalRow"=>json!({"life":tables::get(tables::CAPITAL_LIFE,key).filter(|x|!x.is_empty()),"ltv":tables::get(tables::CAPITAL_LTV,key),
            "hold":tables::get(tables::CAPITAL_HOLD,key).filter(|x|!x.is_empty()),"premium":tables::get(tables::CAPITAL_PREMIUM,key),
            "basis":tables::get(tables::CAPITAL_BASIS,key),"build":tables::get(tables::CAPITAL_BUILD,key),"plans":tables::get(tables::CAPITAL_PLANS,key),
            "land":tables::get(tables::CAPITAL_LAND,key),"worn":tables::get(tables::CAPITAL_WORN,key),"pool":tables::get(tables::CAPITAL_POOL,key)}),
        "ownPools"=>json!(tables::OWN_POOLS.iter().map(|(c,ids)|(c.to_string(),json!(ids))).collect::<serde_json::Map<_,_>>()),
        "bandTerms"=>json!(tables::BAND_HURDLES.iter().map(|(b,h)|(b.to_string(),json!({"hurdles":h,"promotes":tables::get(tables::BAND_PROMOTES,b),
            "perOwn":tables::get(tables::BAND_PER_OWN,b)}))).collect::<serde_json::Map<_,_>>()),
        // ── a firm's clock, money and leverage ──
        "sourceOf"=>json!(mind::source_of(&serde_json::from_value(a[0].clone()).expect("a firm's row"))),
        "rows"=>with_firm(s,&a[0],|g,i|json!(firmbills::rows_of(g,&g.rivals[i].id).iter().map(|x|&x.bbl).collect::<Vec<_>>())),
        "hasRow"=>with_firm(s,&a[0],|g,i|json!(workout::row_on(g,&g.rivals[i].id,key).is_some())),
        "horizon"=>with_firm(s,&a[0],|g,i|mind::horizon_of(g,&g.rivals[i],key)),
        "deedEnd"=>with_firm(s,&a[0],|g,i|json!([team::deed_end_m(g,&g.rivals[i],key)])),
        "fundVintage"=>with_firm(s,&a[0],|g,i|json!(bidder::fund_vintage_m(g,&g.rivals[i]))),
        "execSell"=>json!(position::exec_sell_m()),
        "dealLtvCap"=>with_firm(s,&a[0],|g,i|json!(room::deal_ltv_cap(g,&g.rivals[i]))),
        "sponsorShare"=>with_firm(s,&a[0],|g,i|json!(room::sponsor_share_of(g,&g.rivals[i]))),
        // the year's pool, struck if it is not: the one thing the engine writes for it
        "investorPool"=>json!(investors::investor_pool(&mut s.clone())),
        "dealPartners"=>with_firm(s,&a[0],|g,i|{
            let d=investors::deal_partners(&mut g.clone(),i,f(&a[1]),f(&a[2]));
            json!({"g":d.g,"g0":d.g0,"lp":d.lp,"pitch":d.pitch,"short":d.short,"sources":d.sources.iter().map(|(id,left)|json!({"id":id,"left":left})).collect::<Vec<_>>()})
        }),
        // ── a record, what it is judged on and what it is worth ──
        "lpNetIrr"=>num(claimjob::lp_net_irr(f(&a[0]),f(&a[1]),&nums(&a[2]),&nums(&a[3]))),
        "outcomeEvidence"=>num(room::outcome_evidence(a[0].as_f64(),a[1].as_f64(),f(&a[2]))),
        "rivalEvidence"=>with_firm(s,&a[0],|g,i|json!(room::rival_evidence(g,&g.rivals[i]).iter()
            .map(|e|json!({"m":e.m,"ev":e.ev,"size":e.size,"investor":e.investor})).collect::<Vec<_>>())),
        "inheritRecord"=>with_firm(s,&a[0],|g,i|json!(firmentry::inherit_record(g,&g.rivals[i],f(&a[1])))),
        "scoreOf"=>{let (score,n,deals,inv)=room::score_of(&evidence(&a[0]),f(&a[1]));json!({"score":score,"n":n,"deals":deals,"investorDeals":inv})},
        // the firm's row after the engine has written a deal's end, or taken a deed's papers, on it
        "noteRealised"=>{
            let mut r:Rival=serde_json::from_value(a[0].clone()).expect("a firm's row");
            let jv:Option<RivalJvsEntry>=serde_json::from_value(a[1].clone()).expect("a deal's partners");
            let deed:Option<DeedResult>=serde_json::from_value(a[5].clone()).expect("a deed's result");
            firmops::note_realised(s.month.0,&mut r,jv.as_ref(),f(&a[2]),f(&a[3]),a[4]==true,deed);
            json!(r)
        },
        "forgetDeed"=>{let mut r:Rival=serde_json::from_value(a[0].clone()).expect("a firm's row");firmops::forget_deed(None,&mut r,key);json!(r)},
        "ledgerResult"=>{let l:DeedLedger=serde_json::from_value(a[0].clone()).expect("a deed's ledger");json!([firmops::ledger_result(&l,f(&a[1]))])},
        // ── credibility, from lists and from sums ──
        "credibilityK"=>{
            let groups=a[0].as_array().unwrap().iter().map(|g|(nums(&g["x"]),nums(&g["w"]))).collect::<Vec<_>>();
            let c=beliefs::credibility_k(&groups);
            json!({"k":num(c.k),"v":num(c.v),"Z":groups.iter().map(|g|num(beliefs::cred_weight(g.1.iter().sum(),c.k))).collect::<Vec<_>>()})
        },
        "credibilityFromSums"=>{
            let c=beliefs::credibility_from_sums(&a[0].as_array().unwrap().iter().map(|g|beliefs::CredSums{n:f(&g["n"]),sx:f(&g["sx"]),sxx:f(&g["sxx"])}).collect::<Vec<_>>());
            json!({"k":num(c.k),"Z":c.z.into_iter().map(num).collect::<Vec<_>>()})
        },
        // ── a deed: what it conveys, what keeping it is worth, its owner's terms ──
        "conveyed"=>town(s,key,|lp,_,_,rec|{
            let (v,h)=appraise::conveyed_deed(s,lp,rec,a[0]==true,grade(&a[1]));
            json!({"value":v,"vessel":{"bbl":key,"tenants":h.tenants,"condition":h.condition,"condIdx":h.cond_idx,"occ":h.occ,"resRentPsf":h.res_rent_psf}})
        }),
        "conveyedValue"=>town(s,key,|lp,_,_,rec|json!(appraise::conveyed_value(s,lp,rec,a[0]==true,grade(&a[1])))),
        "hasView"=>town(s,key,|lp,_,_,rec|json!(view(s,lp,rec,key,&a[0]).is_some())),
        "firmLimit"=>with_firm(s,&a[0],|g,i|town(g,key,|lp,recs,lot_for,rec|{
            let v=if a[1].is_null() {None} else {view(g,lp,rec,key,&a[1])};
            let o=&a[2];
            let opts=firmplans::PlanOpts{owner:o["owner"]==true,income:o["income"]==true,held_m:o["heldM"].as_f64(),end_m:o["endM"].as_f64(),exit_px:o["exitPx"].as_f64()};
            let lot=if a[3]==true {lot_for(rec)} else {None};
            json!([firmplans::firm_limit(g,lp,recs,&g.rivals[i],rec,v.as_ref(),&opts,lot.as_ref()).map(|l|json!({"max":l.max,"plan":{"plan":l.plan.plan,"value":l.plan.value}}))])
        })),
        "sellerTerms"=>with_firm(s,&a[0],|g,i|town(g,key,|lp,recs,lot_for,rec|{
            let why=match a[2].as_str() {Some("duress")=>seller::SaleWhy::Duress,Some("forced")=>seller::SaleWhy::Forced,Some("voluntary")=>seller::SaleWhy::Voluntary,x=>panic!("no such sale {x:?}")};
            let lot=lot_for(rec);
            let t=seller::seller_terms(g,lp,recs,&g.rivals[i],rec,key,f(&a[1]),why,grade(&a[3]),lot.as_ref());
            json!({"reserve":t.reserve,"ask":t.ask,"inUse":t.in_use,"read":t.read})
        })),
        "voluntaryTerms"=>with_firm(s,&a[0],|g,i|town(g,key,|lp,recs,lot_for,rec|{
            let lot=lot_for(rec);
            let (reserve,ask)=seller::voluntary_terms(g,lp,recs,&g.rivals[i],rec,key,f(&a[1]),lot.as_ref());
            json!({"reserve":reserve,"ask":ask})
        })),
        "gainsTax"=>with_firm(s,&a[0],|g,i|town(g,key,|lp,_,_,rec|json!(seller::gains_tax_on(g,lp,&g.rivals[i],key,Some(rec),f(&a[1]))))),
        "reviewSince"=>with_firm(s,&a[0],|g,i|json!(rivalsmonth::review_since(g,&g.rivals[i],key))),
        "sellerEvent"=>with_firm(s,&a[0],|g,i|lots::with_parcels(|p|{
            let rec=maturities::Town::new(g,p).rec(g,key).expect("a lot in the town");
            json!(rivalsmonth::seller_event(&mut g.clone(),p,i,&rec,key))
        })),
        "transferTaxRate"=>json!(firmplans::transfer_tax_rate(s)),
        // ── a sale under duress ──
        "duressOffer"=>with_firm(s,&a[0],|g,i|town(g,key,|lp,recs,lot_for,rec|{
            let r=&g.rivals[i];
            let o=seller::duress_offer(g,lp,recs,r,key,rec,a[1]==true,lot_for);
            json!({"v":o.v,"heard":o.heard,"desperate":o.desperate,"quietAsk":o.quiet_ask,"credible":o.credible,"rings":o.rings,"why":o.why,"route":o.route,"price":o.price,
                "net":seller::disposal_net(g,lp,r,key,Some(rec),o.price)})
        })),
        "duressReserve"=>with_firm(s,&a[0],|g,i|town(g,key,|lp,_,_,rec|json!(seller::duress_reserve(g,lp,&g.rivals[i],key,f(&a[1]),Some(rec))))),
        "routeSaleNet"=>json!(seller::route_sale_net(f(&a[0]),s)),
        _=>return None
    }))
}

/// One engine step on the caller's copy of the state.
pub fn step(name:&str,key:&str,a:&Value,g:&mut GameState)->Option<Result<Value,String>> {
    let name=name.strip_prefix("funds:")?;
    Some(Ok(match name {
        "startFundClock"=>{let i=at(g,key);firmentry::start_fund_clock(g,i);Value::Null},
        "syncDebt"=>{let i=at(g,key);rivaldebt::sync_debt(g,i);Value::Null},
        "tickRivals"=>lots::with_parcels(|p|{rivalsmonth::tick_rivals(g,p);Value::Null}),
        "takePrivateApproach"=>lots::with_parcels(|p|{takeprivate::tick_take_private_approach(g,p);Value::Null}),
        // the deeds the window takes for its own, after those the caller already had
        "maturityWindow"=>lots::with_parcels(|p|{
            let (i,t)=(at(g,key),maturities::Town::new(g,p));
            let mut own:Vec<String>=serde_json::from_value(a[0].clone()).expect("deeds");
            firmdebt::maturity_window(g,&t,i,&mut own);
            json!(own)
        }),
        "marketAssetToRaise"=>lots::with_parcels(|p|{let (i,t)=(at(g,key),maturities::Town::new(g,p));json!(stress::market_asset_to_raise(g,&t,i,f(&a[0])))}),
        "deedInLieu"=>lots::with_parcels(|p|{let (i,t)=(at(g,key),maturities::Town::new(g,p));json!(maturities::deed_in_lieu(g,&t,i,a[0].as_str().unwrap(),a[1].as_str()))}),
        _=>return None
    }))
}
