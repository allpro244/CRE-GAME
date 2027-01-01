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
pub(super) fn over_floor(bid: f64, cap: f64, floor: f64) -> f64 { if cap >= floor && bid < floor { floor } else { bid } }
/// propmarket.ts shade: half the width of the spread of buyers' values about the true one.
fn shade() -> f64 { 3f64.sqrt() * T::VALUATION_SD }
/// bestBidRange(best): what a broker's estimate of the best bid is good to: that spread, either side.
pub fn best_bid_range(best: f64) -> (f64, f64) { (round(best * (1.0 - shade()) / 1000.0) * 1000.0, round(best * (1.0 + shade()) / 1000.0) * 1000.0) }
/// propmarket.ts shadedBid.
pub fn shaded_bid(mx: f64, n: f64) -> f64 { mx * (1.0 - shade() / max(1.0, n)) }

/// propmarket.ts affordable: the most the firm can fund at the table, keeping `keep` in hand.
pub fn affordable(s: &GameState, lp: &value::LandPx, recs: Recs, r: &Rival, v: &DealView, bbl: &str, upto: f64, keep: f64) -> f64 {
    affordable_on(s, lp, recs, r, v, bbl, upto, keep, f64::INFINITY)
}
/// `affordable` where no lender will lend the firm more than `lent`.
#[allow(clippy::too_many_arguments)]
fn affordable_on(s: &GameState, lp: &value::LandPx, recs: Recs, r: &Rival, v: &DealView, bbl: &str, upto: f64, keep: f64, lent: f64) -> f64 {
    let avail = room::equity_room(s, lp, recs, r, Some(bbl)) - keep;
    if !(avail > 0.0) { return 0.0; }
    room::borrows(s, r).reach(avail, v.debt_a, min(v.debt_cap, lent), upto)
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
    let lim = firmplans::firm_limit(s, lp, recs, &s.rivals[i], rec, Some(view), &PlanOpts::default(), lot)?;
    firm_bid_at(s, lp, recs, i, rec, li, view, n, floor, lim)
}
/// firm_bid from the most its best plan pays.
#[allow(clippy::too_many_arguments)]
fn firm_bid_at(s: &GameState, lp: &value::LandPx, recs: Recs, i: usize, rec: &ParcelRecord, li: &RoundListing, view: &DealView, n: f64, floor: f64, lim: firmplans::Limit) -> Option<Bid> {
    let r = &s.rivals[i];
    let mx = lim.max;
    let book = room::borrows(s, r);
    let keep = room::build_keep(s, lp, recs, r, lim.plan.inputs.build.unwrap_or(0.0), &li.bbl);
    let mut afford = affordable(s, lp, recs, r, view, &li.bbl, mx, keep);
    let want = if li.open { mx } else { over_floor(shaded_bid(mx, n), mx, floor) };
    let bid_on = |afford: f64| round((if afford >= want { want } else if afford >= floor { afford } else { 0.0 }) / 1000.0) * 1000.0;
    let mut bid = bid_on(afford);
    if !(bid > 0.0) { return None; }
    let mut debt = room::purchase_loan(min(min(view.debt_a, book.on_new(bid)) * bid, view.debt_cap));
    if debt > 0.0 && !li.opening {
        // the loan it counts on is one a lender with money left for this firm will write; past that it pays its own way
        let stab = || dealview::stab_view_for(rec, &s.econ, view.cond, bid, Some(view.cond_idx), view.ground);
        let ask = super::rivaldebt::Ask { klass: Some(rec.class.as_str()), stab_at: Some(&stab), condition: Some(view.cond), standing: true, ..Default::default() };
        let lent = super::rivaldebt::most_lent(s, &r.id, bid, view.noi_at(bid), min(1.0, book.on_new(bid)), ask, None).0;
        if lent < debt {
            afford = affordable_on(s, lp, recs, r, view, &li.bbl, mx, keep, lent);
            bid = bid_on(afford);
            if !(bid > 0.0) { return None; }
            debt = room::purchase_loan(min(min(view.debt_a, book.on_new(bid)) * bid, lent));
        }
    }
    let aum = r.aum.map_or(0.0, |v| v.0);
    let aum_after = aum + bid;
    let reserve = room::reserve_of(s, lp, recs, r);
    let short = max(0.0, super::closingcost::all_in(s, bid) - debt + reserve - (r.cash.0 - room::contracted_equity(s, recs, r, Some(&rec.bbl))));
    let draw = max(0.0, short - room::call_for_short(s, r, short));
    let ceiling = mind::mind_of(s, r).ltvMax.0;
    if aum_after > 0.0 && (r.debt.0 + debt + draw) / aum_after > ceiling { return None; }
    if debt + draw > 0.0 && aum > 0.0 && r.debt.0 / aum > ceiling { return None; }
    if debt > 0.0 && li.opening && !super::rivaldebt::desk_with_room(s, &r.id, debt, true) { return None; }
    Some(Bid { r: i, max: mx, bid, uw: lim.uw, afford, plan: lim.plan.label, kind: lim.plan.plan })
}

/// A round with its room counted and the looks on the listing taken, its bids not struck yet: each firm of `asks` bids
/// on its own plans and books (`bid`), so a pass over the tape strikes every round's bids in one batch (reviewtape.rs).
pub(super) struct Round { view: Option<DealView>, floor: f64, n: f64, asks: Vec<usize>, read: Vec<(usize, bool)>, a: f64, rate_pct: f64 }
impl Round {
    pub(super) fn count(&self) -> usize { self.asks.len() }
    /// The bid of the `k`th firm that reads the listing.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn bid(&self, s: &GameState, lp: &value::LandPx, recs: Recs, k: usize, rec: &ParcelRecord, li: &RoundListing, lot: Option<&Lot>) -> Option<Bid> {
        match &self.view {
            Some(v) => firm_bid(s, lp, recs, self.asks[k], rec, li, lot, v, self.n, self.floor),
            None => firm_land_bid(s, lp, recs, self.asks[k], rec, lot, self.n, self.floor, self.a, self.rate_pct),
        }
    }
    /// Who read the listing, and which of them bid.
    pub(super) fn looked(&self, bids: &[Bid], li: &RoundListing) -> Looked {
        Looked { bbl: li.bbl.clone(), ask: li.ask, read: self.read.iter().map(|&(ri, spent)| (ri, spent, bids.iter().any(|b| b.r == ri))).collect() }
    }
}
/// bidRound's deal: the building at its ask, in the condition it is offered in.
pub(super) fn round_view(s: &GameState, lp: &value::LandPx, rec: &ParcelRecord, li: &RoundListing) -> Option<DealView> {
    dealview::deal_view(s, lp, rec, &li.bbl, li.ask, li.cond, li.cond_idx, li.open, false, false, false)
}

/// propmarket.ts bidRound: every firm on the street that would and could buy this, best first; `n` the room the
/// bidders shade against; and the deal's view.
#[allow(clippy::too_many_arguments)]
pub fn bid_round(s: &GameState, lp: &value::LandPx, recs: Recs, rec: &ParcelRecord, li: &RoundListing, lot: Option<&Lot>, mut looks: Option<&mut Looks>) -> (Vec<Bid>, f64, Option<DealView>) {
    let Some(view) = round_view(s, lp, rec, li) else { return (Vec::new(), 0.0, None) };
    let _books = room::room_memo_scope();
    let rd = open_round(s, lp, recs, rec, li, view, looks.as_deref_mut(), None);
    // what each would pay and can fund: its own plans and books, shared out over the cores
    let bids: Vec<Bid> = super::lanes::read(s, lp, recs, rd.count(), 2, |lp, recs, k| rd.bid(s, lp, recs, k, rec, li, lot)).into_iter().flatten().collect();
    if let Some(lk) = looks { note_looks(lk, &[rd.looked(&bids, li)]); }
    close_round(rd, bids, li)
}
/// In the market for another deal: alive, not in trouble, not on its way out.
fn in_market(r: &Rival) -> bool { !(r.failedM.is_some() || truthy(r.stressMs.map(|v| v.0)) || exiting(r)) }
/// Whether a firm would take the deal on, its look aside: a lot where it buys land, a building it hears of and would own
/// as it stands, and a place in its team.
fn takes_on(s: &GameState, r: &Rival, rec: &ParcelRecord, li: &RoundListing, land: bool, in_hand: &std::collections::HashMap<String, f64>) -> bool {
    if if land { mind::mind_of(s, r).r#box.land == BoxLand::Never } else { !hears_of_listing(s, &r.id, &li.bbl, li.listed_m) } { return false; }
    if room::deal_room(s, r, Some(&rec.bbl), Some(in_hand)) <= 0.0 { return false; }
    land || !li.open || mind::mind_of(s, r).r#box.worn
}
/// How many of a house broker's own clients could take on a deed it has just listed.
pub(super) fn clients_for(s: &GameState, shop: &str, bbl: &str, land: bool) -> f64 {
    let in_hand = room::in_hand_counts(s, Some(bbl));
    s.rivals.iter().filter(|r| in_market(r) && beliefs::shop_of(s, &r.id) == shop && !r.bbls.iter().any(|b| b == bbl)
        && !(land && mind::mind_of(s, r).r#box.land == BoxLand::Never) && room::deal_room(s, r, Some(bbl), Some(&in_hand)) > 0.0).count() as f64
}
/// The firms in a listing's room, in their order: a marketed listing is in the room of the firms with a look for it
/// (tapeLook). `able`: the ones that could be, where they were read ahead (able_firms).
#[allow(clippy::too_many_arguments)]
fn firms_in(s: &GameState, lp: &value::LandPx, recs: Recs, rec: &ParcelRecord, li: &RoundListing, land: bool, mut looks: Option<&mut Looks>, able: Option<Vec<usize>>) -> Vec<usize> {
    let mut held = None;
    let mut look = |i: usize| !li.tape || looks.as_deref_mut().is_none_or(|k| has_look(s, lp, recs, k, &mut held, i, &li.bbl, li.ask));
    if let Some(able) = able { return able.into_iter().filter(|&i| look(i)).collect(); }
    let seller = owner_of(s, &rec.bbl);
    let mut in_hand = None;
    (0..s.rivals.len()).filter(|&i| {
        let r = &s.rivals[i];
        Some(i) != seller && in_market(r) && look(i) && takes_on(s, r, rec, li, land, in_hand.get_or_insert_with(|| room::in_hand_counts(s, Some(&rec.bbl))))
    }).collect()
}
/// firms_in's reads made ahead, for a pass that opens many rooms one after another: the firms that could be in this one
/// whatever looks the rooms before it take. A firm's looks left only fall as rooms open, and its record of a deed changes
/// only as that deed's room closes, so a firm with neither now has no look for it when its turn comes. None where the
/// month's looks are not handed out.
pub(super) fn able_firms(s: &GameState, rec: &ParcelRecord, li: &RoundListing, land: bool, looks: &Looks) -> Option<Vec<usize>> {
    let (on, seller) = (looks.on.as_ref()?.get(&li.bbl), owner_of(s, &rec.bbl));
    let in_hand = room::in_hand_counts(s, Some(&rec.bbl));
    let mut able = Vec::new();
    for (i, r) in s.rivals.iter().enumerate() {
        let k = looks.by[i].as_ref().filter(|k| k.m.0 == s.month.0)?;
        if Some(i) == seller || !in_market(r) { continue; }
        let none_left = k.L.is_some_and(|l| k.used.0 + k.plan.len() as f64 >= l.0);
        if none_left && !on.is_some_and(|f| f.binary_search(&i).is_ok()) { continue; }
        if takes_on(s, r, rec, li, land, &in_hand) { able.push(i); }
    }
    Some(able)
}
/// bidRound to its bids: who is in the room, and who of them reads the listing.
#[allow(clippy::too_many_arguments)]
pub(super) fn open_round(s: &GameState, lp: &value::LandPx, recs: Recs, rec: &ParcelRecord, li: &RoundListing, view: DealView, mut looks: Option<&mut Looks>, able: Option<Vec<usize>>) -> Round {
    let floor = li.floor.unwrap_or_else(|| purse_floor(li));
    let tape = li.tape && looks.is_some();
    let mut room_ix = firms_in(s, lp, recs, rec, li, false, looks.as_deref_mut(), able);
    let mut over = room::tickets_over(s, lp, recs, &room_ix, li.ask).into_iter();
    room_ix.retain(|_| !over.next().unwrap());
    // who reads it, in the firms' order: a look is spent on the firm's own record
    let (mut asks, mut read) = (Vec::new(), Vec::new());
    for &i in &room_ix {
        if !firmplans::box_admits(s, &s.rivals[i], rec, Some(&view), &PlanOpts::default()) { continue; }
        if tape { let Some(spent) = take_look(s, looks.as_deref_mut().unwrap(), i, &li.bbl, li.ask) else { continue }; read.push((i, spent)); }
        asks.push(i);
    }
    Round { view: Some(view), floor, n: room_ix.len() as f64, asks, read, a: 0.0, rate_pct: 0.0 }
}
/// bidRound from its bids: the bids shaded against the ones really made, best first.
pub(super) fn close_round(rd: Round, mut bids: Vec<Bid>, li: &RoundListing) -> (Vec<Bid>, f64, Option<DealView>) {
    let (n, floor) = (rd.n, rd.floor);
    if rd.view.is_none() { bids.sort_by(|x, y| y.bid.partial_cmp(&x.bid).unwrap()); return (bids, n, None); }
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
    (bids, if li.open { n } else { max(1.0, nb) }, rd.view)
}

/// Every firm's look record (Rival.looks), by its place in s.rivals: a working copy the caller writes back. `on`, once
/// the month's looks are handed out: the firms with anything on record for a deed (a look planned, taken or passed on),
/// in their order; any other firm's answer is whether it has a look left.
pub struct Looks { by: Vec<Option<RivalLooks>>, on: Option<crate::fxhash::FxMap<String, Vec<usize>>> }
impl FromIterator<Option<RivalLooks>> for Looks { fn from_iter<I: IntoIterator<Item = Option<RivalLooks>>>(x: I) -> Looks { Looks { by: x.into_iter().collect(), on: None } } }
impl IntoIterator for Looks { type Item = Option<RivalLooks>; type IntoIter = std::vec::IntoIter<Self::Item>; fn into_iter(self) -> Self::IntoIter { self.by.into_iter() } }
fn fresh_looks() -> RivalLooks { RivalLooks { m: JsNum(-1.0), used: JsNum(0.0), plan: Vec::new(), seen: JsMap::new(), pass: None, L: None } }

/// The month's looks handed out before the first of these deeds' rooms opens, as that room's first firm with a look to be
/// asked for has them handed out (has_look). Nothing where some firm has this month's already.
pub(super) fn hand_out_looks<'a>(s: &GameState, lp: &value::LandPx, recs: Recs, looks: &mut Looks, mut deeds: impl Iterator<Item = &'a str>) {
    if looks.by.iter().flatten().any(|k| k.m.0 == s.month.0) { return; }
    if deeds.any(|b| { let seller = owner_of(s, b); s.rivals.iter().enumerate().any(|(i, r)| Some(i) != seller && in_market(r)) }) { plan_tape_looks(s, lp, recs, looks); }
}
/// THE MONTH'S LOOKS. Each firm reads what is for sale, new or cheaper since it last passed, and gives its people's looks to
/// the deals that would earn it the most dollars (napkin.rs), of those it can pay for. The listing brokers used to hand them
/// out, each building to the firm that saw the best yield on it, so a large firm looked at whatever came to it. A new listing
/// goes to its broker's own clients first.
fn plan_tape_looks(s: &GameState, lp: &value::LandPx, recs: Recs, looks: &mut Looks) {
    struct Cand { r: usize, again: bool, gain: f64 }
    struct Offer<'a> { b: &'a str, ask: f64, owner: Option<usize>, early: bool, broker: u8 }
    struct Looker { r: usize, ticket: f64, nap: super::napkin::Napkin, shop: u8 }
    let month = s.month.0;
    let mut offers: Vec<Offer> = Vec::new();
    let mut listed: crate::fxhash::FxMap<&str, ()> = Default::default();
    // First roster match wins. Never iterate the index when assigning looks.
    let mut owners: crate::fxhash::FxMap<&str, usize> = Default::default();
    for (i, r) in s.rivals.iter().enumerate() {
        for b in &r.bbls { owners.entry(b).or_insert(i); }
    }
    let on_offer = s.listings.iter().map(|l| (l.bbl.as_str(), l.ask.0, l.listedM.0))
        .chain(s.holdings.0.iter().filter_map(|(_, h)| h.sale.as_ref().map(|x| (h.bbl.as_str(), x.ask.0, if x.again == Some(true) { f64::NEG_INFINITY } else { x.listedM.0 }))));
    for (b, ask, at) in on_offer {
        if listed.insert(b, ()).is_some() { continue; }
        offers.push(Offer { b, ask, owner: owners.get(b).copied(), early: !(month - at >= T::PREMARKET_M), broker: beliefs::broker_ix(s, b) });
    }
    let cond_of = |b: &str| s.holdings.get(b).filter(|h| h.sale.is_some()).map(|h| (h.condition.as_str(), h.condIdx.map(|v| v.0)));
    let mut left: Vec<f64> = vec![0.0; s.rivals.len()];
    let mut able: Vec<usize> = Vec::new();
    for (ri, r) in s.rivals.iter().enumerate() {
        let k = looks.by[ri].get_or_insert_with(fresh_looks);
        k.m = s.month; k.used = JsNum(0.0); k.plan = Vec::new(); k.L = Some(JsNum(max(1.0, room::staff_l(s, r).floor())));
        // (a listing you withdrew is remembered: put back up, it is not a new one)
        let known = |b: &str| listed.contains_key(b) || s.holdings.get(b).is_some_and(|h| h.pulled.is_some());
        k.seen.retain(|b, _| known(b));
        if let Some(pass) = k.pass.as_mut() { pass.retain(|b, _| known(b)); }
        if r.failedM.is_some() || truthy(r.stressMs.map(|v| v.0)) || exiting(r) { continue; }
        left[ri] = k.L.unwrap().0;
        able.push(ri);
    }
    // (a firm's ticket is struck on the same money: in one scope its balloons are read once for the two)
    let books = room::scope_on(s);
    let (money, tickets) = (room::deployables_of(s, lp, recs, &able), room::tickets_of(s, lp, recs, &able));
    drop(books);
    let lookers: Vec<Looker> = able.into_iter().zip(tickets).zip(money).map(|((ri, ticket), money)| {
        let r = &s.rivals[ri];
        Looker { r: ri, ticket, nap: super::napkin::Napkin::of(s, r, money), shop: beliefs::shop_of(s, &r.id).as_bytes()[1] - b'0' }
    }).collect();
    // who could look at each deed, on its own record (its ticket, what it read and passed on, its own deeds, the early
    // listings of other brokers): (the firm, read again after a pass)
    let (by, to) = (&looks.by, &offers);
    let asked = super::lanes::each(offers.len(), 16, |at| {
        let o = &to[at];
        lookers.iter().enumerate().filter_map(|(j, f)| {
            if o.ask < f.ticket || !f.nap.can(s, o.ask) { return None; }
            let k = by[f.r].as_ref().unwrap();
            if k.seen.get(o.b).is_some() { return None; }
            let passed = k.pass.as_ref().and_then(|p| p.get(o.b)).map(|v| v.0);
            let again = passed.is_some_and(|p| o.ask >= p);
            if o.owner == Some(f.r) { return None; }
            if o.early && o.broker != f.shop { return None; }
            Some((j, again))
        }).collect::<Vec<_>>()
    });
    // each deed some firm could look at, read once and put to those firms in their order; nothing is written until every
    // answer is in, so the deeds are shared out
    let need: Vec<usize> = (0..offers.len()).filter(|&at| !asked[at].is_empty()).collect();
    let found = super::lanes::read(s, lp, recs, need.len(), 2, |lp, recs, n| {
        let (o, mut cands) = (&offers[need[n]], Vec::new());
        let Some(rec) = recs(o.b) else { return cands };
        let land = rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0);
        let mut view = None;
        if !land {
            let h = cond_of(o.b);
            // (its financing is quoted once, in the round of bids)
            view = dealview::deal_view(s, lp, &rec, o.b, o.ask, h.map(|x| x.0), h.and_then(|x| x.1), false, false, true, false);
            if view.is_none() { return cands; }
        }
        let lot = if land { super::napkin::lot_worth(lp, &rec) } else { 0.0 };
        let in_hand = room::in_hand_counts(s, Some(o.b));
        for &(j, again) in &asked[need[n]] {
            let f = &lookers[j];
            let r = &s.rivals[f.r];
            let m = mind::mind_of(s, r);
            if if land { m.r#box.land == BoxLand::Never } else { match &m.r#box.classes { crate::state::Nullable::Val(c) => !c.iter().any(|x| x.as_str() == rec.class.as_str()), _ => false } } { continue; }
            if !firmplans::box_admits(s, r, &rec, view.as_ref(), &PlanOpts::default()) { continue; }
            if room::deal_room(s, r, Some(o.b), Some(&in_hand)) <= 0.0 { continue; }
            cands.push(Cand { r: f.r, again, gain: super::napkin::gain(view.as_ref().map_or(lot, |v| f.nap.worth(v)), o.ask) });
        }
        cands
    });
    let mut wants: Vec<Vec<(bool, f64, &str)>> = vec![Vec::new(); s.rivals.len()];
    for (at, cands) in need.into_iter().zip(found) { for c in cands { wants[c.r].push((c.again, c.gain, offers[at].b)); } }
    // (what it passed on comes after what it has not read; equals go by their deeds)
    for (ri, mut w) in wants.into_iter().enumerate() {
        w.sort_by(|x, y| x.0.cmp(&y.0).then_with(|| y.1.total_cmp(&x.1)).then_with(|| x.2.cmp(y.2)));
        w.truncate(max(0.0, left[ri]) as usize);
        if let Some(k) = looks.by[ri].as_mut() { k.plan.extend(w.into_iter().map(|x| x.2.to_string())); }
    }
    let mut on: crate::fxhash::FxMap<String, Vec<usize>> = Default::default();
    for (ri, k) in looks.by.iter().enumerate() {
        let Some(k) = k else { continue };
        for b in k.plan.iter().map(|b| b.as_str()).chain(k.seen.keys()).chain(k.pass.iter().flat_map(|p| p.keys())) {
            match on.get_mut(b) { Some(f) => if f.last() != Some(&ri) { f.push(ri); }, None => { on.insert(b.to_string(), vec![ri]); } }
        }
    }
    looks.on = Some(on);
}

/// The looks the firm's team gives a month (RivalLooks.L, worked out where the record has none).
fn looks_a_month(s: &GameState, k: &mut RivalLooks, ri: usize) -> f64 {
    match k.L { Some(l) => l.0, None => { let l = max(1.0, room::staff_l(s, &s.rivals[ri]).floor()); k.L = Some(JsNum(l)); l } }
}
/// tapeLook's answer: None, the firm has no look for this listing this month; else the look's place in its plan, if it
/// has one, and whether the read costs it a look. A building it read and bid on costs none, whatever the ask is since: the
/// work is done, and a price cut is a call from the broker. Charging for each cut again put the firms already bidding out
/// of the room as an owner came down to what they would pay.
fn look_of(s: &GameState, k: &mut RivalLooks, ri: usize, bbl: &str, ask: f64) -> Option<(Option<usize>, bool)> {
    let in_plan = k.plan.iter().position(|b| crate::state::same(b, bbl));
    if let Some(p) = k.pass.as_ref().and_then(|p| p.get(bbl)) { if ask >= p.0 && in_plan.is_none() { return None; } }
    if k.seen.get(bbl).is_some() { return Some((in_plan, false)); }
    if in_plan.is_none() && k.used.0 + k.plan.len() as f64 >= looks_a_month(s, k, ri) { return None; }
    Some((in_plan, true))
}
/// propmarket.ts tapeLook with `peek`: whether the firm has a look for this listing this month, none spent. `held`: the
/// firms with anything on record for the deed (Looks.on), read once a round; a round's own looks are noted at its close.
#[allow(clippy::too_many_arguments)]
fn has_look(s: &GameState, lp: &value::LandPx, recs: Recs, looks: &mut Looks, held: &mut Option<Option<Vec<usize>>>, ri: usize, bbl: &str, ask: f64) -> bool {
    if looks.by[ri].as_ref().is_none_or(|k| k.m.0 != s.month.0) { plan_tape_looks(s, lp, recs, looks); *held = None; }
    let on = held.get_or_insert_with(|| looks.on.as_ref().map(|on| on.get(bbl).cloned().unwrap_or_default()));
    let k = looks.by[ri].as_mut().unwrap();
    if on.as_ref().is_some_and(|f| f.binary_search(&ri).is_err()) {
        let yes = !(k.used.0 + k.plan.len() as f64 >= looks_a_month(s, k, ri));
        debug_assert_eq!(yes, look_of(s, k, ri, bbl, ask).is_some());
        return yes;
    }
    look_of(s, k, ri, bbl, ask).is_some()
}
/// propmarket.ts tapeLook: the firm's look at the listing taken (None: it has none; else whether it cost one). What it
/// read goes on its record at the round's close (note_looks): no one else reads that record in between.
fn take_look(s: &GameState, looks: &mut Looks, ri: usize, bbl: &str, ask: f64) -> Option<bool> {
    let k = looks.by[ri].as_mut().unwrap();
    let (in_plan, spent) = look_of(s, k, ri, bbl, ask)?;
    if spent {
        if let Some(i) = in_plan { k.plan.remove(i); }
        k.used = JsNum(k.used.0 + 1.0);
    }
    Some(spent)
}
/// Who read a listing in its round: the deed, its ask, and each reader (its place, whether the read cost it a look,
/// whether it bid).
pub(super) struct Looked { bbl: String, ask: f64, read: Vec<(usize, bool, bool)> }
/// These rounds' reads on the firms' records, in the rounds' order: a look spent has seen the listing at this ask, and a
/// firm that read it and did not bid has passed at it (propmarket.ts noteTapePass). A firm's record is its own, so the
/// firms of many rounds are shared out.
pub(super) fn note_looks(looks: &mut Looks, rounds: &[Looked]) {
    let mut of: Vec<Vec<(&Looked, bool, bool)>> = vec![Vec::new(); looks.by.len()];
    for x in rounds { for &(ri, spent, bid) in &x.read { of[ri].push((x, spent, bid)); } }
    let firms: Vec<_> = looks.by.iter_mut().zip(of).filter(|(_, of)| !of.is_empty()).map(|(k, of)| (std::sync::Mutex::new(k.as_mut().unwrap()), of)).collect();
    super::lanes::each(firms.len(), if rounds.len() > 1 { 4 } else { usize::MAX }, |i| {
        let (k, of) = &firms[i];
        let mut k = k.lock().unwrap();
        for &(Looked { bbl, ask, .. }, spent, bid) in of {
            if spent { if let Some(p) = k.pass.as_mut() { p.remove(bbl); } }
            if bid { if spent { k.seen.set(bbl, JsNum(*ask)); } }
            else { k.seen.remove(bbl); k.pass.get_or_insert_with(JsMap::new).set(bbl, JsNum(*ask)); }
        }
    });
    let Some(on) = looks.on.as_mut() else { return };
    for x in rounds.iter().filter(|x| !x.read.is_empty()) {
        let f = on.entry(x.bbl.clone()).or_default();
        for (ri, ..) in &x.read { if let Err(at) = f.binary_search(ri) { f.insert(at, *ri); } }
    }
}

/// One firm's bid in a lot's round: its own plan for the lot with the scheme's equity kept in hand, `a` of it borrowed.
#[allow(clippy::too_many_arguments)]
fn firm_land_bid(s: &GameState, lp: &value::LandPx, recs: Recs, i: usize, rec: &ParcelRecord, lot: Option<&Lot>, n: f64, floor: f64, a: f64, rate_pct: f64) -> Option<Bid> {
    let r = &s.rivals[i];
    let lim = if rec.lotArea.0 > 0.0 { firmplans::firm_limit(s, lp, recs, r, rec, None, &PlanOpts::default(), lot) } else { None };
    let mx = lim.as_ref().map_or(0.0, |l| l.max);
    if !(mx > 0.0) { return None; }
    let lim = lim.unwrap();
    // the money it has for a building (affordable) and for its last price on this lot (firmdeals.rs walk_on_cheque): what its
    // investors have promised counts, and a fund's limits hold
    let avail = room::equity_room(s, lp, recs, r, Some(&rec.bbl)) - room::build_keep(s, lp, recs, r, lim.plan.inputs.build.unwrap_or(0.0), &rec.bbl);
    if !(avail > 0.0) { return None; }
    let want = over_floor(shaded_bid(mx, n), mx, floor);
    // on the loan the closing will write: a lot too cheap for one is bid for in cash
    let aff = room::price_on(s, avail, a, f64::INFINITY);
    let bid = round((if aff >= want { want } else if aff >= floor { aff } else { 0.0 }) / 1000.0) * 1000.0;
    if !(bid > 0.0) { return None; }
    Some(Bid { r: i, max: mx, bid, uw: Underwriting { v: mx, r: 0.0, re: 0.0, rd: rate_pct / 100.0, w: a, g: 0.0 }, afford: aff, plan: String::new(), kind: "" })
}

/// propmarket.ts landBidRound: every firm that builds or banks dirt and has room, bidding its own plan for the lot
/// (firmLimit) with the scheme's equity kept in hand; best first, and the room's count.
#[allow(clippy::too_many_arguments)]
pub fn land_bid_round(s: &GameState, lp: &value::LandPx, recs: Recs, rec: &ParcelRecord, li: &RoundListing, lot: Option<&Lot>, mut looks: Option<&mut Looks>) -> (Vec<Bid>, f64) {
    let _books = room::room_memo_scope();
    let rd = open_land_round(s, lp, recs, rec, li, looks.as_deref_mut(), None);
    let bids: Vec<Bid> = super::lanes::read(s, lp, recs, rd.count(), 2, |lp, recs, k| rd.bid(s, lp, recs, k, rec, li, lot)).into_iter().flatten().collect();
    if let Some(lk) = looks { note_looks(lk, &[rd.looked(&bids, li)]); }
    let (bids, n, _) = close_round(rd, bids, li);
    (bids, n)
}
/// What a broker tells a lot's owner to ask: what a builder could pay for it today, by the residual a land appraiser works
/// out (value::LandPx::builder), or the second best of what the town's builders and land funds would pay and can, where
/// that is more: in an open sale the keenest buyer has only to beat the next one (Vickrey, 1961). `own` is the owner's own
/// number, which the loans are read at.
pub fn lot_opinion(s: &GameState, lp: &value::LandPx, recs: Recs, rec: &ParcelRecord, own: f64, lot: Option<&Lot>) -> f64 {
    let li = RoundListing { bbl: rec.bbl.clone(), ask: own, floor: Some(0.0), ..Default::default() };
    let _books = room::room_memo_scope();
    let rd = open_land_round(s, lp, recs, rec, &li, None, None);
    let mut pays: Vec<f64> = (0..rd.count()).filter_map(|k| rd.bid(s, lp, recs, k, rec, &li, lot)).map(|b| min(b.max, b.afford)).collect();
    pays.sort_by(|a, b| b.total_cmp(a));
    max(lp.builder(rec), pays.get(1).copied().unwrap_or(0.0))
}
/// WHAT A LENDER COUNTS A LOT AT: the appraisal, and no more than somebody would pay. A bank has to look past an appraisal it
/// cannot support (Interagency Appraisal and Evaluation Guidelines, 75 Fed. Reg. 77450, 2010, part XV: a review tests whether
/// the methods and the conclusion are reasonable, and an appraisal that fails is not used), and the value it lends on is what
/// a buyer would most probably give (market value, 12 CFR 34.42). So it asks what a broker asks (lot_opinion): the second
/// best of what the town's firms would pay and can, or the lot's own worth to a builder or to whoever parks cars on it and
/// waits, whichever is more. A building's loan is sized on its income as well, and is read at its appraisal.
pub fn lent_on(s: &GameState, lp: &value::LandPx, recs: Recs, rec: &ParcelRecord, appraisal: f64) -> f64 {
    if !(rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0)) || !(appraisal > 0.0) { return appraisal; }
    let own = rec.lotArea.0 * lp.income(rec).unwrap_or(0.0);
    if own >= appraisal { return appraisal; }
    let lot = lp.market().and_then(|mk| firmplans::lot_of(s, rec, mk));
    min(appraisal, max(own, lot_opinion(s, lp, recs, rec, appraisal, lot.as_ref())))
}
/// What a broker tells the owner of a building it chooses to sell to ask: the second best of what the town's firms would
/// pay and can, as for a lot (lot_opinion). In an open sale the keenest buyer has only to beat the next one (Vickrey, 1961).
/// `own` is the owner's own number, which the loans are read at, and which it asks where the broker's is no more: a second
/// best that falls short of it is told as 0. A firm is asked only as far as it could still be one of the two best: its
/// money first, then its best plan, then its lenders, the firm content with least first. A debug build asks them all.
pub fn building_opinion(s: &GameState, lp: &value::LandPx, recs: Recs, rec: &ParcelRecord, own: f64, lot: Option<&Lot>) -> f64 {
    let li = RoundListing { bbl: rec.bbl.clone(), ask: own, floor: Some(0.0), ..Default::default() };
    let _books = room::room_memo_scope();
    // (a price is asked to the nearest thousand)
    let least = max(0.0, own - 1_000.0);
    let mut two = [least; 2];
    if let Some(view) = round_view(s, lp, rec, &li) {
        let rd = open_round(s, lp, recs, rec, &li, view, None, None);
        let view = rd.view.as_ref().unwrap();
        // (its bid's money is never more than this: every lender willing, nothing kept for a scheme, but for the sum's own rounding)
        let mut able: Vec<(f64, f64, usize)> = rd.asks.iter().filter_map(|&i| {
            let (r, avail) = (&s.rivals[i], room::most_money(s, &s.rivals[i]));
            let funds = if avail > 0.0 { room::borrows(s, r).reach_most(avail, view.debt_a, view.debt_cap) * (1.0 + 1e-9) } else { 0.0 };
            (funds > least).then(|| (firmplans::asset_rate(s, r, &mind::mind_of(s, r)), funds, i))
        }).collect();
        able.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.2.cmp(&b.2)));
        for (_, funds, i) in able {
            if !(funds > two[1]) { continue; }
            let Some(lim) = firmplans::limit_of(s, lp, recs, &s.rivals[i], rec, Some(view), &PlanOpts::default(), lot).filter(|l| l.max > two[1]) else { continue };
            let Some(pays) = firm_bid_at(s, lp, recs, i, rec, &li, view, rd.n, rd.floor, lim).map(|b| min(b.max, b.afford)) else { continue };
            if pays > two[0] { two = [pays, two[0]]; } else if pays > two[1] { two[1] = pays; }
        }
    }
    let says = if two[1] > least { two[1] } else { 0.0 };
    #[cfg(debug_assertions)]
    {
        let mut pays: Vec<f64> = bid_round(s, lp, recs, rec, &li, lot, None).0.iter().map(|b| min(b.max, b.afford)).collect();
        pays.sort_by(|a, b| b.total_cmp(a));
        assert_eq!(says.to_bits(), pays.get(1).copied().filter(|x| *x > least).unwrap_or(0.0).to_bits());
    }
    says
}
/// What a broker tells the owner of a building it need not sell: the most any firm in town would pay for it and can fund
/// today. A broker is paid only when a building sells, so it calls its buyers before it takes one on, and an owner who
/// hears that nobody would pay its lowest price keeps the building. Lots and forced sales are priced on the same calls
/// (lot_opinion, forced_sale_ask). `own` is the owner's own number, which the loans are read at.
#[cfg(debug_assertions)]
fn building_worth(s: &GameState, lp: &value::LandPx, recs: Recs, rec: &ParcelRecord, own: f64, lot: Option<&Lot>) -> f64 {
    let li = RoundListing { bbl: rec.bbl.clone(), ask: own, floor: Some(0.0), ..Default::default() };
    bid_round(s, lp, recs, rec, &li, lot, None).0.iter().fold(0.0, |a, b| max(a, min(b.max, b.afford)))
}

/// bid_round's two keenest bids by what each would pay, the first name of equals first, of those that would pay its
/// reserve: (the firm, the most it would pay, what it can fund). A firm that could not fund that is not priced. What
/// the rest would pay is worked out for all of them; whether each bids at all, which its lenders and its books settle, only
/// from the keenest down till two do.
pub fn keenest_two(s: &GameState, lp: &value::LandPx, recs: Recs, rec: &ParcelRecord, li: &RoundListing, lot: Option<&Lot>) -> [Option<(usize, f64, f64)>; 2] {
    let mut out = [None; 2];
    let Some(view) = round_view(s, lp, rec, li) else { return out };
    let _books = room::room_memo_scope();
    let rd = open_round(s, lp, recs, rec, li, view, None, None);
    let view = rd.view.as_ref().unwrap();
    // (its bid is no more than its money, and under the floor it is none: the money with nothing kept for a scheme and every
    // lender willing, but for the sum's own rounding)
    let least = li.reserve.filter(|v| truthy(Some(*v))).unwrap_or(0.0);
    debug_assert!(least == 0.0 || least == rd.floor);
    let able: Vec<usize> = rd.asks.iter().copied().filter(|&i| {
        let (r, avail) = (&s.rivals[i], room::most_money(s, &s.rivals[i]));
        avail > 0.0 && room::borrows(s, r).reach(avail, view.debt_a, view.debt_cap, f64::INFINITY) * (1.0 + 1e-9) >= least
    }).collect();
    let mut would: Vec<(usize, firmplans::Limit)> = super::lanes::read(s, lp, recs, able.len(), 2, |lp, recs, k| {
        firmplans::limit_of(s, lp, recs, &s.rivals[able[k]], rec, Some(view), &PlanOpts::default(), lot).filter(|l| l.max >= least)
    }).into_iter().zip(&able).filter_map(|(l, &i)| Some((i, l?))).collect();
    let keener = |a: (usize, f64), b: (usize, f64)| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal).then_with(|| s.rivals[a.0].id.cmp(&s.rivals[b.0].id));
    would.sort_by(|a, b| keener((a.0, a.1.max), (b.0, b.1.max)));
    let mut bids = would.into_iter().filter_map(|(i, lim)| firm_bid_at(s, lp, recs, i, rec, li, view, rd.n, rd.floor, lim)).map(|b| (b.r, b.max, b.afford));
    out = [bids.next(), bids.next()];
    #[cfg(debug_assertions)]
    {
        let mut all: Vec<_> = bid_round(s, lp, recs, rec, li, lot, None).0.iter().map(|b| (b.r, b.max, b.afford)).filter(|b| b.1 >= least).collect();
        all.sort_by(|a, b| keener((a.0, a.1), (b.0, b.1)));
        assert_eq!(out, [all.first().copied(), all.get(1).copied()]);
    }
    out
}
/// Whether a broker takes the building on at that lowest price: what it hears from its buyers comes to it, or falls short by
/// no more than such an opinion misses by (VALUATION_SD).
pub fn broker_takes(s: &GameState, lp: &value::LandPx, recs: Recs, rec: &ParcelRecord, own: f64, lowest: f64, lot: Option<&Lot>) -> bool {
    brokers_take(s, lp, recs, &[Call { rec, own, lowest, lot }])[0]
}
/// A building a broker is asked to take on: `own` is the owner's own number, which the loans are read at, `lowest` the least
/// it takes.
pub struct Call<'a> { pub rec: &'a ParcelRecord, pub own: f64, pub lowest: f64, pub lot: Option<&'a Lot<'a>> }
/// broker_takes for each of these, every buyer of every building shared out over the cores as one list. The first buyer that
/// comes to a building's price settles it, and one whose money or whose best plan falls short is asked no further:
/// building_worth without pricing every firm. A debug build works that out beside it.
pub fn brokers_take(s: &GameState, lp: &value::LandPx, recs: Recs, calls: &[Call]) -> Vec<bool> {
    use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
    /// `firms`: the room, `able` those in it who could have the money, the likeliest to pay first.
    struct Heard { li: RoundListing, view: DealView, firms: Vec<usize>, able: Vec<usize>, yes: AtomicBool }
    let _books = room::room_memo_scope();
    let comes = |c: &Call, x: f64| x * (1.0 + T::VALUATION_SD) >= c.lowest;
    // (what a buyer could pay with nothing kept for a scheme and every lender willing: its bid's money is never more, but for
    // the sum's own rounding)
    let funds = |c: &Call, li: &RoundListing, view: &DealView, r: &Rival, avail: f64| comes(c, (if avail > 0.0 { room::borrows(s, r).reach(avail, view.debt_a, view.debt_cap, f64::INFINITY) } else { 0.0 }) * (1.0 + 1e-9));
    let heard: Vec<Option<Heard>> = super::lanes::read(s, lp, recs, calls.len(), 1, |lp, recs, k| {
        let c = &calls[k];
        if comes(c, 0.0) { return None; }
        let li = RoundListing { bbl: c.rec.bbl.clone(), ask: c.own, floor: Some(0.0), ..Default::default() };
        let view = round_view(s, lp, c.rec, &li)?;
        let firms = firms_in(s, lp, recs, c.rec, &li, false, None, None);
        // whoever could have the money, on a look at its cash and its covenant, the one content with least first: it is the
        // likeliest to pay the price, and the order is nothing to the answer
        let mut able: Vec<(f64, usize)> = firms.iter().map(|&i| (i, &s.rivals[i]))
            .filter(|(_, r)| funds(c, &li, &view, r, room::most_money(s, r)) && firmplans::box_admits(s, r, c.rec, Some(&view), &PlanOpts::default()))
            .map(|(i, r)| (firmplans::asset_rate(s, r, &mind::mind_of(s, r)), i)).collect();
        able.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
        Some(Heard { li, view, firms, able: able.into_iter().map(|x| x.1).collect(), yes: AtomicBool::new(false) })
    });
    // each building's likeliest buyer, then each one's next
    let most = heard.iter().flatten().map(|h| h.able.len()).max().unwrap_or(0);
    let asked: Vec<(usize, usize)> = (0..most).flat_map(|at| heard.iter().enumerate().filter_map(move |(k, h)| Some((k, *h.as_ref()?.able.get(at)?)))).collect();
    // A buyer is asked in two parts. Its money and its best plan come first, over every building, till one of a building's
    // buyers comes that far: only then is the room counted (each firm's smallest cheque, the dear part), over the cores and
    // not by the one lane that needs it while the rest wait. Then those who came that far, and the buyers not yet asked.
    enum Asked { No, Later, Near(firmplans::Limit) }
    let near: Vec<AtomicBool> = calls.iter().map(|_| AtomicBool::new(false)).collect();
    let best = |lp: &value::LandPx, recs: Recs, (k, i): (usize, usize)| -> Option<firmplans::Limit> {
        let (c, h, r) = (&calls[k], heard[k].as_ref().unwrap(), &s.rivals[i]);
        if !funds(c, &h.li, &h.view, r, room::equity_room(s, lp, recs, r, Some(&h.li.bbl))) { return None; }
        firmplans::limit_of(s, lp, recs, r, c.rec, Some(&h.view), &PlanOpts::default(), c.lot).filter(|l| comes(c, l.max))
    };
    let first = super::lanes::read(s, lp, recs, asked.len(), 2, |lp, recs, at| {
        let (k, i) = asked[at];
        if near[k].load(Relaxed) { return Asked::Later; }
        let Some(lim) = best(lp, recs, (k, i)).filter(|_| !room::tickets_over(s, lp, recs, &[i], heard[k].as_ref().unwrap().li.ask)[0]) else { return Asked::No };
        near[k].store(true, Relaxed);
        Asked::Near(lim)
    });
    let in_room: Vec<(usize, usize)> = (0..calls.len()).filter(|&k| near[k].load(Relaxed)).flat_map(|k| heard[k].iter().flat_map(move |h| h.firms.iter().map(move |&i| (k, i)))).collect();
    let stays = super::lanes::read(s, lp, recs, in_room.len(), 12, |lp, recs, at| {
        let (k, i) = in_room[at];
        !room::ticket_over(s, lp, recs, &s.rivals[i], heard[k].as_ref().unwrap().li.ask)
    });
    let mut rooms = vec![0.0; calls.len()];
    for (&(k, _), stays) in in_room.iter().zip(stays) { if stays { rooms[k] += 1.0; } }
    let mut left: Vec<((usize, usize), Option<firmplans::Limit>)> = asked.into_iter().zip(first).filter_map(|(at, x)| match x { Asked::No => None, Asked::Later => Some((at, None)), Asked::Near(l) => Some((at, Some(l))) }).collect();
    left.sort_by_key(|x| x.1.is_none());
    super::lanes::read(s, lp, recs, left.len(), 1, |lp, recs, at| {
        let ((k, i), lim) = (left[at].0, &left[at].1);
        let (c, h) = (&calls[k], heard[k].as_ref().unwrap());
        if h.yes.load(Relaxed) { return; }
        let Some(lim) = lim.clone().or_else(|| best(lp, recs, (k, i))) else { return };
        if h.yes.load(Relaxed) || room::tickets_over(s, lp, recs, &[i], h.li.ask)[0] { return; }
        if firm_bid_at(s, lp, recs, i, c.rec, &h.li, &h.view, rooms[k], 0.0, lim).is_some_and(|b| comes(c, min(b.max, b.afford))) { h.yes.store(true, Relaxed); }
    });
    let out: Vec<bool> = calls.iter().zip(heard).map(|(c, h)| comes(c, 0.0) || h.is_some_and(|h| h.yes.into_inner())).collect();
    #[cfg(debug_assertions)]
    for (c, yes) in calls.iter().zip(&out) { assert_eq!(*yes, comes(c, building_worth(s, lp, recs, c.rec, c.own, c.lot))); }
    out
}

/// landBidRound to its bids: who is in the room, and who of them reads the listing.
#[allow(clippy::too_many_arguments)]
pub(super) fn open_land_round(s: &GameState, lp: &value::LandPx, recs: Recs, rec: &ParcelRecord, li: &RoundListing, mut looks: Option<&mut Looks>, able: Option<Vec<usize>>) -> Round {
    let tape = li.tape && looks.is_some();
    let room_ix = firms_in(s, lp, recs, rec, li, true, looks.as_deref_mut(), able);
    let floor = li.floor.unwrap_or_else(|| purse_floor(li));
    // a lot is bought with equity and the land desk's half-advance (debt.ts "land")
    let land = dealview::street_refi_proceeds(s, li.ask, 0.0, 0.95, None, None);
    let a = if li.ask > 0.0 { land.principal / li.ask } else { 0.0 };
    let (mut asks, mut read) = (Vec::new(), Vec::new());
    for &i in &room_ix {
        if !firmplans::box_admits(s, &s.rivals[i], rec, None, &PlanOpts::default()) { continue; }
        if tape { let Some(spent) = take_look(s, looks.as_deref_mut().unwrap(), i, &li.bbl, li.ask) else { continue }; read.push((i, spent)); }
        asks.push(i);
    }
    Round { view: None, floor, n: room_ix.len() as f64, asks, read, a, rate_pct: land.rate_pct }
}

/// Who a building sold for others goes to: a firm, by its place, or a private owner, by its id.
#[derive(Clone, Debug, PartialEq)]
pub enum Taker { Firm(usize), Owner(String) }
/// The firms' bids and the private owners', best first, a firm before an owner that bids the same.
pub(super) fn bidders(firms: impl IntoIterator<Item = (usize, f64)>, owners: Vec<(String, f64)>) -> Vec<(Taker, f64)> {
    let mut all: Vec<(Taker, f64)> = firms.into_iter().map(|(i, px)| (Taker::Firm(i), px)).chain(owners.into_iter().map(|(id, px)| (Taker::Owner(id), px))).collect();
    all.sort_by(|a, b| b.1.total_cmp(&a.1));
    all
}

/// propmarket.ts forcedSaleBid: what a forced sale would fetch today and the firm that would pay it, if a firm would: the best
/// distress bid on a building, the best plan's number on a lot, never above the mark.
pub fn forced_sale_bid(s: &GameState, lp: &value::LandPx, recs: Recs, rec: &ParcelRecord, bbl: &str, mark: f64, lot: Option<&Lot>) -> (f64, Option<usize>) {
    if !(mark > 0.0) { return (0.0, None); }
    let _books = room::room_memo_scope();
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) {
        let seller = owner_of(s, bbl);
        let (mut best, mut who) = (0.0, None);
        let firms: Vec<usize> = (0..s.rivals.len()).filter(|&i| { let r = &s.rivals[i]; !(r.failedM.is_some() || Some(i) == seller || truthy(r.stressMs.map(|v| v.0))) }).collect();
        // rivals.ts firmMaxPrice: each one's best plan for the deed (firmLimit), the first of equals taking it
        let prices = super::lanes::read(s, lp, recs, firms.len(), 4, |lp, recs, k| firmplans::limit_of(s, lp, recs, &s.rivals[firms[k]], rec, None, &PlanOpts::default(), lot).map_or(0.0, |l| l.max));
        for (i, v) in firms.into_iter().zip(prices) { if v > best { best = v; who = Some(i); } }
        return (min(mark, best), who);
    }
    let li = RoundListing { bbl: bbl.to_string(), ask: mark, distress: true, ..Default::default() };
    let (bids, _, view) = bid_round(s, lp, recs, rec, &li, lot, None);
    let owners = view.map_or(Vec::new(), |v| super::privatebuyers::forced_bids(s, rec, &v, Some(bids.len() as f64), Some(mark)));
    match bidders(bids.iter().map(|b| (b.r, b.bid)), owners).first() {
        Some((who, px)) => (min(mark, *px), match who { Taker::Firm(i) => Some(*i), Taker::Owner(_) => None }),
        None => (min(mark, 0.0), None),
    }
}

/// propmarket.ts forcedSalePrice.
pub fn forced_sale_price(s: &GameState, lp: &value::LandPx, recs: Recs, rec: &ParcelRecord, bbl: &str, mark: f64, lot: Option<&Lot>) -> f64 {
    forced_sale_bid(s, lp, recs, rec, bbl, mark, lot).0
}

/// The best sealed bid for a building sold today by whoever holds it for others, and whose: the bid a listing of it would
/// get, however low (insolvency.rs). `cond`: the condition it is in.
#[allow(clippy::too_many_arguments)]
pub fn best_sealed_bid(s: &GameState, lp: &value::LandPx, recs: Recs, rec: &ParcelRecord, bbl: &str, mark: f64, cond: (&'static str, Option<f64>), lot: Option<&Lot>) -> Option<(f64, Taker)> {
    if !(mark > 0.0) { return None; }
    let li = RoundListing { bbl: bbl.to_string(), ask: mark, distress: true, floor: Some(0.0), cond: Some(cond.0), cond_idx: cond.1, ..Default::default() };
    let _books = room::room_memo_scope();
    let (bids, view) = if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { (land_bid_round(s, lp, recs, rec, &li, lot, None).0, None) }
        else { let (bids, _, view) = bid_round(s, lp, recs, rec, &li, lot, None); (bids, view) };
    let owners = view.map_or(Vec::new(), |v| super::privatebuyers::forced_bids(s, rec, &v, Some(bids.len() as f64), Some(mark)));
    bidders(bids.iter().map(|b| (b.r, b.bid)), owners).into_iter().next().filter(|b| b.1 > 0.0).map(|(who, px)| (px, who))
}

/// propmarket.ts forcedSaleAsk: what the broker of an owner that must sell, or of a lender, tells it to ask: the best that
/// a buyer in town would bid and can pay for today, its loan included, never above the mark. Nothing where nobody would
/// bid at all.
pub fn forced_sale_ask(s: &GameState, lp: &value::LandPx, recs: Recs, rec: &ParcelRecord, bbl: &str, mark: f64, lot: Option<&Lot>) -> f64 {
    if !(mark > 0.0) { return 0.0; }
    let li = RoundListing { bbl: bbl.to_string(), ask: mark, distress: true, floor: Some(0.0), ..Default::default() };
    let _books = room::room_memo_scope();
    let (bids, n, view) = if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { let (bids, n) = land_bid_round(s, lp, recs, rec, &li, lot, None); (bids, n, None) }
        else { bid_round(s, lp, recs, rec, &li, lot, None) };
    let mut best = 0.0;
    for b in &bids { best = max(best, min(b.afford, shaded_bid(b.max, n))); }
    for (_, bid) in view.iter().flat_map(|v| super::privatebuyers::forced_bids(s, rec, v, Some(bids.len() as f64), Some(mark))) { best = max(best, super::negotiation::tick_down(bid)); }
    min(mark, best)
}
