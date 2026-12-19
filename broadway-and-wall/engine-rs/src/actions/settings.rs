//! The player's settings on its own buildings and its sale book: the ask stance, operations, the flats' terms,
//! the smallest suite, a leasing hold, a pulled listing, a declined offer, a withdrawn ground-lease offer.
//! Each as the TypeScript action (dev.ts, leasing.ts, actions.ts) does it; and market.ts addStock, a shock's feet. A setting that does not apply (a lot
//! not held, a fee leased out) changes nothing and refuses nothing, as in TypeScript.
use serde_json::Value;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::Outcome;

fn arg_str(a: &[Value], i: usize) -> &str { a.get(i).and_then(Value::as_str).unwrap_or("") }
fn arg_num(a: &[Value], i: usize) -> Option<f64> { a.get(i).and_then(Value::as_f64) }
fn arg_bool(a: &[Value], i: usize) -> bool { a.get(i).and_then(Value::as_bool).unwrap_or(false) }
fn arg_obj(a: &[Value], i: usize) -> &Value { a.get(i).unwrap_or(&Value::Null) }

/// TypeScript's cloneState leaves the month's noted reserves off the copy an action returns (GameState.monthReserve):
/// where the action clones, the state it hands back has none.
fn cloned(s: &mut GameState) { s.monthReserve = None; }
/// The state handed back as it came, not TypeScript's copy (`return s`): the month's noted reserves stay.
fn kept() -> Outcome { Outcome { keep: true, ..Outcome::ok() } }

/// A holding the player sets terms on: its own, not a fee it has leased out (`!h || h.groundLeased` refuses).
fn own_holding<'a>(s: &'a mut GameState, bbl: &str) -> Option<&'a mut Holding> {
    s.holdings.get_mut(bbl).filter(|h| h.groundLeased != Some(true))
}
fn is_own(s: &GameState, bbl: &str) -> bool { s.holdings.get(bbl).is_some_and(|h| h.groundLeased != Some(true)) }

/// value.ts askStanceOfPct(askPctOfStance(stance)): the stance kept to whole points of ask.
fn stance_of(stance: f64) -> f64 {
    use crate::month::holding::{ask_pct_of_stance, ask_stance_of_pct};
    ask_stance_of_pct(ask_pct_of_stance(Some(stance)))
}

/// The setting `name` on `s` with its arguments (after the state): None where it is not one of these.
pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    let bbl = arg_str(a, 0).to_string();
    match name {
        // dev.ts setStance(s, bbl, stance, use?): the ask against the market, for the building or one use of a mixed one
        "setStance" => {
            cloned(s);
            let st = stance_of(arg_num(a, 1).unwrap_or(0.0));
            let use_ = a.get(2).and_then(Value::as_str).map(str::to_string);
            if let Some(h) = own_holding(s, &bbl) {
                match use_ {
                    Some(u) => h.stanceBy.get_or_insert_with(JsMap::new).set(&u, JsNum(st)),
                    None => { h.stance = Some(JsNum(st)); h.stanceBy = None; }
                }
            }
        }
        // dev.ts setOps(s, bbl, ops): the service level, the capital plan, whether worn-out systems are replaced
        "setOps" => {
            cloned(s);
            let ops = arg_obj(a, 1).clone();
            if let Some(h) = own_holding(s, &bbl) {
                if let Some(v) = ops.get("service").and_then(Value::as_f64) { h.service = Some(JsNum(v)); }
                if let Some(v) = ops.get("plan").and_then(Value::as_f64) { h.plan = Some(JsNum(v)); }
                if let Some(v) = ops.get("autoReplace").and_then(Value::as_bool) { h.autoReplace = if v { Some(true) } else { None }; }
            }
        }
        // dev.ts setFlatsPricing(s, bbl, mode): the flats priced as offices are, or at the set ask
        "setFlatsPricing" => {
            cloned(s);
            let office = arg_str(a, 1) != "set";
            if let Some(h) = own_holding(s, &bbl) { h.flatsPricing = if office { Some(HoldingFlatsPricing::Office) } else { None }; }
        }
        // dev.ts setFlatsTerms(s, bbl, t): free weeks on a new lease (null clears), renewals at turnover or asked
        "setFlatsTerms" => {
            cloned(s);
            let t = arg_obj(a, 1).clone();
            if let Some(h) = own_holding(s, &bbl) {
                match t.get("freeW") {
                    None => {}
                    Some(Value::Null) => h.flatsFreeW = None,
                    Some(v) => h.flatsFreeW = Some(JsNum(max(0.0, min(12.0, round(v.as_f64().unwrap_or(f64::NAN)))))),
                }
                if let Some(r) = t.get("renew").and_then(Value::as_str) { h.flatsRenew = if r == "turn" { None } else { Some(HoldingFlatsRenew::Ask) }; }
            }
        }
        // leasing.ts setMinLeaseSf(s, bbl, sf): the smallest suite the building lets, from next month's tours (the
        // state handed back as it came where the building is not the player's to set)
        "setMinLeaseSf" => {
            if !is_own(s, &bbl) { return Some(kept()); }
            if is_own(s, &bbl) {
                cloned(s);
                let v = max(0.0, round(arg_num(a, 1).unwrap_or(f64::NAN)));
                if let Some(h) = own_holding(s, &bbl) { h.minLeaseSf = if v > 0.0 { Some(JsNum(v)) } else { None }; }
            }
        }
        // leasing.ts setMinLeaseSfAll(s, sf): the same on every building, and the default for the next
        "setMinLeaseSfAll" => {
            cloned(s);
            let v = max(0.0, round(arg_num(a, 0).unwrap_or(f64::NAN)));
            let keep = if v > 0.0 { Some(JsNum(v)) } else { None };
            for (_, h) in s.holdings.0.iter_mut() { if h.groundLeased != Some(true) { h.minLeaseSf = keep; } }
            s.minLeaseDefault = keep;
        }
        // leasing.ts setLeasingHold(s, bbl, on): the building off the market (its letters withdrawn), or back on
        "setLeasingHold" => {
            if !is_own(s, &bbl) { return Some(kept()); }
            if is_own(s, &bbl) {
                cloned(s);
                let on = arg_bool(a, 1);
                if let Some(h) = own_holding(s, &bbl) { h.leasingHold = if on { Some(true) } else { None }; }
                if on { s.lois.retain(|l| l.bbl != bbl); }
            }
        }
        // actions.ts delist(s, bbl): the sale pulled; a marketed campaign is remembered (the market saw the book)
        "delist" => {
            cloned(s);
            let month = s.month;
            if let Some(h) = s.holdings.get_mut(&bbl) {
                if let Some(sale) = h.sale.as_ref() {
                    if sale.mode == Some(HoldingSaleMode::Marketed) { h.lastCampaignM = Some(month); }
                    h.sale = None;
                }
            }
        }
        // actions.ts declineSaleOffer(s, bbl): the offer refused; its firm does not ring back with the same number
        "declineSaleOffer" => {
            cloned(s);
            if let Some(sale) = s.holdings.get_mut(&bbl).and_then(|h| h.sale.as_mut()) {
                if let Some(o) = sale.offer.take() {
                    if let Some(f) = o.firmId.as_deref().filter(|f| !f.is_empty()) { sale.passed.get_or_insert_with(JsMap::new).set(f, o.price); }
                }
            }
        }
        // actions.ts pullGroundOffer(s, bbl): the fee withdrawn from the ground-lease market
        "pullGroundOffer" => {
            if !s.holdings.get(&bbl).is_some_and(|h| h.groundOffer.is_some()) { return Some(Outcome::err("It is not offered for ground lease.")); }
            cloned(s);
            if let Some(h) = s.holdings.get_mut(&bbl) { h.groundOffer = None; }
            return Some(Outcome { msg: Some("Ground lease offer withdrawn.".into()), ..Outcome::ok() });
        }
        // market.ts addStock(econ, use, sf): feet added to (or taken off) the city's stock of a use, in place on the
        // state's econ (the econ crosses as an empty place: iface/runtime.ts "econslot"). No player action calls it;
        // the economy audit's and the reports' shocks do (tools/econaudit.mjs, test/econ-accept.mjs through
        // test/rs-engine.mjs), on Rust alone
        "addStock" => {
            crate::month::devmonth::add_stock(&mut s.econ, arg_str(a, 1), arg_num(a, 2).unwrap_or(f64::NAN));
            return Some(kept());
        }
        _ => return None,
    }
    Some(Outcome::ok())
}
