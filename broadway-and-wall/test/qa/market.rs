// QA readers and steps: rents, cap rates, comps and land prices. Linked only into the QA build (test/qa.rs).
use super::*;
use engine_rs::state::types::{CapPrint,Econ,FirmMind,ParcelRecord,Rival};

fn num(v:&Value)->f64 { v.as_f64().expect("a number") }
/// A row of the state handed over whole.
macro_rules! row { ($t:ty,$v:expr)=>{ serde_json::from_value::<$t>($v.clone()).unwrap_or_else(|e|panic!("{}: {e}",stringify!($t))) } }
fn firm<'a>(s:&'a GameState,id:&Value)->&'a Rival { s.rivals.iter().find(|r|Some(r.id.as_str())==id.as_str()).expect("a firm in the state") }
fn grade(v:&Value)->Option<&'static str> { v.as_str().map(|g|tables::COND_BANDS.iter().map(|b|b.0).find(|x|*x==g).expect("a grade")) }
fn lot(s:&GameState,key:&str)->ParcelRecord { lots::with_parcels(|p|lots::resolve_rec(p,s,&mut lots::TownSnap::new(s,p),key)).expect("a lot in the town") }

/// A read of the held state, or None when this module has no reader of that name.
pub fn read(name:&str,key:&str,a:&Value,s:&GameState)->Option<Result<Value,String>> {
    let name=name.strip_prefix("market:")?;
    Some(Ok(match name {
        "tables"=>json!({"CAP_BASE":tables::CAP_BASE,"OPENING_VAC":tables::OPENING_VAC,"RENT_BASE":tables::RENT_BASE,
            "COMPLETION_SHARE":tables::COMPLETION_SHARE,"BUILD_MONTHS":tables::BUILD_MONTHS}),
        // what a firm pays for a building at the desks' terms today: its value less the closing and the loan's points
        "bidderPays"=>lots::with_parcels(|p|{
            let town=maturities::Town::new(s,p);
            let rec=town.rec(s,key).expect("a lot in the town");
            let r=firm(s,&a[0]);
            town.read(s,|lp,recs,lot_for|{
                let v=dealview::deal_view(s,lp,&rec,key,num(&a[1]),None,None,false,false,false,false).expect("a building to underwrite");
                let u=dealview::value_to(&s.econ,&v,&bidder::bidder_of(s,r),Some(&|k|beliefs::belief_of(s,Some(&r.id),k)));
                let lot=lot_for(&rec);
                let limit=firmplans::firm_limit(s,lp,recs,r,&rec,Some(&v),&Default::default(),lot.as_ref());
                json!({"max":u.v/(1.0+tables::BUY_CLOSING+tables::LOAN_POINTS*u.w),"rE":u.r_e,"advance":v.debt_a,"ratePct":v.rd,
                    "limit":limit.map(|l|l.max)})
            })
        }),
        "saleTerms"=>lots::with_parcels(|p|{
            let town=maturities::Town::new(s,p);
            let rec=town.rec(s,key).expect("a lot in the town");
            let why=match a[2].as_str() {Some("duress")=>seller::SaleWhy::Duress,Some("forced")=>seller::SaleWhy::Forced,Some("voluntary")=>seller::SaleWhy::Voluntary,x=>panic!("no such sale {x:?}")};
            town.read(s,|lp,recs,lot_for|{
                let t=seller::seller_terms(s,lp,recs,firm(s,&a[0]),&rec,key,num(&a[1]),why,grade(&a[3]),lot_for(&rec).as_ref());
                json!({"reserve":t.reserve,"ask":t.ask,"inUse":t.in_use,"read":t.read})
            })
        }),
        "firmLoan"=>json!([workout::row_on(s,a[0].as_str().expect("a firm"),key)]),
        // a print restated to the reference building through the grid its class's last read published
        "capAtRef"=>{
            let p=row!(CapPrint,a[0]);
            let grid=s.econ.capRead.as_ref().and_then(|m|m.get(p.k.as_str())).and_then(|r|r.adj.as_ref()).expect("a published grid");
            json!(capread::to_ref(&p,&grid.iter().map(|x|x.0).collect::<Vec<_>>()))
        },
        "forecastLambda"=>json!(workout::forecast_lambda(&row!(Rival,a[0]),key)),
        "growthBelief"=>json!(workout::growth_belief(s,firm(s,&a[0]),&row!(FirmMind,a[1]),key,num(&a[2]))),
        "envelopeRealisation"=>json!(planning::envelope_realisation(&lot(s,key),&s.econ)),
        "refPipeShare"=>json!(citygrowth::ref_pipe_share(&row!(Econ,a[0]))),
        _=>return None
    }))
}

/// One engine step on the caller's copy of the state.
pub fn step(name:&str,key:&str,a:&Value,g:&mut GameState)->Option<Result<Value,String>> {
    let name=name.strip_prefix("market:")?;
    Some(Ok(match name {
        "recordComp"=>{
            let rec=lot(g,key);
            comps::record_comp(g,&rec,num(&a[0]),a[1].as_str().expect("a buyer"),a[2].as_str().expect("a seller"),false,None,false,None);
            Value::Null
        },
        "tickLandComps"=>{lots::with_parcels(|p|apprmonth::tick_land_comps(g,p));Value::Null},
        // the cause ledger (month/why.rs): each answers the event's id
        "why"=>json!(why::why(g,why::Ev::new(key,a[0].as_str().expect("a line").into()),&row!(Vec<Option<f64>>,a[1]))),
        "whyTrade"=>json!(why_econ::why_trade(g,key)),
        "whyNation"=>json!(why::why_nation(g)),
        "trimWhy"=>{why::trim_why(g);Value::Null},
        "noteReads"=>{econ::note_reads(g);Value::Null},
        _=>return None
    }))
}
