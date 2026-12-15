//! The player's settings on its own buildings and its sale book: the ask stance, operations, the flats' terms,
//! the smallest suite, a leasing hold, a pulled listing, a declined offer, a withdrawn ground-lease offer.
//! Each as the TypeScript action (dev.ts, leasing.ts, actions.ts) does it.
use serde_json::Value;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::super::tables as T;
use super::{arg_bool, arg_num, arg_obj, arg_str, Answer};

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

pub fn run(name: &str, a: &[Value], s: &mut GameState) -> Option<Option<Answer>> {
    // TypeScript hands back its copy (types.ts cloneState) wherever it does not return the state it was handed, and the
    // month's noted reserves belong to the state object that noted them: the copy does not carry them
    let b = arg_str(a, 0);
    let copies = match name {
        "setMinLeaseSf" | "setLeasingHold" => s.holdings.get(b).is_some_and(|h| h.groundLeased != Some(true)),
        "pullGroundOffer" => s.holdings.get(b).is_some_and(|h| h.groundOffer.is_some()),
        _ => true,
    };
    let out = run_inner(name, a, s)?;
    if copies { s.monthReserve = None; }
    Some(out)
}
fn run_inner(name: &str, a: &[Value], s: &mut GameState) -> Option<Option<Answer>> {
    let bbl = arg_str(a, 0).to_string();
    Some(match name {
        // dev.ts setStance(s, bbl, stance, use?): the ask against the market, for the building or one use of a mixed one
        "setStance" => {
            let st = stance_of(arg_num(a, 1).unwrap_or(0.0));
            let use_ = a.get(2).and_then(Value::as_str).map(str::to_string);
            if let Some(h) = own_holding(s, &bbl) {
                match use_ {
                    Some(u) => h.stanceBy.get_or_insert_with(JsMap::new).set(&u, JsNum(st)),
                    None => { h.stance = Some(JsNum(st)); h.stanceBy = None; }
                }
            }
            None
        }
        // dev.ts setOps(s, bbl, ops): the service level, the capital plan, whether worn-out systems are replaced
        "setOps" => {
            let ops = arg_obj(a, 1).clone();
            if let Some(h) = own_holding(s, &bbl) {
                if let Some(v) = ops.get("service").and_then(Value::as_f64) { h.service = Some(JsNum(v)); }
                if let Some(v) = ops.get("plan").and_then(Value::as_f64) { h.plan = Some(JsNum(v)); }
                if let Some(v) = ops.get("autoReplace").and_then(Value::as_bool) { h.autoReplace = if v { Some(true) } else { None }; }
            }
            None
        }
        // dev.ts setFlatsPricing(s, bbl, mode): the flats priced as offices are, or at the set ask
        "setFlatsPricing" => {
            let office = arg_str(a, 1) != "set";
            if let Some(h) = own_holding(s, &bbl) { h.flatsPricing = if office { Some(HoldingFlatsPricing::Office) } else { None }; }
            None
        }
        // dev.ts setFlatsTerms(s, bbl, t): free weeks on a new lease (null clears), renewals at turnover or asked
        "setFlatsTerms" => {
            let t = arg_obj(a, 1).clone();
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
        // leasing.ts setMinLeaseSf(s, bbl, sf): the smallest suite the building lets, from next month's tours
        "setMinLeaseSf" => {
            let v = max(0.0, round(arg_num(a, 1).unwrap_or(f64::NAN)));
            if let Some(h) = own_holding(s, &bbl) { h.minLeaseSf = if v > 0.0 { Some(JsNum(v)) } else { None }; }
            None
        }
        // leasing.ts setMinLeaseSfAll(s, sf): the same on every building, and the default for the next
        "setMinLeaseSfAll" => {
            let v = max(0.0, round(arg_num(a, 0).unwrap_or(f64::NAN)));
            let keep = if v > 0.0 { Some(JsNum(v)) } else { None };
            for (_, h) in s.holdings.0.iter_mut() { if h.groundLeased != Some(true) { h.minLeaseSf = keep; } }
            s.minLeaseDefault = keep;
            None
        }
        // leasing.ts setLeasingHold(s, bbl, on): the building off the market (its letters withdrawn), or back on
        "setLeasingHold" => {
            let on = arg_bool(a, 1);
            if let Some(h) = own_holding(s, &bbl) {
                h.leasingHold = if on { Some(true) } else { None };
                if on { s.lois.retain(|l| l.bbl != bbl); }
            }
            None
        }
        // actions.ts delist(s, bbl): the sale pulled; a marketed campaign is remembered (the market saw the book)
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
        // actions.ts declineSaleOffer(s, bbl): the offer refused; its firm does not ring back with the same number
        "declineSaleOffer" => {
            if let Some(sale) = s.holdings.get_mut(&bbl).and_then(|h| h.sale.as_mut()) {
                if let Some(o) = sale.offer.take() {
                    if let Some(f) = o.firmId.as_deref().filter(|f| !f.is_empty()) { sale.passed.get_or_insert_with(JsMap::new).set(f, o.price); }
                }
            }
            None
        }
        // actions.ts pullGroundOffer(s, bbl): the fee withdrawn from the ground-lease market
        "pullGroundOffer" => Some(match s.holdings.get_mut(&bbl).filter(|h| h.groundOffer.is_some()) {
            None => Answer::err("It is not offered for ground lease."),
            Some(h) => { h.groundOffer = None; Answer::msg("Ground lease offer withdrawn.") }
        }),
        _ => return None,
    })
}
