//! THE HELD STATE'S VIEWS (RUST_PORT_PLAN.md phase 5, the held month's speed).
//!
//! TypeScript keeps some reads of the town for as long as the state object lives in the month: value.ts
//! corniceDatum memoises each block's skyline per state object (a WeakMap, dropped at the month's opening,
//! freshMonthViews), built block by block at the first read. A Rust step rebuilt them at every step. The state held
//! in Rust between steps (month::hold_json) is one object for as long as it is held, as TypeScript's is for the month,
//! so its views are kept here, keyed to the hold (a generation bumped by every hold) and the month, and built lazily
//! at the first read, as TypeScript builds them. A re-hold (the state given back to TypeScript and read in again)
//! starts them afresh. Any other state (a step replayed on its own JSON, a copy a step makes of the state) is not the
//! held one and reads as before.
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use crate::state::types::GameState;

thread_local! {
    /// Bumped by every hold: views from an earlier hold are not this state's.
    static GEN: Cell<u64> = const { Cell::new(0) };
    /// The held state's address while a step runs on it (0 otherwise).
    static HELD_AT: Cell<usize> = const { Cell::new(0) };
    /// The lots' records as resolveRec gives them (the interface's reads, actions/queries.rs with_rec): hold
    /// generation, month, and the record by bbl (None: no such lot).
    static RECS: RefCell<Option<(u64, f64, HashMap<String, Option<std::rc::Rc<crate::state::types::ParcelRecord>>>)>> = RefCell::new(None);
    /// The blocks' skyline (value.ts corniceDatum): hold generation, month, and the datum by block.
    static CORNICE: RefCell<Option<Cornice>> = const { RefCell::new(None) };
}
type Cornice = (u64, f64, std::sync::Arc<std::sync::Mutex<crate::fxhash::FxMap<String, f64>>>);
/// What a lane reads and adds to (month::lanes): which state is held, and its skylines, one map for every lane, so a
/// block first read on a lane is this hold's as it would be read here.
#[derive(Clone)]
pub(super) struct Lent { gen: u64, held_at: usize, cornice: Option<Cornice> }
pub(super) fn lend(s: &GameState) -> Lent {
    let cornice = if is_held(s) { Some(cornices(s)) } else { None };
    Lent { gen: GEN.get(), held_at: HELD_AT.get(), cornice }
}
pub(super) fn borrow(l: Lent) { GEN.set(l.gen); HELD_AT.set(l.held_at); CORNICE.with(|c| *c.borrow_mut() = l.cornice); }
pub(super) fn give_back() { HELD_AT.set(0); CORNICE.with(|c| *c.borrow_mut() = None); RECS.with(|c| *c.borrow_mut() = None); }
/// The held state's skylines as read so far this month.
fn cornices(s: &GameState) -> Cornice {
    let (g, m) = (GEN.get(), s.month.0);
    CORNICE.with(|c| {
        let mut c = c.borrow_mut();
        if !matches!(&*c, Some((cg, cm, _)) if *cg == g && *cm == m) { *c = Some((g, m, Default::default())); }
        c.clone().unwrap()
    })
}

/// A new state is held: its views start empty.
pub fn new_hold() {
    GEN.with(|g| g.set(g.get() + 1));
    CORNICE.with(|c| *c.borrow_mut() = None);
    RECS.with(|c| *c.borrow_mut() = None);
}
/// A lot's record as resolveRec gives it, kept for the held state (`compute` where it has not been read, or for any
/// state that is not the held one). The interface's reads resolve the same lot again and again (a screen asks a
/// dozen reads of each deed it draws), and TypeScript's screen resolves it once and passes the record; resolving it
/// in every Rust read cost ~165 µs a call (RUST_PORT_PLAN.md phase 6, finding 1). Nothing between two holds or two
/// actions changes a record: an action that changes the state starts a new generation (actions/mod.rs call_held).
pub fn rec(s: &GameState, bbl: &str, compute: impl FnOnce() -> Option<crate::state::types::ParcelRecord>) -> Option<std::rc::Rc<crate::state::types::ParcelRecord>> {
    if !is_held(s) { return compute().map(std::rc::Rc::new); }
    let (g, m) = (GEN.with(|g| g.get()), s.month.0);
    if let Some(v) = RECS.with(|c| c.borrow().as_ref().filter(|(cg, cm, _)| *cg == g && *cm == m).and_then(|(_, _, x)| x.get(bbl).cloned())) {
        return v;
    }
    let v = compute().map(std::rc::Rc::new);
    RECS.with(|c| {
        let mut c = c.borrow_mut();
        if !matches!(&*c, Some((cg, cm, _)) if *cg == g && *cm == m) { *c = Some((g, m, HashMap::new())); }
        c.as_mut().unwrap().2.insert(bbl.to_string(), v.clone());
    });
    v
}
/// Run a step on the held state `s`, marking it as the held one for the step's views.
pub fn on_held<R>(s: &mut GameState, f: impl FnOnce(&mut GameState) -> R) -> R {
    HELD_AT.with(|h| h.set(s as *const GameState as usize));
    let r = f(s);
    HELD_AT.with(|h| h.set(0));
    r
}
/// The held state's key for its views (the hold generation and the month), or None for any other state.
pub fn held_key(s: &GameState) -> Option<(u64, f64)> { if is_held(s) { Some((GEN.with(|g| g.get()), s.month.0)) } else { None } }
fn is_held(s: &GameState) -> bool {
    let at = HELD_AT.with(|h| h.get());
    at != 0 && at == s as *const GameState as usize
}
/// value.ts corniceDatum's memo: the block's datum as this held state first read it this month (`compute` where it
/// has not), or `compute` itself for any state that is not the held one.
pub fn cornice(s: &GameState, block: &str, compute: impl FnOnce() -> f64) -> f64 {
    if !is_held(s) { return compute(); }
    let (_, _, known) = cornices(s);
    if let Some(v) = known.lock().unwrap().get(block).copied() { return v; }
    let v = compute();
    known.lock().unwrap().insert(block.to_string(), v);
    v
}
