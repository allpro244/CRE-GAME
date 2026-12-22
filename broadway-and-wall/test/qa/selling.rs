// QA readers and steps: listings, sales, closings, contracts and brokers. Linked only into the QA build (test/qa.rs).
use super::*;

/// A read of the held state, or None when this module has no reader of that name.
pub fn read(name:&str,_key:&str,_a:&Value,_s:&GameState)->Option<Result<Value,String>> {
    Some(Ok(match name {
        _=>return None
    }))
}

/// One engine step on the caller's copy of the state.
pub fn step(name:&str,_key:&str,_a:&Value,g:&mut GameState)->Option<Result<Value,String>> {
    Some(Ok(match name {
        // a talk or contract on a listing that left the market is void
        "reconcileContracts"=>{tenders::reconcile_contracts(g);Value::Null},
        _=>return None
    }))
}
