//! A bid round on one deed (RUST_PORT_PLAN.md phase 3, item 6): propmarket.ts
//! `bidRound`, with `purseFloor`, `overFloor`, `shadedBid`, `affordable` and
//! beliefs.ts `hearsOfListing`. Each is the TypeScript function of the same
//! name, line for line, its operations in the same order. Read only: a round
//! on the tape that spends its firms' looks (`tapeLook`, `noteTapePass`) is
//! not ported yet and stops the Rust with "not ported".

use crate::jsnum::{max, min, round};
use crate::state::types::*;
use super::dealview::{self, DealView};
use super::firmplans::{self, Lot, PlanOpts, Underwriting};
use super::room::{self, Recs};
use super::tables as T;
use super::{beliefs, mind, value};

/// The listing as the round reads it (propmarket.ts bidRound's `li`).
#[derive(Clone, Debug, Default)]
pub struct RoundListing {
    pub bbl: String,
    pub ask: f64,
    pub distress: bool,
    pub reserve: Option<f64>,
    pub reason: Option<&'static str>,
    pub receiver_for: Option<String>,
    pub loan_basis: Option<f64>,
    pub listed_m: Option<f64>,
    pub open: bool,
    pub cond: Option<&'static str>,
    pub cond_idx: Option<f64>,
    pub opening: bool,
    pub floor: Option<f64>,
    pub tape: bool,
}

/// propmarket.ts Bid: a firm's bid, its number, its underwriting, what it can fund and its plan.
#[derive(Clone, Debug)]
pub struct Bid { pub r: usize, pub max: f64, pub bid: f64, pub uw: Underwriting, pub afford: f64, pub plan: String, pub kind: &'static str }

/// JavaScript truthiness of an optional number.
fn truthy(x: Option<f64>) -> bool { x.is_some_and(|v| v != 0.0 && !v.is_nan()) }

/// propmarket.ts purseFloor: the least a purse bid is offered at.
pub fn purse_floor(li: &RoundListing) -> f64 {
    let rf = li.receiver_for.as_deref().is_some_and(|x| !x.is_empty());
    let lender_sale = li.distress && (li.reason == Some("receiver") || rf || truthy(li.loan_basis));
    let tape = li.ask * if lender_sale { 0.88 } else { 0.92 };
    if li.distress && li.reason.is_none() && !rf && !truthy(li.loan_basis) { return max(li.reserve.unwrap_or(0.0), tape); }
    if truthy(li.reserve) { li.reserve.unwrap() } else { tape }
}

/// propmarket.ts overFloor: no bidder who clears the floor shades under it.
fn over_floor(bid: f64, cap: f64, floor: f64) -> f64 { if cap >= floor && bid < floor { floor } else { bid } }
/// propmarket.ts shade.
fn shade() -> f64 { 3f64.sqrt() * T::VALUATION_SD }
/// propmarket.ts shadedBid.
fn shaded_bid(mx: f64, n: f64) -> f64 { mx * (1.0 - shade() / max(1.0, n)) }

/// propmarket.ts affordable: the most the firm can fund at the table, keeping `keep` in hand.
pub fn affordable(s: &GameState, lp: &value::LandPx, recs: Recs, r: &Rival, v: &DealView, bbl: &str, ltv_cap: f64, keep: f64) -> f64 {
    let avail = room::equity_room(s, lp, recs, r, Some(bbl)) - keep;
    if !(avail > 0.0) { return 0.0; }
    let a = min(v.debt_a, ltv_cap);
    let p1 = avail / max(0.05, 1.0 + T::BUY_CLOSING - a);
    if a * p1 <= v.debt_cap { p1 } else { (avail + v.debt_cap) / (1.0 + T::BUY_CLOSING) }
}

/// beliefs.ts hearsOfListing: past the premarket every firm hears; inside it only the listing broker's own clients.
pub fn hears_of_listing(s: &GameState, id: &str, bbl: &str, listed_m: Option<f64>) -> bool {
    match listed_m { None => return true, Some(m) if s.month.0 - m >= T::PREMARKET_M => return true, _ => {} }
    beliefs::shop_of(s, id) == beliefs::broker_id_for(s, bbl)
}

/// rivals.ts ownerOf: the first firm whose book lists the deed.
fn owner_of(s: &GameState, bbl: &str) -> Option<usize> { s.rivals.iter().position(|r| r.bbls.iter().any(|b| b == bbl)) }
/// rivals.ts exiting.
fn exiting(r: &Rival) -> bool { r.homeBy.is_some() || r.sellByM.is_some() }

/// propmarket.ts bidRound: every firm on the street that would and could buy this, best first; `n` the room the
/// bidders shade against; and the deal's view.
#[allow(clippy::too_many_arguments)]
pub fn bid_round(s: &GameState, lp: &value::LandPx, recs: Recs, rec: &ParcelRecord, li: &RoundListing, lot: Option<&Lot>) -> (Vec<Bid>, f64, Option<DealView>) {
    let Some(view) = dealview::deal_view(s, lp, rec, &li.bbl, li.ask, li.cond, li.cond_idx, li.open, false, false, false) else { return (Vec::new(), 0.0, None) };
    let floor = li.floor.unwrap_or_else(|| purse_floor(li));
    let seller = owner_of(s, &rec.bbl);
    let mut in_hand: Option<std::collections::HashMap<String, f64>> = None;
    if li.tape { panic!("not ported: propmarket.ts tapeLook (a round on the tape spends its firms' looks)") }
    let mut room_ix: Vec<usize> = Vec::new();
    for (i, r) in s.rivals.iter().enumerate() {
        if r.failedM.is_some() { continue; }
        if Some(i) == seller || truthy(r.stressMs.map(|v| v.0)) || exiting(r) { continue; }
        if !hears_of_listing(s, &r.id, &li.bbl, li.listed_m) { continue; }
        let by = in_hand.get_or_insert_with(|| room::in_hand_counts(s, Some(&rec.bbl)));
        if room::deal_room(s, r, Some(&rec.bbl), Some(by)) <= 0.0 { continue; }
        if li.open && !mind::mind_of(s, r).r#box.worn { continue; }
        if li.ask < room::ticket_of(s, lp, recs, r) { continue; }
        room_ix.push(i);
    }
    let n = room_ix.len() as f64;
    let mut bids: Vec<Bid> = Vec::new();
    for &i in &room_ix {
        let r = &s.rivals[i];
        if !firmplans::box_admits(s, r, rec, Some(&view), &PlanOpts::default()) { continue; }
        let Some(lim) = firmplans::firm_limit(s, lp, recs, r, rec, Some(&view), &PlanOpts::default(), lot) else { continue };
        let mx = lim.max;
        let ltv_cap = room::deal_ltv_cap(s, r);
        let afford = affordable(s, lp, recs, r, &view, &li.bbl, ltv_cap, room::build_equity_of(s, r, lim.plan.inputs.build.unwrap_or(0.0)));
        let want = if li.open { mx } else { over_floor(shaded_bid(mx, n), mx, floor) };
        let mut bid = if afford >= want { want } else if afford >= floor { afford } else { 0.0 };
        bid = round(bid / 1000.0) * 1000.0;
        if !(bid > 0.0) { continue; }
        let debt = min(view.debt_a, ltv_cap) * bid;
        let aum = r.aum.map_or(0.0, |v| v.0);
        let aum_after = aum + bid;
        let reserve = room::reserve_of(s, lp, recs, r);
        let short = max(0.0, bid * (1.0 + T::BUY_CLOSING) - debt + reserve - (r.cash.0 - room::contracted_equity(s, recs, r, Some(&rec.bbl))));
        let draw = max(0.0, short - room::call_for_short(s, r, short));
        let ceiling = mind::mind_of(s, r).ltvMax.0;
        if aum_after > 0.0 && (r.debt.0 + debt + draw) / aum_after > ceiling { continue; }
        if debt + draw > 0.0 && aum > 0.0 && r.debt.0 / aum > ceiling { continue; }
        if debt > 0.0 && !super::rivaldebt::desk_with_room(s, &r.id, debt, li.opening) { continue; }
        bids.push(Bid { r: i, max: mx, bid, uw: lim.uw, afford, plan: lim.plan.label, kind: lim.plan.plan });
    }
    let nb = bids.len() as f64;
    if !li.open && nb > 1.0 {
        let (mut lo, mut sum) = (f64::INFINITY, 0.0);
        for b in &bids { lo = min(lo, b.max); sum += b.max; }
        let v_l = min(lo, (sum / nb) * (1.0 - shade()));
        for b in bids.iter_mut() {
            let lo = if b.max >= floor { max(v_l, floor) } else { v_l };
            let want = b.max - max(0.0, b.max - lo) / nb;
            let aff = b.afford;
            let bid = over_floor(round((if aff >= want { want } else { min(b.bid, aff) }) / 1000.0) * 1000.0, min(b.max, aff), floor);
            if bid > 0.0 && bid < b.bid { b.bid = bid; }
        }
    } else if !li.open && nb > 0.0 && nb < n {
        for b in bids.iter_mut() {
            let want = over_floor(shaded_bid(b.max, nb), b.max, floor);
            let aff = b.afford;
            let bid = over_floor(round((if aff >= want { want } else { min(b.bid, aff) }) / 1000.0) * 1000.0, min(b.max, aff), floor);
            if bid > 0.0 && bid < b.bid { b.bid = bid; }
        }
    }
    // Array.prototype.sort with (x, y) => y.bid - x.bid: stable, every bid a number over 0
    bids.sort_by(|x, y| y.bid.partial_cmp(&x.bid).unwrap());
    (bids, if li.open { n } else { max(1.0, nb) }, Some(view))
}
