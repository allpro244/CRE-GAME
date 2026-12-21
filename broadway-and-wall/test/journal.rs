// Compiled only in the isolated copy of the crate. Opt in per operation.
// Never infer a posting from a change in the observed closing balance.
use std::cell::RefCell;
use wasm_bindgen::prelude::*;
type Entry = (String,String,String,String,f64,String,u32,Option<usize>);
thread_local! {static ROWS: RefCell<Option<Vec<Entry>>> = const { RefCell::new(None) };}
#[wasm_bindgen]
pub fn journal_begin() {
    ROWS.with(|r| assert!(r.replace(Some(Vec::new())).is_none(), "unread journal"));
}
#[wasm_bindgen]
pub fn journal_finish() -> String {
    CLOSING.with(|c| assert!(c.borrow().is_none(),"unfinished closing"));
    ROWS.with(|r| serde_json::to_string(&r.take().expect("journal not open")).unwrap())
}
#[track_caller]
pub fn post(a:&str, f:&str, cat:&str, cp:&str, d:f64, deed:&str) {
    let line=std::panic::Location::caller().line();
    ROWS.with(|r| {
        if let Some(rows)=r.borrow_mut().as_mut() {
            assert!(d.is_finite());
            if d!=0.0 {
                let (tx,other)=CLOSING.with(|c| {
                    let scope=c.borrow();
                    match scope.as_ref() {
                        Some((tx,buyer,bbl)) if bbl==deed =>
                            (Some(*tx),if cat=="sale" {buyer.clone()} else {cp.into()}),
                        _ => (None,cp.into())
                    }
                });
                rows.push((a.into(),f.into(),cat.into(),other,d,deed.into(),line,tx));
            }
        }
    });
}

// A rival closing spans the seller settlement and the later equity debit.
// Keep its identifier local to this recording, never on a game object.
thread_local! {static CLOSING: RefCell<Option<(usize,String,String)>> = const { RefCell::new(None) };}
pub fn begin_close(buyer:String,deed:&str) {
    ROWS.with(|rows| {
        if let Some(rows)=rows.borrow().as_ref() {
            CLOSING.with(|c| assert!(c.replace(Some((rows.len(),buyer,deed.into()))).is_none()));
        }
    });
}
pub fn end_close() { CLOSING.with(|c| { c.take(); }); }

// THE PLACEBO OF MINDS (tools/competitor-proof.mjs MIND_FLAT=1): every firm founded at the median of its kind's ranges.
thread_local! {static MIND_FLAT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };}
#[wasm_bindgen]
pub fn mind_flat(on:bool) { MIND_FLAT.with(|f| f.set(on)); }
/// A founding draw, or `median` while the placebo is on.
pub fn drawn(own:f64, median:f64)->f64 { if MIND_FLAT.with(|f| f.get()) {median} else {own} }
