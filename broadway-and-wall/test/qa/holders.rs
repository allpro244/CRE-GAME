// QA readers and steps: private owners: what they hold, borrow, ask and leave. Linked only into the QA build (test/qa.rs).
use super::*;

/// A read of the held state, or None when this module has no reader of that name.
pub fn read(name:&str,_key:&str,_a:&Value,_s:&GameState)->Option<Result<Value,String>> {
    Some(Ok(match name {
        _=>return None
    }))
}

/// One engine step on the caller's copy of the state.
pub fn step(name:&str,_key:&str,_a:&Value,_g:&mut GameState)->Option<Result<Value,String>> {
    Some(Ok(match name {
        _=>return None
    }))
}
