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
                            (*tx,if cat=="sale" {buyer.clone()} else {cp.into()}),
                        _ => (None,cp.into())
                    }
                });
                rows.push((a.into(),f.into(),cat.into(),other,d,deed.into(),line,tx));
                if cat=="sale" { CLOSING.with(|c| { let named=c.borrow().as_ref().is_some_and(|x| x.0.is_none() && x.2==deed); if named { c.take(); } }); }
            }
        }
    });
}

// A rival closing spans the seller settlement and the later equity debit.
// Keep its identifier local to this recording, never on a game object.
thread_local! {static CLOSING: RefCell<Option<(Option<usize>,String,String)>> = const { RefCell::new(None) };}
pub fn begin_close(buyer:String,deed:&str) {
    ROWS.with(|rows| {
        if let Some(rows)=rows.borrow().as_ref() {
            CLOSING.with(|c| assert!(c.replace(Some((Some(rows.len()),buyer,deed.into()))).is_none()));
        }
    });
}
/// Who took a deed that left the register by a road with no closing of its own: named on the seller's side alone.
/// Holds for the next sale only.
pub fn name_buyer(buyer:&str,deed:&str) {
    ROWS.with(|rows| if rows.borrow().is_some() { CLOSING.with(|c| assert!(c.replace(Some((None,buyer.into(),deed.into()))).is_none())); });
}
pub fn end_close() { CLOSING.with(|c| { c.take(); }); }

// THE WRITE TRACE: every assignment to a balance the audit tracks, with the line of the engine it stands on
// (qa-observer.mjs wraps each one). A leg says what the money was for; a write only says that the balance moved, so an
// unexplained balance names the code that moved it instead of being guessed at.
type Write = (String,String,f64,String,usize);
thread_local! {static WRITES: RefCell<Vec<Write>> = const { RefCell::new(Vec::new()) };}
pub trait Balance { fn amount(&self) -> f64; }
impl Balance for crate::state::JsNum { fn amount(&self) -> f64 { self.0 } }
impl Balance for Option<crate::state::JsNum> { fn amount(&self) -> f64 { self.map_or(0.0, |v| v.0) } }
/// The owner of a balance, by the audit's key for it (test/money-audit.mjs accounts).
pub trait Account { fn key(&self) -> String; }
use crate::state::types as t;
impl Account for t::Rival { fn key(&self) -> String { format!("rival:{}",self.id) } }
impl Account for t::Lender { fn key(&self) -> String { format!("bank:{}",self.name) } }
impl Account for t::CityGov { fn key(&self) -> String { "city".into() } }
impl Account for t::Contractor { fn key(&self) -> String { format!("gc:{}",self.id.0) } }
impl Account for t::Builder { fn key(&self) -> String { format!("builder:{}",self.id) } }
impl Account for t::PlayerFund { fn key(&self) -> String { "fund".into() } }
impl<A: Account> Account for &mut A { fn key(&self) -> String { (**self).key() } }
pub fn wrote(a:String, f:&str, d:f64, site:&str) {
    ROWS.with(|r| if let Some(rows)=r.borrow().as_ref() {
        if d!=0.0 { WRITES.with(|w| w.borrow_mut().push((a,f.into(),d,site.into(),rows.len()))); }
    });
}
/// Where the journal stands, and back to it: an action worked out in full on a copy and then refused (actions/mod.rs
/// advance_cap_refusal) moved nothing, so what it posted on the way is taken off again.
#[wasm_bindgen]
pub fn journal_mark() -> Vec<u32> { ROWS.with(|r| vec![r.borrow().as_ref().map_or(0, |x| x.len()) as u32, WRITES.with(|w| w.borrow().len()) as u32]) }
#[wasm_bindgen]
pub fn journal_undo(rows: u32, writes: u32) {
    ROWS.with(|r| if let Some(x)=r.borrow_mut().as_mut() { x.truncate(rows as usize); });
    WRITES.with(|w| w.borrow_mut().truncate(writes as usize));
}
#[wasm_bindgen]
pub fn journal_writes() -> String { WRITES.with(|w| serde_json::to_string(&w.take()).unwrap()) }

// THE PLACEBO OF MINDS (tools/competitor-proof.mjs MIND_FLAT=1): every firm founded at the median of its kind's ranges.
thread_local! {static MIND_FLAT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };}
#[wasm_bindgen]
pub fn mind_flat(on:bool) { MIND_FLAT.with(|f| f.set(on)); }
/// A founding draw, or `median` while the placebo is on.
pub fn drawn(own:f64, median:f64)->f64 { if MIND_FLAT.with(|f| f.get()) {median} else {own} }

// THE CREDIT CRUNCH (tools/shocks/capital.mjs): every lending sheet and construction desk at a share of its advance.
// At 1, the untouched run, `x * 1` and `x / 1` are `x` bit for bit.
thread_local! {static LENDING: std::cell::Cell<f64> = const { std::cell::Cell::new(1.0) };}
#[wasm_bindgen]
pub fn lending_share(share:f64) {
    LENDING.with(|l| l.set(share));
    // a residual land price holds a construction loan's size and is kept by its market, which the switch does not change
    for part in &crate::month::value::LAND_READ { part.lock().unwrap().clear(); }
}
pub fn lending()->f64 { LENDING.with(|l| l.get()) }
