//! The land under the player's building (leasehold.ts): sold to a ground investor and leased back for 99 years
//! (sellLandLeaseBack), and bought back (buyLandBack). Each as the TypeScript action does it; a refusal hands the
//! state back as it came (the dispatcher restores it), a success hands back the clone TypeScript works on.
use serde_json::Value;
use crate::fmt::to_locale_string as loc;
use crate::jsnum::{max, min, round};
use crate::month::{appraise, credit, facility, firmplans, fund, groundlease, holding, land, lots, streetmonth, tables as T, value::LandPx};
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
    let (Some(h), Some(rec)) = (h, rec) else { return Some("You don't own this building.".into()) };
    if rec.class == AssetClass::Land || rec.bldgArea.0 == 0.0 || rec.bldgArea.0.is_nan() { return Some("Vacant land. Sell it or ground lease it.".into()); }
    if h.groundLeased == Some(true) || s.groundLeases.as_ref().is_some_and(|g| g.get(&h.bbl).is_some()) { return Some("This land is already ground leased.".into()); }
    if h.groundRentOut.is_some() { return Some("The land under it is already sold.".into()); }
    if h.jv.is_some() || h.fundOwned == Some(true) || h.fundShare.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) { return consent_for(s, Some(h), Consent::GroundLease); }
    if s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|b| *b == h.bbl)) { return Some("Pledged to your portfolio facility. Release it first.".into()); }
    if s.workouts.as_ref().is_some_and(|w| w.get(&h.bbl).is_some()) { return Some("The loan is in workout. No land sale until it is resolved.".into()); }
    if let Some(why) = crate::month::sales::under_contract(s, &h.bbl) { return Some(why); }
    if s.developments.get(&h.bbl).is_some() || h.renovatingUntilM.is_some_and(|m| s.month.0 < m.0) { return Some("Not available during construction.".into()); }
    None
}

struct Quote { price: f64, rent_yr: f64, costs: f64, payoff: f64, gain: f64, tax: f64, to_owner: f64, value_before: f64, value_after: f64 }
/// A quote refused with its figures (short of the mortgage, or no buyer at that price), or with none (a blocker).
enum Refused { Blocked(String), Short(String, Quote) }
/// The land's part of a deed's cost, by value.
fn land_part(price: f64, value: f64) -> f64 { min(1.0, max(0.0, price / max(1.0, value))) }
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
    let land_basis = round(h.costBasis.0 * land_part(price, value_before));
    let gain = price - costs - land_basis;
    let tax = max(0.0, round(gain * T::CAP_GAINS_RATE));
    let to_owner = price - costs - payoff - tax;
    // the building as it would stand on leased land (its value after: the quote's to show)
    let mut after = h.clone();
    let month = s.month.0;
    after.groundRentOut = Some(HoldingGroundRentOut { holder: String::new(), rentYr: JsNum(rent_yr), stepPct: JsNum(LEASEHOLD_STEP), startM: JsNum(month),
        endM: JsNum(month + LEASEHOLD_TERM_M), lastStepM: JsNum(month), price: JsNum(price), resetEveryM: Some(JsNum(T::GROUND_FMV_RESET_M)), lastResetM: Some(JsNum(month)) });
    // An appraised building's mark comes down by what the land takes off it; the building itself is not appraised again
    // until January. One still at cost gives up the land's part of the cost.
    let value_after = if h.yrApprY.is_some() || !(credit::cost_paid(&h) > 0.0) {
        let whole = credit::live_holding_value(s, dv, &rec, &h);
        round(max(0.0, value_before - max(0.0, whole - credit::live_holding_value(s, dv, &rec, &after))))
    } else { max(0.0, credit::cost_paid(&h) - land_basis - round(h.swapGain.map_or(0.0, |g| g.0) * land_part(price, value_before))) };
    let q = Quote { price, rent_yr, costs, payoff, gain, tax, to_owner, value_before, value_after };
    // A GROUND INVESTOR LOOKS AT THE WHOLE PROPERTY. It pays no more for the land than land and building together are worth,
    // which is what they sold for until an appraisal says otherwise (it would buy the whole instead); and it does not sign for
    // a rent the building does not earn, as no tenant would go on paying it. (Safehold's ground leases stood at 44% of their
    // properties' value and rents were covered 3.6 times at the end of 2023: investor presentation, seen quoted in a search.)
    if price > value_before {
        return Err(Refused::Short(format!("No ground investor pays ${} for the land while land and building together are valued at ${}.", loc(price), loc(round(value_before))), q));
    }
    let noi = holding::contract_noi_yr(&rec, &s.econ, &holding::HoldView::of(&h), s.month.0);
    if noi < rent_yr {
        return Err(Refused::Short(format!("No ground investor will buy: the ground rent would be ${} a year and the building's NOI is ${}.", loc(rent_yr), loc(round(noi))), q));
    }
    // the mortgage must go at closing: what the price does not cover of it, the costs and the tax is yours to pay
    let have = if to_owner < 0.0 { credit::fundable_on(s, dv, p, snap, true, bbl) } else { 0.0 };
    if to_owner < 0.0 && have < -to_owner {
        return Err(Refused::Short(format!("Land price is ${} short of the mortgage payoff, prepayment penalty, closing costs and tax. You can raise ${}.", loc(round(-to_owner)), loc(round(have))), q));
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

/// The year's appraisal set at `v` until January looks again.
fn mark_now(h: &mut Holding, month: f64, v: f64) {
    h.yrApprY = Some(JsNum((month / 12.0).floor()));
    h.yrApprV = Some(JsNum(v));
    h.yrApprM = Some(JsNum(month));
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
            let was = s.cash.0;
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
            // (the land sold at its value and leased back is a sale, so a loss on it counts too: Leslie Co. v. Commissioner, 539 F.2d 943)
            crate::month::sale::note_sale_tax(s, q.gain, q.tax);
            // the ground investor: a hash of the lot (JavaScript's arithmetic, in floats)
            let mut acc = 7.0_f64;
            for c in bbl.encode_utf16() { acc = acc * 31.0 + c as f64; }
            let holder = GROUND_BUYERS[(acc.abs() % GROUND_BUYERS.len() as f64) as usize];
            let month = s.month.0;
            let h = s.holdings.get_mut(&bbl).unwrap();
            h.loan = crate::state::Nullable::Null;
            if h.mezz.as_ref().is_some_and(|m| m.val().is_some()) { h.mezz = Some(crate::state::Nullable::Null); }
            let part = land_part(q.price, q.value_before);
            let land_basis = round(h.costBasis.0 * part);
            h.swapGain = h.swapGain.map(|g| JsNum(g.0 - round(g.0 * part)));
            h.costBasis = JsNum(max(0.0, h.costBasis.0 - land_basis));
            if h.yrApprY.is_some() { mark_now(h, month, q.value_after); }
            // (the lender's last appraisal was of the land too)
            h.apprV = None;
            h.apprM = None;
            h.groundRentOut = Some(HoldingGroundRentOut {
                holder: holder.into(), rentYr: JsNum(q.rent_yr), stepPct: JsNum(LEASEHOLD_STEP), startM: JsNum(month), endM: JsNum(month + LEASEHOLD_TERM_M),
                lastStepM: JsNum(month), price: JsNum(q.price), resetEveryM: Some(JsNum(T::GROUND_FMV_RESET_M)), lastResetM: Some(JsNum(month)),
            });
            let text = format!("Land under {addr} sold to {holder} for ${} and leased back. 99 yr ground lease at ${}/yr, 2% annual bumps, reset to market every {} yr, no decreases.{}",
                loc(q.price), loc(q.rent_yr), crate::fmt::number_to_string(T::GROUND_FMV_RESET_M / 12.0),
                if q.payoff > 0.0 { " Mortgage paid off at closing." } else { "" });
            let n = deal(s, text);
            s.news.insert(0, n);
            if let Err(e) = credit::settle_short(s, p, was) { return Outcome::err(e); }
            Outcome { msg: Some(format!("Land sold for ${}. {} ${} after costs{} and tax.", loc(q.price), if q.to_owner < 0.0 { "You paid" } else { "Net" }, loc(round(q.to_owner.abs())), if q.payoff > 0.0 { ", the mortgage" } else { "" })), ..Outcome::ok() }
        } else {
            // leasehold.ts buyLandBack(s, parcels, bbl): the fee bought back from the ground investor; freehold again
            let Some(h0) = s.holdings.get(&bbl).cloned().filter(|h| h.groundRentOut.is_some()) else { return Outcome::err("You already own this land.") };
            let cost = land_buyback_cost(s, p, &mut snap, &h0);
            if credit::fundable_on(s, &mut dv, p, &mut snap, true, &bbl) < cost { return Outcome::err(format!("Buying the land costs ${}. You have ${} available.", loc(cost), loc(credit::fundable_on(s, &mut dv, p, &mut snap, true, &bbl)))); }
            s.monthReserve = None;
            credit::loc_memo_clear();
            let paid = credit::pay_on(s, &mut dv, p, &mut snap, cost, true, &bbl);
            if paid < cost { return Outcome::err(format!("Could not fund the ${}.", loc(cost))); }
            fund::log_books_deed(s, "bought", cost, &bbl, false);
            // what the land adds to the mark, as its sale took it off
            let rec = lots::resolve_rec(p, s, &mut snap, &bbl);
            let marked = rec.filter(|_| h0.yrApprY.is_some()).map(|rec| {
                let was = credit::owned_holding_value_from_rec(s, &mut dv, &rec, &h0);
                let whole = Holding { groundRentOut: None, ..h0.clone() };
                round(was + max(0.0, credit::live_holding_value(s, &mut dv, &rec, &whole) - credit::live_holding_value(s, &mut dv, &rec, &h0)))
            });
            let month = s.month.0;
            let h = s.holdings.get_mut(&bbl).unwrap();
            let holder = h.groundRentOut.take().unwrap().holder;
            h.costBasis = JsNum(h.costBasis.0 + cost);
            if let Some(v) = marked { mark_now(h, month, v); }
            h.apprV = None;
            h.apprM = None;
            let addr = { let mut snap = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, &bbl).map_or_else(|| bbl.clone(), |r| r.address) };
            let n = deal(s, format!("Bought the land under {addr} from {holder} for ${}. Ground lease ended.", loc(cost)));
            s.news.insert(0, n);
            Outcome { msg: Some(format!("Land bought for ${}.", loc(cost))), ..Outcome::ok() }
        }
    }))
}
