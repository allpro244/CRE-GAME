//! The debt.ts reads the interface still imports (the Banks desk, Money, Markets, the debt panels), each the
//! existing Rust port of the TypeScript function, answering its return value; the state is left as handed. A sheet
//! (LoanProduct) is passed as the interface passes it, the object, or by its id.
use serde_json::{json, Value};
use crate::jsnum::{fixed, min};
use crate::state::types::*;
use crate::month::{playerloans, playerquote as pq, quote as qt, tables as T};
use super::{arg, num, text, Outcome};

fn ans(v: Value) -> Outcome { Outcome { ret: Some(v), ..Default::default() } }
fn n(x: f64) -> Value { serde_json::Number::from_f64(x).map_or(Value::Null, Value::Number) }
/// the sheet an argument names: the object's id, or the id itself
fn sheet_id(v: &Value) -> String { v.get("id").and_then(|x| x.as_str()).or_else(|| v.as_str()).unwrap_or("").to_string() }
fn sheet(v: &Value) -> Option<qt::Product> { qt::product_by_id(&sheet_id(v)) }
/// debt.ts productById: the sheet whole (PRODUCTS, then INTERNAL_PRODUCTS, else the first)
fn product_json(id: &str) -> Value {
    let rows = T::PRODUCTS_JSON;
    let raw = rows.iter().find(|r| r[0] == id).unwrap_or(&rows[0])[1];
    serde_json::from_str(raw).unwrap_or(Value::Null)
}
fn loan_of(v: &Value) -> Option<Loan> { serde_json::from_value(v.clone()).ok() }

/// The reads this module answers; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    Some(match name {
        "advanceFactor" => ans(n(min(1.02, 0.55 + 0.45 * crate::month::lenders::lender_appetite(s, &text(args, 0))))),
        "capStrikeFor" => {
            let l = arg(args, 0);
            let idx = if l.get("bench").and_then(|b| b.as_str()) == Some("short") { crate::month::pricing::short_index_of(&s.econ) } else { s.econ.indexRate.0 };
            ans(n(fixed(idx + 0.5, 2)))
        }
        "covenantTestMonth" => ans(json!(playerloans::covenant_test_month(num(args, 0)))),
        "creditDiscount" => {
            let rec: Option<CreditRecord> = match args.first() { Some(v) if !v.is_null() => serde_json::from_value(v.clone()).ok(), _ => s.creditRec.clone() };
            let v = crate::month::bidder::record_spread(s, rec.as_ref());
            ans(n(if v == 0.0 { 0.0 } else { -v }))
        }
        "holdMaxOf" => ans(sheet(arg(args, 0)).and_then(|p| pq::hold_max_of(s, &p)).map_or(Value::Null, n)),
        "lenderRelOf" => ans(n(pq::lender_rel_of(s, &text(args, 0)))),
        "loanLender" => {
            let l = arg(args, 0);
            let holder = l.get("holder").and_then(|h| h.as_str()).map(str::to_string);
            ans(json!(holder.unwrap_or_else(|| product_json(l.get("product").and_then(|p| p.as_str()).unwrap_or(""))["lender"].as_str().unwrap_or("").to_string())))
        }
        "loanMin" => ans(n(sheet(arg(args, 0)).map_or(0.0, |p| qt::loan_min(s, &p)))),
        "ltvTested" => ans(json!(product_json(arg(args, 0).get("product").and_then(|p| p.as_str()).unwrap_or(""))["ltvMaintenance"].as_bool().unwrap_or(false))),
        "onIncome" => { let id = sheet_id(arg(args, 0)); ans(json!(id != "land" && id != "tideLand")) }
        "productById" => ans(product_json(&text(args, 0))),
        "productSpread" => {
            let Some(p) = sheet(arg(args, 0)) else { return Some(ans(Value::Null)) };
            let o = arg(args, 1);
            let ltv = o.get("ltv").and_then(|v| v.as_f64());
            let klass = o.get("klass").and_then(|v| v.as_str());
            ans(n(qt::product_spread(s, &p, ltv, klass)))
        }
        "rateCapCost" => ans(n(crate::month::rivaldebt::cap_premium_on(num(&[arg(args, 0).get("balance").cloned().unwrap_or(Value::Null)], 0)))),
        "relAdvance" => ans(n(sheet(arg(args, 0)).map_or(0.0, |p| pq::rel_advance(s, &p)))),
        "relDiscount" => ans(n(sheet(arg(args, 0)).map_or(0.0, |p| crate::month::rivaldebt::rel_discount_at(s, &p, s.creditRec.as_ref())))),
        "singleNameCap" => {
            let k = arg(args, 0).as_str();
            ans(n(match k { Some("bank") => 0.12, Some("life") | Some("conduit") => 0.30, _ => 0.35 }))
        }
        "standardsWord" => {
            let st = num(args, 0);
            ans(json!(if st > 0.5 { "loose" } else if st > 0.15 { "easing" } else if st > -0.15 { "ordinary" } else if st > -0.5 { "tight" } else { "shut" }))
        }
        "statedLtv" => {
            let Some(p) = sheet(arg(args, 0)) else { return Some(ans(Value::Null)) };
            let (klass, cond) = (arg(args, 1).as_str(), arg(args, 2).as_str());
            let (ltv, why) = pq::stated_ltv_why(s, &p, klass, cond, qt::LossAt::default(), 1.0);
            ans(json!({ "ltv": n(ltv), "why": why, "solved": true }))
        }
        "underwritingStandards" => ans(n(crate::month::lenders::underwriting_standards(s))),
        "windowOpen" => ans(json!(sheet(arg(args, 0)).is_some_and(|p| qt::window_open(s, &p)))),
        _ => return None,
    })
}
