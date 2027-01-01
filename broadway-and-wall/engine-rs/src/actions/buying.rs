//! Buying (actions.ts): a bid on a listing (buyListing), and an owner's number taken or yours put to it off the
//! market (buyOffMarket). The seller answers on its own line (acquire.ts sellerNeeds):
//! at or over what it needs and its floor, the deed closes (purchase.rs execute_purchase); under it, the seller says
//! what it would take and the ask stands. Each as the TypeScript action does it; test/rs-action.mjs replays them.
use serde_json::{json, Value};
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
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
    let f = crate::month::tapetalk::sells_from(li);
    let l = N::seller_walk_away(f, if o > 0.0 { Some(o) } else { None });
    let rho = crate::month::tapetalk::comes_down_to(&Listing { read: Some(crate::state::JsNum(super::buy::read_of(s, p, li, rec))), ..li.clone() }, rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0);
    let g = N::seller_target(l, rho);
    if m >= t_end { return N::tick_up(l); }
    let cap = min(said.unwrap_or(f64::INFINITY), N::most_asked(li.ask.0, l));
    // never under its floor: a stale counter under it is withdrawn (negotiation.ts sellerAnswer)
    let needs = max(N::tick_up(f), min(cap, N::ask_at(max(a0, l), g, t0, t_end, m + 1.0)));
    let needs = if cap >= f { min(needs, cap) } else { needs };
    // (an owner on a plan takes less where that is worth more to it than holding out, your record of closing counted: bid_ev)
    let Some(w) = crate::month::tapetalk::holds_out_for(li, rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0, m) else { return needs };
    let p = max(0.0, min(1.0, crate::month::seller::p_fail(s, "player")));
    min(needs, N::tick_up(max(l, (max(w, o) - p * f) / (1.0 - p + p * crate::month::tables::PSA_DEPOSIT_PCT))))
}

/// actions.ts buyListing(s, parcels, bbl, product, lev = 1, bid?): your number on a listing.
fn buy_listing(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, product: &str, lev: f64, bid: Option<&Value>) -> Outcome {
    let Some(listing) = s.listings.iter().find(|l| l.bbl == bbl).cloned() else { return Outcome::err("That property is no longer on the market.") };
    // a typo is not an offer: a bid given must be a real, positive number (null is none given: actions/mod.rs given)
    let bid = match bid { None => None, Some(v) => match v.as_f64() { Some(x) if x.is_finite() && x > 0.0 => Some(x), _ => return Outcome::err("Name a real number.") } };
    let price = round(bid.unwrap_or(listing.ask.0));
    if let Some(why) = crate::month::winddown::not_back_to_you(s, bbl, price) { return Outcome::err(why); }
    if let Some(name) = super::buy::cold_on_deed(s, p, bbl).filter(|_| price < listing.ask.0) { return Outcome::err(super::buy::cold_refuse_msg(&name)); }
    let q = crate::month::buy::buy_quote(s, p, bbl, price, product, lev);
    if super::purchase::fundable(s, p) < q.equity { return Outcome::err(format!("That bid needs {} of equity. You can raise {} from cash and your line of credit.", money(q.equity), money(super::purchase::fundable(s, p)))); }
    if listing.offeredM.is_some_and(|x| x.0 == s.month.0) { return Outcome::err("The seller has your offer for this month. Try again next month."); }
    // actions.ts clone: the copy it answers on carries none of the month's noted reserves (types.ts cloneStateRaw)
    s.monthReserve = None;
    let Some(rec) = ({ let mut snap = TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, bbl) }) else { return Outcome::err("Unknown parcel.") };
    let floor = crate::month::tapetalk::sells_from(&listing);
    let o = crate::month::tapetalk::standing_top(s, bbl).0;
    let need = seller_needs(s, p, &listing, &rec, o);
    if price >= need && price >= floor {
        return match super::purchase::execute_purchase(s, p, bbl, price, product, false, lev, &super::purchase::Opts::default()) {
            Err(e) => Outcome::err(e),
            Ok(()) => Outcome { msg: Some(format!("They accepted {}.", money(price))), ..Default::default() },
        };
    }
    let m = s.month;
    if let Some(li) = s.listings.iter_mut().find(|l| l.bbl == bbl) { li.offeredM = Some(m); }
    let theirs = if need > price { format!(" The seller would take {}.", money(max(need, floor))) } else { String::new() };
    let n_in = crate::month::tapetalk::standing_top(s, bbl).2;
    let street = if n_in > 0 { format!(" {} firm{} in.", n2s(n_in as f64), if n_in == 1 { " has an offer" } else { "s have offers" }) } else { String::new() };
    let addr = p.get(bbl).map_or_else(|| "undefined".to_string(), |r| r.address.clone());
    s.news.insert(0, NewsItem { q: m, kind: NewsItemKind::Info, text: format!("Offer refused · {addr} · {}.{theirs}{street} Asking price unchanged.", money(price)), bbl: None, why: None, lease: None });
    Outcome { msg: Some(format!("Refused.{theirs}{street} Asking price unchanged.")), ret: Some(json!({ "refused": true })), ..Default::default() }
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
    if super::purchase::fundable(s, p) < q.equity { return Outcome::err(format!("That bid needs {} of equity. You can raise {} from cash and your line of credit.", money(q.equity), money(super::purchase::fundable(s, p)))); }
    // actions.ts clone: the copy it answers on carries none of the month's noted reserves (types.ts cloneStateRaw)
    s.monthReserve = None;
    let disc = 1.0 - price / max(1.0, ask);
    let floor = owner_floor(&a);
    let under = 1.0 - price / max(1.0, floor);
    if price >= floor {
        return match super::purchase::execute_purchase(s, p, bbl, price, product, true, lev, &opts) {
            Err(e) => Outcome::err(e),
            Ok(()) => Outcome { msg: Some(format!("Done at {}, off market.", money(price))), ..Default::default() },
        };
    }
    // `parcels[bbl]?.address`: the raw table's, as TypeScript prints it
    let addr = p.get(bbl).map_or_else(|| "undefined".to_string(), |r| r.address.clone());
    let m = s.month;
    if under <= crate::month::tables::OWNER_ROOM || a.holds == Some(true) {
        s.news.insert(0, NewsItem { q: m, kind: NewsItemKind::Info, text: format!("{addr}: the owner refused your offer and held at {}.", money(ask)), bbl: None, why: None, lease: None });
        return Outcome { msg: Some("The owner refused and held the asking price.".into()), ..Default::default() };
    }
    // (its price and your offer stay on the record: offmarket.rs shut_door_with_owner)
    if let Some(na) = s.approaches.get_mut(bbl) { na.lastBid = Some(JsNum(price)); }
    let (cold, _) = super::offmarket::shut_door_with_owner(s, p, bbl, max(0.0, disc - 0.10) * 2.2);
    s.news.insert(0, NewsItem { q: m, kind: NewsItemKind::Warn, text: format!("{addr}: owner ended talks{}", if cold - m.0 > 18.0 { " for 18+ months." } else { "." }), bbl: None, why: None, lease: None });
    Outcome { msg: Some("Owner ended talks.".into()), ..Default::default() }
}

/// The buying actions this module answers; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    Some(match name {
        // buyListing(s, parcels, bbl, product, lev = 1, bid?)
        "buyListing" => {
            let bbl = a.first().and_then(Value::as_str).unwrap_or("").to_string();
            let product = a.get(1).and_then(Value::as_str).unwrap_or("").to_string();
            let lev = a.get(2).and_then(Value::as_f64).unwrap_or(1.0);
            let bid = super::given(a, 3).cloned();
            lots::with_parcels(|p| buy_listing(s, p, &bbl, &product, lev, bid.as_ref()))
        }
        // buyOffMarket(s, parcels, bbl, product, lev = 1, bid?)
        "buyOffMarket" => {
            let bbl = a.first().and_then(Value::as_str).unwrap_or("").to_string();
            let product = a.get(1).and_then(Value::as_str).unwrap_or("").to_string();
            let lev = a.get(2).and_then(Value::as_f64).unwrap_or(1.0);
            let bid = super::given(a, 3).cloned();
            lots::with_parcels(|p| buy_off_market(s, p, &bbl, &product, lev, bid.as_ref()))
        }
        _ => return None,
    })
}
