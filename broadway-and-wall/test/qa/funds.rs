// QA readers and steps: funds, pools, partners and firms' deeds. Linked only into the QA build (test/qa.rs).
use super::*;
use engine_rs::state::types::{DeedLedger,Rival};

fn f(v:&Value)->f64 { v.as_f64().expect("a number") }
fn nums(v:&Value)->Vec<f64> { serde_json::from_value(v.clone()).expect("numbers") }
/// A number as it is: JSON has no infinity and would read it back as nothing.
fn num(x:f64)->Value { if x.is_finite() {json!(x)} else {json!(if x.is_nan() {"NaN"} else if x>0.0 {"Infinity"} else {"-Infinity"})} }

/// A read of the held state, or None when this module has no reader of that name.
pub fn read(name:&str,key:&str,a:&Value,s:&GameState)->Option<Result<Value,String>> {
    Some(Ok(match name {
        // ── the engine's tables ──
        // null for no such kind of money
        "capitalRow"=>json!([tables::get(tables::CAPITAL_LTV,key).map(|ltv|json!({"life":tables::get(tables::CAPITAL_LIFE,key).filter(|x|!x.is_empty()),"ltv":ltv,
            "hold":tables::get(tables::CAPITAL_HOLD,key).filter(|x|!x.is_empty()),"premium":tables::get(tables::CAPITAL_PREMIUM,key),
            "basis":tables::get(tables::CAPITAL_BASIS,key),"build":tables::get(tables::CAPITAL_BUILD,key),"plans":tables::get(tables::CAPITAL_PLANS,key),
            "land":tables::get(tables::CAPITAL_LAND,key),"worn":tables::get(tables::CAPITAL_WORN,key),"pool":tables::get(tables::CAPITAL_POOL,key)}))]),
        "ownPools"=>json!(tables::OWN_POOLS.iter().map(|(c,ids)|(c.to_string(),json!(ids))).collect::<serde_json::Map<_,_>>()),
        // ── a firm's clock, money and leverage ──
        "rows"=>with_firm(s,&a[0],|g,i|json!(firmbills::rows_of(g,&g.rivals[i].id).iter().map(|x|&x.bbl).collect::<Vec<_>>())),
        "hasRow"=>with_firm(s,&a[0],|g,i|json!(workout::row_on(g,&g.rivals[i].id,key).is_some())),
        "horizon"=>with_firm(s,&a[0],|g,i|mind::horizon_of(g,&g.rivals[i],key)),
        "deedEnd"=>with_firm(s,&a[0],|g,i|json!([team::deed_end_m(g,&g.rivals[i],key)])),
        "fundVintage"=>with_firm(s,&a[0],|g,i|json!(bidder::fund_vintage_m(g,&g.rivals[i]))),
        "dealLtvCap"=>with_firm(s,&a[0],|g,i|json!(room::deal_ltv_cap(g,&g.rivals[i]))),
        // a firm's fund's limits: one deal, one lot, one more job, and the equity it has for one more closing
        "firmLimits"=>with_firm(s,&a[0],|g,i|{ let r=&g.rivals[i]; let mk=engine_rs::month::land::market_of(&g.econ); let lp=engine_rs::month::value::LandPx::new(&g.econ,mk.as_ref());
            json!([num(engine_rs::month::fundlimits::firm_deal_room(g,r,false)),num(engine_rs::month::fundlimits::firm_deal_room(g,r,true)),num(engine_rs::month::fundlimits::firm_job_room(g,r)),num(room::equity_room(g,&lp,&|_|None,r,None))]) }),
        "sponsorShare"=>with_firm(s,&a[0],|g,i|json!(room::sponsor_share_of(g,&g.rivals[i]))),
        // the year's pool, struck if it is not: the one thing the engine writes for it
        "investorPool"=>json!(investors::investor_pool(&mut s.clone())),
        "dealPartners"=>with_firm(s,&a[0],|g,i|{
            let d=investors::deal_partners(&mut g.clone(),i,f(&a[1]),f(&a[2]));
            json!({"g":d.g,"g0":d.g0,"lp":d.lp,"pitch":d.pitch,"short":d.short,"sources":d.sources.iter().map(|(id,left)|json!({"id":id,"left":left})).collect::<Vec<_>>()})
        }),
        // ── a record, what it is judged on and what it is worth ──
        "lpNetIrr"=>num(claimjob::lp_net_irr(f(&a[0]),f(&a[1]),&nums(&a[2]),&nums(&a[3]))),
        "inheritRecord"=>with_firm(s,&a[0],|g,i|json!(firmentry::inherit_record(g,&g.rivals[i],f(&a[1])))),
        "forgetDeed"=>{let mut r:Rival=serde_json::from_value(a[0].clone()).expect("a firm's row");firmops::forget_deed(None,&mut r,key);json!(r)},
        "ledgerResult"=>{let l:DeedLedger=serde_json::from_value(a[0].clone()).expect("a deed's ledger");json!([firmops::ledger_result(&l,f(&a[1]))])},
        // ── a deed: what it conveys, what keeping it is worth, its owner's terms ──
        "conveyed"=>on_town(s,key,|_,lp,_,_,rec|{
            let (v,h)=appraise::conveyed_deed(s,lp,rec,a[0]==true,grade(&a[1]));
            json!({"value":v,"vessel":{"bbl":key,"tenants":h.tenants,"condition":h.condition,"condIdx":h.cond_idx,"occ":h.occ,"resRentPsf":h.res_rent_psf}})
        }),
        "sellerTerms"=>with_firm(s,&a[0],|g,i|on_town(g,key,|_,lp,recs,lot_for,rec|{
            let lot=lot_for(rec);
            let t=seller::seller_terms(g,lp,recs,&g.rivals[i],rec,key,f(&a[1]),sale_why(&a[2]),grade(&a[3]),lot.as_ref());
            json!({"reserve":t.reserve,"ask":t.ask,"inUse":t.in_use,"read":t.read})
        })),
        "voluntaryTerms"=>with_firm(s,&a[0],|g,i|on_town(g,key,|_,lp,recs,lot_for,rec|{
            let lot=lot_for(rec);
            let (reserve,ask)=seller::voluntary_terms(g,lp,recs,&g.rivals[i],rec,key,f(&a[1]),lot.as_ref());
            json!({"reserve":reserve,"ask":ask})
        })),
        "reviewSince"=>with_firm(s,&a[0],|g,i|json!(rivalsmonth::review_since(g,&g.rivals[i],key))),
        "sellerEvent"=>with_firm(s,&a[0],|g,i|lots::with_parcels(|p|{
            let rec=maturities::Town::new(g,p).rec(g,key).expect("a lot in the town");
            json!(rivalsmonth::seller_event(&mut g.clone(),p,i,&rec,key))
        })),
        "transferTaxRate"=>json!(firmplans::transfer_tax_rate(s)),
        // ── a sale under duress ──
        "duressOffer"=>with_firm(s,&a[0],|g,i|on_town(g,key,|_,lp,recs,lot_for,rec|{
            let r=&g.rivals[i];
            let o=seller::duress_offer(g,lp,recs,r,key,rec,a[1]==true,lot_for);
            json!({"v":o.v,"heard":o.heard,"desperate":o.desperate,"quietAsk":o.quiet_ask,"credible":o.credible,"rings":o.rings,"why":o.why,"route":o.route,"price":o.price,
                "net":seller::disposal_net(g,lp,r,key,Some(rec),o.price)})
        })),
        "duressReserve"=>with_firm(s,&a[0],|g,i|on_town(g,key,|_,lp,_,_,rec|json!(seller::duress_reserve(g,lp,&g.rivals[i],key,f(&a[1]),Some(rec))))),
        "routeSaleNet"=>json!(seller::route_sale_net(f(&a[0]),s)),
        _=>return None
    }))
}

/// One engine step on the caller's copy of the state.
pub fn step(name:&str,key:&str,a:&Value,g:&mut GameState)->Option<Result<Value,String>> {
    Some(Ok(match name {
        "startFundClock"=>{let i=firm_at(g,key);firmentry::start_fund_clock(g,i);Value::Null},
        "syncDebt"=>{let i=firm_at(g,key);rivaldebt::sync_debt(g,i);Value::Null},
        "tickRivals"=>lots::with_parcels(|p|{rivalsmonth::tick_rivals(g,p);Value::Null}),
        "takePrivateApproach"=>lots::with_parcels(|p|{takeprivate::tick_take_private_approach(g,p);Value::Null}),
        // the deeds the window takes for its own, after those the caller already had
        "maturityWindow"=>lots::with_parcels(|p|{
            let (i,t)=(firm_at(g,key),maturities::Town::new(g,p));
            let mut own:Vec<String>=serde_json::from_value(a[0].clone()).expect("deeds");
            firmdebt::maturity_window(g,&t,i,&mut own);
            json!(own)
        }),
        "marketAssetToRaise"=>lots::with_parcels(|p|{let (i,t)=(firm_at(g,key),maturities::Town::new(g,p));json!(stress::market_asset_to_raise(g,&t,i,f(&a[0])))}),
        "deedInLieu"=>lots::with_parcels(|p|{let (i,t)=(firm_at(g,key),maturities::Town::new(g,p));json!(maturities::deed_in_lieu(g,&t,i,a[0].as_str().unwrap(),a[1].as_str()))}),
        _=>return None
    }))
}
