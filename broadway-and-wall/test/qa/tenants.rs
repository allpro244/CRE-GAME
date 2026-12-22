// QA readers and steps: tenants, rents and a building's condition. Linked only into the QA build (test/qa.rs).
use super::*;
use engine_rs::{actions, land::{market as M, value as V}, state::types::*};

fn num(v:&Value)->f64 {v.as_f64().expect("number")}
macro_rules! row {($v:expr)=>{serde_json::from_value($v.clone()).expect("row")}}

/// A made-up lot: the fields the test names, the rest blank.
fn lot(v:&Value)->ParcelRecord {
    let mut full=json!({"bbl":"fixture","address":"","borough":"","block":"","lot":"","zoneDist":"","farMaxComm":0,"farMaxRes":0,"bldgClass":"",
        "district":"","class":"office","lotArea":0,"bldgArea":0,"floors":0,"yearBuilt":0,"unitsRes":0,"assessedLand":0,"assessedTotal":0,
        "demandScore":0,"landPsf":0,"landPsfHistory":[],"imputed":[],"centroid":[0,0]});
    for (k,x) in v.as_object().expect("record") {full[k]=x.clone();}
    row!(full)
}
/// A made-up holding, the same way.
fn deed(v:&Value)->Holding {
    let mut full=json!({"bbl":"fixture","boughtM":0,"costBasis":0,"loan":null,"condition":"standard","tenants":[],"cfHistory":[],"programsDone":{}});
    for (k,x) in v.as_object().expect("holding") {full[k]=x.clone();}
    row!(full)
}
fn parts4(v:&Value)->parts::Parts {parts::of(&row!(v))}
/// The held economy with the fields handed over in place of its own (null: the economy has none).
fn econ_with(s:&GameState,v:&Value)->Econ {
    let mut e=s.econ.clone();
    for (k,x) in v.as_object().expect("economy") {match k.as_str() {
        "stock"=>e.stock=row!(x),"occupied"=>e.occupied=row!(x),"rentIdx"=>e.rentIdx=row!(x),
        "darkSf"=>e.darkSf=row!(x),"pool"=>e.pool=row!(x),"turnMeas"=>e.turnMeas=row!(x),"effRentIdx"=>e.effRentIdx=row!(x),
        "rentFilt"=>e.rentFilt=row!(x),"comps"=>e.comps=row!(x),"tierCtx"=>e.tierCtx=row!(x),
        _=>panic!("no fixture for econ.{k}")
    }}
    e
}
fn grade(v:&Value)->Option<&'static str> {v.as_str().map(|x|tables::COND_BANDS.iter().map(|b|b.0).find(|g|*g==x).expect("a grade"))}

/// The rules that need no town: a building's age, its parts, its rent for quality, and a landlord's book.
fn rule(name:&str,a:&Value,s:&GameState)->Option<Value> {
    Some(match name {
        "condGrade"=>json!(holding::cond_grade(num(&a[0]))),
        "condCeiling"=>json!(rent::cond_ceiling(&lot(&a[0]),num(&a[1]))),
        "unrecordedCondIdx"=>json!(rent::unrecorded_cond_idx(&lot(&a[0]),num(&a[1]))),
        "overallScore"=>json!(rent::overall_score(&lot(&a[0]),&econ_with(s,&a[1]),a[2].as_str(),a[3].as_f64())),
        "specRentMult"=>json!(rent::spec_rent_mult(row!(a[0]),a[1].as_str().expect("a use"))),
        "heightPremium"=>json!(V::height_cost(engine_rs::land::market::OFFICE,num(&a[0]))),
        "openingCondIdx"=>json!(V::opening_cond_idx(num(&a[0]))),
        "condWear"=>json!(leasedesk::cond_wear(&lot(&a[0]),num(&a[1]))),
        "partNew"=>json!(dealview::part_new(&lot(&a[0]),num(&a[1]))),
        "partsMean"=>json!(parts::parts_mean(&parts4(&a[0]))),
        "catchUpCapex"=>json!(dealview::catch_up_capex_parts(&lot(&a[0]),num(&a[1]),num(&a[2]),num(&a[3]),a.get(4).filter(|p|!p.is_null()).map(parts4))),
        "plantSave"=>json!(holding::plant_save(&lot(&a[0]),&holding::HoldView::of(&deed(&a[1])))),
        "stepParts"=>{
            let mut p=parts4(&a[1]);
            actions::dev::step_parts(&lot(&a[0]),&mut p,num(&a[2]),num(&a[3]),a[4]==true,num(&a[5]));
            json!(parts::to(p))
        },
        "tables"=>json!({"MAX_COVERAGE":{"office":V::MAX_COVERAGE[M::OFFICE],"retail":V::MAX_COVERAGE[M::RETAIL],
            "multifamily":V::MAX_COVERAGE[M::MULTIFAMILY],"industrial":V::MAX_COVERAGE[M::INDUSTRIAL]},
            "PART_WEAR":tables::PART_WEAR.iter().map(|(k,v)|(*k,*v)).collect::<std::collections::BTreeMap<_,_>>(),
            "BTS_TERM_DEFAULT_Y":devplan::bts_term_y(None)}),
        // the space market
        "housableStock"=>json!(econ::housable_stock(&econ_with(s,&a[0]),a[1].as_str().unwrap())),
        "turnoverYr"=>json!(econ::turnover_yr(&econ_with(s,&a[0]),a[1].as_str().unwrap())),
        "reletLag"=>json!(econ::relet_lag(&econ_with(s,&a[0]),a[1].as_str().unwrap())),
        "residenceVac"=>json!(citygrowth::residence_vac(&econ_with(s,&a[0]),a[1].as_str().unwrap())),
        "betweenTenantsSf"=>json!(econ::between_tenants_sf(num(&a[2]),a[1].as_str().unwrap(),&econ_with(s,&a[0]))),
        "reletMonths"=>json!(econ::relet_months(a[0].as_str().unwrap())),
        // the month's rent read off the leases, on the index it opened with
        "filteredReadOut"=>json!([econ::filtered_read_out(&mut econ_with(s,&a[0]),a[1].as_str().unwrap(),num(&a[2]))
            .map(|(face,eff,conc,sf,n)|json!({"face":face,"eff":eff,"conc":conc,"sf":sf,"n":n}))]),
        "darkCostStep"=>json!(tenantmkt::dark_cost_step(a[0].as_str().unwrap(),num(&a[1]),num(&a[2]),num(&a[3]),a[4].as_f64())),
        "reviewAsk"=>{
            let mut book:LandlordAsk=row!(a[0]);
            let o=&a[4];
            tenantmkt::review_ask(&mut book,&econ_with(s,&a[1]),a[2].as_str().unwrap(),num(&a[3]),&tenantmkt::Review{
                m:num(&o["m"]),months_to_let:num(&o["monthsToLet"]),dark_m:o["darkM"].as_f64(),stressed:o["stressed"]==true,
                infl12:num(&o["infl12"]),hold_face:o["holdFace"]==true,going:num(&o["going"])});
            json!(book)
        },
        _=>return None
    })
}

/// A read of the held state, or None when this module has no reader of that name.
pub fn read(name:&str,key:&str,a:&Value,s:&GameState)->Option<Result<Value,String>> {
    if name=="tenantRule" {return rule(key,a,s).map(Ok);}
    Some(Ok(match name {
        "streetCondIdxAt"=>json!(stamps::street_cond_idx_at(s,&lot(&a[0]))),
        // the grade of a building no firm owns
        "streetCondition"=>json!(flats::grade_with(s,&lot(&a[0]),None)),
        "conveyedCondIdx"=>json!(buying::conveyed_cond_idx(s,&lot(&a[0]))),
        "condIdxForGrade"=>json!(holding::cond_idx_for_grade(s,&lot(&a[0]),grade(&a[1]))),
        // what a build-to-suit's shell needs against what its tenant pays; `need` is null when no rent builds it
        "btsRentRead"=>lots::with_parcels(|p|json!([devplan::bts_rent_read(s,p,key,a[0].as_str().unwrap(),num(&a[1]),num(&a[2]),num(&a[3]),num(&a[4]))
            .map(|(market,ceiling,need,sf)|json!({"market":market,"ceiling":ceiling,"need":need,"sf":sf}))])),
        // a firm's own price for a made-up building, let and stabilised
        "stabilisedBid"=>{
            let rec=lot(&a[0]);
            let r=s.rivals.iter().find(|r|r.id==key).expect("no such firm");
            let cond=grade(&a[1]).expect("a grade");
            let mk=land::market_of(&s.econ);
            let lp=value::LandPx::new(&s.econ,mk.as_ref());
            let px=value::asset_value(&lp,&rec,&s.econ,cond,None);
            let mut v=dealview::deal_view(s,&lp,&rec,&rec.bbl,px,Some(cond),None,false,false,false,false).expect("a building");
            v.noi_pre=v.stab_pre;
            let sig=|k:&str|beliefs::belief_of(s,Some(&r.id),k);
            let uw=dealview::value_to(&s.econ,&v,&bidder::bidder_of(s,r),Some(&sig));
            json!({"noiYr":v.stab_pre-v.lease_cap,"price":uw.v})
        },
        _=>return None
    }))
}

/// One engine step on the caller's copy of the state.
pub fn step(name:&str,_key:&str,a:&Value,g:&mut GameState)->Option<Result<Value,String>> {
    Some(Ok(match name {
        // `times` closings on each lot, each paying the shop that works it a fee
        "brokerFees"=>{
            let lots:Vec<String>=row!(a[0]);
            for b in &lots {for _ in 0..num(&a[1]) as usize {buy::credit_broker_fee(g,b);}}
            Value::Null
        },
        // a month of the build-to-suit desk: signed terms lapse, listed sites meet tenants
        "tickBuildToSuit"=>{devplan::tick_build_to_suit(g);Value::Null},
        _=>return None
    }))
}
