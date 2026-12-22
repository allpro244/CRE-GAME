//! INBOUND BROKERAGE (actions.ts `tickBrokerCalls`, RUST_PORT_PLAN.md phase 3 item 6).
//!
//! A broker rings the player about a building that is not for sale: after the
//! town has learnt the player's name (FIRST_CALL_M), at a rate set by the book,
//! the cycle, credit, whether the player could close and its record of closing
//! (one draw on the sales stream either way). The broker works its list in its
//! own order (the player's class from sellers it knows, the class anywhere,
//! then anything), and the whisper is the owner's own number: a firm's ask, a
//! register holder's floor and room, or a motivated seller's discount. The call
//! is made only when the number is a real discount, or earns it on yield.
use crate::fmt::to_locale_string;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::lots::{self, TownSnap};
use super::streetmonth::DeskViews;
use super::tables as T;
use super::value::LandPx;

fn clamp(x: f64, lo: f64, hi: f64) -> f64 { min(hi, max(lo, x)) }
/// market.ts cycleHot: payrolls growing at 1.2%/yr or more reads as a full boom.
pub fn cycle_hot(e: &Econ) -> f64 { clamp(super::market::payroll_growth12(e) / 0.012, 0.0, 1.0) }
/// market.ts cycleDown: payrolls shrinking or labour slack lingering, whichever is worse.
pub fn cycle_down(e: &Econ) -> f64 {
    clamp(max(-super::market::payroll_growth12(e) / 0.015, super::leasedesk::labour_slack(e) / 0.03), 0.0, 1.0)
}
/// market.ts dollarLevel.
pub fn dollar_level(e: &Econ) -> f64 { e.priceLevel.map_or(1.0, |v| v.0) * e.cpi.map_or(1.0, |v| v.0) }
/// acquire.ts closeOdds: a buyer's chance of closing over the street's.
pub fn close_odds(s: &GameState, who: &str) -> f64 {
    let r = super::seller::psa_fail_rate(s);
    min(1.0, (1.0 - super::seller::p_fail(s, who)) / max(1e-9, 1.0 - r))
}
/// acquire.ts approachLastM: the last month an owner's number is good.
pub fn approach_last_m(a: &Approach) -> f64 { a.askM.unwrap_or(a.q).0 + T::CLOSE_WINDOW_M - 1.0 }
/// acquire.ts approachLive.
pub fn approach_live(a: Option<&Approach>, month: f64) -> bool {
    match a { Some(a) if !a.refused => month <= approach_last_m(a), _ => false }
}
/// owners.ts relOf(...).deals
pub fn rel_deals(s: &GameState, id: &str) -> f64 { s.holderRel.as_ref().and_then(|m| m.get(id)).and_then(|r| r.deals).map_or(0.0, |v| v.0) }
/// owners.ts isCold.
pub fn is_cold(s: &GameState, id: &str) -> bool {
    s.holderRel.as_ref().and_then(|m| m.get(id)).and_then(|r| r.coldUntilM).map_or(0.0, |v| v.0) > s.month.0
}
/// actions.ts netWorthLike: cash plus equity at cost.
fn net_worth_like(s: &GameState) -> f64 {
    let mut n = s.cash.0;
    for (_, h) in s.holdings.0.iter() { n += max(0.0, h.costBasis.0 - h.loan.val().map_or(0.0, |l| l.balance.0)); }
    n
}
fn is_built(rec: &ParcelRecord) -> bool { rec.class != AssetClass::Land && rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan() }

/// What a building not for sale is worth in the condition its approach will state (stamp_approach).
fn offered_value(s: &GameState, lp: &LandPx, rec: &ParcelRecord) -> f64 {
    let q = super::buying::conveyed_cond_idx(s, rec);
    super::value::asset_value(lp, rec, &s.econ, super::holding::cond_grade(q), Some(q))
}

/// value.ts worthTheCall: an ask over appraisal earns the call only on yield, in the tape's top quarter.
pub fn worth_the_call(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, rec: &ParcelRecord, bbl: &str, ask: f64, value: f64) -> bool {
    if !(ask > value) { return true; }
    let yield_of = |r: &ParcelRecord, price: f64, at: &str| -> f64 {
        if !(price > 0.0) || !is_built(r) { return -1.0; }
        let noi = super::room::in_place_noi(s, r, at, price);
        if noi > 0.0 { noi / price } else { -1.0 }
    };
    let mine = yield_of(rec, ask, bbl);
    if !(mine > 0.0) { return false; }
    let mut tape: Vec<f64> = Vec::new();
    for l in &s.listings {
        let Some(r) = lots::resolve_rec(p, s, snap, &l.bbl) else { continue };
        let y = yield_of(&r, l.ask.0, &l.bbl);
        if y > 0.0 { tape.push(y); }
    }
    if tape.len() < 6 { return true; }
    tape.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    mine >= tape[(0.75 * (tape.len() as f64 - 1.0)).floor() as usize]
}

fn rng(s: &mut GameState) -> f64 { super::nation::draw(s, "sales") }
fn approach(q: f64) -> Approach {
    serde_json::from_value(serde_json::json!({ "q": q, "refused": false, "inbound": true })).expect("approach")
}

/// actions.ts tickBrokerCalls. `bbls` is the city's list of lots (sim.ts `bbls`); the replay passes the table's keys.
pub fn tick_broker_calls(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, bbls: &[String]) {
    if s.month.0 < T::FIRST_CALL_M { return; }
    let owned = s.holdings.len() as f64;
    let hot_b = cycle_hot(&s.econ);
    let base = min(0.06, (0.011 + 0.004 * min(8.0, owned)) * (0.7 + 0.55 * hot_b) * max(0.5, s.econ.creditIdx.0));
    let mut dv = DeskViews::new(p);
    let mut power = s.cash.0 + super::credit::loc_available(s, &mut dv, p, snap);
    let keys: Vec<String> = s.holdings.keys().map(String::from).collect();
    for k in &keys {
        let h = s.holdings.get(k).unwrap().clone();
        if lots::resolve_rec(p, s, snap, &h.bbl).is_none() { continue; }
        let v = super::credit::owned_holding_value(s, &mut dv, p, snap, &h);
        power += max(0.0, v - h.loan.val().map_or(0.0, |l| l.balance.0)) * 0.14;
    }
    let dry = if power > 2_000_000.0 { 1.0 } else { 0.3 };
    let rep = close_odds(s, "player");
    const QUIETER: f64 = 0.25;
    let pr = base * dry * rep * QUIETER;
    let roll = rng(s);
    if s.brokersOff == Some(true) { return; }
    if roll >= pr { return; }

    // THE BROKER PITCHES WHAT YOU BUY: the class you hold most of (first held on a tie)
    let mut held0: Vec<(AssetClass, usize)> = Vec::new();
    for k in &keys {
        let Some(r) = lots::resolve_rec(p, s, snap, k) else { continue };
        match held0.iter_mut().find(|x| x.0 == r.class) { Some(x) => x.1 += 1, None => held0.push((r.class, 1)) }
    }
    let mut sorted = held0.clone();
    sorted.sort_by(|a, b| b.1.cmp(&a.1));
    let want_class = sorted.first().map(|x| x.0);
    let mut inside: Vec<String> = Vec::new();
    if s.street.as_ref().is_some_and(|m| !m.is_empty()) {
        let street = s.street.as_ref().unwrap();
        for r in &s.rivals {
            if r.failedM.is_some() || street.get(&r.id).is_none() { continue; }
            for b in &r.bbls { inside.push(b.clone()); }
        }
    }
    let mut related: Vec<String> = Vec::new();
    for bbl in bbls {
        let Some(rec) = lots::resolve_rec(p, s, snap, bbl) else { continue };
        if rec.class == AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { continue; }
        let Some(held) = super::owners::holder_of_rec(s, p, bbl, &rec) else { continue };
        if is_cold(s, &held.id) || !(rel_deals(s, &held.id) > 0.0) { continue; }
        related.push(bbl.clone());
    }
    let mut rel_pool: Vec<String> = Vec::new();
    { let mut seen = std::collections::HashSet::new(); for b in inside.into_iter().chain(related) { if seen.insert(b.clone()) { rel_pool.push(b); } } }
    let all: Vec<String> = bbls.to_vec();
    let pools: Vec<&Vec<String>> = if !rel_pool.is_empty() { vec![&rel_pool, &all] } else { vec![&all] };
    let stricts: &[bool] = if want_class.is_some() { &[true, false] } else { &[false] };
    let mut best: Option<ParcelRecord> = None;
    'passes: for &strict in stricts {
        for pool in &pools {
            if best.is_some() { break 'passes; }
            for _ in 0..90 {
                let bbl = pool[(rng(s) * pool.len() as f64).floor() as usize].clone();
                if s.holdings.get(&bbl).is_some() || approach_live(s.approaches.get(&bbl), s.month.0) || s.listings.iter().any(|l| l.bbl == bbl) { continue; }
                let Some(rec) = lots::resolve_rec(p, s, snap, &bbl) else { continue };
                if rec.class == AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { continue; }
                if let Some(ph) = super::owners::holder_of_rec(s, p, &bbl, &rec) { if is_cold(s, &ph.id) { continue; } }
                if strict && Some(rec.class) != want_class { continue; }
                let mk = super::land::market_of(&s.econ);
                let lp = LandPx::new(&s.econ, mk.as_ref());
                let v = offered_value(s, &lp, &rec);
                let nw = net_worth_like(s);
                let floor = min(20_000_000.0, max(0.0, nw * 0.05));
                if v <= 0.0 || v < floor || v > max(6_000_000.0 * dollar_level(&s.econ), nw * 1.6) { continue; }
                best = Some(rec);
                break;
            }
        }
    }
    let Some(best) = best else { return };
    let bbl = best.bbl.clone();
    let owner = crate::state::firm_of(&s.rivals, &bbl);
    let held = if owner.is_some() { None } else { super::owners::holder_of_rec(s, p, &bbl, &best) };
    let value = {
        let mk = super::land::market_of(&s.econ);
        let lp = LandPx::new(&s.econ, mk.as_ref());
        offered_value(s, &lp, &best)
    };
    // the holder reads its own building, on the roll the broker sends (withdrawn below if the call is not made)
    let paper = held.as_ref().is_some_and(|h| h.kind != SellerKind::Lender);
    if paper {
        s.approaches.set(&bbl, approach(s.month.0));
        super::leasingmonth::stamp_approach(s, &best, &bbl);
    }
    let mk = super::land::market_of(&s.econ);
    let lp = LandPx::new(&s.econ, mk.as_ref());
    let hf = if paper {
        let h = held.as_ref().unwrap();
        super::holderfloor::holder_view(s, &lp, &best, &bbl, Some(&h.id))
            .and_then(|(view, val)| super::holderfloor::holder_floor(s, p, snap, &lp, h, &best, &bbl, &view, val, None))
    } else { None };
    let (ask, who, reserve): (f64, String, Option<f64>);
    if let Some(oi) = owner {
        let recs_cell = std::cell::RefCell::new(&mut *snap);
        let recs = |b: &str| lots::resolve_rec(p, s, &mut **recs_cell.borrow_mut(), b);
        let lot_for = |rec: &ParcelRecord| mk.as_ref().and_then(|m| super::firmplans::lot_of(s, rec, m));
        let (a, note) = super::seller::rival_ask(s, &lp, &recs, &s.rivals[oi], &bbl, &lot_for);
        ask = round(a / 1000.0) * 1000.0;
        who = note;
        reserve = None;
    } else if let (Some(f), Some(h)) = (hf.as_ref(), held.as_ref()) {
        reserve = Some(round(f.f / 1000.0) * 1000.0);
        ask = round(f.f * (1.0 + T::OWNER_ROOM) / 1000.0) * 1000.0;
        who = if rel_deals(s, &h.id) > 0.0 { format!("First look from {}: prior deals together.", h.name) }
            else if f.route == "estate" { format!("{}: an estate with a bill to pay.", h.name) } else { format!("{} wants out.", h.name) };
    } else {
        // A CALL YOU EARNED BY BEING FREE IS NOT A CALL YOU EARNED BY BEING RIGHT
        let idle = if s.quietMs.map_or(0.0, |v| v.0) > 2.0 { 0.07 } else { 0.0 };
        let dn_m = cycle_down(&s.econ);
        let (lo, hi) = (0.84 - 0.06 * dn_m, 0.92 - 0.02 * dn_m);
        let u = rng(s);
        let motivated = lo + (hi - lo) * u + idle;
        ask = round(value * motivated / 1000.0) * 1000.0;
        who = match held.as_ref() { Some(h) if rel_deals(s, &h.id) > 0.0 => format!("First look from {}: prior deals together.", h.name), _ => "Seller needs to close this quarter.".into() };
        reserve = None;
    }
    let cap = match owner { Some(oi) => if s.rivals[oi].stressMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) { 0.97 } else { 1.34 }, None => 0.92 };
    if ask > value * cap { if paper { s.approaches.remove(&bbl); } return; }
    // the record the broker sends: the holder's paper (already stamped) or a fresh one, stamped where it is written
    let mut a = if paper { s.approaches.get(&bbl).cloned().unwrap() } else { approach(s.month.0) };
    a.q = s.month; a.refused = false; a.ask = Some(JsNum(ask)); a.inbound = Some(true);
    if let Some(r) = reserve { a.reserve = Some(JsNum(r)); a.holds = Some(true); }
    s.approaches.set(&bbl, a);
    super::leasingmonth::stamp_approach(s, &best, &bbl);
    if !worth_the_call(s, p, snap, &best, &bbl, ask, value) { s.approaches.remove(&bbl); return; }
    let q = s.month;
    let text = format!("Off-market · {} · {} sf · ask {} vs ~{} value. {}", best.address, to_locale_string(best.bldgArea.0),
        super::demand::money(ask), super::demand::money(value), who);
    s.news.insert(0, NewsItem { q, kind: NewsItemKind::from_js("deal").unwrap(), text, bbl: None, why: None, lease: None });
}
