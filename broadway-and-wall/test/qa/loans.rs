// QA readers and steps: mortgages, appraisals, refinancing, workouts and exchanges. Linked only into the QA build (test/qa.rs).
use super::*;
use engine_rs::state::types::{Econ,EconNat,ParcelRecord,Tenant};
use quote::Product;

fn sheet(id:&str)->Product { quote::product_by_id(id).unwrap_or_else(||panic!("no loan product {id}")) }
/// argument `i` as the engine's own type
macro_rules! at { ($a:expr,$i:expr)=>{ serde_json::from_value($a[$i].clone()).unwrap_or_else(|e|panic!("argument {}: {e}",$i)) }; ($a:expr,$i:expr,$t:ty)=>{ serde_json::from_value::<$t>($a[$i].clone()).unwrap_or_else(|e|panic!("argument {}: {e}",$i)) } }
fn num(a:&Value,i:usize)->f64 { a[i].as_f64().unwrap_or_else(||panic!("argument {i} is not a number: {}",a[i])) }
/// `rec` as the state holds it, not as the test holds it
fn rec_of(s:&GameState,bbl:&str)->ParcelRecord {
    lots::with_parcels(|p|lots::resolve_rec(p,s,&mut lots::TownSnap::new(s,p),bbl)).expect("missing parcel").clone()
}
fn grade(v:&Value)->Option<&'static str> { v.as_str().map(|g|tables::COND_BANDS.iter().find(|b|b.0==g).map_or("obsolete",|b|b.0)) }
fn stab(v:&Value)->Option<playerquote::StabView> { v.is_object().then(||playerquote::StabView{noi_yr:v["noiYr"].as_f64().unwrap(),value:v["value"].as_f64().unwrap()}) }
fn on_land<R>(e:&Econ,f:impl FnOnce(&value::LandPx)->R)->R { let mk=land::market_of(e); f(&value::LandPx::new(e,mk.as_ref())) }
fn collateral(v:f64,cost_cap:Option<f64>)->balloon::Collateral {
    balloon::Collateral{value:v,noi:0.0,vacant_dirt:false,quote_class:String::new(),hair:1.0,stab:None,cost_cap}
}

/// A read of the held state, or None when this module has no reader of that name.
pub fn read(name:&str,key:&str,a:&Value,s:&GameState)->Option<Result<Value,String>> {
    Some(Ok(match name.strip_prefix("loans.")? {
        // the sheet, whole
        "product"=>serde_json::from_str(tables::PRODUCTS_JSON.iter().find(|r|r[0]==key).unwrap_or_else(||panic!("no loan product {key}"))[1]).unwrap(),
        // (price, noiYr, klass, stab, condition, guarantor's net worth, appraisal): a desk's quote to the player, or to a
        // borrower off the street with the legs its own coupon and proceeds come from
        "quote"|"streetQuote"=>{
            let (p,price,noi,klass,plan,cond)=(sheet(key),num(a,0),num(a,1),a[2].as_str(),stab(&a[3]),a[4].as_str());
            let q=if name=="loans.quote" { playerquote::quote(s,&p,price,noi,klass,plan,cond,a[5].as_f64(),a[6].as_f64()) } else {
                let (principal,rate,_)=quote::street_quote_why(s,&p,price,noi,klass,plan.map(|v|v.value),cond);
                let own=quote::LossAt{yield_pct:Some(100.0*noi/price),rate_pct:None};
                let size=|by:f64|playerquote::size_rest_full(s,&p,by,price,noi,rate,plan,klass,cond);
                let q=size(quote::stated_ltv(s,&p,klass,cond,0.0,own,1.0,false)*price);
                let q=if q.principal==principal {q} else {size(principal)};
                assert!(q.principal==principal,"street quote {} against its legs {}",principal,q.principal);
                q
            };
            json!({"principal":q.principal,"ratePct":q.rate_pct,"dscrConstrained":q.dscr_constrained,"modelConstrained":q.model_constrained,
                "dyConstrained":q.dy_constrained,"debtYield":q.debt_yield,"concWhy":q.conc_why,"holdCapped":q.hold_capped,"stabConstrained":q.stab_constrained,
                "advanceLtvToday":q.advance_ltv_today,"advanceWhy":q.advance_why,"statedLtv":q.stated_ltv,"sheetWhy":q.sheet_why,
                "guarantorConstrained":q.guarantor_constrained,"guarantorWhy":q.guarantor_why,"byLtv":q.by_ltv,"byDscr":q.by_dscr,"byCover":q.by_cover,
                "uwDscr":q.uw_dscr,"byDebtYield":q.by_debt_yield})
        }
        // (klass, condition, off the street, attach, yieldPct, ratePct, over)
        "statedLtv"=>{
            let (p,klass,cond,over)=(sheet(key),a[0].as_str(),a[1].as_str(),a[6].as_f64().unwrap_or(1.0));
            let loss=quote::LossAt{yield_pct:a[4].as_f64(),rate_pct:a[5].as_f64()};
            if a[2]==true { json!({"ltv":quote::stated_ltv(s,&p,klass,cond,num(a,3),loss,over,false),"why":[]}) }
            else { let (ltv,why)=playerquote::stated_ltv_why(s,&p,klass,cond,loss,over); json!({"ltv":ltv,"why":why}) }
        }
        "conditionOk"=>json!(playerquote::condition_ok(&sheet(key),a[0].as_str(),a[1].as_f64())),
        // null: no limit
        "guarantorCap"=>json!([playerquote::guarantor_cap(a[0].as_f64(),&sheet(key))]),
        "concentrationRoom"=>{ let (mult,room,why)=playerquote::concentration_room_why(s,&sheet(key),a[0].as_str()); json!({"mult":mult,"capRoom":room,"why":why}) }
        "allInCostPct"=>json!(buy::all_in_cost_pct(&sheet(key),num(a,0))),
        "requiredDscr"=>json!(quote::required_dscr(s,&sheet(key),a[0].as_str())),
        "monthlyPayment"=>json!(quote::monthly_payment(num(a,0),num(a,1),num(a,2))),
        "appetite"=>json!(lenders::lender_appetite(s,key)),
        "refiCost"=>{ let (fee,penalty)=refi::refi_cost(s,&at!(a,0,Holding),&sheet(key),num(a,1)); json!({"fee":fee,"penalty":penalty}) }
        // (value, costCap)
        "collateralFor"=>json!(refi::collateral_for(&sheet(key),&collateral(num(a,0),a[1].as_f64()))),
        "debtCollateral"=>lots::with_parcels(|p|{
            let mut g=s.clone();
            let mut dv=streetmonth::DeskViews::new(p);
            let mut snap=lots::TownSnap::new(&g,p);
            let rec=lots::resolve_rec(p,&g,&mut snap,key).expect("missing parcel");
            let h=at!(a,0,Holding);
            let c=balloon::debt_collateral(&mut g,&mut dv,p,&mut snap,&h,&rec);
            let (mult,why)=balloon::collateral_haircut_why(&h,g.month.0,&g.econ,&rec);
            assert!(mult==c.hair);
            json!({"value":c.value,"noi":c.noi,"vacantDirt":c.vacant_dirt,"quoteClass":c.quote_class,"hair":{"mult":mult,"why":why},
                "stab":c.stab.map(|v|json!({"noiYr":v.noi_yr,"value":v.value})),"costCap":c.cost_cap})
        }),
        // a roll graded on its own: (tenants, month, econ, the lot)
        "haircut"=>{
            let mut h=at!(a,0,Holding);
            h.tenants=at!(a,1,Vec<Tenant>);
            let (mult,why)=balloon::collateral_haircut_why(&h,num(a,2),&at!(a,3,Econ),&at!(a,4,ParcelRecord));
            json!({"mult":mult,"why":why})
        }
        "expectedPolicyAvg"=>json!(nation::expected_policy_avg(&at!(a,0,EconNat),num(a,1),a[2]==true,num(a,3))),
        "shortIndexFor"=>json!(nation::short_index_for(num(a,0),num(a,1))),
        "couponFundable"=>lots::with_parcels(|p|{
            let mut g=s.clone();
            let mut dv=streetmonth::DeskViews::new(p);
            let mut snap=lots::TownSnap::new(&g,p);
            json!(playerworkout::coupon_fundable(&mut g,&mut dv,p,&mut snap,num(a,0)))
        }),
        "condGrade"=>json!(holding::cond_grade(num(a,0))),
        "conveyedGrade"=>json!(buy::conveyed_grade(s,&rec_of(s,key),key)),
        "rawMarketAppraisal"=>on_land(&s.econ,|lp|json!(tape::raw_market_appraisal_as(s,lp,&rec_of(s,key),key,grade(&a[0])))),
        // (distress, grade): at the grade of the firm that sells it, if one does
        "conveyedValue"=>on_land(&s.econ,|lp|json!(appraise::conveyed_value(s,lp,&rec_of(s,key),a[0]==true,grade(&a[1])))),
        "marketAdj"=>json!(mark::market_adj(s,&rec_of(s,key))),
        // the lot and the market as the test hands them over: (rec, econ, holding, month)
        "holdingValue"=>{
            let (rec,e,h):(ParcelRecord,Econ,Holding)=(at!(a,0),at!(a,1),at!(a,2));
            on_land(&e,|lp|json!(appraise::holding_value(lp,&rec,&e,&holding::HoldView::of(&h),a[3].as_f64())))
        }
        // a lot as the test hands it over, in the held market: (rec, condition, condIdx)
        "assetValueOf"=>on_land(&s.econ,|lp|json!(value::asset_value(lp,&at!(a,0,ParcelRecord),&s.econ,grade(&a[1]).expect("a grade"),a[2].as_f64()))),
        "stabilisedOccupancy"=>json!(value::stabilised_occupancy(&at!(a,0),&at!(a,1))),
        "leaseUpWeight"=>json!(value::lease_up_weight(&at!(a,0),num(a,1))),
        "landAppraisalFloor"=>{ let e=at!(a,1,Econ); on_land(&e,|lp|json!(value::land_appraisal_floor(lp,&at!(a,0),&e,num(a,2),num(a,3)))) }
        // (rec, econ, condition, months since it opened, share let, cap)
        "leaseUpMarkAt"=>{ let e=at!(a,1,Econ); on_land(&e,|lp|json!([value::lease_up_mark_at(lp,&at!(a,0),&e,grade(&a[2]).expect("a grade"),num(a,3),num(a,4),num(a,5),None)])) }
        // what a refinance pays the pool to let this deed go, or null when it is not pledged
        "refiRelease"=>lots::with_parcels(|p|{
            let mut g=s.clone();
            let mut dv=streetmonth::DeskViews::new(p);
            let mut snap=lots::TownSnap::new(&g,p);
            json!(refi::release(&mut g,&mut dv,p,&mut snap,key).map(|(price,unwind)|json!({"price":price,"unwind":unwind})))
        }),
        _=>return None
    }))
}

/// One engine step on the caller's copy of the state.
pub fn step(name:&str,key:&str,a:&Value,g:&mut GameState)->Option<Result<Value,String>> {
    let desks=|g:&mut GameState,run:fn(&mut GameState,&mut streetmonth::DeskViews,&engine_rs::state::JsMap<ParcelRecord>,&mut lots::TownSnap)|{
        lots::with_parcels(|p|{ let mut dv=streetmonth::DeskViews::new(p); let mut snap=lots::TownSnap::new(g,p); run(g,&mut dv,p,&mut snap) });
        Value::Null
    };
    Some(Ok(match name.strip_prefix("loans.")? {
        "tickWorkouts"=>desks(g,playerworkout::tick_workouts),
        "reinstateFundedForeclosures"=>desks(g,playerworkout::reinstate_funded_foreclosures),
        "settleForeclosures"=>{ lots::with_parcels(|p|auction::settle_foreclosures(g,p)); Value::Null }
        // (price, noiYr, lev, condition, klass, stab, guarantor's net worth, spec, appraisal): the note, or null
        "originate"=>json!(balloon::originate(g,&sheet(key),num(a,0),num(a,1),num(a,2),a[3].as_str(),a[4].as_str(),stab(&a[5]),a[6].as_f64(),a[7].as_f64(),a[8].as_f64())),
        // a purchase of `deeds` (bbl, price) counted towards the open 1031s
        "exchangeReplacement"=>{
            let deeds:Vec<(String,f64)>=serde_json::from_value(a[0].clone()).expect("deeds");
            sale::apply_exchange_replacement(g,&deeds,key);
            Value::Null
        },
        _=>return None
    }))
}
