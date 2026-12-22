// QA readers and steps: private owners: what they hold, borrow, ask and leave. Linked only into the QA build (test/qa.rs).
use super::*;
use engine_rs::state::types::{Econ, Holder, ParcelRecord, Rival, Sex};
use engine_rs::state::{JsMap, JsNum};

type P=JsMap<ParcelRecord>;
fn num(a:&Value,i:usize)->f64 { a[i].as_f64().unwrap_or_else(||panic!("argument {i} is not a number: {}",a[i])) }
fn text(a:&Value,i:usize)->&str { a[i].as_str().unwrap_or_else(||panic!("argument {i} is not a string: {}",a[i])) }
fn grade(v:&Value)->Option<&'static str> { v.as_str().map(|c|*["obsolete","worn","standard","good"].iter().find(|x|**x==c).expect("a grade")) }
fn sex(v:&Value)->Sex { serde_json::from_value(v.clone()).expect("m or f") }
/// The holder as the test holds it. A test may name only the fields the rule reads.
fn holder(v:&Value)->Holder {
    let mut full=json!({"id":"q","name":"","kind":"local","tier":"small","since":0,"note":""});
    for (k,x) in v.as_object().expect("a holder") { full[k]=x.clone(); }
    serde_json::from_value(full).expect("a holder")
}
/// A firm by its id, or the edited copy the test hands over.
fn firm(s:&GameState,v:&Value)->Rival {
    match v.as_str() {
        Some(id)=>s.rivals.iter().find(|r|r.id==id).expect("no such firm").clone(),
        None=>serde_json::from_value(v.clone()).expect("a firm")
    }
}
fn rates(v:&Value)->holdertax::GainRates { holdertax::GainRates{a1:v["a1"].as_f64().unwrap(),a2:v["a2"].as_f64().unwrap()} }

/// `f` on one lot of the held town, its record resolved and the land priced.
fn on_lot<R>(s:&GameState,bbl:&str,f:impl FnOnce(&P,&mut lots::TownSnap,&value::LandPx,&ParcelRecord)->R)->R {
    lots::with_parcels(|p|{
        let mut snap=lots::TownSnap::new(s,p);
        let rec=lots::resolve_rec(p,s,&mut snap,bbl).expect("missing parcel");
        let mk=land::market_of(&s.econ);
        f(p,&mut snap,&value::LandPx::new(&s.econ,mk.as_ref()),&rec)
    })
}
/// A copy of the state with some of its random streams set by name (`econ` is the state's own `rng` too).
fn reseeded(s:&GameState,streams:&Value)->GameState {
    let mut g=s.clone();
    for (ch,at) in streams.as_object().into_iter().flatten() {
        let at=JsNum(at.as_f64().expect("a stream's place"));
        g.streams.as_mut().expect("a state with streams").set(ch,at);
        if ch=="econ" {g.rng=at;}
    }
    g
}
/// A deal view crosses as what it was struck from, and is struck again here: the holder's own read of its deed
/// ({holder}), or the deed at a price and a grade ({price, grade}).
fn view_of(s:&GameState,lp:&value::LandPx,rec:&ParcelRecord,bbl:&str,v:&Value)->Option<(dealview::DealView,f64)> {
    if let Some(id)=v["holder"].as_str() { return holderfloor::holder_view(s,lp,rec,bbl,Some(id)); }
    let price=v["price"].as_f64().expect("a view's price");
    dealview::deal_view(s,lp,rec,bbl,price,grade(&v["grade"]),None,false,false,false,false).map(|x|(x,price))
}
fn plan_json(v:Option<firmplans::PlanValue>)->Value {
    json!([v.map(|v|json!({"plan":v.plan,"value":v.value,"label":v.label,"inputs":{"years":v.inputs.years,"target":v.inputs.target,
        "basis":v.inputs.basis,"ltv":v.inputs.ltv,"growth":v.inputs.growth,"noi":v.inputs.noi,"capex":v.inputs.capex}}))])
}

/// A read of the held state, or None when this module has no reader of that name.
pub fn read(name:&str,key:&str,a:&Value,s:&GameState)->Option<Result<Value,String>> {
    Some(Ok(match name {
        // the register
        "register"=>lots::with_parcels(|p|json!(owners::register(s,p))),
        "holdingsOf"=>lots::with_parcels(|p|json!(holderfloor::holdings_of(s,p,&mut lots::TownSnap::new(s,p),key))),
        "isCold"=>json!(brokercalls::is_cold(s,key)),
        // the life table
        "kappa"=>json!(life::kappa_of(sex(&a[0]))),
        "survival"=>json!(life::survival(sex(&a[0]),num(a,1),a[2]==true)),
        "deathAgeAfter"=>json!(life::death_age_after(sex(&a[0]),num(a,1),num(a,2),false)),
        "deathAgeBetween"=>json!(life::death_age_between(sex(&a[0]),num(a,1),num(a,2),num(a,3),false)),
        "annuity"=>{
            let lives:Vec<(f64,Sex)>=a[0].as_array().unwrap().iter().map(|x|(x["age"].as_f64().unwrap(),sex(&x["sex"]))).collect();
            let mode=match text(a,2) {"single"=>life::AnnuityMode::Single,"joint"=>life::AnnuityMode::Joint,"last"=>life::AnnuityMode::Last,m=>panic!("annuity mode {m}")};
            json!(life::annuity(&lives,num(a,1),mode))
        }
        // a holder's people, money and mind
        "lives"=>{
            let l=holderlife::lives_of(s,&holder(&a[0]));
            json!({"gen":l.gen,"anchorM":l.anchor_m,"form":l.form,"principals":l.principals,"heirs":l.heirs,"collateral":l.collateral,
                "basis":{"m":l.basis.0,"how":l.basis.1},"estate":l.estate.map(|e|json!({"diedM":e.0,"lettersM":e.1,"taxDueM":e.2,"distM":e.3}))})
        }
        "holderMind"=>{
            let m=holderlife::holder_mind(s,&holder(&a[0]));
            json!({"capital":m.capital,"premiumPp":m.premium_pp,"ltvTarget":m.ltv_target,"ltvMax":m.ltv_max,"plans":m.plans,"tax":m.tax})
        }
        "holderCapital"=>json!(holderlife::holder_capital(s,&holder(&a[0]))),
        "taxStatusOf"=>json!(holderlife::tax_status_of(&holder(&a[0]))),
        "lambdaSale"=>json!(holderlife::lambda_sale()),
        "lockInShare"=>json!([holderlife::lock_in_share(s,&holder(&a[0]),num(a,1))]),
        "datedNeeds"=>json!(holderlife::dated_needs(s,&holder(&a[0]),num(a,1),None)),
        "estateDeathM"=>json!([holderlife::estate_death_m(s,&holder(&a[0]))]),
        // the tax on a sale
        "capGainsRate"=>json!(holdertax::cap_gains_rate(num(a,0))),
        "niitRate"=>json!(holdertax::niit_rate(num(a,0))),
        "corpRate"=>json!(holdertax::corp_rate(num(a,0))),
        "gainRates"=>{let r=holdertax::gain_rates(text(a,0),num(a,1));json!({"a1":r.a1,"a2":r.a2})}
        "taxOnGain"=>json!(holdertax::tax_on_gain(num(a,0),num(a,1),rates(&a[2]))),
        "netOfSale"=>json!(holdertax::net_of_sale(num(a,0),num(a,1),num(a,2),num(a,3),rates(&a[4]))),
        "priceForNet"=>json!(holdertax::price_for_net(num(a,0),num(a,1),num(a,2),num(a,3),rates(&a[4]))),
        "cpiAt"=>json!(firmbills::cpi_at(num(a,0))),
        // (year, the town's price level, its consumer prices)
        "estateTaxLaw"=>{
            let mut g=s.clone();
            g.econ.priceLevel=Some(JsNum(num(a,1)));
            g.econ.cpi=Some(JsNum(num(a,2)));
            let (exclusion,rate)=holdertax::estate_tax_law(num(a,0),&g);
            json!({"exclusion":exclusion,"rate":rate})
        }
        "lastSale"=>json!([holdertax::last_sale(s,key).map(|(price,m)|json!({"price":price,"m":m}))]),
        "deedValueNow"=>on_lot(s,key,|_,_,_,rec|json!(holderevents::deed_value_now(s,rec,key))),
        // (holder, the deed's value)
        "holderBasis"=>on_lot(s,key,|_,_,lp,rec|{
            let h=holder(&a[0]);
            let b=holdertax::holder_basis(s,lp,rec,key,h.since.0,Some(&h.id),num(a,1));
            json!({"B":b.b,"D":b.d,"AB":b.ab,"boughtM":b.bought_m,"inServiceY":b.in_service_y,"yearsHeld":b.years_held})
        }),
        // what a deed is worth to its holder, and the least it sells for
        "holderView"=>on_lot(s,key,|_,_,lp,rec|json!([holderfloor::holder_view(s,lp,rec,key,Some(text(a,0))).map(|(_,v)|v)])),
        "holderKeep"=>on_lot(s,key,|_,_,lp,rec|{
            let (view,_)=view_of(s,lp,rec,key,&a[1]).expect("the view reads nothing now");
            let k=holderfloor::holder_keep(s,&holder(&a[0]),rec,&view,Some(key),None);
            json!({"K":k.k,"r":k.r,"capital":k.capital,"premiumPp":k.premium_pp,"revealed":k.revealed})
        }),
        "holderKeepPlan"=>on_lot(s,key,|_,_,lp,rec|{
            let (view,_)=view_of(s,lp,rec,key,&a[1]).expect("the view reads nothing now");
            plan_json(listings::holder_keep_plan(s,&holder(&a[0]),rec,&view,key))
        }),
        // (holder, view, the holder's read of the value)
        "holderFloor"=>on_lot(s,key,|p,snap,lp,rec|{
            let (view,_)=view_of(s,lp,rec,key,&a[1]).expect("the view reads nothing now");
            json!([holderfloor::holder_floor(s,p,snap,lp,&holder(&a[0]),rec,key,&view,num(a,2),None).map(|f|json!({
                "status":f.status,"capital":f.capital,"K":f.k,"r":f.r,"c":f.c,"B":f.b,"D":f.d,"AB":f.ab,"boughtM":f.bought_m,"yearsHeld":f.years_held,
                "prepay":f.prepay,"taxAtK":f.tax_at_k,"Tdef":f.t_def,"lambdaS":f.lambda_s,"lambdaD":f.lambda_d,"Ftax":f.f_tax,"Fexch":f.f_exch,
                "exchange":f.exchange,"F":f.f,"route":f.route}))])
        }),
        // a firm's own deed: its clock, its plans and its terms
        "conveyedAt"=>on_lot(s,key,|_,_,lp,rec|json!(appraise::conveyed_value(s,lp,rec,a[0]==true,grade(&a[1])))),
        "dealViewExists"=>on_lot(s,key,|_,_,lp,rec|json!(view_of(s,lp,rec,key,&a[0]).is_some())),
        "deedHeldM"=>json!(seller::deed_held_m(s,&firm(s,&a[0]),key)),
        "deedEndM"=>json!([team::deed_end_m(s,&firm(s,&a[0]),key)]),
        // (firm, view, {owner, heldM, endM})
        "firmPlan"=>on_lot(s,key,|_,_,lp,rec|{
            let (view,_)=view_of(s,lp,rec,key,&a[1]).expect("the view reads nothing now");
            let o=firmplans::PlanOpts{owner:a[2]["owner"]==true,held_m:a[2]["heldM"].as_f64(),end_m:a[2]["endM"].as_f64(),..Default::default()};
            let mk=land::market_of(&s.econ);
            let lot=mk.as_ref().and_then(|m|firmplans::lot_of(s,rec,m));
            plan_json(firmplans::plan_values(s,&firm(s,&a[0]),rec,Some(&view),&o,false,lot.as_ref()).into_iter().next())
        }),
        // (firm, the broker's value, why, grade)
        "sellerTerms"=>lots::with_parcels(|p|{
            let town=maturities::Town::new(s,p);
            let rec=town.rec(s,key).expect("missing parcel");
            let why=match text(a,2) {"duress"=>seller::SaleWhy::Duress,"forced"=>seller::SaleWhy::Forced,"voluntary"=>seller::SaleWhy::Voluntary,w=>panic!("sale why {w}")};
            town.read(s,|lp,recs,lot_for|{
                let lot=lot_for(&rec);
                let t=seller::seller_terms(s,lp,recs,&firm(s,&a[0]),&rec,key,num(a,1),why,grade(&a[3]),lot.as_ref());
                json!({"reserve":t.reserve,"ask":t.ask,"inUse":t.in_use,"read":t.read})
            })
        }),
        // the institutions' liquid book
        "eqIndex"=>json!(listings::eq_index(&serde_json::from_value::<Econ>(a[0].clone()).map_err(|e|e.to_string()).expect("an economy"))),
        // empty dirt: the owner's price a foot (at the held economy, which the caller's must be), and a firm's call
        "ownerAskPsf"=>{
            let e=&s.econ;
            let own=[Some(e.indexRate.0),e.landMkt.map(|v|v.0),e.landBelief.map(|v|v.0)];
            let theirs=[a[0].as_f64(),a[1].as_f64(),a[2].as_f64()];
            if own!=theirs { return Some(Err(format!("ownerAskPsf: another economy than the held one ({theirs:?} against {own:?})"))); }
            on_lot(s,key,|_,_,lp,rec|json!(deskcalls::owner_ask_psf(lp,rec,e)))
        }
        "firmPressure"=>json!(deskcalls::assemblage_pressure(s,key,Some(s.rivals.iter().position(|r|r.id==text(a,0)).expect("no such firm")))),
        // your call to an owner, its streams set as the test names them: whether it talks, and the talk it opens
        "callOwner"=>lots::with_parcels(|p|{
            let mut g=reseeded(s,&a[0]);
            let r=engine_rs::actions::offmarket::approach_owner(&mut g,p,key);
            json!({"err":r.err,"approach":g.approaches.get(key)})
        }),
        // (the holder or null, the firm's id, the channel, the streams)
        "ownerAnswersCall"=>lots::with_parcels(|p|{
            let mut g=reseeded(s,&a[3]);
            let rec=lots::resolve_rec(p,&g,&mut lots::TownSnap::new(&g,p),key).expect("missing parcel");
            let held=if a[0].is_null() {None} else {Some(holder(&a[0]))};
            let caller=g.rivals.iter().position(|r|r.id==text(a,1)).expect("no such firm");
            match deskcalls::owner_answers_call(&mut g,p,&rec,held.as_ref(),caller,text(a,2)) {
                Some(x)=>json!({"refused":false,"reserve":x.reserve,"quotes":x.quotes,"ask":x.ask,"value":x.value,"unadvised":x.unadvised}),
                None=>json!({"refused":true})
            }
        }),
        // the random streams
        "initStreams"=>json!(engine_rs::rng::init_streams(num(a,0)).iter().map(|(k,v)|(k.to_string(),*v)).collect::<std::collections::BTreeMap<String,f64>>()),
        "channelSeed"=>json!(engine_rs::rng::channel_seed(num(a,0),key)),
        _=>return None
    }))
}

/// One engine step on the caller's copy of the state.
pub fn step(name:&str,key:&str,a:&Value,g:&mut GameState)->Option<Result<Value,String>> {
    Some(Ok(match name {
        // the month's deaths, retirements and distributions, and the deeds they put on the market
        "tickHolderLives"=>lots::with_parcels(|p|json!(holderevents::tick_holder_lives(g,p).into_iter().map(|e|json!({"bbl":e.bbl,"reason":e.reason,"distress":e.distress})).collect::<Vec<_>>())),
        // the institutions' yearly review: the deeds it sells
        "rebalanceSales"=>lots::with_parcels(|p|{
            let mut snap=lots::TownSnap::new(g,p);
            let bbls:Vec<String>=serde_json::from_value(a[0].clone()).expect("lots");
            json!(listings::rebalance_sales(g,p,&mut snap,&bbls).into_iter().map(|(bbl,holder)|json!({"bbl":bbl,"holder":holder})).collect::<Vec<_>>())
        }),
        // the register's id scheme: a state on another one is an error
        "migrateHolderIds"=>if let Err(e)=engine_rs::creation::first::migrate_holder_ids(g) {return Some(Err(e))} else {Value::Null},
        // an insult to a holder, `a[0]` months' worth
        "offend"=>lots::with_parcels(|p|{engine_rs::actions::offmarket::offend(g,p,key,num(a,0));Value::Null}),
        _=>return None
    }))
}
