// QA readers and steps: private owners: what they hold, borrow, ask and leave. Linked only into the QA build (test/qa.rs).
use super::*;
use engine_rs::state::types::{Econ, ParcelRecord, Sex};
use engine_rs::state::{JsMap, JsNum};

type P=JsMap<ParcelRecord>;
fn num(a:&Value,i:usize)->f64 { a[i].as_f64().unwrap_or_else(||panic!("argument {i} is not a number: {}",a[i])) }
fn text(a:&Value,i:usize)->&str { a[i].as_str().unwrap_or_else(||panic!("argument {i} is not a string: {}",a[i])) }
fn sex(v:&Value)->Sex { serde_json::from_value(v.clone()).expect("m or f") }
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
fn plan_json(v:Option<firmplans::PlanValue>)->Value {
    json!([v.map(|v|json!({"plan":v.plan,"value":v.value,"label":v.label,"inputs":{"years":v.inputs.years,"target":v.inputs.target,
        "basis":v.inputs.basis,"ltv":v.inputs.ltv,"growth":v.inputs.growth,"noi":v.inputs.noi,"capex":v.inputs.capex}}))])
}

/// A read of the held state, or None when this module has no reader of that name.
pub fn read(name:&str,key:&str,a:&Value,s:&GameState)->Option<Result<Value,String>> {
    Some(Ok(match name {
        // a new game has no register mix until its first month opens, so the read sets it as the month does
        "register"=>lots::with_parcels(|p|{
            let mut g=s.clone();
            if g.registerMix.is_none() { g.registerMix=Some(engine_rs::creation::first::register_mix(s,p)); }
            json!(owners::register(&g,p))
        }),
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
            let l=holderlife::lives_of(s,&holder_row(&a[0]));
            json!({"gen":l.gen,"anchorM":l.anchor_m,"form":l.form,"principals":l.principals,"heirs":l.heirs,"collateral":l.collateral,
                "basis":{"m":l.basis.0,"how":l.basis.1},"estate":l.estate.map(|e|json!({"diedM":e.0,"lettersM":e.1,"taxDueM":e.2,"distM":e.3}))})
        }
        "holderMind"=>{
            let m=holderlife::holder_mind(s,&holder_row(&a[0]));
            json!({"capital":m.capital,"premiumPp":m.premium_pp,"ltvTarget":m.ltv_target,"ltvMax":m.ltv_max,"plans":m.plans,"tax":m.tax})
        }
        "holderCapital"=>json!(holderlife::holder_capital(s,&holder_row(&a[0]))),
        "taxStatusOf"=>json!(holderlife::tax_status_of(&holder_row(&a[0]))),
        "lambdaSale"=>json!(holderlife::lambda_sale()),
        "lockInShare"=>json!([holderlife::lock_in_share(s,&holder_row(&a[0]),num(a,1))]),
        "datedNeeds"=>json!(holderlife::dated_needs(s,&holder_row(&a[0]),num(a,1),None)),
        "estateDeathM"=>json!([holderlife::estate_death_m(s,&holder_row(&a[0]))]),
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
            let h=holder_row(&a[0]);
            let b=holdertax::holder_basis(s,lp,rec,key,h.since.0,Some(&h.id),num(a,1));
            json!({"B":b.b,"D":b.d,"AB":b.ab,"boughtM":b.bought_m,"inServiceY":b.in_service_y,"yearsHeld":b.years_held})
        }),
        "holderView"=>on_lot(s,key,|_,_,lp,rec|json!([holderfloor::holder_view(s,lp,rec,key,a[0].as_str()).map(|(v,x)|json!({"view":view_json(&v),"value":x}))])),
        // (holder, view, the deed whose revealed premium counts, a premium in place of the holder's own)
        "holderKeep"=>on_lot(s,key,|_,_,lp,rec|{
            let (view,_)=view_of(s,lp,rec,&a[1]).expect("the view reads nothing now");
            let k=holderfloor::holder_keep(s,&holder_row(&a[0]),rec,&view,a[2].as_str(),a[3].as_f64());
            json!({"K":k.k,"r":k.r,"capital":k.capital,"premiumPp":k.premium_pp,"revealed":k.revealed})
        }),
        "holderKeepPlan"=>on_lot(s,key,|_,_,lp,rec|{
            let (view,_)=view_of(s,lp,rec,&a[1]).expect("the view reads nothing now");
            plan_json(listings::holder_keep_plan(s,&holder_row(&a[0]),rec,&view,key))
        }),
        // (holder, view, the holder's read of the value)
        "holderFloor"=>on_lot(s,key,|p,snap,lp,rec|{
            let (view,_)=view_of(s,lp,rec,&a[1]).expect("the view reads nothing now");
            json!([holderfloor::holder_floor(s,p,snap,lp,&holder_row(&a[0]),rec,key,&view,num(a,2),None).map(|f|json!({
                "status":f.status,"capital":f.capital,"K":f.k,"r":f.r,"c":f.c,"B":f.b,"D":f.d,"AB":f.ab,"boughtM":f.bought_m,"yearsHeld":f.years_held,
                "prepay":f.prepay,"taxAtK":f.tax_at_k,"Tdef":f.t_def,"lambdaS":f.lambda_s,"lambdaD":f.lambda_d,"Ftax":f.f_tax,"Fexch":f.f_exch,
                "exchange":f.exchange,"F":f.f,"route":f.route}))])
        }),
        "deedHeldM"=>with_firm(s,&a[0],|s,i|json!(seller::deed_held_m(s,&s.rivals[i],key))),
        // (firm, view, {owner, heldM, endM})
        "firmPlan"=>with_firm(s,&a[0],|s,i|on_town(s,key,|_,lp,_,lot_for,rec|{
            let (view,_)=view_of(s,lp,rec,&a[1]).expect("the view reads nothing now");
            let o=firmplans::PlanOpts{owner:a[2]["owner"]==true,held_m:a[2]["heldM"].as_f64(),end_m:a[2]["endM"].as_f64(),..Default::default()};
            plan_json(firmplans::plan_values(s,&s.rivals[i],rec,Some(&view),&o,false,lot_for(rec).as_ref()).into_iter().next())
        })),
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
        "firmPressure"=>json!(deskcalls::assemblage_pressure(s,key,Some(firm_at(s,text(a,0))))),
        // your call to an owner, its streams set as the test names them: whether it talks, and the talk it opens
        "callOwner"=>lots::with_parcels(|p|{
            let mut g=reseeded(s,&a[0]);
            let r=engine_rs::actions::offmarket::approach_owner(&mut g,p,key);
            json!({"err":r.err,"approach":g.approaches.get(key)})
        }),
        // a firm's call to an owner: (the holder or null, the firm, the channel, the streams to set first), and where its one
        // draw leaves the streams
        "ownerAnswersCall"=>with_firm(s,&a[1],|s,i|lots::with_parcels(|p|{
            let mut g=reseeded(s,&a[3]);
            let rec=maturities::Town::new(&g,p).rec(&g,key).expect("missing parcel");
            let held=(!a[0].is_null()).then(||holder_row(&a[0]));
            let x=deskcalls::owner_answers_call(&mut g,p,&rec,held.as_ref(),i,text(a,2));
            json!([x.map(|x|json!({"reserve":x.reserve,"quotes":x.quotes,"ask":x.ask,"value":x.value,"unadvised":x.unadvised})),g.rng,g.streams])
        })),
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
