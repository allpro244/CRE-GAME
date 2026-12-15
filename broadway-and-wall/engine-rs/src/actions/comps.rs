//! What the interface reads off the street's record (comps.ts): a class's recent comparables (`compStats`), the
//! year's sales on the tape (`salesYear`), who has been buying and selling (`compFlows`), and the industries your
//! rent comes from (`portfolioIndustries`). Read only: each answers a value and leaves the state as it was.
use serde_json::{json, Value};
use crate::state::types::*;
use crate::month::firmops::js_sort_by;
use super::{arg, num, Outcome};

fn ans(v: Value) -> Outcome { Outcome { ret: Some(v), ..Outcome::default() } }
fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }
/// A JavaScript numeric sort ascending (a - b; NaN a tie).
fn sort_asc(xs: &mut [f64]) { js_sort_by(xs, |a, b| a - b); }

/// comps.ts compStats: a class's comparables of the last `months` (land: lots only; else buildings), or null under three.
fn comp_stats(s: &GameState, cls: &str, months: f64) -> Value {
    let since = s.month.0 - months;
    let land = cls == "land";
    let rows: Vec<&Comp2> = s.comps.as_deref().unwrap_or(&[]).iter()
        .filter(|c| c.m.0 >= since && c.cls == cls && if land { c.sf.0 == 0.0 } else { c.sf.0 > 0.0 }).collect();
    if rows.len() < 3 { return Value::Null; }
    let mut caps: Vec<f64> = rows.iter().map(|c| c.capRate.0).filter(|x| *x > 0.0).collect();
    sort_asc(&mut caps);
    let mut psfs: Vec<f64> = rows.iter().map(|c| c.psf.0).collect();
    sort_asc(&mut psfs);
    let mid = |a: &[f64]| if a.is_empty() { 0.0 } else { a[a.len() / 2] };
    let n = rows.len() as f64;
    json!({
        "n": rows.len(), "medCap": mid(&caps), "medPsf": mid(&psfs),
        "volume": rows.iter().fold(0.0, |a, c| a + c.price.0),
        "distressShare": rows.iter().filter(|c| c.distress == Some(true)).count() as f64 / n,
    })
}

/// comps.ts salesYear: the last twelve months on the sales tape (one kind, else every building), and the medians.
fn sales_year(s: &GameState, k: Option<&str>) -> Value {
    let t: Vec<&GameStateSalesTapeItem> = s.salesTape.as_deref().unwrap_or(&[]).iter()
        .filter(|c| match k { Some(k) => c.k == k, None => c.k != "land" }).collect();
    let m = s.month.0;
    let now: Vec<&&GameStateSalesTapeItem> = t.iter().filter(|c| c.m.0 > m - 12.0).collect();
    let prev: Vec<&&GameStateSalesTapeItem> = t.iter().filter(|c| c.m.0 <= m - 12.0).collect();
    let med = |xs: &[&&GameStateSalesTapeItem]| {
        let mut a: Vec<f64> = xs.iter().filter(|c| c.sf.0 > 0.0).map(|c| c.price.0 / c.sf.0).collect();
        sort_asc(&mut a);
        let l = a.len();
        if l == 0 { 0.0 } else if l % 2 == 1 { a[l >> 1] } else { (a[l / 2 - 1] + a[l / 2]) / 2.0 }
    };
    let n = now.len();
    json!({
        "n": n, "vol": now.iter().fold(0.0, |a, c| a + c.price.0), "medPsf": med(&now),
        "medPsfPrev": if prev.len() >= 3 { json!(med(&prev)) } else { Value::Null },
        "distShare": if n > 0 { now.iter().filter(|c| c.d.is_some_and(|d| truthy(d.0))).count() as f64 / n as f64 } else { 0.0 },
        "since": s.salesTapeFrom.map_or(0.0, |v| v.0),
    })
}

/// comps.ts compFlows: what each named player (you and the firms) bought and sold in the last `months`, busiest first.
fn comp_flows(s: &GameState, months: f64) -> Value {
    let mut named: Vec<String> = vec![s.firm.as_ref().map_or_else(|| "You".to_string(), |f| f.short.clone())];
    for r in &s.rivals { if !named.contains(&r.name) { named.push(r.name.clone()); } }
    let since = s.month.0 - months;
    let mut by: Vec<(String, [f64; 4])> = Vec::new();
    let at = |by: &mut Vec<(String, [f64; 4])>, k: &str| -> usize {
        match by.iter().position(|e| e.0 == k) { Some(i) => i, None => { by.push((k.to_string(), [0.0; 4])); by.len() - 1 } }
    };
    for c in s.comps.as_deref().unwrap_or(&[]) {
        if c.m.0 < since { continue; }
        if named.contains(&c.buyer) { let i = at(&mut by, &c.buyer); by[i].1[0] += c.price.0; by[i].1[2] += 1.0; }
        if named.contains(&c.seller) { let i = at(&mut by, &c.seller); by[i].1[1] += c.price.0; by[i].1[3] += 1.0; }
    }
    js_sort_by(&mut by, |a, b| (b.1[0] + b.1[1]) - (a.1[0] + a.1[1]));
    Value::Array(by.into_iter().map(|(name, v)| json!({ "name": name, "bought": v[0], "sold": v[1], "boughtN": v[2], "soldN": v[3], "net": v[0] - v[1] })).collect())
}

/// comps.ts portfolioIndustries: your rent by the tenants' industries, each with its stress and momentum.
fn portfolio_industries(s: &GameState) -> Value {
    let mut by: Vec<(String, f64, f64, f64)> = Vec::new();
    let mut total = 0.0;
    for (_, h) in s.holdings.0.iter() {
        for t in &h.tenants {
            let annual = t.rentPsf.0 * t.sf.0;
            total += annual;
            let k = t.sector.as_str().to_string();
            let i = match by.iter().position(|e| e.0 == k) { Some(i) => i, None => { by.push((k, 0.0, 0.0, 0.0)); by.len() - 1 } };
            by[i].1 += annual; by[i].2 += t.sf.0; by[i].3 += 1.0;
        }
    }
    let e = &s.econ;
    let mut rows: Vec<(f64, f64, Value)> = by.into_iter().map(|(sector, income, sf, tenants)| {
        let share = if total > 0.0 { income / total } else { 0.0 };
        let stress = crate::month::leasedesk::industry_stress(e, &sector);
        let mom = e.industryMom.as_ref().and_then(|m| m.get(&sector)).map_or(0.0, |v| v.0);
        let phase = e.industryPhase.as_ref().and_then(|m| m.get(&sector)).map_or("steady", |p| p.as_str());
        (income, share * stress, json!({ "sector": sector, "income": income, "sf": sf, "tenants": tenants, "share": share, "stress": stress, "mom": mom, "phase": phase }))
    }).collect();
    js_sort_by(&mut rows, |a, b| b.0 - a.0);
    let at_risk = rows.iter().fold(0.0, |a, r| a + r.1);
    let top = rows.first().map_or(Value::Null, |r| r.2.clone());
    json!({ "rows": rows.into_iter().map(|r| r.2).collect::<Vec<_>>(), "total": total, "top": top, "atRisk": at_risk })
}

/// A months argument, TypeScript's default where none is given.
fn months(a: &[Value], i: usize) -> f64 { if arg(a, i).is_null() { 36.0 } else { num(a, i) } }

pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    Some(match name {
        "compStats" => ans(comp_stats(s, arg(a, 0).as_str().unwrap_or(""), months(a, 1))),
        // salesYear(s, k?): an absent or empty kind reads every building
        "salesYear" => ans(sales_year(s, arg(a, 0).as_str().filter(|k| !k.is_empty()))),
        "compFlows" => ans(comp_flows(s, months(a, 0))),
        "portfolioIndustries" => ans(portfolio_industries(s)),
        _ => return None,
    })
}
