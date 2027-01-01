// QA readers and steps: plans, costs, crews, deliveries and assembled sites. Linked only into the QA build (test/qa.rs).
use super::*;
use engine_rs::state::types::{Condition,Econ,SupplySource};
use engine_rs::state::JsNum;
use engine_rs::{actions,land as dirt};

/// argument `i` as the engine's own type
macro_rules! at { ($a:expr,$i:expr)=>{ serde_json::from_value($a[$i].clone()).unwrap_or_else(|e|panic!("argument {}: {e}",$i)) }; ($a:expr,$i:expr,$t:ty)=>{ serde_json::from_value::<$t>($a[$i].clone()).unwrap_or_else(|e|panic!("argument {}: {e}",$i)) } }
fn num(a:&Value,i:usize)->f64 { a[i].as_f64().unwrap_or_else(||panic!("argument {i} is not a number: {}",a[i])) }
fn text(a:&Value,i:usize)->&str { a[i].as_str().unwrap_or_else(||panic!("argument {i} is not a string: {}",a[i])) }
fn grade(a:&Value,i:usize)->&'static str { Condition::from_js(text(a,i)).expect("a condition").as_str() }
fn part(k:&str)->usize { parts::PART_IDS.iter().position(|x|*x==k).unwrap_or_else(||panic!("no building part {k}")) }
fn class(k:&str)->usize { (0..4).find(|u|land::class_of(*u)==k).unwrap_or_else(||panic!("no class {k}")) }
/// the market at the rents an underwriter believes
fn believed(s:&GameState)->Econ {
    let r=dirt::value::underwriting_rents(&land::market_of(&s.econ).expect("a land market"),1.0);
    let mut e=s.econ.clone();
    for u in 0..4 {
        if let Some(v)=r.rent[u] { e.rentIdx.set(land::class_of(u),JsNum(v)); }
        if let (Some(eff),Some(own))=(r.eff,e.effRentIdx.as_mut()) { if let Some(v)=eff[u] { own.set(land::class_of(u),JsNum(v)); } }
    }
    e
}

/// A read of the held state, or None when this module has no reader of that name.
pub fn read(name:&str,key:&str,a:&Value,s:&GameState)->Option<Result<Value,String>> {
    Some(Ok(match name {
        // ---- the build desk's tables
        "tiers"=>json!(tables::BUILD_TIERS.iter().map(|(id,spec)|json!({"id":id,"spec":spec,"label":actions::dev::tier_label(*spec)})).collect::<Vec<_>>()),
        "programs"=>json!(actions::dev::PROGRAMS.iter().map(|(id,label,i)|json!({"id":id,"label":label,"part":parts::PART_IDS[*i]})).collect::<Vec<_>>()),
        "outOfTownName"=>json!(tables::OUT_OF_TOWN_NAME),
        // ---- a building's parts: (rec, month)
        "partSpec"=>json!(parts::part_spec(&at!(a,0),part(key))),
        // ---- plans, sites and what they cost
        // (use, floors, coverage, share of cost to borrow)
        "underwrite"=>lots::with_parcels(|p|{
            let u=devplan::underwrite_development(s,p,key,text(a,0),num(a,1),num(a,2),None,0.0,None,0.5,a[3].as_f64(),Some(devdesk::YOU));
            json!([u.map(|u|json!({"plan":actions::dev::plan_json(&u.plan),"clears":u.clears,"financeable":u.financeable,"appetite":u.appetite}))])
        }),
        "siteCostMult"=>json!(devplan::site_cost_mult(s,key,num(a,0))),
        "siteGround"=>lots::with_parcels(|p|json!(lots::site_ground_mult(p,key))),
        "tradeArea"=>lots::with_parcels(|p|json!(lots::trade_area_demand(&mut lots::TownSnap::new(s,p),p,key,num(a,0)))),
        "retailDemand"=>json!(rent::retail_demand_of(&at!(a,0))),
        // a building as the test draws it, at the rents an underwriter believes: (rec, condition)
        "believedRent"=>json!(rent::use_rent_psf_yr(&at!(a,0),&believed(s),grade(a,1),key,None)),
        "believedOcc"=>json!(rent::use_occupancy(&at!(a,0),&believed(s),key,a[1]==true)),
        // (econ, feet added, months ahead, the asker's lot)
        "forwardVacancy"=>{
            let e=at!(a,0,Econ);
            let own=a[3].as_str().and_then(|b|e.filedAt.as_ref()?.get(b)?.get(key)).map_or(0.0,|v|v.0);
            json!(dirt::value::Supply::of(&land::market_of(&e).expect("a land market"),class(key),own).forward_vacancy(num(a,1),num(a,2)))
        }
        // ---- the tender: (sf), and a stalled frame's: (sf, cost to complete, the old bid)
        "tender"=>json!([contractors::tender_quote(s,key,num(a,0)).map(|(gc,name,markup,ratio)|json!({"gc":gc,"name":name,"markup":markup,"ratio":ratio}))]),
        "siteSeason"=>json!(contractors::site_season(key,num(a,0))),
        "takeoverPrice"=>{
            let (cost,bid)=takeover::takeover_price(s,key,num(a,0),num(a,1),a[2].as_f64());
            json!({"cost":cost,"bid":bid.map(|(gc,name,markup)|json!({"gc":gc,"name":name,"markup":markup}))})
        }
        // ---- the firms that build
        // the firm's own scheme on a lot, assembling its vacant neighbours when `a[1]`
        "scheme"=>lots::with_parcels(|p|engine_rs::state::ADJACENCY.with(|adj|{
            let adj=adj.borrow();
            let map=citygrowth::Map{p,adj:adj.as_deref()};
            let d=citygrowth::dev_scheme(s,&s.rivals[firm_at(s,text(a,0))],&rec_of(p,s,key),&land::market_of(&s.econ).expect("a land market"),Some(&map).filter(|_|a[1]==true));
            json!([d.map(|d|json!({"use":d.on.use_,"site":d.on.site,"floors":d.floors,"winner":d.winner.map(land::class_of),
                "kids":d.kids.iter().map(|(b,price,surplus)|json!({"bbl":b,"price":price,"surplus":surplus})).collect::<Vec<_>>()}))])
        })),
        // the team as the year sizes it, and the firm's money free to put into a scheme
        "team"=>with_firm(s,&a[0],|s,i|lots::with_parcels(|p|{
            let (r,town)=(&s.rivals[i],maturities::Town::new(s,p));
            json!([room::dev_team_sized_with(s,r,Some(&town)).map(|t|json!({"P":t.p,"slots":t.slots,"L":t.l,"D":t.d,"E":t.e,
                "deployable":position::deployable(s,&town,r)}))])
        })),
        // ---- assembled sites
        "siteRoot"=>json!(actions::assembly::site_root(s,key)),
        "bareRec"=>lots::with_parcels(|p|json!([lots::resolve_rec_only(p,s,key)])),
        // ---- marks: a lot, a market and a holding as the test hands them over
        "landValueOf"=>on_land(&at!(a,1),|lp|json!(lp.value(&at!(a,0)))),
        "wreckCost"=>json!(value::wreck_cost(num(a,0),num(a,1))),
        "vacantPossessionCost"=>json!(holding::vacant_possession_cost(&at!(a,0),&at!(a,1),&holding::HoldView::of(&at!(a,2)),num(a,3))),
        // the player's deed as the books hold it: its mark today, the appraisal's own figure, the sales check on it
        "deedMark"=>lots::with_parcels(|p|{
            let mut g=s.clone();
            let (h,rec)=(s.holdings.get(key).expect("a deed of the player's").clone(),rec_of(p,s,key));
            let mut dv=streetmonth::DeskViews::new(p);
            json!({"live":credit::live_holding_value(&mut g,&mut dv,&rec,&h),"value":credit::owned_value_parts(&mut g,&mut dv,&rec,&h).value,
                "adj":mark::market_adj(s,&rec)})
        }),
        _=>return None
    }))
}

/// One engine step on the caller's copy of the state.
pub fn step(name:&str,key:&str,a:&Value,g:&mut GameState)->Option<Result<Value,String>> {
    Some(Ok(match name {
        // the stalled frame on the lot becomes the player's job
        "takeover"=>lots::with_parcels(|p|{takeover::takeover_development(g,p,key,&at!(a,0));Value::Null}),
        // the town's construction queue: (source, start month, delivery month, feet by use)
        "queueProject"=>{supply::queue_supply_project(g,key,SupplySource::from_js(text(a,0)).expect("a source"),a[1].as_f64(),num(a,2),at!(a,3));Value::Null}
        "rescheduleProject"=>{cityjobs::reschedule_supply_project(g,key,num(a,0));Value::Null}
        "stallProject"=>{cityjobs::stall_supply_project(g,key);Value::Null}
        "settleDeliveries"=>json!(supply::settle_supply_deliveries(g)),
        "reconcileQueue"=>{supply::reconcile_supply_queue(g);Value::Null}
        _=>return None
    }))
}
