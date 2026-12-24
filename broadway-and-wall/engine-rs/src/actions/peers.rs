//! peers.ts cityRankings: the town against its real peers (src/data/peerCities.json, read here as the TypeScript
//! bundle reads it), on this game's world: unemployment, pay and a two-bed rent, the record's years or their last
//! five years' mean past it. Display only. Proved by test/rs-action.mjs (test/rs-action/peers.mjs).
use serde_json::{json, Value};
use std::sync::OnceLock;
use crate::fmath;
use crate::jsnum::{max, round};
use crate::month::tables as T;
use crate::state::types::*;
use crate::state::JsNum;

static PEERS: OnceLock<Value> = OnceLock::new();
fn data() -> &'static Value { PEERS.get_or_init(|| serde_json::from_str(include_str!("../../../src/data/peerCities.json")).expect("peerCities.json")) }

/// A series' value in a year (`s[String(y)]` when finite).
fn at(s: &Value, y: f64) -> Option<f64> { s.get(crate::fmt::number_to_string(y)).and_then(Value::as_f64).filter(|v| v.is_finite()) }
/// The last year the series has a finite value (`Math.max` of none is -Infinity).
fn last_year(s: &Value) -> f64 {
    let mut l = f64::NEG_INFINITY;
    if let Some(o) = s.as_object() { for (k, v) in o { if v.as_f64().is_some_and(f64::is_finite) { if let Ok(y) = k.parse::<f64>() { l = max(l, y); } } } }
    l
}
fn mean_over(f: impl Fn(f64) -> Option<f64>, from: f64, to: f64) -> f64 {
    let (mut sum, mut n) = (0.0, 0.0);
    let mut y = from;
    while y <= to { if let Some(v) = f(y).filter(|v| v.is_finite()) { sum += v; n += 1.0; } y += 1.0; }
    if n != 0.0 { sum / n } else { 0.0 }
}
fn num(v: &Value, k: &str) -> f64 { v.get(k).and_then(Value::as_f64).unwrap_or(f64::NAN) }

/// The US population in a year past the record: the Census projection, flat after its last year.
fn us_pop_proj(year: f64) -> f64 {
    let p = &data()["usPopProj"];
    let ys: Vec<f64> = p.as_object().map_or(Vec::new(), |o| o.keys().filter_map(|k| k.parse::<f64>().ok()).collect());
    let last = ys.iter().fold(f64::NEG_INFINITY, |a, &b| max(a, b));
    let first = ys.iter().fold(f64::INFINITY, |a, &b| crate::jsnum::min(a, b));
    num(p, &crate::fmt::number_to_string(crate::jsnum::min(last, max(first, year))))
}

/// peers.ts peerPop: the record, or the nation's projection times the city's recent excess fading.
fn peer_pop(p: &Value, year: f64) -> f64 {
    let pop = &p["pop"];
    let l = last_year(pop);
    if year <= l { return at(pop, max(2000.0, year)).unwrap_or_else(|| num(pop, "2000")); }
    let d = data();
    let us_recent = fmath::log(num(&d["usPop"], "2020") / num(&d["usPop"], "2010")) / 10.0;
    let ln = |y: f64| num(pop, &crate::fmt::number_to_string(y));
    let g = fmath::log(ln(l) / ln(l - 10.0)) / 10.0;
    let n = year - l;
    const H: f64 = 17.0;
    let excess = (g - us_recent) * (H / std::f64::consts::LN_2) * (1.0 - fmath::pow(0.5, n / H));
    ln(l) * (us_pop_proj(year) / us_pop_proj(l)) * fmath::exp(excess)
}

/// The peer's gap or share against the US in a year: the record, or its last five years' mean.
fn relative(p: &Value, us: &Value, year: f64, share: bool) -> (f64, bool) {
    let f = |y: f64| {
        let (a, b) = (at(p, y)?, at(us, y)?);
        if !(b > 0.0) { return None; }
        Some(if share { a / b } else { a - b })
    };
    let l = crate::jsnum::min(last_year(p), last_year(us));
    let y = max(2000.0, year);
    if y <= l { return (f(y).unwrap_or_else(|| mean_over(f, l - 4.0, l)), false); }
    (mean_over(f, l - 4.0, l), true)
}

/// The reads this module answers; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<super::Outcome> {
    match name {
        // (townName)
        "cityRankings" => Some(super::Outcome { ret: Some(city_rankings(s, &super::text(args, 0))), ..Default::default() }),
        _ => None,
    }
}

pub fn city_rankings(s: &GameState, town: &str) -> Value {
    let d = data();
    let e = &s.econ;
    let year = T::START_YEAR + (s.month.0 / 12.0).floor();
    let o = |x: Option<JsNum>| x.map(|v| v.0);
    let nat_wage = o(e.natWageIdx).or(o(e.wageIdx)).unwrap_or(1.0);
    let wage0 = max(1e-6, o(e.wage0).or(o(e.wageIdx)).unwrap_or(1.0));
    let real = (nat_wage / wage0) / max(0.1, o(e.natCpi).or(o(e.cpi)).unwrap_or(1.0));
    let nat_unemp = e.nat.as_ref().map(|n| n.unemp.0).or(o(e.unemployment)).unwrap_or(0.05) * 100.0;
    let nat_pay = num(&d["us"]["avgPay"], "2000") * real;
    let nat_rent = num(&d["us"]["rent2br"], "2000") * real;
    let mut rows: Vec<Value> = d["cities"].as_array().map_or(&[][..], |v| v).iter().map(|p| {
        let u = relative(&p["unemp"], &d["us"]["unemp"], year, false);
        let w = relative(&p["avgPay"], &d["us"]["avgPay"], year, true);
        let r = relative(&p["fmr2br"], &d["us"]["rent2br"], year, true);
        let pop = peer_pop(p, year);
        let pop10 = if year - 10.0 >= 2000.0 { Some(peer_pop(p, year - 10.0)) } else { None };
        json!({
            "name": p["name"], "state": p["state"],
            "pop": n(round(pop)),
            "growth10": match pop10 { Some(a) if a != 0.0 && !a.is_nan() => n(fmath::pow(pop / a, 1.0 / 10.0) - 1.0), _ => Value::Null },
            "unemp": n(max(1.5, nat_unemp + u.0)),
            "pay": n(nat_pay * w.0),
            "rent2br": n(nat_rent * r.0),
            "projected": year > last_year(&p["pop"]) || u.1 || w.1 || r.1,
        })
    }).collect();
    let pop = o(e.population).unwrap_or(0.0);
    let ago = {
        let h = &e.history;
        let i = h.len() as f64 - 1.0 - 120.0;
        if i >= 0.0 { h[i as usize].population.map(|v| v.0).filter(|v| *v != 0.0 && !v.is_nan()) } else { None }
    };
    let nat_rent_psf = T::get(T::RENT_BASE, "multifamily").unwrap() * o(e.priceLevel).unwrap_or(1.0) * (nat_wage / wage0);
    let eff = e.effRentIdx.as_ref().and_then(|m| m.get("multifamily")).map(|v| v.0).unwrap_or_else(|| e.rentIdx.get("multifamily").map_or(f64::NAN, |v| v.0));
    // what the town's own workers are paid (households.rs pay_in_dollars, the Economy page's figure), in the table's
    // dollars of 2000; with no households kept, the nation's pay by the town's wages against the nation's
    let town_pay = crate::month::households::pay_in_dollars(s).and_then(|p| p["avgSalary"].as_f64()).filter(|v| *v > 0.0)
        .map(|v| v / max(0.1, o(e.natCpi).or(o(e.cpi)).unwrap_or(1.0)))
        .unwrap_or_else(|| nat_pay * (o(e.wageIdx).unwrap_or(1.0) / max(1e-6, o(e.natWageIdx).or(o(e.wageIdx)).unwrap_or(1.0))));
    rows.push(json!({
        "name": town, "state": "", "you": true,
        "pop": n(round(pop)),
        "growth10": ago.map_or(Value::Null, |a| n(fmath::pow(pop / a, 1.0 / 10.0) - 1.0)),
        "unemp": n(o(e.unemployment).unwrap_or(0.0) * 100.0),
        "pay": n(town_pay),
        "rent2br": n(nat_rent * (eff / nat_rent_psf)),
        "projected": false,
    }));
    json!({ "year": n(year), "recordEnds": n(last_year(&d["cities"][0]["pop"])), "rows": rows })
}
fn n(x: f64) -> Value { serde_json::to_value(x).unwrap_or(Value::Null) }
