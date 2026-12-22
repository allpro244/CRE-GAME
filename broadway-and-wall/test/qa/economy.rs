// QA readers and steps: jobs, households and what the player is told. Linked only into the QA build (test/qa.rs).
use super::*;
use engine_rs::{creation::load, land, rng, state::{types::{GameState,Ledger}, JsNum}};

fn table(rows:&[(&str,&[f64])])->Value { Value::Object(rows.iter().map(|(k,v)|(k.to_string(),json!(v))).collect()) }

/// A read of the held state, or None when this module has no reader of that name.
pub fn read(name:&str,key:&str,a:&Value,s:&GameState)->Option<Result<Value,String>> {
    let num=|i:usize|a[i].as_f64().expect("a number");
    Some(Ok(match name {
        "industryTable"=>json!({"ids":tables::INDUSTRY_IDS,"sfPerWorker":tables::INDUSTRY_SF_PER_WORKER}),
        "capitalTable"=>json!({"ltv":table(tables::CAPITAL_LTV),"hold":table(tables::CAPITAL_HOLD)}),
        "coverageTable"=>Value::Object(appr::BUILT_CLASSES.iter().zip(land::value::MAX_COVERAGE).map(|(k,v)|(k.to_string(),json!(v))).collect()),
        // `n` draws of a register's own stream from state `from`, beside the engine's generator from the same state
        "streamDraws"=>{
            let mut g=s.clone();
            g.streams.as_mut().unwrap().set(key,JsNum(num(0)));
            let (mut st,n)=(num(0),num(1) as usize);
            let own:Vec<f64>=match key {
                "economy"=>{let mut r=economy::ERand::of(&g); (0..n).map(|_|r.u()).collect()},
                "households"=>{let mut r=households::Rand::of(&g); (0..n).map(|_|r.u()).collect()},
                _=>panic!("no such stream")
            };
            let engine:Vec<f64>=(0..n).map(|_|{let (next,v)=rng::mulberry32_step(st); st=next; v}).collect();
            json!({"own":own,"engine":engine})
        },
        "ledgerTotals"=>{let l:Ledger=serde_json::from_value(a[0].clone()).expect("a ledger"); json!([economy::ledger_sum(&l),economy::ledger_gross(&l)])},
        "registerLabour"=>{
            let l=economy::register_labour(s).expect("a register");
            json!({"employed":l.employed,"unemployed":l.unemployed,"lf":l.lf,"persons":l.persons,"households":l.households,"islandRenters":l.island_renters,
                "ages":{"kids":l.kids,"work":l.work,"old":l.old}})
        },
        "householdMoney"=>{let m=economy::household_money(s).expect("a register"); json!({"spend":m.spend,"spendCat":m.spend_cat})},
        // the island's renter households as the street counts them: every block's let feet over its flat size
        "letFlats"=>lots::with_parcels(|p|{
            assert!(s.holdings.0.is_empty(),"the player's own flats are not counted here");
            json!(s.econ.flatRolls.iter().flat_map(|m|m.0.iter()).filter(|(_,r)|r.occ.0>0.0)
                .map(|(bbl,r)|(r.occ.0,households::block_unit_sf(s,p,bbl,None))).filter(|x|x.1>0.0).map(|(occ,unit)|occ/unit).sum::<f64>())
        }),
        // the dating of the cycle alone, over a path of [month, jobs]
        "datePayrolls"=>{
            let mut g=s.clone();
            let path:Vec<(f64,f64)>=serde_json::from_value(a[0].clone()).expect("a path of [month, jobs]");
            let phases=path.iter().map(|&(m,jobs)|{g.month=JsNum(m); g.econ.jobs=Some(JsNum(jobs)); market::derive_phase(&mut g); g.econ.phase}).collect::<Vec<_>>();
            json!({"phases":phases,"news":g.news})
        },
        "demandBlocks"=>lots::with_parcels(|p|{
            let m=demand::demand_model(p);
            json!({"ofBbl":m.of_bbl,"blocks":m.blocks.iter().map(|b|(&b.id,b.neighbours.iter().map(|&(o,w)|(&m.blocks[o].id,w)).collect::<Vec<_>>())).collect::<Vec<_>>()})
        }),
        "conveyedGrade"=>lots::with_parcels(|p|{
            let rec=lots::resolve_rec(p,s,&mut lots::TownSnap::new(s,p),key).expect("a lot");
            json!(buy::conveyed_grade(s,&rec,key))
        }),
        _=>return None
    }))
}

/// One engine step on the caller's copy of the state.
pub fn step(name:&str,key:&str,_a:&Value,g:&mut GameState)->Option<Result<Value,String>> {
    Some(Ok(match name {
        "tickFirms"=>{economy::tick_firms(g);Value::Null},
        "tickEconomy"=>{economy::tick_economy(g);Value::Null},
        "tickHouseholdRegister"=>{lots::with_parcels(|p|households::tick_household_register(g,p));Value::Null},
        "regrowEconomy"=>match load::regrow_economy(g) {Ok(())=>Value::Null,Err(e)=>return Some(Err(e))},
        // the "Why?" of the street tenant whose firm is `key`
        "whyTenantBooks"=>{
            let fid=key.parse::<f64>().expect("a firm");
            let t=g.econ.streetRolls.iter().flat_map(|m|m.0.iter()).flat_map(|(_,r)|r.t.iter()).find(|t|t.fid.is_some_and(|f|f.0==fid)).expect("a street tenant").clone();
            json!(streetmonth::why_tenant_books(g,&t))
        },
        _=>return None
    }))
}
