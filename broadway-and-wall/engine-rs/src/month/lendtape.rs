//! THE LENDERS' SHEETS, WORKED OUT ONCE FOR AS LONG AS THEY STAND (CPU_USE_REPORT.md section 27). A month asks what the
//! open lenders charge and how much each has left thousands of times, and between two asks they have seldom changed: a
//! loan signed moves one lender's book, and rates move once a month.
//!
//! WHY AN ANSWER HERE CAN'T GO STALE: `reads` lists every number and name of the game that these answers are worked out
//! of (`Shelf::of`, `Sheet::of` on a building, `going_rate_on`, `writers`, `name_limit`). A tape is used only where
//! that list is, bit for bit, the one it was made on, checked at every ask, so a book written, a loan signed or a lender
//! failing in the middle of a month starts a new tape. Under `still` it is checked once, as nothing can write the game
//! then. With debug checks on, the list is compared at every ask all the same, and every answer worked out again.
//! A new fact read by one of those functions must be added to `reads`: those checks fail where it is not.
use crate::state::types::{Econ, GameState};
use crate::state::{JsMap, JsNum};
use super::quote::{self, Product, Reading, Sheet, Shelf};
use super::{rivaldebt, tables as T};
use std::cell::{Cell, OnceCell, RefCell};
use std::rc::Rc;
use std::sync::Arc;

/// The classes a sheet is kept for ("" is no class); another is worked out each time (land: its risk is read off the land index).
const CLASSES: [&str; 6] = ["", "office", "retail", "multifamily", "house", "industrial"];
const GRADES: [Option<&str>; 5] = [None, Some("good"), Some("standard"), Some("worn"), Some("obsolete")];
const N: usize = T::PRODUCT_ROWS.len();

pub(super) struct Tape {
    made_on: Vec<u64>,
    /// the sheets that would write on a class of building, or on land with no income, with their lenders' places
    writers: [[OnceCell<Vec<(Product, usize)>>; CLASSES.len()]; 2],
    sheets: [[OnceCell<Arc<Sheet>>; CLASSES.len()]; N],
    /// ... by class, grade, and whether the building is of the cheapest construction
    shelves: [[[OnceCell<Rc<Shelf>>; 2]; GRADES.len()]; CLASSES.len()],
    name_limits: OnceCell<Vec<f64>>,
    going: RefCell<Vec<(u64, f64)>>,
}

fn class_at(klass: Option<&str>) -> Option<usize> { let k = klass.unwrap_or(""); CLASSES.iter().position(|c| *c == k) }

fn text(s: &str, put: &mut impl FnMut(u64) -> bool) -> bool {
    if !put(s.len() as u64) { return false; }
    s.as_bytes().chunks(8).all(|c| { let mut b = [0u8; 8]; b[..c.len()].copy_from_slice(c); put(u64::from_le_bytes(b)) })
}
fn num(v: Option<JsNum>, put: &mut impl FnMut(u64) -> bool) -> bool { put(v.is_some() as u64) && put(v.map_or(0, |v| v.0.to_bits())) }
fn map(m: Option<&JsMap<JsNum>>, put: &mut impl FnMut(u64) -> bool) -> bool {
    let Some(m) = m else { return put(u64::MAX) };
    put(m.0.len() as u64) && m.0.iter().all(|(k, v)| text(k, put) && put(v.0.to_bits()))
}
/// Everything the answers are worked out of, a word at a time, until `put` says no.
fn reads(s: &GameState, put: &mut impl FnMut(u64) -> bool) -> bool {
    let e: &Econ = &s.econ;
    let n = e.nat.as_ref();
    let h = &e.history;
    let ends = n.and_then(|n| n.uHist.as_ref()).map(|u| (u.len(), u.first().copied(), u.last().copied()));
    let ls = s.lenders.as_deref().unwrap_or(&[]);
    let px = e.deskPx.as_ref();
    put((s.month.0 == 0.0) as u64) && num(s.bankApp, put) && num(s.cityLots, put) && text(s.citySize.as_deref().unwrap_or(""), put) && put(s.citySize.is_some() as u64)
        && put(e.indexRate.0.to_bits()) && num(e.shortIndex, put) && num(e.cpi, put) && put(e.creditIdx.0.to_bits()) && num(e.creditIdxMean, put)
        && put(n.is_some() as u64) && num(n.map(|n| n.inflExp), put) && num(n.map(|n| n.unemp), put) && num(n.map(|n| n.policy), put) && num(n.and_then(|n| n.creditNat), put)
        && put(ends.map_or(u64::MAX, |e| e.0 as u64)) && num(ends.and_then(|e| e.1), put) && num(ends.and_then(|e| e.2), put)
        && put(h.len() as u64) && num(if h.len() >= 12 { h[h.len() - 12].natUnemp } else { None }, put)
        && put(super::dealview::jobs_outlook(e).to_bits()) && put(super::ratecap::yearly_move(e).to_bits()) && put(super::dealview::risk_ask(e).to_bits()) && map(e.landSigma.as_ref(), put) && map(e.landDrift.as_ref(), put) && map(Some(&e.capRate), put) && map(Some(&e.stock), put)
        && put(ls.len() as u64)
        && ls.iter().all(|l| text(&l.name, put) && put(l.kind as u64) && put(l.capital.0.to_bits()) && put(l.book.0.to_bits())
            && put(super::rivaldebt::capital_left(l).to_bits())
            && put(l.appetite.0.to_bits()) && put(super::aptcap::left(l).to_bits()) && put(l.failedM.is_some() as u64) && map(l.classBook.as_ref(), put))
        && px.is_some_and(|m| put(m.0.len() as u64) && m.0.iter().all(|(k, x)| text(k, put) && put(x.fund.0.to_bits()) && put(x.opex.0.to_bits()) && num(x.scarce, put) && map(Some(&x.el), put) && map(Some(&x.cap), put)))
}

thread_local! {
    /// The game `still` holds (its address, and that of its firms) and which hold it is; the holds given out so far.
    static HELD: Cell<(usize, usize, u64)> = const { Cell::new((0, 0, 0)) };
    static HOLDS: Cell<u64> = const { Cell::new(0) };
}
/// Nothing writes the game while this stands: it borrows it, so the compiler says so. The tape is compared with the game
/// once in that time and not at every ask.
pub(super) struct Still<'a>((usize, usize, u64), std::marker::PhantomData<&'a GameState>);
impl Drop for Still<'_> { fn drop(&mut self) { HELD.set(self.0); } }
pub(super) fn still(s: &GameState) -> Still<'_> {
    let (was, at) = (HELD.get(), s as *const GameState as usize);
    if was.0 != at { HOLDS.set(HOLDS.get() + 1); HELD.set((at, s.rivals.as_ptr() as usize, HOLDS.get())); }
    Still(was, std::marker::PhantomData)
}
/// The hold these firms stand under, as the held game's (0: under none).
pub(crate) fn hold_on(rivals: &[crate::state::types::Rival]) -> u64 { match HELD.get() { (_, at, n) if at == rivals.as_ptr() as usize => n, _ => 0 } }

/// The tape for the game as it stands. None where a lender's price is not on the books (it is then worked out of more
/// of the game than `reads` lists): the caller works everything out afresh.
pub(super) fn tape(s: &GameState) -> Option<Rc<Tape>> {
    // the last tape, and the hold it was compared under (0: under none)
    thread_local! { static LAST: RefCell<(Option<Rc<Tape>>, u64)> = const { RefCell::new((None, 0)) }; }
    let hold = match HELD.get() { (at, _, n) if at == s as *const GameState as usize => n, _ => 0 };
    LAST.with(|last| {
        let (last, under) = &mut *last.borrow_mut();
        if let Some(t) = last.as_ref() {
            let same = || { let mut at = 0; reads(s, &mut |w| { let same = t.made_on.get(at) == Some(&w); at += 1; same }) && at == t.made_on.len() };
            if hold != 0 && *under == hold { debug_assert!(same()); return Some(t.clone()); }
            if same() { *under = hold; return Some(t.clone()); }
        }
        let px = s.econ.deskPx.as_ref()?;
        if T::PRODUCT_ROWS.iter().any(|r| px.get(r.1).is_none()) { return None; }
        let mut made_on = Vec::with_capacity(last.as_ref().map_or(0, |t| t.made_on.len()));
        if !reads(s, &mut |w| { made_on.push(w); true }) { return None; }
        let t = Rc::new(Tape { made_on, writers: Default::default(), sheets: Default::default(), shelves: Default::default(), name_limits: Default::default(), going: Default::default() });
        (*last, *under) = (Some(t.clone()), hold);
        Some(t)
    })
}

impl Tape {
    /// `quote::writers`, listed. None for a class it does not know.
    pub(super) fn writers(&self, s: &GameState, noi_yr: f64, klass: Option<&str>) -> Option<&[(Product, usize)]> {
        let work = || quote::writers(s, noi_yr, klass).collect::<Vec<_>>();
        let v = self.writers[(noi_yr > 0.0) as usize][class_at(klass)?].get_or_init(work);
        debug_assert!(work().iter().map(|x| (x.0.at, x.1)).eq(v.iter().map(|x| (x.0.at, x.1))));
        Some(v)
    }
    /// A listed product's sheet on a class of building (`Sheet::of`; a land sheet reads the land index, not listed here).
    pub(super) fn sheet(&self, s: &GameState, p: &Product, klass: Option<&str>) -> Arc<Sheet> {
        let Some(k) = class_at(klass).filter(|_| quote::on_income(p)) else { return Sheet::of(s, p, klass, 0.0) };
        let d = self.sheets[p.at][k].get_or_init(|| Sheet::of(s, p, klass, 0.0));
        debug_assert!(Sheet::of(s, p, klass, 0.0).same(d));
        d.clone()
    }
    pub(super) fn shelf(&self, s: &GameState, klass: Option<&str>, read: Reading) -> Rc<Shelf> {
        let fresh = || Rc::new(Shelf::of(s, klass, read));
        let (Some(k), Some(g)) = (class_at(klass), GRADES.iter().position(|g| *g == read.condition)) else { return fresh() };
        let x = self.shelves[k][g][read.cheap as usize].get_or_init(fresh);
        debug_assert!(Shelf::of(s, klass, read).same(x));
        x.clone()
    }
    /// The most each lender holds against one name (`name_limit`), in the lenders' order.
    pub(super) fn name_limits(&self, s: &GameState) -> &[f64] {
        let work = || s.lenders.as_deref().unwrap_or(&[]).iter().map(|l| rivaldebt::name_limit(s, l)).collect::<Vec<_>>();
        let v = self.name_limits.get_or_init(work);
        debug_assert!(work().iter().map(|x| x.to_bits()).eq(v.iter().map(|x| x.to_bits())));
        v
    }
    pub(super) fn going_rate_pct(&self, s: &GameState, ltv: f64) -> f64 {
        let known = self.going.borrow().iter().find(|x| x.0 == ltv.to_bits()).map(|x| x.1);
        let work = || quote::going_rate_on(s, &self.shelf(s, None, Reading::default()), ltv);
        let v = known.unwrap_or_else(work);
        debug_assert!(v.to_bits() == work().to_bits());
        if known.is_none() { let mut g = self.going.borrow_mut(); if g.len() < 64 { g.push((ltv.to_bits(), v)); } }
        v
    }
}
