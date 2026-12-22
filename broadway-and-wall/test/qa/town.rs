// QA readers and steps: the opening, the town's lots and floors. Linked only into the QA build (test/qa.rs).
use super::*;
use engine_rs::{creation::{self,composition as owners_mix,econ as open_econ,first,rivals_open},land::value as kernel,month::tables as T,
    state::types::{Econ,ParcelRecord}};
use std::collections::BTreeMap;

macro_rules! row { ($v:expr) => { serde_json::from_value($v.clone()).expect("a row of the state") } }
fn num(v:&Value)->f64 { v.as_f64().expect("a number") }
fn class_ix(k:&str)->usize { appr::BUILT_CLASSES.iter().position(|c|*c==k).expect("a built class") }
fn market(e:&Econ)->engine_rs::land::market::Market { land::market_of(e).expect("the land market") }

// shares and seats cross by name, and stand in PARTIES order in the engine
fn shares(s:&owners_mix::Shares)->Value { Value::Object(s.iter().enumerate().map(|(i,x)|(owners_mix::party_name(i).to_string(),json!(x))).collect()) }
fn shares_in(v:&Value)->owners_mix::Shares { std::array::from_fn(|i|num(&v[owners_mix::party_name(i)])) }
fn seats_in(v:&Value)->Vec<f64> { T::FIRM_KINDS.iter().map(|k|v[*k].as_f64().unwrap_or(0.0)).collect() }
fn table(rows:&[&[f64]],names:&[&str])->Value {
    json!(rows.iter().map(|r|names.iter().zip(r.iter()).map(|(n,x)|(*n,*x)).collect::<BTreeMap<_,_>>()).collect::<Vec<_>>())
}

/// A read of the held state, or None when this module has no reader of that name.
pub fn read(name:&str,key:&str,a:&Value,s:&GameState)->Option<Result<Value,String>> {
    Some(Ok(match name {
        // ---- who owns the town (creation/composition.rs)
        "ownerTables"=>json!({
            "FIRM_KINDS":T::FIRM_KINDS,"HOLDER_KINDS":T::HOLDER_KINDS,"PARTIES":(0..owners_mix::NP).map(owners_mix::party_name).collect::<Vec<_>>(),
            "CBP_TIERS":table(T::CBP_TIERS_ALL,&["popM","areas","apt","nonres","storage","other","nes"]),
            // the last band has no top; JSON has no Infinity, so it crosses as null
            "CBECS_4B":T::CBECS_4B_ROWS.iter().map(|r|r[0]).collect::<Vec<_>>(),"KSV9":T::KSV9_ROWS.iter().map(|r|r[0]).collect::<Vec<_>>(),
            "CLASS_OCC":T::CLASS_OCC.iter().map(|(k,v)|(*k,*v)).collect::<BTreeMap<_,_>>(),"NP":T::COMP_NP,"SYNDICATOR_SHARE":T::SYNDICATOR_SHARE
        }),
        "cbpRate"=>json!(owners_mix::cbp_rate(num(&a[0]))),
        "cbpFirms"=>json!(owners_mix::cbp_firms(num(&a[0]),num(&a[1]))),
        "empShare"=>json!(owners_mix::emp_share(num(&a[0]))),
        "cbecsBand"=>json!(owners_mix::cbecs_band(num(&a[0]))),
        "shareOf"=>shares(&owners_mix::share_of(key,num(&a[0]),num(&a[1]),num(&a[2]),true)),
        "townTarget"=>{
            let deeds=a[0].as_array().expect("deeds").iter().map(|d|(d["id"].as_str().unwrap().to_string(),appr::BUILT_CLASSES[class_ix(d["k"].as_str().unwrap())],num(&d["sf"]),num(&d["v"]))).collect();
            let target=owners_mix::town_target(deeds,num(&a[1]),num(&a[2]),true);
            rivals_open::deal_value(&rivals_open::Deal{target,seats:vec![0.0;owners_mix::NF],party:Vec::new(),builders0:0.0})["target"].clone()
        }
        "apportion"=>json!(owners_mix::apportion(num(&a[0]),&{let w:Vec<f64>=row!(a[1]);w})),
        "foldShares"=>{let seats=seats_in(&a[1]);json!(a[0].as_array().expect("shares").iter().map(|x|shares(&owners_mix::fold_shares(&shares_in(x),&seats))).collect::<Vec<_>>())},
        "dealDeeds"=>{
            let rows=a[0].as_array().expect("rows").iter().map(|d|owners_mix::Row{id:d["id"].as_str().unwrap().into(),k:appr::BUILT_CLASSES[class_ix(d["k"].as_str().unwrap())],
                sf:num(&d["sf"]),v:num(&d["v"]),s:shares_in(&d["s"])}).collect::<Vec<_>>();
            json!(owners_mix::deal_deeds(&rows,&seats_in(&a[1])).into_iter().map(|(b,p)|(b,owners_mix::party_name(p))).collect::<BTreeMap<_,_>>())
        }
        "openingBuilders"=>json!(owners_mix::opening_builders(&s.econ)),
        "dollarLevel"=>json!(brokercalls::dollar_level(&s.econ)),
        "registerMix"=>lots::with_parcels(|p|json!(first::register_mix(s,p))),
        "inheritedShare"=>json!(holderlife::inherited_share()),
        "buildRegister"=>lots::with_parcels(|p|{
            let mix:[Vec<f64>;3]=["major","middle","small"].map(|t|row!(a[1][t]));
            json!(owners::build_register(p,num(&a[0]),&mix))
        }),

        // ---- the opening's firms (creation/rivals_open.rs)
        // what the deal read and dealt: newGame(seed, cash, setup, where) replayed up to its firms
        "openingDeal"=>{
            let some=|v:&Value|if v.is_null(){None}else{Some(v.clone())};
            let (setup,at)=(some(&a[2]),some(&a[3]));
            lots::with_parcels(|p|{
                let mut g=creation::open_game(num(&a[0]),num(&a[1]),setup.as_ref(),at.as_ref(),Some(p)).expect("a new game");
                creation::step("initLenders",&mut g,&[json!(true)]).expect("lenders");
                creation::step("publishOpeningPrices",&mut g,&[]).expect("prices");
                rivals_open::deal_value(&rivals_open::opening_deal(&g,p))
            })
        }
        "rivalCapitalMult"=>json!(a[0].as_str().and_then(|c|T::get(T::RIVAL_CAPITAL_MULT,c)).unwrap_or(1.0)),
        "normalizeSetup"=>creation::normalize_setup(&a[0]),

        // ---- the clock (attention.rs)
        "look"=>json!({"month":s.month,"over":!json!(s.gameOver).is_null(),"jobs":s.econ.jobs,"officeVac":s.econ.cityVac.get("office"),"lines":s.lines,"news":s.news}),
        // ---- the land (land/value.rs) and what a new building pencils to (creation/econ.rs)
        "envelopeRealisation"=>json!(kernel::envelope_realisation(&land::rec_of(&row!(a[0]),&s.econ).expect("a lot the land kernel takes"))),
        "maxCoverage"=>json!(appr::BUILT_CLASSES.iter().enumerate().map(|(i,k)|(*k,kernel::MAX_COVERAGE[i])).collect::<BTreeMap<_,_>>()),
        // the Build desk's plan of one use, floors and coverage as the land's builder has it: the ground's own cost, the lead
        // to its start, and (the caller leaves the contractors' book off the state) the tender it expects
        "landPlan"=>lots::with_parcels(|p|{
            const LAND:f64=1e6;
            let r=lots::resolve_rec(p,s,&mut lots::TownSnap::new(s,p),key).expect("a lot");
            let ask=devplan::Ask{use_:a[0].as_str().expect("a use").into(),floors:num(&a[1]),coverage:num(&a[2]),
                cost_mult:Some(r.siteAt.as_ref().and_then(|x|x.ground).map_or(1.0,|g|g.0)),land_basis:Some(LAND),lead_m:kernel::PLAN_LEAD_M,
                spec:0.5,product:None,ltc_wanted:None,bts:None,grades:None,mix:None,shell:false,player:Some(devplan::PlayerAsk::default())};
            devplan::plan_development(s,p,key,&ask).map_or(Value::Null,|x|json!({"floors":x.floors,"stabNoi":x.stab_noi,"requiredYield":x.required_yield,
                "nonLand":x.basis_total-x.land_basis-x.land_carry,"leaseUpForgone":x.lease_up_forgone,"landCarry":x.land_carry/LAND}))
        }),
        // the most floors a builder's search looks at on this lot (devfeas.rs, groundbreak.rs, ownsites.rs)
        "cityInfillCap"=>{
            let r:ParcelRecord=row!(a[0]);
            let k=land::rec_of(&r,&s.econ).expect("a lot the land kernel takes");
            json!(kernel::physical_max_floors(r.lotArea.0*0.62,k.lot_front,k.lot_depth))
        }
        "devPencils"=>json!(open_econ::dev_pencils_ordinary(&s.econ,key)),
        "landPrintScatter"=>{
            let mut g=s.clone();
            let ix=propmarket::land_index(&mut g).clone();
            let beta=propmarket::grid_beta(&ix);
            json!(propmarket::land_s2(&g,&ix,&beta))
        }

        // ---- the blocks (demand.rs)
        // [the block of each lot, the blocks], in the engine's own order; a neighbour is [its block, how near]
        "demandModel"=>lots::with_parcels(|p|{
            let m=demand::demand_model(p);
            json!([m.of_bbl,m.blocks.iter().map(|b|json!({"id":b.id,"cx":b.cx,"cy":b.cy,"baseD":b.base_d,"bbls":b.bbls,
                "neighbours":b.neighbours.iter().map(|&(o,w)|json!({"id":m.blocks[o].id,"w":w})).collect::<Vec<_>>()})).collect::<Vec<_>>()])
        }),

        // ---- a building's floors (lots.rs, leasedesk.rs): the lot's record and the holding as handed over
        "stackForUse"=>json!([lots::stack_for_use(&row!(a[0]),key)]),
        "typicalSuiteSf"=>json!(lots::typical_suite_sf(&row!(a[0]),key)),
        "matchBlock"=>json!([leasedesk::match_block(&row!(a[0]),&mut {let h:Holding=row!(a[1]);h},key,num(&a[2])).map(|(block,sf,demise)|json!({"block":block,"sf":sf,"demiseSf":demise}))]),
        // each commercial use's tenants and vacant blocks beside its rentable feet
        "blockIdentity"=>{
            let r:ParcelRecord=row!(a[0]);
            let mut h:Holding=row!(a[1]);
            let uses=lots::uses(&r).into_iter().filter(|u|lots::is_commercial_use(u)).collect::<Vec<_>>();
            let blocks=leasedesk::blocks_of(&r,&mut h);
            json!(uses.iter().map(|u|{
                let let_=h.tenants.iter().filter(|t|t.r#use.map_or(uses[0].as_str(),|x|x.as_str())==u).map(|t|t.sf.0).sum::<f64>();
                let dark=blocks.iter().filter(|b|b.r#use.as_str()==u).map(|b|b.sf.0).sum::<f64>();
                let area=lots::use_rentable_sf(&r,u);
                json!({"use":u,"tenantSf":let_,"blockSf":dark,"useSf":area,"ok":(let_+dark-area).abs()<1.0})
            }).collect::<Vec<_>>())
        }
        _=>return None
    }))
}

/// One engine step on the caller's copy of the state.
pub fn step(name:&str,_key:&str,a:&Value,g:&mut GameState)->Option<Result<Value,String>> {
    Some(Ok(match name {
        // the opening's firms dealt on this state
        "initRivals"=>{lots::with_parcels(|p|rivals_open::init_rivals(g,p));Value::Null},
        // the nation's decades before the opening, run again from the run seed
        "simulateHistory"=>{let shell=g.clone();open_econ::simulate_history(&mut g.econ,shell.seed.0,&shell);Value::Null},
        // lot sales, in order, each on the land tape at its price and weight: [bbl, price, weight]
        "printLandTrades"=>{
            let sales:Vec<(String,f64,f64)>=row!(a[0]);
            lots::with_parcels(|p|{
                let recs=sales.iter().map(|x|rec_of(p,g,&x.0)).collect::<Vec<_>>();
                for (x,r) in sales.iter().zip(&recs) {tape::print_land_trade(g,r,x.1,x.2);}
            });
            Value::Null
        }
        "tickLandRead"=>{propmarket::tick_land_read(g);Value::Null},
        _=>return None
    }))
}
