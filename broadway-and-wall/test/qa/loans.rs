// QA readers and steps: mortgages, appraisals, refinancing, workouts and exchanges. Linked only into the QA build (test/qa.rs).
use super::*;

/// A read of the held state, or None when this module has no reader of that name.
pub fn read(name:&str,key:&str,_a:&Value,s:&GameState)->Option<Result<Value,String>> {
    Some(Ok(match name {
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
    Some(Ok(match name {
        // a purchase of `deeds` (bbl, price) counted towards the open 1031s
        "exchangeReplacement"=>{
            let deeds:Vec<(String,f64)>=serde_json::from_value(a[0].clone()).expect("deeds");
            sale::apply_exchange_replacement(g,&deeds,key);
            Value::Null
        },
        _=>return None
    }))
}
