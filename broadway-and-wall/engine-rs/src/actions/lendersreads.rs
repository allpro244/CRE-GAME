//! The lenders.ts reads the interface still imports (the Banks desk, the bank profile, cash and deposits), each
//! answering the TypeScript function's return value; the state is left as handed. A lender is passed as the
//! interface passes it, the object. The arms live here, not in lenders.rs (which they only read).
use serde_json::{json, Value};
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::month::tables as T;
use super::{arg, num, text, Outcome};

fn ans(v: Value) -> Outcome { Outcome { ret: Some(v), ..Default::default() } }
fn n(x: f64) -> Value { serde_json::Number::from_f64(x).map_or(Value::Null, Value::Number) }
fn lender_arg(args: &[Value], i: usize) -> Option<Lender> { args.get(i).filter(|v| !v.is_null()).and_then(|v| serde_json::from_value(v.clone()).ok()) }
/// lenders.ts DEPOSIT_SPREAD_PCT, OPERATING_DISCOUNT_PCT
const DEPOSIT_SPREAD_PCT: f64 = 1.5;
const OPERATING_DISCOUNT_PCT: f64 = 0.5;
fn kind_target(name: &str) -> f64 { T::get(T::LENDER_CAPITAL_RATIO, name).unwrap_or(0.1) }
fn constitution(name: &str, k: &str) -> Value {
    let rows = T::LENDER_CONSTITUTION;
    let key = format!("{name}|{k}");
    let raw = rows.iter().find(|r| r[0] == key).or_else(|| rows.iter().find(|r| r[0] == format!("|{k}"))).map(|r| r[1]).unwrap_or("null");
    serde_json::from_str(raw).unwrap_or(Value::Null)
}
fn adc_of(name: &str) -> f64 {
    T::LENDER_CONSTITUTION.iter().find(|r| r[0].split('|').next() == Some(name)).and_then(|r| serde_json::from_str::<Value>(r[1]).ok()).and_then(|v| v["adc"].as_f64()).unwrap_or(0.0)
}
fn is_known(name: &str) -> bool { T::LENDER_CONSTITUTION.iter().any(|r| r[0].split('|').next() == Some(name)) }
fn credit_nat(e: &Value) -> f64 { e.get("nat").and_then(|x| x.get("creditNat")).and_then(|v| v.as_f64()).or_else(|| e.get("creditIdx").and_then(|v| v.as_f64())).unwrap_or(1.0) }
/// lenders.ts bankOf
fn bank_of(s: &GameState) -> Option<Lender> {
    let live: Vec<&Lender> = s.lenders.as_deref().unwrap_or(&[]).iter().filter(|l| l.failedM.is_none() && l.kind != LenderKind::Conduit).collect();
    let first = *live.first()?;
    Some(live.iter().find(|l| s.bankId.as_deref() == Some(l.id.as_str())).copied().unwrap_or(first).clone())
}

/// The reads this module answers; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    Some(match name {
        "capitalRatio" => ans(lender_arg(args, 0).map_or(Value::Null, |l| n(crate::month::lenders::capital_ratio(&l)))),
        "cashSplit" => {
            let cash = max(0.0, s.cash.0);
            let at_bank = min(cash, crate::month::lenders::insured_limit(s));
            let mut o = serde_json::Map::new();
            if let Some(b) = bank_of(s) { o.insert("bank".into(), serde_json::to_value(b).unwrap_or(Value::Null)); }
            for (k, v) in [("sweep", json!(true)), ("keep", n(at_bank)), ("atBank", n(at_bank)), ("inBills", n(cash - at_bank)), ("insured", n(at_bank)), ("exposed", n(0.0))] { o.insert(k.into(), v); }
            ans(Value::Object(o))
        }
        "depositApy" => {
            let e = arg(args, 0);
            if let Some(rate) = arg(args, 1).get("dep").and_then(|d| d.get("rate")).and_then(|r| r.as_f64()) { return Some(ans(n(max(0.0, (rate - OPERATING_DISCOUNT_PCT) / 100.0)))); }
            match e.get("nat").and_then(|x| x.get("policy")).and_then(|v| v.as_f64()).filter(|p| p.is_finite()) {
                Some(p) => ans(n(max(0.0, (p - DEPOSIT_SPREAD_PCT) / 100.0))),
                None => ans(n(0.005)),
            }
        }
        "insuredLimit" => ans(n(crate::month::lenders::insured_limit(s))),
        "lenderBlurb" => ans(json!(T::LENDER_BLURB.iter().find(|x| x.0 == text(args, 0)).map_or("", |x| x.1))),
        "lenderByName" => { let nm = text(args, 0); ans(s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == nm).map_or(Value::Null, |l| serde_json::to_value(l).unwrap_or(Value::Null))) }
        // read off the object's name and kind (all the TypeScript reads of it)
        "lenderConstitution" => { let l = arg(args, 0); ans(constitution(l.get("name").and_then(|v| v.as_str()).unwrap_or(""), l.get("kind").and_then(|v| v.as_str()).unwrap_or(""))) }
        "lenderHealth" => {
            let Some(l) = lender_arg(args, 0) else { return Some(ans(Value::Null)) };
            if let Some(f) = l.failedM {
                let back = max(0.0, f.0 + l.reopenM.map_or(18.0, |v| v.0));
                return Some(ans(json!({ "word": format!("in receivership: being sold, back about {}", crate::month::econ::month_label(back)), "bad": true })));
            }
            let cr = crate::month::lenders::capital_ratio(&l);
            let target = kind_target(&l.name);
            let e = arg(args, 1);
            let (word, bad) = if l.kind == LenderKind::Conduit && !e.is_null() && credit_nat(e) < 0.6 { ("nobody is buying its bonds: not lending", true) }
                else if cr < target * 0.45 { ("far short of capital: lending to nobody", true) }
                else if cr < target * 0.7 { ("short of capital: lending very little", true) }
                else if l.delinquent.0 > 0.055 { ("working out problem loans", true) }
                else if let Some(w) = crate::month::creditnews::standing(s).into_iter().find(|d| d.name == l.name).and_then(|d| match d.now { "less" => Some("making smaller loans"), "stopped" => Some("making no new loans"), _ => None }) { (w, false) }
                else if cr > target * 1.25 && l.delinquent.0 < 0.02 { ("plenty of money and looking for loans to make", false) }
                else { ("lending as usual", false) };
            ans(json!({ "word": word, "bad": bad }))
        }
        "lenderPressure" => ans(n(crate::month::firmops::lender_pressure(lender_arg(args, 0).as_ref()))),
        "marketDepositRate" => {
            let b: Vec<&Lender> = s.lenders.as_deref().unwrap_or(&[]).iter().filter(|l| l.kind == LenderKind::Bank && l.failedM.is_none() && l.dep.as_ref().is_some_and(|d| d.rate.is_some())).collect();
            let tot = b.iter().fold(0.0, |a, l| a + l.dep.as_ref().map_or(0.0, |d| d.total.0));
            ans(if tot > 0.0 { n(b.iter().fold(0.0, |a, l| { let d = l.dep.as_ref().unwrap(); a + d.total.0 * d.rate.unwrap().0 }) / tot) } else { Value::Null })
        }
        "stayingPower" => {
            let Some(l) = lender_arg(args, 0) else { return Some(ans(Value::Null)) };
            let out = |w: &str, why: String| ans(json!({ "word": w, "why": why }));
            if l.failedM.is_some() { return Some(out("closed", "In receivership.".into())); }
            if l.appetite.0 < 0.12 { return Some(out("closed", "Not lending: its capital will not carry new loans.".into())); }
            if l.kind == LenderKind::Conduit && s.econ.nat.as_ref().and_then(|x| x.creditNat).map_or(s.econ.creditIdx.0, |v| v.0) < 0.6 { return Some(out("closed", "The bond market it sells into is shut.".into())); }
            let target = if is_known(&l.name) { kind_target(&l.name) } else { 0.1 };
            let mult = crate::month::lenders::capital_ratio(&l) / max(0.01, target);
            let adc = adc_of(&l.name);
            let pct = |x: f64| format!("{}%", crate::fmt::to_fixed(x * 100.0, 1));
            let base = format!("Capital is {}x its own target, and {} of its loans are not paying.", crate::fmt::to_fixed(mult, 2), pct(l.delinquent.0));
            if mult < 0.7 || l.delinquent.0 > 0.10 { return Some(out("at risk", base + " Examiners close a bank near 0.22x.")); }
            if mult < 0.95 || l.delinquent.0 > 0.04 || adc >= 0.3 {
                let tail = if adc >= 0.3 { format!(" {}% of its loans are for construction and land, the first to go bad when land prices fall.", crate::fmt::number_to_string(round(adc * 100.0))) } else { String::new() };
                return Some(out("stretched", base + &tail));
            }
            out("solid", base)
        }
        "targetCapital" => ans(n(crate::month::rivaldebt::target_capital(&text(args, 0)))),
        _ => { let _ = num; return None }
    })
}
