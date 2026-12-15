//! Buying (actions.ts): a bid on a listing (buyListing), and an owner's number taken or yours put to it off the
//! market (buyOffMarket); a contract you signed, funded (closeDeal); an owner's inbound call declined (hangUpOnCall). The seller answers on its own line (acquire.ts sellerNeeds):
//! at or over what it needs and its floor, the deed closes (purchase.rs execute_purchase); under it, the seller says
//! what it would take and the ask stands. Each as the TypeScript action does it; test/rs-action.mjs replays them.
use serde_json::{json, Value};
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::JsMap;
use crate::month::lots::{self, TownSnap};
use crate::month::negotiation as N;
use super::Outcome;

fn money(x: f64) -> String { crate::month::demand::money(x) }
fn n2s(x: f64) -> String { crate::fmt::number_to_string(x) }

/// acquire.ts sellerNeeds: what the seller takes from you this month on its line (buy.rs talk_on: your talk on this
/// listing if one runs on, else a new one opening now), given the best standing offer a firm has made (`o`).
fn seller_needs(s: &GameState, p: &JsMap<ParcelRecord>, li: &Listing, rec: &ParcelRecord, o: f64) -> f64 {
    let m = s.month.0;
    let n = super::buy::talk_on(s, p, li, rec);
    let said = n.offers.iter().rev().find(|x| x.by == NegOfferBy::from_js("seller").unwrap()).map(|x| x.price.0);
    let (t0, t_end, a0) = (n.t0.0, n.T.0, n.A0.0);
    let f = crate::month::tapetalk::listing_reserve(li);
    let l = N::seller_walk_away(f, if o > 0.0 { Some(o) } else { None });
    let rho = super::buy::read_of(s, p, li, rec);
    let g = N::seller_target(l, rho);
    if m >= t_end { return N::tick_up(l); }
    let cap = min(said.unwrap_or(f64::INFINITY), N::tick_up(max(li.ask.0, l)));
    // never under its floor: a stale counter under it is withdrawn (negotiation.ts sellerAnswer)
    max(N::tick_up(f), min(cap, N::ask_at(max(a0, l), g, t0, t_end, m + 1.0)))
}

/// actions.ts buyListing(s, parcels, bbl, product, lev = 1, bid?): your number on a listing.
fn buy_listing(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, product: &str, lev: f64, bid: Option<&Value>) -> Outcome {
    let Some(listing) = s.listings.iter().find(|l| l.bbl == bbl).cloned() else { return Outcome::err("That property is no longer on the market.") };
    if let Some(name) = super::buy::cold_on_deed(s, p, bbl) { return Outcome::err(super::buy::cold_refuse_msg(&name)); }
    // a typo is not an offer: a bid given must be a real, positive number (JSON's null is not one)
    let bid = match bid { None => None, Some(v) => match v.as_f64() { Some(x) if x.is_finite() && x > 0.0 => Some(x), _ => return Outcome::err("Name a real number.") } };
    let price = round(bid.unwrap_or(listing.ask.0));
    let q = crate::month::buy::buy_quote(s, p, bbl, price, product, lev);
    if super::purchase::fundable(s, p) < q.equity { return Outcome::err(format!("That bid needs {} of equity; you are short.", money(q.equity))); }
    if listing.offeredM.is_some_and(|x| x.0 == s.month.0) { return Outcome::err("The seller has your offer for this month. Try again next month."); }
    // actions.ts clone: the copy it answers on carries none of the month's noted reserves (types.ts cloneStateRaw)
    s.monthReserve = None;
    let Some(rec) = ({ let mut snap = TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, bbl) }) else { return Outcome::err("Unknown parcel.") };
    let floor = crate::month::tapetalk::listing_reserve(&listing);
    let o = crate::month::tapetalk::standing_top(s, bbl).0;
    let need = seller_needs(s, p, &listing, &rec, o);
    if price >= need && price >= floor {
        return match super::purchase::execute_purchase(s, p, bbl, price, product, false, lev, &super::purchase::Opts::default()) {
            Err(e) => Outcome::err(e),
            Ok(()) => Outcome { msg: Some(format!("They took {}.", money(price))), ..Default::default() },
        };
    }
    let m = s.month;
    if let Some(li) = s.listings.iter_mut().find(|l| l.bbl == bbl) { li.offeredM = Some(m); }
    let theirs = if need > price { format!(" The seller would take {}.", money(max(need, floor))) } else { String::new() };
    let n_in = crate::month::tapetalk::standing_top(s, bbl).2;
    let street = if n_in > 0 { format!(" {} firm{} in.", n2s(n_in as f64), if n_in == 1 { " has an offer" } else { "s have offers" }) } else { String::new() };
    let addr = p.get(bbl).map_or_else(|| "undefined".to_string(), |r| r.address.clone());
    s.news.insert(0, NewsItem { q: m, kind: NewsItemKind::Info, text: format!("Offer refused · {addr} · {}.{theirs}{street} Ask unchanged.", money(price)), bbl: None, why: None, lease: None });
    Outcome { msg: Some(format!("Refused.{theirs}{street} The ask stands.")), ret: Some(json!({ "refused": true })), ..Default::default() }
}

/// actions.ts ownerFloor: what an owner with a quoted ask will take, its stored floor, or the ask less the narrowest room.
fn owner_floor(a: &Approach) -> f64 { a.reserve.map_or_else(|| a.ask.map_or(0.0, |v| v.0) / (1.0 + crate::month::tables::OWNER_ROOM), |v| v.0) }

/// actions.ts buyOffMarket(s, parcels, bbl, product, lev = 1, bid?): the owner's number taken, or yours put to it.
fn buy_off_market(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, product: &str, lev: f64, bid: Option<&Value>) -> Outcome {
    if let Some(e) = super::offmarket::cold_refusal(s, p, bbl) { return Outcome::err(e); }
    let Some(a) = s.approaches.get(bbl).cloned().filter(|a| !a.refused) else { return Outcome::err("No asking price. Approach the owner first.") };
    // "make me an offer": a blind bid, not a financed close (`bid ?? 0`)
    if a.ask.is_none() && a.reserve.is_some() { return super::offmarket::submit_blind_bid(s, p, bbl, bid.and_then(Value::as_f64).unwrap_or(0.0)); }
    let ask = a.ask.map_or(0.0, |v| v.0);
    if !(ask != 0.0 && !ask.is_nan()) { return Outcome::err("No asking price. Approach the owner first."); }
    if !crate::month::brokercalls::approach_live(Some(&a), s.month.0) { return Outcome::err("That price has expired."); }
    let bid = match bid { None => None, Some(v) => match v.as_f64() { Some(x) if x.is_finite() && x > 0.0 => Some(x), _ => return Outcome::err("Name a real number.") } };
    let price = round(bid.unwrap_or(ask));
    let opts = super::purchase::Opts::default();
    if price >= ask {
        return match super::purchase::execute_purchase(s, p, bbl, ask, product, true, lev, &opts) { Ok(()) => Outcome::ok(), Err(e) => Outcome::err(e) };
    }
    let q = crate::month::buy::buy_quote(s, p, bbl, price, product, lev);
    if super::purchase::fundable(s, p) < q.equity { return Outcome::err(format!("That bid needs {} of equity; you are short.", money(q.equity))); }
    // actions.ts clone: the copy it answers on carries none of the month's noted reserves (types.ts cloneStateRaw)
    s.monthReserve = None;
    let disc = 1.0 - price / max(1.0, ask);
    let floor = owner_floor(&a);
    let under = 1.0 - price / max(1.0, floor);
    if price >= floor {
        return match super::purchase::execute_purchase(s, p, bbl, price, product, true, lev, &opts) {
            Err(e) => Outcome::err(e),
            Ok(()) => Outcome { msg: Some(format!("Done at {}, off-market.", money(price))), ..Default::default() },
        };
    }
    // `parcels[bbl]?.address`: the raw table's, as TypeScript prints it
    let addr = p.get(bbl).map_or_else(|| "undefined".to_string(), |r| r.address.clone());
    let m = s.month;
    if under <= crate::month::tables::OWNER_ROOM || a.holds == Some(true) {
        s.news.insert(0, NewsItem { q: m, kind: NewsItemKind::Info, text: format!("{addr}: owner held at {}.", money(ask)), bbl: None, why: None, lease: None });
        return Outcome { msg: Some("Owner held the ask.".into()), ..Default::default() };
    }
    // TRAP (offmarket.rs shut_door_with_owner): where a holder hangs up, the approach in the state is its copy, and
    // `delete na.ask` lands on the one TypeScript held, not on it
    let (cold, replaced) = super::offmarket::shut_door_with_owner(s, p, bbl, max(0.0, disc - 0.10) * 2.2);
    if !replaced { if let Some(na) = s.approaches.get_mut(bbl) { na.ask = None; } }
    s.news.insert(0, NewsItem { q: m, kind: NewsItemKind::Warn, text: format!("{addr}: owner ended talks{}", if cold - m.0 > 18.0 { " for 18+ months." } else { "." }), bbl: None, why: None, lease: None });
    Outcome { msg: Some("Owner ended talks.".into()), ..Default::default() }
}

/// acquire.ts closeDeal + closeAgreed(s, parcels, bbl, product, lev): fund a contract you signed, at its agreed
/// price, on the desk and leverage you choose. The earnest money comes back at the table: it is credited before the
/// funding test and taken off the acquisitions line after, as it is inside the equity cheque.
fn close_deal(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, product: &str, lev: f64) -> Outcome {
    let Some(t) = s.talks.as_ref().and_then(|x| x.get(bbl)).cloned().filter(|t| t.agreed == Some(true) && t.agreedPrice.is_some()) else {
        return Outcome::err("Nothing is under contract.");
    };
    let Some(rec) = ({ let mut snap = TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, &t.bbl) }) else { return Outcome::err("Unknown parcel.") };
    // actions.ts clone: the copy it works on carries none of the month's noted reserves (types.ts cloneStateRaw)
    s.monthReserve = None;
    let px = t.agreedPrice.unwrap().0;
    let dep = t.deposit.map_or(0.0, |v| v.0);
    if dep > 0.0 { s.cash = crate::state::JsNum(s.cash.0 + dep); }
    // what closeAgreed reads off its working copy, which executePurchase does not touch (it buys on a copy of its own)
    let who = crate::month::buy::describe_firm(s, true);
    match super::purchase::execute_purchase(s, p, &t.bbl, px, product, false, lev, &super::purchase::Opts::default()) {
        Err(e) => {
            // a refusal hands back the working copy, the deposit taken back off it: the state as it was, less the
            // clone's reserves (`keep`)
            if dep > 0.0 { s.cash = crate::state::JsNum(s.cash.0 - dep); }
            return Outcome { err: Some(e), keep: true, ..Default::default() };
        }
        Ok(()) => {}
    }
    if dep > 0.0 { crate::month::fund::log_books(s, "bought", -dep); }
    // `next.talks[bbl].agreed`: the contract was signed (it is, or this would have refused)
    crate::month::talks::note_psa(s, "player", false);
    s.listings.retain(|l| l.bbl != t.bbl);
    if let Some(tk) = s.talks.as_mut() { tk.remove(&t.bbl); if tk.is_empty() { s.talks = None; } }
    let m = s.month;
    s.news.insert(0, NewsItem { q: m, kind: NewsItemKind::Deal, text: format!("{who} has bought {} from {} at {}.", rec.address, t.sellerName, crate::month::talks::fmt_m(px)), bbl: None, why: None, lease: None });
    Outcome { msg: Some(format!("Bought at {}.", crate::month::talks::fmt_m(px))), ..Default::default() }
}

/// sim.ts hangUpOnCall(s, bbl): an owner's inbound call with a number on it, declined (the call is dropped). It
/// returns the state alone; one that does not apply leaves it as it was.
fn hang_up_on_call(s: &mut GameState, bbl: &str) -> Outcome {
    let live = s.approaches.get(bbl).is_some_and(|a| a.inbound == Some(true) && !a.refused && a.ask.is_some_and(|x| x.0 != 0.0 && !x.0.is_nan()));
    // TypeScript returns the state itself where nothing applies, and a spread of it (`{ ...s }`, which keeps the
    // month's noted reserves) where it drops the call: either way the state stays as left here (`keep`)
    if live { s.approaches.remove(bbl); }
    Outcome { keep: true, ..Default::default() }
}

/// The buying actions this module answers; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    Some(match name {
        // buyListing(s, parcels, bbl, product, lev = 1, bid?)
        "buyListing" => {
            let bbl = a.first().and_then(Value::as_str).unwrap_or("").to_string();
            let product = a.get(1).and_then(Value::as_str).unwrap_or("").to_string();
            let lev = a.get(2).and_then(Value::as_f64).unwrap_or(1.0);
            let bid = a.get(3).cloned();
            lots::with_parcels(|p| buy_listing(s, p, &bbl, &product, lev, bid.as_ref()))
        }
        // buyOffMarket(s, parcels, bbl, product, lev = 1, bid?)
        "buyOffMarket" => {
            let bbl = a.first().and_then(Value::as_str).unwrap_or("").to_string();
            let product = a.get(1).and_then(Value::as_str).unwrap_or("").to_string();
            let lev = a.get(2).and_then(Value::as_f64).unwrap_or(1.0);
            let bid = a.get(3).cloned();
            lots::with_parcels(|p| buy_off_market(s, p, &bbl, &product, lev, bid.as_ref()))
        }
        // closeDeal(s, parcels, bbl, product, lev)
        "closeDeal" => {
            let bbl = a.first().and_then(Value::as_str).unwrap_or("").to_string();
            let product = a.get(1).and_then(Value::as_str).unwrap_or("").to_string();
            let lev = a.get(2).and_then(Value::as_f64).unwrap_or(f64::NAN);
            lots::with_parcels(|p| close_deal(s, p, &bbl, &product, lev))
        }
        // hangUpOnCall(s, bbl)
        "hangUpOnCall" => hang_up_on_call(s, a.first().and_then(Value::as_str).unwrap_or("")),
        _ => return None,
    })
}
