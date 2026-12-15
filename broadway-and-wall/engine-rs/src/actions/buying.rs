//! Buying (actions.ts): a bid on a listing (buyListing). The seller answers on its own line (acquire.ts sellerNeeds):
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
        _ => return None,
    })
}
