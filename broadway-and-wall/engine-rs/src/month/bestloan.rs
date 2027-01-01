//! THE BEST LONG-TERM LOAN ON A BUILDING, now and a year ago, and what changed it (the Lenders page).
//!
//! The largest loan any of the nine lenders would write today on a building of yours, bridge and mezzanine money left
//! out, by the same quote the refinance desk shows (refi.rs, playerquote.rs quote, buy.rs player_rate). Each quarter end
//! it is written down with what it was struck on, so a year later the change can be taken apart by asking today's
//! lenders again: for the building as it was, then at the rates of the time too, then for your net worth and your record
//! of the time too. What is still missing from the loan of the time is what the lenders themselves changed. The parts add up to
//! the whole. A player with no building sees the town's middle office building, as a buyer would be quoted on it.
//! It records and reads; nothing in the month decides on any of it.
use crate::jsnum::{fixed, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::lots::{self, TownSnap};
use super::playerquote::{self as pq, StabView};
use super::pricing::short_index_of;
use super::quote as qt;
use super::streetmonth::DeskViews;
use super::{balloon, buy, networth, value};

/// A year of quarter ends and the one before it.
const KEEP_Q: usize = 6;

/// A building as a lender reads it.
#[derive(Clone)]
pub struct Pledge { pub value: f64, pub basis: f64, pub noi: f64, pub hair: f64, pub klass: String, pub cond: String, pub spec: Option<f64>, pub stab: Option<StabView>,
    /// the loan it already carries, which a new one pays off (playerloans.rs `owed_on`)
    pub owed: Option<(String, f64, f64)> }
#[derive(Clone)]
pub struct Best { pub id: &'static str, pub lender: &'static str, pub amount: f64, pub rate: f64, pub floating: bool, pub term_m: f64, pub binding: &'static str }

/// What a quote's size stops at, in the refinance card's words.
pub fn binding_word(q: &pq::PlayerQuote) -> &'static str {
    let is = |x: Option<bool>| x == Some(true);
    if is(q.guarantor_constrained) { "your net worth" } else if is(q.hold_capped) { "this lender's limit on one loan" } else if is(q.stab_constrained) { "value once let" }
    else if q.dy_constrained { "debt yield" } else if is(q.model_constrained) { "this lender's risk model" } else if q.dscr_constrained { "income" } else if q.room_capped { "what this lender has left to lend you" } else { "value" }
}

/// The largest long-term loan on offer (of two the same size, the cheaper).
pub fn best_loan(s: &GameState, c: &Pledge, nw: f64) -> Option<Best> {
    let (klass, cond) = (Some(c.klass.as_str()), Some(c.cond.as_str()));
    let read = qt::Reading { condition: cond, cheap: c.spec.is_some_and(|v| pq::build_tier(v) == "value"), kept: c.hair };
    let old = c.owed.as_ref().map(|o| (o.0.as_str(), o.1, o.2));
    let mut top: Option<(qt::Product, f64, pq::PlayerQuote)> = None;
    for pr in qt::products() {
        if pr.mezz || pr.bridge || !qt::on_income(&pr) { continue; }
        if !pq::product_open(s, &pr) || !qt::window_open(s, &pr) || !read.taken(&pr) { continue; }
        let q = pq::quote_over(s, &pr, c.basis, c.noi, klass, c.stab, cond, Some(nw), Some(c.value), old);
        let a = round(q.principal * c.hair);
        if !(a > 0.0) { continue; }
        if top.as_ref().is_none_or(|t| a > t.1 || (a == t.1 && q.rate_pct < t.2.rate_pct)) { top = Some((pr, a, q)); }
    }
    let (pr, amount, q) = top?;
    let rate = buy::player_rate(s, &pr, q.rate_pct, amount, c.basis, c.noi, read, klass, c.stab, Some(nw), None, Some(c.value), old).0;
    Some(Best { id: pr.id, lender: pr.lender, amount, rate, floating: pr.floating, term_m: pr.term_m, binding: binding_word(&q) })
}

/// A building of yours as the refinance desk reads it (balloon.rs debt_collateral); None for bare land.
pub fn pledge_owned(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str) -> Option<Pledge> {
    let h = s.holdings.get(bbl)?.clone();
    let rec = lots::resolve_rec(p, s, snap, bbl)?;
    let c = balloon::debt_collateral(s, dv, p, snap, &h, &rec);
    if c.vacant_dirt { return None; }
    Some(Pledge { value: c.value, basis: c.cost_cap.map_or(c.value, |k| min(c.value, k)), noi: c.noi, hair: c.hair, klass: c.quote_class, cond: h.condition.as_str().into(), spec: rec.buildSpec.map(|v| v.0), stab: c.stab, owed: super::playerloans::owed_on(s, &h) })
}
/// The town's middle office building as the buy desk reads one whose owner has not opened the books (planning.rs
/// street_appraisal, room.rs in_place_noi), its leases as every lender reads them.
pub fn pledge_ref(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbl: &str) -> Option<Pledge> {
    let rec = lots::resolve_rec(p, s, snap, bbl).filter(standing)?;
    let grade = super::flats::grade_of(s, &rec);
    let m = super::land::market_kept(&s.econ);
    let idx = super::holding::cond_idx_for_grade(s, &rec, Some(grade));
    let v = value::asset_value(&value::LandPx::new(&s.econ, m.as_deref()), &rec, &s.econ, grade, Some(idx)) * super::mark::market_adj(s, &rec);
    if !(v > 0.0) { return None; }
    let noi = super::dealview::owners_noi_after_tax_yr(s, &rec, super::holding::initial_condition(&rec), v);
    let stab = balloon::stab_view_for(&rec, &s.econ, grade, v, None, super::appraise::ground_on(s, &rec));
    Some(Pledge { value: v, basis: v, noi, hair: balloon::read_of(s, &rec, None).kept, klass: rec.class.as_str().into(), cond: grade.into(), spec: rec.buildSpec.map(|x| x.0), stab, owed: None })
}
fn standing(r: &ParcelRecord) -> bool { r.class != AssetClass::Land && r.bldgArea.0 > 0.0 }
/// The office building worth the town's median among those kept well enough for any lender ("standard" or better); a
/// town without one, its median building.
pub fn pick_ref(s: &GameState, p: &JsMap<ParcelRecord>) -> Option<String> {
    let town = super::maturities::Town::new(s, p);
    let all: Vec<(String, f64, bool)> = town.read(s, |lp, recs, _| super::lanes::read(s, lp, recs, p.len(), 32, |lp, recs, i| {
        let rec = recs(&p.0[i].0).filter(standing)?;
        if s.holdings.get(&rec.bbl).is_some() { return None; }
        let idx = super::stamps::street_cond_idx_at(s, &rec);
        let g = super::tables::COND_BANDS.iter().find(|b| idx >= b.1).map_or("obsolete", |b| b.0);
        let v = value::asset_value(lp, &rec, &s.econ, g, Some(idx));
        if v > 0.0 { Some((rec.bbl.clone(), v, rec.class == AssetClass::Office && (g == "good" || g == "standard"))) } else { None }
    })).into_iter().flatten().collect();
    let mut v: Vec<&(String, f64, bool)> = all.iter().filter(|x| x.2).collect();
    if v.is_empty() { v = all.iter().collect(); }
    super::firmops::js_sort_by(&mut v, |a, b| a.1 - b.1);
    v.get(v.len() / 2).map(|x| x.0.clone())
}

/// The month's last step, at a quarter end: the best loan on each building you own (with none, on the middle office
/// building), and what it was struck on.
pub fn record_quarter(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    if s.month.0 % 3.0 != 0.0 || s.creditLog.is_none() { return; }
    let mut snap = TownSnap::new(s, p);
    let mut dv = DeskViews::new(p);
    let mut bbls: Vec<String> = s.holdings.keys().map(|b| b.to_string()).collect();
    if bbls.is_empty() {
        let kept = s.creditLog.as_ref().unwrap().refBbl.clone().filter(|b| lots::resolve_rec(p, s, &mut snap, b).is_some_and(|r| standing(&r)));
        let b = kept.or_else(|| pick_ref(s, p));
        s.creditLog.as_mut().unwrap().refBbl = b.clone();
        bbls.extend(b);
    }
    let nw = networth::net_worth(s, &mut dv, p, &mut snap);
    let m = s.month;
    let mut marks: Vec<(String, CreditMark)> = Vec::new();
    for b in bbls {
        let c = if s.holdings.get(&b).is_some() { pledge_owned(s, &mut dv, p, &mut snap, &b) } else { pledge_ref(s, p, &mut snap, &b) };
        let Some(c) = c else { continue };
        let q = best_loan(s, &c, nw);
        marks.push((b, CreditMark { m, v: JsNum(round(c.value)), b: if c.basis < c.value { Some(JsNum(round(c.basis))) } else { None }, n: JsNum(round(c.noi)),
            h: if c.hair < 1.0 { Some(JsNum(fixed(c.hair, 4))) } else { None }, c: c.cond, p: q.as_ref().map(|q| q.id.to_string()),
            a: JsNum(q.as_ref().map_or(0.0, |q| q.amount)), r: JsNum(q.as_ref().map_or(0.0, |q| q.rate)) }));
    }
    let row = CreditQuarter { m, idx: s.econ.indexRate, short: JsNum(short_index_of(&s.econ)), nw: JsNum(round(nw)) };
    let g = s.creditLog.as_mut().unwrap();
    g.q.push(row);
    if g.q.len() > KEEP_Q { let k = g.q.len() - KEEP_Q; g.q.drain(..k); }
    let from = g.q[0].m.0;
    // a building sold, or land it was cleared to, is dropped with its quotes
    g.marks.retain(|b, _| marks.iter().any(|x| x.0 == b));
    for (b, x) in marks {
        if g.marks.get(&b).is_none() { g.marks.set(&b, Vec::new()); }
        let v = g.marks.get_mut(&b).unwrap();
        v.push(x);
        v.retain(|x| x.m.0 >= from);
    }
}

/// The loan now against a year ago.
pub struct Compare {
    pub bbl: String, pub address: String, pub reference: bool, pub value: f64, pub noi: f64, pub idx: f64, pub short: f64, pub nw: f64,
    pub now: Option<Best>, pub then: Option<(CreditMark, CreditQuarter)>,
    /// marks on your record, now and then
    pub marks: [usize; 2],
    /// of the change in the loan's size: the rates' part, the building's, your net worth's, your record's and the lenders' own
    pub by: [f64; 5],
}
/// The marks a lender still counts on your record, `ago` months back (pricing.rs sponsor_standing), each as old as it
/// was then.
fn record_then(s: &GameState, ago: f64) -> Vec<SponsorEvent> {
    let m = s.month.0;
    s.sponsor.events.iter().filter(|e| e.m.0 <= m - ago && m - ago - e.m.0 < super::tables::SPONSOR_MEMORY_M)
        .map(|e| SponsorEvent { m: JsNum(e.m.0 + ago), ..e.clone() }).collect()
}
/// On a copy of the state: the economy's rates are set to the time's and put back.
pub fn compare(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> Option<Compare> {
    let mut snap = TownSnap::new(s, p);
    let mut dv = DeskViews::new(p);
    let owned = s.holdings.get(bbl).is_some();
    let bbl = if owned { bbl.to_string() } else {
        s.creditLog.as_ref().and_then(|g| g.refBbl.clone()).filter(|b| lots::resolve_rec(p, s, &mut snap, b).is_some_and(|r| standing(&r))).or_else(|| pick_ref(s, p))?
    };
    let c = if owned { pledge_owned(s, &mut dv, p, &mut snap, &bbl)? } else { pledge_ref(s, p, &mut snap, &bbl)? };
    let address = lots::resolve_rec(p, s, &mut snap, &bbl)?.address.clone();
    let nw = networth::net_worth(s, &mut dv, p, &mut snap);
    let now = best_loan(s, &c, nw);
    let (idx, short, month) = (s.econ.indexRate, short_index_of(&s.econ), s.month.0);
    // the quarter end a year back, or the oldest kept of a building with less of a record
    let then = s.creditLog.as_ref().and_then(|g| {
        let v = g.marks.get(&bbl)?;
        let k = v.iter().rev().find(|x| x.m.0 <= month - 12.0).or_else(|| v.first()).filter(|x| x.m.0 < month)?;
        Some((k.clone(), g.q.iter().find(|q| q.m.0 == k.m.0)?.clone()))
    });
    let mut by = [0.0; 5];
    let mut marks = [record_then(s, 0.0).len(), 0];
    if let Some((k, q)) = &then {
        let amt = |b: Option<Best>| b.map_or(0.0, |b| b.amount);
        let was = Pledge { value: k.v.0, basis: k.b.map_or(k.v.0, |v| v.0), noi: k.n.0, hair: k.h.map_or(1.0, |v| v.0), cond: k.c.clone(), ..c.clone() };
        let a_now = amt(now.clone());
        let a_bldg = amt(best_loan(s, &was, nw));
        let kept = s.econ.shortIndex;
        s.econ.indexRate = q.idx; s.econ.shortIndex = Some(q.short);
        let a_rate = amt(best_loan(s, &was, nw));
        let a_you = amt(best_loan(s, &was, q.nw.0));
        let rec = record_then(s, month - k.m.0);
        marks[1] = rec.len();
        let own = std::mem::replace(&mut s.sponsor.events, rec);
        let a_rec = amt(best_loan(s, &was, q.nw.0));
        s.sponsor.events = own;
        s.econ.indexRate = idx; s.econ.shortIndex = kept;
        by = [a_bldg - a_rate, a_now - a_bldg, a_rate - a_you, a_you - a_rec, a_rec - k.a.0];
    }
    Some(Compare { bbl, address, reference: !owned, value: c.value, noi: c.noi, idx: idx.0, short, nw, now, then, marks, by })
}
