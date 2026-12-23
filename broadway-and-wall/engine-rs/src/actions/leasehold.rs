//! The land under the player's building (leasehold.ts): sold to a ground investor and leased back for 99 years
//! (sellLandLeaseBack), and bought back (buyLandBack). Each as the TypeScript action does it; a refusal hands the
//! state back as it came (the dispatcher restores it), a success hands back the clone TypeScript works on.
use serde_json::Value;
use crate::fmt::to_locale_string as loc;
use crate::jsnum::{max, min, round};
use crate::month::{appraise, credit, facility, firmplans, fund, groundlease, land, lots, streetmonth, tables as T, value::LandPx};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::{consent_for, Consent, Outcome};

/// leasehold.ts LEASEHOLD_TERM_M, LEASEHOLD_STEP, LEASEHOLD_DEAL_COST, GROUND_BUYERS.
const LEASEHOLD_TERM_M: f64 = 99.0 * 12.0;
const LEASEHOLD_STEP: f64 = 0.02;
const LEASEHOLD_DEAL_COST: f64 = 0.01;
const GROUND_BUYERS: [&str; 3] = ["Pelican Life Insurance", "Harrow Ground Trust", "Old Custom Land Co."];

fn arg_str(a: &[Value], i: usize) -> &str { a.get(i).and_then(Value::as_str).unwrap_or("") }
fn deal(s: &GameState, text: String) -> NewsItem { NewsItem { q: s.month, kind: NewsItemKind::Deal, text, bbl: None, why: None, lease: None } }
fn land_value(s: &GameState, rec: &ParcelRecord) -> f64 { let m = land::market_of(&s.econ); LandPx::new(&s.econ, m.as_ref()).value(rec) }

/// leasehold.ts blocker: why the fee cannot be sold from under this building, or None.
fn blocker(s: &GameState, h: Option<&Holding>, rec: Option<&ParcelRecord>) -> Option<String> {
    let (Some(h), Some(rec)) = (h, rec) else { return Some("You don't own that.".into()) };
    if rec.class == AssetClass::Land || rec.bldgArea.0 == 0.0 || rec.bldgArea.0.is_nan() { return Some("No building here; vacant land. Sell it or ground-lease it.".into()); }
    if h.groundLeased == Some(true) || s.groundLeases.as_ref().is_some_and(|g| g.get(&h.bbl).is_some()) { return Some("You already lease this land out.".into()); }
    if h.groundRentOut.is_some() { return Some("The land under it is already sold.".into()); }
    if h.jv.is_some() || h.fundOwned == Some(true) || h.fundShare.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) { return consent_for(s, Some(h), Consent::GroundLease); }
    if s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|b| *b == h.bbl)) { return Some("It is pledged to your portfolio facility. Release it there first.".into()); }
    if s.workouts.as_ref().is_some_and(|w| w.get(&h.bbl).is_some()) { return Some("Its loan is in workout. Nobody buys the land until that is settled.".into()); }
    if h.sale.is_some() { return Some("It is on the market. Pull the listing first.".into()); }
    if s.developments.get(&h.bbl).is_some() || h.renovatingUntilM.is_some_and(|m| s.month.0 < m.0) { return Some("Not while it is under construction.".into()); }
    None
}

struct Quote { price: f64, rent_yr: f64, costs: f64, payoff: f64, tax: f64, to_owner: f64, value_before: f64, value_after: f64 }
/// A quote refused with its figures (the sale short of the mortgage), or with none (a blocker).
enum Refused { Blocked(String), Short(String, Quote) }
/// leasehold.ts leaseholdQuote (the parts the sale reads), or the refusal.
fn leasehold_quote(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str) -> Result<Quote, Refused> {
    let h = s.holdings.get(bbl).cloned();
    let rec = lots::resolve_rec(p, s, snap, bbl);
    if let Some(why) = blocker(s, h.as_ref(), rec.as_ref()) { return Err(Refused::Blocked(why)); }
    let (h, rec) = (h.unwrap(), rec.unwrap());
    let bare = groundlease::bare_land_rec(p, s, snap, bbl).unwrap_or_else(|| rec.clone());
    let price = round(land_value(s, &bare));
    let rent_yr = round(price * appraise::ground_rent_rate(&s.econ, LEASEHOLD_STEP, 1.0, min(T::GROUND_FMV_RESET_M, LEASEHOLD_TERM_M) / 12.0));
    let costs = round(price * (firmplans::transfer_tax_rate(s) + LEASEHOLD_DEAL_COST));
    let (bal, pen) = facility::stack_payoff(&h, s.month.0, &s.econ);
    let payoff = bal + pen;
    let value_before = credit::owned_holding_value_from_rec(s, dv, &rec, &h);
    let land_basis = round(h.costBasis.0 * min(0.9, max(0.0, price / max(1.0, value_before))));
    let gain = price - costs - land_basis;
    let tax = max(0.0, round(gain * T::CAP_GAINS_RATE));
    let to_owner = price - costs - payoff - tax;
    // the building as it would stand on leased land (its value after: the quote's to show)
    let mut after = h.clone();
    let month = s.month.0;
    after.groundRentOut = Some(HoldingGroundRentOut { holder: String::new(), rentYr: JsNum(rent_yr), stepPct: JsNum(LEASEHOLD_STEP), startM: JsNum(month),
        endM: JsNum(month + LEASEHOLD_TERM_M), lastStepM: JsNum(month), price: JsNum(price), resetEveryM: Some(JsNum(T::GROUND_FMV_RESET_M)), lastResetM: Some(JsNum(month)) });
    let value_after = credit::owned_holding_value_from_rec(s, dv, &rec, &after);
    let q = Quote { price, rent_yr, costs, payoff, tax, to_owner, value_before, value_after };
    if to_owner < 0.0 {
        return Err(Refused::Short(format!("The land sells for ${} less than the mortgage, its prepayment penalty, the closing costs and the tax. No buyer takes the land with your mortgage on it.", loc(round(-to_owner))), q));
    }
    Ok(q)
}

/// leasehold.ts landBuybackCost: the fee bought back at the ground rent's worth, with transfer tax and costs.
fn land_buyback_cost(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, h: &Holding) -> f64 {
    let Some(g) = h.groundRentOut.as_ref() else { return 0.0 };
    let land = groundlease::bare_land_rec(p, s, snap, &h.bbl).map_or(0.0, |b| land_value(s, &b));
    let sf = lots::resolve_rec(p, s, snap, &h.bbl).map_or(0.0, |r| r.bldgArea.0);
    let pv = appraise::leasehold_ground_pv(g, &s.econ, land, s.month.0, sf);
    round(pv * (1.0 + firmplans::transfer_tax_rate(s) + LEASEHOLD_DEAL_COST))
}

/// The reads the sale screen asks (read-only): leasehold.ts leaseholdQuote(s, parcels, bbl), landBuybackCost(s, parcels, h).
pub fn read(name: &str, s: &mut GameState, a: &[Value]) -> Option<Value> {
    if name != "leaseholdQuote" && name != "landBuybackCost" { return None; }
    let bbl = arg_str(a, 0).to_string();
    Some(lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        let mut dv = streetmonth::DeskViews::new(p);
        if name == "landBuybackCost" {
            return match s.holdings.get(&bbl).cloned() { Some(h) => serde_json::json!(land_buyback_cost(s, p, &mut snap, &h)), None => Value::Null };
        }
        let full = |ok: bool, why: Option<String>, q: &Quote| {
            let mut o = serde_json::json!({ "ok": ok, "price": q.price, "rentYr": q.rent_yr, "yieldPct": if q.price > 0.0 { 100.0 * q.rent_yr / q.price } else { 0.0 },
                "costs": q.costs, "payoff": q.payoff, "tax": q.tax, "toOwner": q.to_owner, "valueBefore": q.value_before, "valueAfter": q.value_after });
            if let Some(w) = why { o["why"] = Value::String(w); }
            o
        };
        match leasehold_quote(s, &mut dv, p, &mut snap, &bbl) {
            Ok(q) => full(true, None, &q),
            Err(Refused::Short(why, q)) => full(false, Some(why), &q),
            Err(Refused::Blocked(why)) => serde_json::json!({ "ok": false, "why": why, "price": 0, "rentYr": 0, "yieldPct": 0, "costs": 0, "payoff": 0, "tax": 0, "toOwner": 0, "valueBefore": 0, "valueAfter": 0 }),
        }
    }))
}

pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    if name != "sellLandLeaseBack" && name != "buyLandBack" { return None; }
    let bbl = arg_str(a, 0).to_string();
    Some(lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        let mut dv = streetmonth::DeskViews::new(p);
        if name == "sellLandLeaseBack" {
            // leasehold.ts sellLandLeaseBack(s, parcels, bbl): the fee sold, the mortgage retired from the proceeds, leased back
            let q = match leasehold_quote(s, &mut dv, p, &mut snap, &bbl) { Ok(q) => q, Err(Refused::Blocked(e) | Refused::Short(e, _)) => return Outcome::err(e) };
            s.monthReserve = None;
            let addr = lots::resolve_rec(p, s, &mut snap, &bbl).map_or_else(|| bbl.clone(), |r| r.address);
            let (bal, pen) = { let h = s.holdings.get(&bbl).unwrap(); facility::stack_payoff(h, s.month.0, &s.econ) };
            fund::log_books_deed(s, "sold", q.price - q.costs - bal, &bbl, false);
            if pen > 0.0 { fund::log_books_deed(s, "debtSvc", pen, &bbl, false); }
            s.cash = JsNum(s.cash.0 + q.price - q.costs - bal - pen);
            if q.tax > 0.0 {
                s.cash = JsNum(s.cash.0 - q.tax);
                s.taxesPaid = JsNum(s.taxesPaid.0 + q.tax);
                fund::log_books(s, "taxes", q.tax);
            }
            // the ground investor: a hash of the lot (JavaScript's arithmetic, in floats)
            let mut acc = 7.0_f64;
            for c in bbl.encode_utf16() { acc = acc * 31.0 + c as f64; }
            let holder = GROUND_BUYERS[(acc.abs() % GROUND_BUYERS.len() as f64) as usize];
            let month = s.month.0;
            let h = s.holdings.get_mut(&bbl).unwrap();
            h.loan = crate::state::Nullable::Null;
            if h.mezz.as_ref().is_some_and(|m| m.val().is_some()) { h.mezz = Some(crate::state::Nullable::Null); }
            let land_basis = round(h.costBasis.0 * min(0.9, max(0.0, q.price / max(1.0, q.value_before))));
            h.costBasis = JsNum(max(0.0, h.costBasis.0 - land_basis));
            h.groundRentOut = Some(HoldingGroundRentOut {
                holder: holder.into(), rentYr: JsNum(q.rent_yr), stepPct: JsNum(LEASEHOLD_STEP), startM: JsNum(month), endM: JsNum(month + LEASEHOLD_TERM_M),
                lastStepM: JsNum(month), price: JsNum(q.price), resetEveryM: Some(JsNum(T::GROUND_FMV_RESET_M)), lastResetM: Some(JsNum(month)),
            });
            let text = format!("Sold the land under {addr} to {holder} for ${} and leased it back for 99 years at ${} a year, rising 2% a year and reset to market every {} years (never down).{}",
                loc(q.price), loc(q.rent_yr), crate::fmt::number_to_string(T::GROUND_FMV_RESET_M / 12.0),
                if q.payoff > 0.0 { " The mortgage was paid off from the sale." } else { "" });
            let n = deal(s, text);
            s.news.insert(0, n);
            Outcome { msg: Some(format!("Land sold for ${}. You keep ${} after costs{} and tax.", loc(q.price), loc(round(q.to_owner)), if q.payoff > 0.0 { ", the mortgage" } else { "" })), ..Outcome::ok() }
        } else {
            // leasehold.ts buyLandBack(s, parcels, bbl): the fee bought back from the ground investor; freehold again
            let Some(h0) = s.holdings.get(&bbl).cloned().filter(|h| h.groundRentOut.is_some()) else { return Outcome::err("You own the land here.") };
            let cost = land_buyback_cost(s, p, &mut snap, &h0);
            if credit::fundable_on(s, &mut dv, p, &mut snap, true, &bbl) < cost { return Outcome::err(format!("Buying the land back costs ${}. You can raise ${}.", loc(cost), loc(credit::fundable_on(s, &mut dv, p, &mut snap, true, &bbl)))); }
            s.monthReserve = None;
            credit::loc_memo_clear();
            let paid = credit::pay_on(s, &mut dv, p, &mut snap, cost, true, &bbl);
            if paid < cost { return Outcome::err(format!("Could not raise the ${}.", loc(cost))); }
            fund::log_books_deed(s, "bought", cost, &bbl, false);
            let h = s.holdings.get_mut(&bbl).unwrap();
            let holder = h.groundRentOut.take().unwrap().holder;
            h.costBasis = JsNum(h.costBasis.0 + cost);
            let addr = { let mut snap = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, &bbl).map_or_else(|| bbl.clone(), |r| r.address) };
            let n = deal(s, format!("Bought the land under {addr} back from {holder} for ${}. Freehold again.", loc(cost)));
            s.news.insert(0, n);
            Outcome { msg: Some(format!("Bought the land back for ${}.", loc(cost))), ..Outcome::ok() }
        }
    }))
}
