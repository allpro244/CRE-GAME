//! A bid round on one deed (RUST_PORT_PLAN.md phase 3, item 6): propmarket.ts
//! `bidRound`, with `purseFloor`, `overFloor`, `shadedBid`, `affordable` and
//! beliefs.ts `hearsOfListing`. Each is the TypeScript function of the same
//! name, line for line, its operations in the same order. A round on the tape
//! spends its firms' looks (`planTapeLooks`, `tapeLook`, `noteTapePass`),
//! ported here too, on a working copy of every firm's look record (`Looks`)
//! that the caller writes back.

use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::dealview::{self, DealView};
use super::firmplans::{self, Lot, PlanOpts, Underwriting};
use super::room::{self, Recs};
use super::tables as T;
use super::{beliefs, closing, mind, value};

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
pub fn shaded_bid(mx: f64, n: f64) -> f64 { mx * (1.0 - shade() / max(1.0, n)) }

/// propmarket.ts affordable: the most the firm can fund at the table, its loan's fee with it, keeping `keep` in hand.
pub fn affordable(s: &GameState, lp: &value::LandPx, recs: Recs, r: &Rival, v: &DealView, rec: &ParcelRecord, ltv_cap: f64, keep: f64) -> f64 {
    let avail = room::equity_room(s, lp, recs, r, Some(&rec.bbl)) - keep;
    closing::purse_price(s, r, rec, min(v.debt_a, ltv_cap), v.debt_cap, avail)
}

/// beliefs.ts hearsOfListing: past the premarket every firm hears; inside it only the listing broker's own clients.
pub fn hears_of_listing(s: &GameState, id: &str, bbl: &str, listed_m: Option<f64>) -> bool {
    match listed_m { None => return true, Some(m) if s.month.0 - m >= T::PREMARKET_M => return true, _ => {} }
    beliefs::broker_is(s, bbl, &beliefs::shop_of(s, id))
}

/// rivals.ts ownerOf: the first firm whose book lists the deed.
fn owner_of(s: &GameState, bbl: &str) -> Option<usize> { crate::state::firm_of(&s.rivals, bbl) }
/// rivals.ts exiting.
fn exiting(r: &Rival) -> bool { r.homeBy.is_some() || r.sellByM.is_some() }

/// One firm's bid in a building's round: its best plan's price, shaded against the room of `n`, as far as it can fund it.
#[allow(clippy::too_many_arguments)]
fn firm_bid(s: &GameState, lp: &value::LandPx, recs: Recs, i: usize, rec: &ParcelRecord, li: &RoundListing, lot: Option<&Lot>, view: &DealView, n: f64, floor: f64) -> Option<Bid> {
    let r = &s.rivals[i];
    let lim = firmplans::firm_limit(s, lp, recs, r, rec, Some(view), &PlanOpts::default(), lot)?;
    let mx = lim.max;
    let ltv_cap = room::deal_ltv_cap(s, r);
    let afford = affordable(s, lp, recs, r, view, rec, ltv_cap, room::build_equity_of(s, r, lim.plan.inputs.build.unwrap_or(0.0)));
    let want = if li.open { mx } else { over_floor(shaded_bid(mx, n), mx, floor) };
    let mut bid = if afford >= want { want } else if afford >= floor { afford } else { 0.0 };
    bid = round(bid / 1000.0) * 1000.0;
    if !(bid > 0.0) { return None; }
    let debt = min(view.debt_a, ltv_cap) * bid;
    let aum = r.aum.map_or(0.0, |v| v.0);
    let aum_after = aum + bid;
    let reserve = room::reserve_of(s, lp, recs, r);
    let cost = bid * (1.0 + T::BUY_CLOSING) + reserve;
    let free = r.cash.0 - room::contracted_equity(s, recs, r, Some(&rec.bbl));
    // an account that pays the whole price is not short whatever the loan costs, so no desk is asked
    let fee = if cost > free { closing::closing_fee(s, r, rec, bid, debt) } else { 0.0 };
    let short = max(0.0, cost - debt + fee - free);
    let draw = max(0.0, short - room::call_for_short(s, r, short));
    let ceiling = mind::mind_of(s, r).ltvMax.0;
    if aum_after > 0.0 && (r.debt.0 + debt + draw) / aum_after > ceiling { return None; }
    if debt + draw > 0.0 && aum > 0.0 && r.debt.0 / aum > ceiling { return None; }
    if debt > 0.0 && !super::rivaldebt::desk_with_room(s, &r.id, debt, li.opening) { return None; }
    Some(Bid { r: i, max: mx, bid, uw: lim.uw, afford, plan: lim.plan.label, kind: lim.plan.plan })
}

/// propmarket.ts bidRound: every firm on the street that would and could buy this, best first; `n` the room the
/// bidders shade against; and the deal's view.
#[allow(clippy::too_many_arguments)]
pub fn bid_round(s: &GameState, lp: &value::LandPx, recs: Recs, rec: &ParcelRecord, li: &RoundListing, lot: Option<&Lot>, mut looks: Option<&mut Looks>) -> (Vec<Bid>, f64, Option<DealView>) {
    let Some(view) = dealview::deal_view(s, lp, rec, &li.bbl, li.ask, li.cond, li.cond_idx, li.open, false, false, false) else { return (Vec::new(), 0.0, None) };
    let floor = li.floor.unwrap_or_else(|| purse_floor(li));
    let seller = owner_of(s, &rec.bbl);
    let mut in_hand: Option<std::collections::HashMap<String, f64>> = None;
    // a marketed listing is in the room of the firms with a look for it (tapeLook)
    let tape = li.tape && looks.is_some();
    let mut read: Vec<usize> = Vec::new();
    let mut room_ix: Vec<usize> = Vec::new();
    for (i, r) in s.rivals.iter().enumerate() {
        if r.failedM.is_some() { continue; }
        if Some(i) == seller || truthy(r.stressMs.map(|v| v.0)) || exiting(r) { continue; }
        if tape && !tape_look(s, lp, recs, looks.as_deref_mut().unwrap(), i, &li.bbl, li.ask, true) { continue; }
        if !hears_of_listing(s, &r.id, &li.bbl, li.listed_m) { continue; }
        let by = in_hand.get_or_insert_with(|| room::in_hand_counts(s, Some(&rec.bbl)));
        if room::deal_room(s, r, Some(&rec.bbl), Some(by)) <= 0.0 { continue; }
        if li.open && !mind::mind_of(s, r).r#box.worn { continue; }
        room_ix.push(i);
    }
    let mut tickets = room::tickets_of(s, lp, recs, &room_ix).into_iter();
    room_ix.retain(|_| !(li.ask < tickets.next().unwrap()));
    let n = room_ix.len() as f64;
    // who reads it, in the firms' order: a look is spent on the firm's own record
    let mut asks: Vec<usize> = Vec::new();
    for &i in &room_ix {
        if !firmplans::box_admits(s, &s.rivals[i], rec, Some(&view), &PlanOpts::default()) { continue; }
        if tape { if !tape_look(s, lp, recs, looks.as_deref_mut().unwrap(), i, &li.bbl, li.ask, false) { continue; } read.push(i); }
        asks.push(i);
    }
    // what each would pay and can fund: its own plans and books, shared out over the cores
    let mut bids: Vec<Bid> = super::lanes::read(s, lp, recs, asks.len(), 2, |lp, recs, k| firm_bid(s, lp, recs, asks[k], rec, li, lot, &view, n, floor)).into_iter().flatten().collect();
    // a firm that read it and put no bid in has passed at this ask (tapeLook)
    if let Some(lk) = looks.as_deref_mut() { for &i in &read { if !bids.iter().any(|b| b.r == i) { note_tape_pass(lk, i, &li.bbl, li.ask); } } }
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

/// Every firm's look record (Rival.looks), by its place in s.rivals: a working copy the caller writes back.
pub type Looks = Vec<Option<RivalLooks>>;
fn fresh_looks() -> RivalLooks { RivalLooks { m: JsNum(-1.0), used: JsNum(0.0), plan: Vec::new(), seen: JsMap::new(), pass: None, L: None } }

/// propmarket.ts planTapeLooks: the month's reads, handed out by the listing brokers round by round.
pub fn plan_tape_looks(s: &GameState, lp: &value::LandPx, recs: Recs, looks: &mut Looks) {
    struct Cand { r: usize, again: bool, client: bool, nap: f64 }
    struct Offer { b: String, ask: f64, fresh: bool, cands: Vec<Cand>, i: usize, owner: Option<usize>, listed_m: Option<f64>, fact: Option<Option<std::boxed::Box<Fact>>> }
    struct Fact { rec: ParcelRecord, land: bool, noi: f64, broker: String, view: Option<DealView>, in_hand: std::collections::HashMap<String, f64> }
    let month = s.month.0;
    let mut offers: Vec<Offer> = Vec::new();
    let mut listed: std::collections::HashSet<String> = std::collections::HashSet::new();
    // First roster match wins. Never iterate the index when assigning looks.
    let mut owners: crate::fxhash::FxMap<&str, usize> = Default::default();
    for (i, r) in s.rivals.iter().enumerate() {
        for b in &r.bbls { owners.entry(b).or_insert(i); }
    }
    let mut add = |offers: &mut Vec<Offer>, b: &str, ask: f64, listed_m: Option<f64>| {
        if !listed.insert(b.to_string()) { return; }
        offers.push(Offer { b: b.to_string(), ask, fresh: listed_m.unwrap_or(month) >= month - 1.0, cands: Vec::new(), i: 0, owner: owners.get(b).copied(), listed_m, fact: None });
    };
    for l in &s.listings { add(&mut offers, &l.bbl, l.ask.0, Some(l.listedM.0)); }
    for (_, h) in s.holdings.0.iter() { if let Some(sale) = &h.sale { add(&mut offers, &h.bbl, sale.ask.0, Some(sale.listedM.0)); } }
    let cond_of = |b: &str| s.holdings.get(b).filter(|h| h.sale.is_some()).map(|h| (h.condition.as_str(), h.condIdx.map(|v| v.0)));
    let mut left: Vec<f64> = vec![0.0; s.rivals.len()];
    let mut has_left: Vec<bool> = vec![false; s.rivals.len()];
    for (ri, r) in s.rivals.iter().enumerate() {
        let k = looks[ri].get_or_insert_with(fresh_looks);
        k.m = s.month; k.used = JsNum(0.0); k.plan = Vec::new(); k.L = Some(JsNum(max(1.0, room::staff_l(s, r).floor())));
        let gone: Vec<String> = k.seen.keys().filter(|b| !listed.contains(*b)).map(|b| b.to_string()).collect();
        for b in gone { k.seen.remove(&b); }
        if let Some(pass) = k.pass.as_mut() {
            let gone: Vec<String> = pass.keys().filter(|b| !listed.contains(*b)).map(|b| b.to_string()).collect();
            for b in gone { pass.remove(&b); }
        }
        if r.failedM.is_some() || truthy(r.stressMs.map(|v| v.0)) || exiting(r) { continue; }
        let kl = k.L.unwrap().0;
        left[ri] = kl; has_left[ri] = true;
        let m = mind::mind_of(s, r);
        let rate = firmplans::asset_rate(s, r, &m);
        let ticket = room::ticket_of(s, lp, recs, r);
        let shop = beliefs::shop_of(s, &r.id);
        for o in offers.iter_mut() {
            if o.ask < ticket { continue; }
            let k = looks[ri].as_ref().unwrap();
            let was = k.seen.get(&o.b).map(|v| v.0);
            let passed = k.pass.as_ref().and_then(|p| p.get(&o.b)).map(|v| v.0);
            if let Some(w) = was { if o.ask >= w { continue; } }
            let again = passed.is_some_and(|p| o.ask >= p);
            if o.owner == Some(ri) { continue; }
            if o.listed_m.is_some_and(|at| !(month - at >= T::PREMARKET_M)) && !beliefs::broker_is(s, &o.b, &shop) { continue; }
            if o.fact.is_none() {
                let f = recs(&o.b).map(|x| {
                    let land = x.class == AssetClass::Land || !(x.bldgArea.0 > 0.0);
                    let mut f = Fact { land, noi: 0.0, broker: beliefs::broker_id_for(s, &o.b), view: None, in_hand: room::in_hand_counts(s, Some(&o.b)), rec: x };
                    if !land {
                        f.noi = value::noi_yr(&f.rec, &s.econ, super::flats::grade_of(s, &f.rec), false, None);
                        let h = cond_of(&o.b);
                        // Mandate screening reads condition, occupancy and vacancy only.
                        // Quote the actual financing once in the subsequent bid round.
                        f.view = dealview::deal_view(s, lp, &f.rec, &o.b, o.ask, h.map(|x| x.0), h.and_then(|x| x.1), false, false, true, false);
                    }
                    f
                });
                o.fact = Some(f.map(std::boxed::Box::new));
            }
            let Some(Some(f)) = &o.fact else { continue };
            if if f.land { m.r#box.land == BoxLand::Never } else { match &m.r#box.classes { crate::state::Nullable::Val(c) => !c.iter().any(|x| x.as_str() == f.rec.class.as_str()), _ => false } } { continue; }
            if !f.land && f.view.is_none() { continue; }
            if !firmplans::box_admits(s, r, &f.rec, f.view.as_ref(), &PlanOpts::default()) { continue; }
            if room::deal_room(s, r, Some(&o.b), Some(&f.in_hand)) <= 0.0 { continue; }
            o.cands.push(Cand { r: ri, again, client: shop == f.broker, nap: if f.land { 1.0 } else { f.noi / max(1.0, o.ask) - rate } });
            if was.is_some() || (passed.is_some() && !again) { o.fresh = true; }
        }
    }
    // a comparator's `a || b`: a NaN or a zero falls through to the next key
    let or = |a: f64, b: &dyn Fn() -> f64| if a != 0.0 && !a.is_nan() { a } else { b() };
    let ord = |v: f64| if v < 0.0 { std::cmp::Ordering::Less } else if v > 0.0 { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal };
    let by_id = |a: &str, b: &str| if a < b { -1.0 } else if a > b { 1.0 } else { 0.0 };
    let n_of = |b: bool| if b { 1.0 } else { 0.0 };
    for o in offers.iter_mut() {
        o.cands.sort_by(|x, y| ord(or(n_of(x.again) - n_of(y.again), &|| or(n_of(y.client) - n_of(x.client), &|| or(y.nap - x.nap, &|| by_id(&s.rivals[x.r].id, &s.rivals[y.r].id))))));
    }
    offers.sort_by(|x, y| ord(or(n_of(y.fresh) - n_of(x.fresh), &|| or(x.cands.len() as f64 - y.cands.len() as f64, &|| by_id(&x.b, &y.b)))));
    let mut placed = true;
    while placed {
        placed = false;
        for o in offers.iter_mut() {
            while o.i < o.cands.len() {
                let c = &o.cands[o.i];
                o.i += 1;
                let n = if has_left[c.r] { left[c.r] } else { 0.0 };
                if n <= 0.0 { continue; }
                left[c.r] = n - 1.0;
                looks[c.r].as_mut().unwrap().plan.push(o.b.clone());
                placed = true;
                break;
            }
        }
    }
}

/// propmarket.ts tapeLook: whether the firm has a look for this listing this month (`peek` asks without spending one).
#[allow(clippy::too_many_arguments)]
pub fn tape_look(s: &GameState, lp: &value::LandPx, recs: Recs, looks: &mut Looks, ri: usize, bbl: &str, ask: f64, peek: bool) -> bool {
    if looks[ri].as_ref().is_none_or(|k| k.m.0 != s.month.0) {
        looks[ri].get_or_insert_with(fresh_looks);
        plan_tape_looks(s, lp, recs, looks);
        looks[ri].as_mut().unwrap().m = s.month;
    }
    let k = looks[ri].as_mut().unwrap();
    let in_plan = k.plan.iter().position(|b| b == bbl);
    if let Some(p) = k.pass.as_ref().and_then(|p| p.get(bbl)) { if ask >= p.0 && in_plan.is_none() { return false; } }
    if let Some(w) = k.seen.get(bbl) { if ask >= w.0 { return true; } }
    if in_plan.is_none() {
        let l = match k.L { Some(l) => l.0, None => { let l = max(1.0, room::staff_l(s, &s.rivals[ri]).floor()); k.L = Some(JsNum(l)); l } };
        if k.used.0 + k.plan.len() as f64 >= l { return false; }
    }
    if peek { return true; }
    if let Some(i) = in_plan { k.plan.remove(i); }
    k.used = JsNum(k.used.0 + 1.0);
    k.seen.set(bbl, JsNum(ask));
    if let Some(p) = k.pass.as_mut() { p.remove(bbl); }
    true
}

/// propmarket.ts noteTapePass: a firm that read a marketed listing and did not bid has passed at this ask.
fn note_tape_pass(looks: &mut Looks, ri: usize, bbl: &str, ask: f64) {
    let Some(k) = looks[ri].as_mut() else { return };
    k.seen.remove(bbl);
    k.pass.get_or_insert_with(JsMap::new).set(bbl, JsNum(ask));
}

/// One firm's bid in a lot's round: its own plan for the lot with the scheme's equity kept in hand, `a` of it borrowed or
/// the firm's own leverage where that is lower, as the closing lends it.
#[allow(clippy::too_many_arguments)]
fn firm_land_bid(s: &GameState, lp: &value::LandPx, recs: Recs, i: usize, rec: &ParcelRecord, lot: Option<&Lot>, n: f64, floor: f64, a: f64, rate_pct: f64) -> Option<Bid> {
    let r = &s.rivals[i];
    let lim = if rec.lotArea.0 > 0.0 { firmplans::firm_limit(s, lp, recs, r, rec, None, &PlanOpts::default(), lot) } else { None };
    let mx = lim.as_ref().map_or(0.0, |l| l.max);
    if !(mx > 0.0) { return None; }
    let lim = lim.unwrap();
    let reserve = room::reserve_of(s, lp, recs, r);
    let room_d = max(0.0, room::room_of(s, r));
    let avail = r.cash.0 - room::contracted_equity(s, recs, r, Some(&rec.bbl)) + room_d - reserve - room::build_equity_of(s, r, lim.plan.inputs.build.unwrap_or(0.0));
    if !(avail > 0.0) { return None; }
    let want = over_floor(shaded_bid(mx, n), mx, floor);
    let a = min(a, room::deal_ltv_cap(s, r));
    let aff = closing::purse_price(s, r, rec, a, f64::INFINITY, avail);
    let bid = round((if aff >= want { want } else if aff >= floor { aff } else { 0.0 }) / 1000.0) * 1000.0;
    if !(bid > 0.0) { return None; }
    Some(Bid { r: i, max: mx, bid, uw: Underwriting { v: mx, r: 0.0, re: 0.0, rd: rate_pct / 100.0, w: a, g: 0.0 }, afford: aff, plan: String::new(), kind: "" })
}

/// propmarket.ts landBidRound: every firm that builds or banks dirt and has room, bidding its own plan for the lot
/// (firmLimit) with the scheme's equity kept in hand; best first, and the room's count.
#[allow(clippy::too_many_arguments)]
pub fn land_bid_round(s: &GameState, lp: &value::LandPx, recs: Recs, rec: &ParcelRecord, li: &RoundListing, lot: Option<&Lot>, mut looks: Option<&mut Looks>) -> (Vec<Bid>, f64) {
    let seller = owner_of(s, &rec.bbl);
    let tape = li.tape && looks.is_some();
    let mut read: Vec<usize> = Vec::new();
    let mut in_hand: Option<std::collections::HashMap<String, f64>> = None;
    let mut room_ix: Vec<usize> = Vec::new();
    for (i, r) in s.rivals.iter().enumerate() {
        if r.failedM.is_some() { continue; }
        if Some(i) == seller || truthy(r.stressMs.map(|v| v.0)) || exiting(r) { continue; }
        if tape && !tape_look(s, lp, recs, looks.as_deref_mut().unwrap(), i, &li.bbl, li.ask, true) { continue; }
        if mind::mind_of(s, r).r#box.land == BoxLand::Never { continue; }
        let by = in_hand.get_or_insert_with(|| room::in_hand_counts(s, Some(&rec.bbl)));
        if room::deal_room(s, r, Some(&rec.bbl), Some(by)) <= 0.0 { continue; }
        room_ix.push(i);
    }
    let n = room_ix.len() as f64;
    let floor = li.floor.unwrap_or_else(|| purse_floor(li));
    // a lot is bought with equity and the land desk's half-advance (debt.ts "land")
    let land = dealview::street_refi_proceeds(s, li.ask, 0.0, 0.95, None, None);
    let a = if li.ask > 0.0 { land.principal / li.ask } else { 0.0 };
    let mut asks: Vec<usize> = Vec::new();
    for &i in &room_ix {
        if !firmplans::box_admits(s, &s.rivals[i], rec, None, &PlanOpts::default()) { continue; }
        if tape { if !tape_look(s, lp, recs, looks.as_deref_mut().unwrap(), i, &li.bbl, li.ask, false) { continue; } read.push(i); }
        asks.push(i);
    }
    let (rate_pct, land_loan) = (land.rate_pct, a);
    let mut bids: Vec<Bid> = super::lanes::read(s, lp, recs, asks.len(), 2, |lp, recs, k| firm_land_bid(s, lp, recs, asks[k], rec, lot, n, floor, land_loan, rate_pct)).into_iter().flatten().collect();
    if let Some(lk) = looks.as_deref_mut() { for &i in &read { if !bids.iter().any(|b| b.r == i) { note_tape_pass(lk, i, &li.bbl, li.ask); } } }
    bids.sort_by(|x, y| y.bid.partial_cmp(&x.bid).unwrap());
    (bids, n)
}

/// propmarket.ts forcedSaleBid: what a forced sale would fetch today and the firm that would pay it — the best
/// distress bid on a building, the best plan's number on a lot — never above the mark.
pub fn forced_sale_bid(s: &GameState, lp: &value::LandPx, recs: Recs, rec: &ParcelRecord, bbl: &str, mark: f64, lot: Option<&Lot>) -> (f64, Option<usize>) {
    if !(mark > 0.0) { return (0.0, None); }
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) {
        let seller = owner_of(s, bbl);
        let (mut best, mut who) = (0.0, None);
        let firms: Vec<usize> = (0..s.rivals.len()).filter(|&i| { let r = &s.rivals[i]; !(r.failedM.is_some() || Some(i) == seller || truthy(r.stressMs.map(|v| v.0))) }).collect();
        // rivals.ts firmMaxPrice: each one's best plan for the deed (firmLimit), the first of equals taking it
        let prices = super::lanes::read(s, lp, recs, firms.len(), 4, |lp, recs, k| firmplans::firm_limit(s, lp, recs, &s.rivals[firms[k]], rec, None, &PlanOpts::default(), lot).map_or(0.0, |l| l.max));
        for (i, v) in firms.into_iter().zip(prices) { if v > best { best = v; who = Some(i); } }
        return (min(mark, best), who);
    }
    let li = RoundListing { bbl: bbl.to_string(), ask: mark, distress: true, ..Default::default() };
    let (bids, _, _) = bid_round(s, lp, recs, rec, &li, lot, None);
    match bids.first() { Some(b) => (min(mark, b.bid), Some(b.r)), None => (min(mark, 0.0), None) }
}

/// propmarket.ts forcedSalePrice.
pub fn forced_sale_price(s: &GameState, lp: &value::LandPx, recs: Recs, rec: &ParcelRecord, bbl: &str, mark: f64, lot: Option<&Lot>) -> f64 {
    forced_sale_bid(s, lp, recs, rec, bbl, mark, lot).0
}

/// propmarket.ts forcedSaleAsk: what a distressed owner's broker tells it to ask — the best number in the room,
/// shaded for the competition, never above the mark.
pub fn forced_sale_ask(s: &GameState, lp: &value::LandPx, recs: Recs, rec: &ParcelRecord, bbl: &str, mark: f64, lot: Option<&Lot>) -> f64 {
    if !(mark > 0.0) { return 0.0; }
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { return forced_sale_price(s, lp, recs, rec, bbl, mark, lot); }
    let li = RoundListing { bbl: bbl.to_string(), ask: mark, distress: true, floor: Some(0.0), ..Default::default() };
    let (bids, n, _) = bid_round(s, lp, recs, rec, &li, lot, None);
    let mut best = 0.0;
    for b in &bids { best = max(best, shaded_bid(b.max, n)); }
    min(mark, best)
}
