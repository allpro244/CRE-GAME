// QA readers and steps: letters of intent, brokers, tours and auto-lease. Linked only into the QA build (test/qa.rs).
use super::*;
use engine_rs::state::types::{Econ, ParcelRecord, Tenant, LOI};
use tenantmkt::DealSide;

/// an argument read as the engine's own type; a row missing a field the engine needs is an error, never a default
macro_rules! arg { ($a:ident,$i:expr)=>{ arg!($a,$i,_) }; ($a:ident,$i:expr,$t:ty)=>{ serde_json::from_value::<$t>($a[$i].clone()).map_err(|e|format!("argument {}: {e}",$i)) } }
fn num(a:&Value,i:usize)->f64 { a[i].as_f64().unwrap_or_else(||panic!("argument {i}: a number")) }
fn side(v:&Value)->Option<DealSide> {
    let f=|k:&str|v[k].as_f64().unwrap_or_else(||panic!("a deal's {k}"));
    (!v.is_null()).then(||DealSide{post:f("post"),joint:f("joint"),res:f("res")})
}
/// the state with this holding on its book: the reads below take the building as the test hands it over
fn with(s:&GameState,h:&Holding)->GameState { let mut g=s.clone(); g.holdings.set(&h.bbl,h.clone()); g }

/// A read of the held state, or None when this module has no reader of that name.
pub fn read(name:&str,key:&str,a:&Value,s:&GameState)->Option<Result<Value,String>> { answer(name,key,a,s).transpose() }
fn answer(name:&str,key:&str,a:&Value,s:&GameState)->Result<Option<Value>,String> {
    Ok(Some(match name {
        // the broker's reach and when it pays: (months on the market, exclusive) and (.., months to let, term)
        "reach"=>json!(leasereads::reach_of(num(a,0),a[1]==true)),
        "exclusivePays"=>json!(assetmgmt::exclusive_pays(num(a,0),num(a,1),num(a,2))),
        // the free months a lease year carries, by use
        "freeMaxYr"=>json!({"office":tenantmkt::free_ceil_m(1200.0,"office")/100.0,"retail":tenantmkt::free_ceil_m(1200.0,"retail")/100.0,
            "industrial":tenantmkt::free_ceil_m(1200.0,"industrial")/100.0}),
        "leaseShape"=>{let (face,free)=tenantmkt::lease_shape(num(a,0),num(a,1),num(a,2),num(a,3),key,num(a,4));json!({"face":face,"freeM":free})},
        "refreshShare"=>json!(leasereads::renewal_refresh_share(num(a,0))),
        "paidShare"=>json!(tenantmkt::paid_share(num(a,0),num(a,1))),
        "letterTerms"=>{let (rent,ti,free)=leasedesk::letter_terms(num(a,0),num(a,1),num(a,2),num(a,3),key,num(a,4));json!({"rentPsf":rent,"tiPsf":ti,"freeM":free})},
        // a firm's first choice against its runner-up (null when it has none)
        "deal"=>{
            let (best,alt)=(side(&a[0]).ok_or("no first choice")?,side(&a[1]));
            json!(match key {
                "bargain"=>tenantmkt::bargain(&best,alt.as_ref()),
                "dealEff"=>tenantmkt::deal_eff(&best,alt.as_ref()),
                "walkAway"=>tenantmkt::firm_walk_away(&best,alt.as_ref()),
                _=>return Err(format!("missing deal read {key}"))
            })
        },
        "tourOpen"=>{
            let o=side(&a[0]).ok_or("no first choice")?;
            let opt=leasedesk::TourOpt{joint:o.joint,post:o.post,res:o.res,u:a[0]["u"].as_f64()};
            let (bid,res,taste,post,joint)=leasedesk::tour_open(&opt,side(&a[1]).as_ref(),num(a,2),num(a,3));
            json!({"bid":bid,"res":res,"tasteU":taste,"read":{"post":post,"joint":joint}})
        },
        "stampReservation"=>{let mut l:LOI=arg!(a,0)?;leasedesk::stamp_reservation(&mut l,num(a,1),a[2].as_f64(),None,None);json!(l)},
        "tenantAnswer"=>match respond::tenant_answer(&arg!(a,0)?,num(a,1),num(a,2),a[3]==true,num(a,4)) {
            respond::Answer::Took=>json!({"outcome":"took"}),
            respond::Answer::Walked=>json!({"outcome":"walked"}),
            respond::Answer::Countered(target)=>json!({"outcome":"countered","target":target})
        },
        "mandateScore"=>json!(autolease::loi_mandate_score(&arg!(a,0)?,num(a,1))),
        // the bridge desk's plan: what is left of it at an age, and the month its clock runs from
        "seasonPlan"=>json!([balloon::season_plan(playerquote::StabView{noi_yr:num(a,0),value:num(a,1)},num(a,2)).map(|p|json!({"noiYr":p.noi_yr,"value":p.value}))]),
        "planStart"=>json!(balloon::plan_start_m(&serde_json::from_value(json!({"bbl":"","boughtM":a[0],"deliveredM":a[1],"renovatingUntilM":a[2],
            "costBasis":0,"loan":null,"condition":"standard","tenants":[],"cfHistory":[]})).map_err(|e|e.to_string())?)),
        "score"=>json!(rent::overall_score(&arg!(a,1,ParcelRecord)?,&arg!(a,0,Econ)?,a[2].as_str(),a[3].as_f64())),
        "scoreVac"=>json!(rent::score_vac_of(&arg!(a,0,Econ)?,key,num(a,1))),
        "suiteSf"=>json!(lots::typical_suite_sf(&arg!(a,0,ParcelRecord)?,key)),
        // auto-lease on a building: (record, holding, ...)
        "autoWait"=>json!(autolease::auto_wait_months(s,&arg!(a,0,ParcelRecord)?,&arg!(a,1,Holding)?,key)),
        "autoAccept"=>{
            let (rec,h):(ParcelRecord,Holding)=(arg!(a,0)?,arg!(a,1)?);
            let r=autolease::auto_accept(&mut with(s,&h),&rec,&h.bbl,&arg!(a,2)?);
            json!({"askPsf":r.ask_psf,"askNE":r.ask_ne,"acceptNE":r.accept_ne,"acceptPsf":r.accept_psf,"waitM":r.wait_m,"ratePct":r.rate_pct,"carryPsf":r.carry_psf})
        },
        "streetPackage"=>{let (ti,free,face)=autolease::street_package(s,&arg!(a,0,ParcelRecord)?,&arg!(a,1,Holding)?,&arg!(a,2)?);json!({"tiMid":ti,"freeMid":free,"faceMid":face})},
        "marketFloor"=>{
            let (rec,h):(ParcelRecord,Holding)=(arg!(a,0)?,arg!(a,1)?);
            // a letter or a signed lease: only its use is read
            let mut l=autolease::auto_probe_loi(s,&rec,&h,"office");
            l.r#use=arg!(a,2)?;
            json!(autolease::auto_market_floor(&with(s,&h),&rec,&h.bbl,&l))
        },
        // the caps in force on a holding, and what they allow on a term and rent (a missing limit is no limit)
        "capsOf"=>{let c=autolease::auto_caps_of(s,&arg!(a,0,Holding)?);json!({"free":c.free,"ti":c.ti,"mkt":c.mkt,"maxSf":c.max_sf})},
        "capLimits"=>{
            let c=autolease::AutoCaps{free:a[0]["free"].as_f64(),ti:a[0]["ti"].as_f64(),mkt:a[0]["mkt"]==true,max_sf:a[0]["maxSf"].as_f64()};
            let mut l:LOI=serde_json::from_value(json!({"id":-1,"bbl":"","name":"","kind":"new","sf":1,"rentPsf":0,"termM":0,"tiPsf":0,"freeM":0,"sector":"finance","credit":0,"net":false,"expiresM":0})).unwrap();
            (l.termM.0,l.rentPsf.0)=(num(a,1),num(a,2));
            let (free,ti)=autolease::auto_cap_limits(&c,&l);
            json!({"freeM":free.is_finite().then_some(free),"tiPsf":ti.is_finite().then_some(ti)})
        },
        // how long each leg's empty space has been on the market, after a look at month a[2]
        "marketedSpace"=>{let mut h:Holding=arg!(a,1)?;leasingmonth::age_marketed_space(&arg!(a,0,ParcelRecord)?,&mut h,num(a,2));json!(h)},
        // the underwriting of a scheme on a site: its plan, and whether a desk funds it
        "underwrite"=>lots::with_parcels(|p|{
            let ltc=a[3].as_f64();
            let u=devplan::underwrite_development(s,p,key,a[0].as_str().unwrap(),num(a,1),num(a,2),None,0.0,None,0.5,ltc);
            json!([u.map(|u|json!({"plan":engine_rs::actions::dev::plan_json(&u.plan),"clears":u.clears,"financeable":u.financeable,"appetite":u.appetite}))])
        }),
        // what a letter on the holding is written against: the face, and the package off it
        "letterPost"=>{let (rec,h):(ParcelRecord,Holding)=(arg!(a,0)?,arg!(a,1)?);let (face,pkg)=leasedesk::letter_post(&s.econ,&rec,&h,key,a[2]==true);json!({"face":face,"pkg":pkg})},
        // the fit-out the street puts in a renewed suite, a foot, before a letter rounds it
        "renewalFit"=>{let (rec,h):(ParcelRecord,Holding)=(arg!(a,0)?,arg!(a,1)?);json!(leasedesk::fit_out_psf(&s.econ,&rec,&h,key,num(a,2),0.0,1.0)*num(a,3))},
        // one draw from a random stream, on the seed and streams a test hands over: the value and the streams after it
        "rngDraw"=>{
            let mut g=s.clone();
            (g.seed.0,g.rng.0,g.streams)=(num(a,0),num(a,1),arg!(a,2)?);
            let u=nation::draw(&mut g,key);
            json!([u,g.rng,g.streams])
        },
        // a touring firm's patience and the share it holds back
        "holdBack"=>{
            let i=s.econ.seekers.iter().flatten().position(|k|k.fid.0==num(a,0)).ok_or("no such firm looking")?;
            let (patience,share)=streetmonth::hold_back(s,&streetmonth::firm_of_seeker(s,i).ok_or("a firm with no books")?,key,false);
            json!({"patienceM":patience,"share":share})
        },
        // what a firm on no tour offers for a suite in the player's building, or the tenant sitting in it, as a share of the post
        "offerForPlayer"=>lots::with_parcels(|p|{
            let mut g=s.clone();
            let mut dv=streetmonth::DeskViews::new(p);
            let (rec,mut firm):(ParcelRecord,Tenant)=(arg!(a,0)?,arg!(a,1)?);
            let h=s.holdings.get(&rec.bbl).ok_or("not the player's building")?;
            let cond=h.condIdx.map(|v|v.0);
            let score=rent::overall_score(&rec,&s.econ,Some(key),cond);
            let mkt=rent::use_rent_psf_yr(&rec,&s.econ,h.condition.as_str(),key,cond);
            let sf=firm.sf.0;
            // a sitting tenant offers after the month's two draws on it, whether it fails and whether it stays (tick_leasing)
            if a[4]==true { for _ in 0..2 { draws::rng(&mut g); } }
            let o=streetmonth::offer_for_player(&mut g,&mut dv,&mut firm,key,sf,&rec,score,mkt,num(a,2),num(a,3),a[4]==true);
            Ok::<_,String>(json!({"bid":o.bid,"res":o.res}))
        })?,
        _=>return Ok(None)
    }))
}

/// One engine step on the caller's copy of the state.
pub fn step(name:&str,key:&str,a:&Value,g:&mut GameState)->Option<Result<Value,String>> { run(name,key,a,g).transpose() }
fn run(name:&str,key:&str,a:&Value,g:&mut GameState)->Result<Option<Value>,String> {
    Ok(Some(match name {
        // a letter signed on the building: the letter as it stands after, and why it was refused (null when it signed)
        "signLoi"=>{
            let (rec,mut l):(ParcelRecord,LOI)=(arg!(a,0)?,arg!(a,1)?);
            let said=signing::sign_loi(g,&rec,key,&mut l,a[2].as_f64());
            json!([l,said.err()])
        },
        // a month of the player's leasing, the auto-lease desk alone, and the letters whose space has gone
        "tickLeasing"|"autoLeaseDesk"|"withdrawDeadLetters"=>lots::with_parcels(|p|{
            let mut snap=lots::TownSnap::new(g,p);
            match name {
                "tickLeasing"=>leasingmonth::tick_leasing(g,p,&mut snap),
                "autoLeaseDesk"=>autolease::auto_lease_desk(g,p,&mut snap),
                _=>signing::withdraw_dead_letters(g,p,&mut snap,num(a,0),a[1].as_str())
            }
            Value::Null
        }),
        // every firm's book let go of a deed that left it
        "clearRivalClaims"=>{playernotes::clear_rival_claims(g,key);Value::Null},
        _=>return Ok(None)
    }))
}
