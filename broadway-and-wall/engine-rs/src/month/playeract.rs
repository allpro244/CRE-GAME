//! THE PLAYER'S ACTIONS (RUST_PORT_PLAN.md phase 4, "the interface's calls into the engine"): what the store
//! dispatches (src/state/store.ts), each as the TypeScript action does it, on the state in place. An action that
//! TypeScript refuses or answers with a message returns it as `{ err?, msg? }` (JSON), the rest return nothing.
//!
//! The entry is `action_json(name, args, state)` (lib.rs); test/rs-step.mjs replays each against the TypeScript
//! action on the month's states (its ALL entry `act:<name>`, its arguments in ARGS).
use serde_json::Value;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::tables as T;

/// An action's answer: TypeScript's `{ err?, msg? }`, or nothing.
fn said(err: Option<&str>, msg: Option<&str>) -> Option<String> {
    let mut o = serde_json::Map::new();
    if let Some(e) = err { o.insert("err".into(), Value::String(e.into())); }
    if let Some(m) = msg { o.insert("msg".into(), Value::String(m.into())); }
    Some(Value::Object(o).to_string())
}
fn str_of<'a>(a: &'a Value, k: &str) -> &'a str { a.get(k).and_then(Value::as_str).unwrap_or("") }
fn num_of(a: &Value, k: &str) -> Option<f64> { a.get(k).and_then(Value::as_f64) }

/// A holding the player sets terms on: its own, not a fee it has leased out (`!h || h.groundLeased` refuses).
fn own_holding<'a>(s: &'a mut GameState, bbl: &str) -> Option<&'a mut Holding> {
    s.holdings.get_mut(bbl).filter(|h| h.groundLeased != Some(true))
}

/// value.ts askStanceOfPct(askPctOfStance(stance)): the stance kept to whole points of ask.
fn stance_of(stance: f64) -> f64 {
    let pct = round(stance * T::ASK_STEP * 100.0);
    let p = if pct.is_finite() { max(T::ASK_MIN_PCT, round(pct)) } else { 0.0 };
    p / (T::ASK_STEP * 100.0)
}

/// The action `name` on `s` with its arguments (a JSON object): None where no such action is in Rust.
pub fn run(name: &str, a: &Value, s: &mut GameState) -> Option<Option<String>> {
    let bbl = str_of(a, "bbl").to_string();
    Some(match name {
        // dev.ts setStance: the ask against the market, for the building or one use of a mixed one
        "setStance" => {
            let st = stance_of(num_of(a, "stance").unwrap_or(0.0));
            let use_ = a.get("use").and_then(Value::as_str).map(str::to_string);
            if let Some(h) = own_holding(s, &bbl) {
                match use_ {
                    Some(u) => h.stanceBy.get_or_insert_with(JsMap::new).set(&u, JsNum(st)),
                    None => { h.stance = Some(JsNum(st)); h.stanceBy = None; }
                }
            }
            None
        }
        // dev.ts setOps: the service level, the capital plan, whether worn-out systems are replaced
        "setOps" => {
            let ops = a.get("ops").cloned().unwrap_or(Value::Null);
            if let Some(h) = own_holding(s, &bbl) {
                if let Some(v) = num_of(&ops, "service") { h.service = Some(JsNum(v)); }
                if let Some(v) = num_of(&ops, "plan") { h.plan = Some(JsNum(v)); }
                if let Some(v) = ops.get("autoReplace").and_then(Value::as_bool) { h.autoReplace = if v { Some(true) } else { None }; }
            }
            None
        }
        // dev.ts setFlatsPricing: the flats priced as offices are (or at the set ask)
        "setFlatsPricing" => {
            let office = str_of(a, "mode") != "set";
            if let Some(h) = own_holding(s, &bbl) { h.flatsPricing = if office { Some(HoldingFlatsPricing::Office) } else { None }; }
            None
        }
        // dev.ts setFlatsTerms: free weeks on a new lease (null clears), and renewals at turnover or asked
        "setFlatsTerms" => {
            let t = a.get("t").cloned().unwrap_or(Value::Null);
            if let Some(h) = own_holding(s, &bbl) {
                match t.get("freeW") {
                    None => {}
                    Some(Value::Null) => h.flatsFreeW = None,
                    Some(v) => h.flatsFreeW = Some(JsNum(max(0.0, min(12.0, round(v.as_f64().unwrap_or(f64::NAN)))))),
                }
                if let Some(r) = t.get("renew").and_then(Value::as_str) { h.flatsRenew = if r == "turn" { None } else { Some(HoldingFlatsRenew::Ask) }; }
            }
            None
        }
        // leasing.ts setMinLeaseSf: the smallest suite the building lets, from next month's tours
        "setMinLeaseSf" => {
            let v = max(0.0, round(num_of(a, "sf").unwrap_or(f64::NAN)));
            if let Some(h) = own_holding(s, &bbl) { h.minLeaseSf = if v > 0.0 { Some(JsNum(v)) } else { None }; }
            None
        }
        // leasing.ts setMinLeaseSfAll: the same on every building, and the default for the next
        "setMinLeaseSfAll" => {
            let v = max(0.0, round(num_of(a, "sf").unwrap_or(f64::NAN)));
            let keep = if v > 0.0 { Some(JsNum(v)) } else { None };
            for (_, h) in s.holdings.0.iter_mut() { if h.groundLeased != Some(true) { h.minLeaseSf = keep; } }
            s.minLeaseDefault = keep;
            None
        }
        // leasing.ts setLeasingHold: the building off the market (its letters on the desk withdrawn), or back on
        "setLeasingHold" => {
            let on = a.get("on").and_then(Value::as_bool).unwrap_or(false);
            if let Some(h) = own_holding(s, &bbl) {
                h.leasingHold = if on { Some(true) } else { None };
                if on { s.lois.retain(|l| l.bbl != bbl); }
            }
            None
        }
        // actions.ts delist: the sale pulled; a marketed campaign is remembered (the market saw the book)
        "delist" => {
            let month = s.month;
            if let Some(h) = s.holdings.get_mut(&bbl) {
                if let Some(sale) = h.sale.as_ref() {
                    if sale.mode == Some(HoldingSaleMode::Marketed) { h.lastCampaignM = Some(month); }
                    h.sale = None;
                }
            }
            None
        }
        // actions.ts declineSaleOffer: the offer refused; its firm does not ring back with the same number
        "declineSaleOffer" => {
            if let Some(sale) = s.holdings.get_mut(&bbl).and_then(|h| h.sale.as_mut()) {
                if let Some(o) = sale.offer.take() {
                    if let Some(f) = o.firmId.as_deref().filter(|f| !f.is_empty()) { sale.passed.get_or_insert_with(JsMap::new).set(f, o.price); }
                }
            }
            None
        }
        // actions.ts pullGroundOffer: the fee withdrawn from the ground-lease market
        "pullGroundOffer" => {
            match s.holdings.get_mut(&bbl).filter(|h| h.groundOffer.is_some()) {
                None => said(Some("It is not offered for ground lease."), None),
                Some(h) => { h.groundOffer = None; said(None, Some("Ground lease offer withdrawn.")) }
            }
        }
        _ => return None,
    })
}
