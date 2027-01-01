//! The debt.ts reads the interface still imports (the Banks desk, Money, Markets, the debt panels), each the
//! existing Rust port of the TypeScript function, answering its return value; the state is left as handed. A sheet
//! (LoanProduct) is passed as the interface passes it, the object, or by its id.
use serde_json::{json, Value};
use crate::jsnum::{fixed, min};
use crate::state::types::*;
use crate::month::{playerloans, playerquote as pq, quote as qt, ratecap, tables as T};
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

/// The reads this module answers; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    Some(match name {
        "advanceFactor" => ans(n(min(1.02, 0.55 + 0.45 * crate::month::lenders::lender_appetite(s, &text(args, 0))))),
        "capStrikeFor" => {
            let l = arg(args, 0);
            ans(n(if l.get("bench").and_then(|b| b.as_str()) == Some("short") { ratecap::strike(&s.econ) } else { fixed(s.econ.indexRate.0 + ratecap::STRIKE_OVER, 2) }))
        }
        "covenantTestMonth" => ans(json!(playerloans::covenant_test_month(num(args, 0)))),
        "creditDiscount" => {
            let rec: Option<CreditRecord> = match args.first() { Some(v) if !v.is_null() => serde_json::from_value(v.clone()).ok(), _ => s.creditRec.clone() };
            let v = crate::month::bidder::record_spread(s, rec.as_ref());
            ans(n(if v == 0.0 { 0.0 } else { -v }))
        }
        "holdMaxOf" => ans(sheet(arg(args, 0)).and_then(|p| pq::hold_max_of(s, &p)).map_or(Value::Null, n)),
        "lenderFile" => {
            use crate::month::lenderfile as lf;
            let l = text(args, 0);
            let Some(f) = lf::yours(s).get(&l).cloned() else { return Some(ans(Value::Null)) };
            let mut v = serde_json::to_value(f).unwrap_or(Value::Null);
            v["share"] = n(lf::your_share(s, &l));
            v["off"] = n(lf::your_off(s, &l));
            ans(v)
        }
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
        "rateCapCost" => {
            let of = |k: &str| arg(args, 0).get(k).and_then(|v| v.as_f64()).unwrap_or(0.0);
            ans(n(ratecap::cost(&s.econ, of("balance"), of("maturityM") - s.month.0)))
        }
        "relDiscount" => ans(n(sheet(arg(args, 0)).map_or(0.0, |p| pq::rate_off(s, &p)))),
        "standardsWord" => {
            let st = num(args, 0);
            ans(json!(if st > 0.5 { "loose" } else if st > 0.15 { "fairly loose" } else if st > -0.15 { "normal" } else if st > -0.5 { "tight" } else { "very tight" }))
        }
        "sheetTerms" => {
            let Some(p) = sheet(arg(args, 0)) else { return Some(ans(Value::Null)) };
            let (rate, ltv, record) = pq::sheet_terms(s, &p, arg(args, 1).as_str(), arg(args, 2).as_str());
            let (keeps, test_m) = playerloans::coverage_test(s, &p, p.min_dscr, 0.0);
            let all_in = crate::month::buy::all_in_cost_pct(s, &p, rate, ltv, 1.0, arg(args, 1).as_str());
            ans(json!({ "ratePct": n(rate), "ltv": n(ltv), "recordPct": n(record), "allInPct": n(all_in), "keepsDSCR": n(keeps), "testM": test_m.map(|v| v.0) }))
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
