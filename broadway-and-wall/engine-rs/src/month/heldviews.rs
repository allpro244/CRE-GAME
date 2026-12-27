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
use std::rc::Rc;
use std::sync::Arc;
use crate::state::types::{GameState, ParcelRecord};

thread_local! {
    /// Bumped by every hold: views from an earlier hold are not this state's.
    static GEN: Cell<u64> = const { Cell::new(0) };
    /// The held state's address while a step runs on it (0 otherwise).
    static HELD_AT: Cell<usize> = const { Cell::new(0) };
    /// The lots' records as resolveRec gives them (the interface's reads, actions/queries.rs with_rec): hold
    /// generation, month, and the record by bbl (None: no such lot).
    static RECS: RefCell<Option<(u64, f64, HashMap<String, Option<Rc<ParcelRecord>>>)>> = RefCell::new(None);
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

/// What `standing` keeps of the town while no building changes.
#[derive(Default)]
struct Standing {
    /// each block's skyline
    cornice: crate::fxhash::FxMap<String, f64>,
    /// each lot's record as resolveRec gives it (None: no such lot)
    recs: crate::fxhash::FxMap<String, Option<Arc<ParcelRecord>>>,
    /// the town's floor area and demand (lots.rs TownSnap)
    town: Option<super::lots::TownSnap>,
}
thread_local! {
    /// The town while `standing` runs (None: not running).
    static STANDING: RefCell<Option<Standing>> = const { RefCell::new(None) };
}
/// Run `f`, in which no building rises, falls or changes its lot, and no block's demand drifts (the opening street's
/// twelve years: only tenants move), reading each block's skyline and each lot's record once. Without it every lot's
/// record was put together again each month of the twelve years, most of a new game's wait on a big town (owner's PC,
/// 2026-12-21: 50 s). A debug build reads every record afresh beside the kept one and stops on a difference. A run
/// inside another keeps the outer one's town.
pub fn standing<R>(f: impl FnOnce() -> R) -> R {
    if STANDING.with(|c| c.borrow().is_some()) { return f(); }
    STANDING.with(|c| *c.borrow_mut() = Some(Default::default()));
    let r = f();
    STANDING.with(|c| *c.borrow_mut() = None);
    r
}
/// The town snapshot `standing` keeps (`build` at its first read), or None where it is not running.
pub fn standing_town(build: impl FnOnce() -> super::lots::TownSnap) -> Option<super::lots::TownSnap> {
    let was = STANDING.with(|c| c.borrow().as_ref().map(|x| x.town.clone()))?;
    Some(was.unwrap_or_else(|| {
        let t = build();
        STANDING.with(|c| if let Some(x) = c.borrow_mut().as_mut() { x.town = Some(t.clone()); });
        t
    }))
}
/// A lot's record while `standing` runs, resolved at its first read and only re-dated after (the month and the town's
/// age are all of it that moves); resolved afresh where it is not running, and for the player's own deeds, whose
/// tenants decide an anchor's draw.
pub fn standing_rec(s: &GameState, bbl: &str, resolve: impl Fn() -> Option<ParcelRecord>) -> Option<Arc<ParcelRecord>> {
    if s.holdings.get(bbl).is_some() || STANDING.with(|c| c.borrow().is_none()) { return resolve().map(Arc::new); }
    let kept = STANDING.with(|c| c.borrow_mut().as_mut().and_then(|x| x.recs.get_mut(bbl)).map(|r| {
        if let Some(r) = r {
            if r.siteAt.as_ref().map(|a| a.m) != Some(s.month) {
                let r = Arc::make_mut(r);
                if let Some(a) = r.siteAt.as_mut() { a.m = s.month; }
                r.maturity = Some(crate::state::JsNum(super::lots::town_maturity(s)));
            }
        }
        r.clone()
    }));
    if let Some(r) = kept {
        #[cfg(debug_assertions)]
        assert_eq!(serde_json::to_string(&r.as_deref()).unwrap(), serde_json::to_string(&resolve()).unwrap(), "standing: the record of {bbl} moved");
        return r;
    }
    let r = resolve().map(Arc::new);
    STANDING.with(|c| if let Some(x) = c.borrow_mut().as_mut() { x.recs.insert(bbl.to_string(), r.clone()); });
    r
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
pub fn rec(s: &GameState, bbl: &str, compute: impl FnOnce() -> Option<ParcelRecord>) -> Option<Rc<ParcelRecord>> {
    if !is_held(s) { return compute().map(Rc::new); }
    let (g, m) = (GEN.with(|g| g.get()), s.month.0);
    if let Some(v) = RECS.with(|c| c.borrow().as_ref().filter(|(cg, cm, _)| *cg == g && *cm == m).and_then(|(_, _, x)| x.get(bbl).cloned())) {
        return v;
    }
    let v = compute().map(Rc::new);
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
/// Every block's datum at once, for a step that is about to read a lot of each: `compute` tells those this held state has not
/// read this month, and a block read before keeps what it was. Nothing for any other state, or while `standing` runs.
pub fn cornices_ahead(s: &GameState, compute: impl FnOnce(&dyn Fn(&str) -> bool) -> Vec<(String, f64)>) {
    if !is_held(s) || STANDING.with(|c| c.borrow().is_some()) { return; }
    let (_, _, known) = cornices(s);
    let read = compute(&|block| known.lock().unwrap().contains_key(block));
    known.lock().unwrap().extend(read);
}
/// value.ts corniceDatum's memo: the block's datum as this held state first read it this month (`compute` where it
/// has not), or `compute` itself for any state that is not the held one.
pub fn cornice(s: &GameState, block: &str, compute: impl FnOnce() -> f64) -> f64 {
    if let Some(v) = STANDING.with(|c| c.borrow().as_ref().map(|x| x.cornice.get(block).copied())) {
        return v.unwrap_or_else(|| {
            let v = compute();
            STANDING.with(|c| { if let Some(x) = c.borrow_mut().as_mut() { x.cornice.insert(block.to_string(), v); } });
            v
        });
    }
    if !is_held(s) { return compute(); }
    let (_, _, known) = cornices(s);
    if let Some(v) = known.lock().unwrap().get(block).copied() { return v; }
    let v = compute();
    known.lock().unwrap().insert(block.to_string(), v);
    v
}
