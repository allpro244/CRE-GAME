//! Your own market study and two of the game's switches (yourStudy.ts, setup.ts, types.ts): the uses a scheme lets
//! (`usesOf`), the vacancy your study assumes (`vacOf`), what the study still needs (`studyMissing`), the pro forma on
//! your numbers (`yourProForma`), whether the game is ironman (`isIronman`) and whether a new building is let by the
//! desk (`autoLeaseOnClose`). Read only. A plan and a study are handed in as the interface holds them (JSON).
use serde_json::{json, Value};
use crate::jsnum::{max, min, round};
use crate::state::types::GameState;
use crate::month::tables as T;
use super::{arg, Outcome};

fn ans(v: Value) -> Outcome { Outcome { ret: Some(v), ..Outcome::default() } }
const BUILT: [&str; 4] = ["office", "retail", "multifamily", "industrial"];
/// A number field as JavaScript reads it (absent or not a number: NaN).
fn f(v: &Value, k: &str) -> f64 { v.get(k).and_then(Value::as_f64).unwrap_or(f64::NAN) }
fn path<'a>(v: &'a Value, ks: &[&str]) -> &'a Value { ks.iter().fold(v, |o, k| o.get(*k).unwrap_or(&Value::Null)) }

/// yourStudy.ts usesOf: the built classes the plan lets space in, in BUILT_CLASSES order.
fn uses_of(plan: &Value) -> Vec<&'static str> {
    BUILT.into_iter().filter(|u| path(plan, &["useLines", u, "sf"]).as_f64().unwrap_or(0.0) > 0.0).collect()
}
/// yourStudy.ts defaultLeasedPct: the lender's least underwritten vacancy, as a leased share (%).
fn default_leased_pct() -> f64 { round((1.0 - crate::land::value::LENDER_MIN_UW_VACANCY) * 1000.0) / 10.0 }
/// yourStudy.ts vacOf: the study's vacancy for a use (%), else the lender's floor. (A null entry reads through as null.)
fn vac_of(g: &Value, u: &str) -> Value {
    match path(g, &["vac", u]) {
        Value::Null if !g.get("vac").and_then(|v| v.get(u)).is_some() => json!(100.0 - default_leased_pct()),
        Value::Null => Value::Null,
        v => match v.as_f64() { Some(x) if x >= 0.0 => json!(x), _ => json!(100.0 - default_leased_pct()) },
    }
}
/// yourStudy.ts studyMissing: the numbers a study lacks before it can be read.
fn study_missing(plan: &Value, g: &Value) -> Vec<String> {
    let mut out = Vec::new();
    for u in uses_of(plan) { if !(path(g, &["rent", u]).as_f64().unwrap_or(f64::NAN) > 0.0) { out.push(format!("rent ({u})")); } }
    if !(f(g, "leaseUpM") >= 0.0) { out.push("lease-up months".into()); }
    if !(f(g, "cap") > 0.0) { out.push("exit cap".into()); }
    out
}
/// dev.ts reserveGap: the plan's reserve over a standard spec's, as a share of the value at the exit yield.
fn reserve_gap(p: &Value) -> f64 {
    let (stab, exit) = (f(p, "stabNoi"), f(p, "exitYield"));
    let cx = path(p, &["upkeep", "cx"]).as_f64().filter(|_| stab > 0.0 && exit > 0.0).map(|cx| cx * (exit / 100.0) / stab);
    let Some(cx) = cx.filter(|c| *c > 0.0) else { return 0.0 };
    cx * (1.0 - crate::month::dealview::spec_wear_mult(Some(0.5)) / crate::month::dealview::spec_wear_mult(p.get("spec").and_then(Value::as_f64)))
}
/// yourStudy.ts yourProForma: the scheme's income and value on your study's numbers, or null while it lacks any.
fn your_pro_forma(plan: &Value, g: &Value) -> Value {
    if g.is_null() || plan.get("useLines").is_none_or(Value::is_null) || !study_missing(plan, g).is_empty() { return Value::Null; }
    let (mut lines, mut mkt, mut lost) = (Vec::new(), 0.0, 0.0);
    for u in uses_of(plan) {
        let l = path(plan, &["useLines", u]);
        let vac = vac_of(g, u).as_f64().unwrap_or(0.0);
        let occ = max(0.0, min(1.0, 1.0 - vac / 100.0));
        let (sf, opex, recovery) = (f(l, "sf"), f(l, "opex"), f(l, "recovery"));
        let gpr = sf * path(g, &["rent", u]).as_f64().unwrap_or(f64::NAN);
        let rent = gpr * occ;
        let recovered = opex * occ * recovery;
        let egi = rent + recovered;
        let mgmt = egi * T::MGMT_FEE;
        let noi = egi - opex - mgmt;
        lines.push(json!({ "use": u, "sf": sf, "gpr": gpr, "vacancy": gpr - rent, "recovered": recovered, "egi": egi, "opex": opex, "mgmt": mgmt, "noi": noi }));
        mkt += noi;
        lost += rent + recovered;
    }
    let share = plan.get("marketShare").and_then(Value::as_f64).unwrap_or(1.0);
    let market_noi = mkt * share;
    let contract_noi = match plan.get("noiLines").filter(|v| !v.is_null()) { Some(nl) => max(0.0, f(plan, "stabNoi") - f(nl, "noi") * share), None => 0.0 };
    let noi = market_noi + contract_noi;
    let lease_up = f(g, "leaseUpM");
    let tau = max(1e-6, lease_up / path(plan, &["letBy", "mean"]).as_f64().unwrap_or(3.0));
    let empty = if lease_up > 0.0 { 1.0 / (1.0 - crate::fmath::exp(-1.0 / tau)) } else { 0.0 };
    let covered = plan.get("leaseUpCovered").and_then(Value::as_f64).unwrap_or(0.0);
    let forgone = max(0.0, (lost / 12.0) * share * empty - covered);
    let exit_yield = f(g, "cap") + plan.get("taxLoadPct").and_then(Value::as_f64).unwrap_or(0.0);
    let value = if exit_yield > 0.0 { noi / (exit_yield / 100.0 + reserve_gap(plan)) } else { 0.0 };
    let basis = f(plan, "basisTotal");
    json!({
        "lines": lines, "marketNoi": market_noi, "contractNoi": contract_noi, "noi": noi, "forgone": forgone,
        "yoc": if basis + forgone > 0.0 { (noi / (basis + forgone)) * 100.0 } else { 0.0 },
        "exitYield": exit_yield, "value": value, "profit": value - basis - forgone,
    })
}

pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    Some(match name {
        "usesOf" => ans(json!(uses_of(arg(a, 0)))),
        "vacOf" => ans(vac_of(arg(a, 0), arg(a, 1).as_str().unwrap_or(""))),
        "studyMissing" => ans(json!(study_missing(arg(a, 0), arg(a, 1)))),
        "yourProForma" => ans(your_pro_forma(arg(a, 0), arg(a, 1))),
        // setup.ts isIronman(game): ironman, and not a sandbox
        "isIronman" => ans(json!(s.setup.as_ref().is_some_and(|g| g.ironman == Some(true) && !g.sandbox))),
        // types.ts autoLeaseOnClose: the player's own switch, else whether any building it holds (not a leased fee) lets itself
        "autoLeaseOnClose" => ans(json!(s.autoLeaseNew.unwrap_or_else(|| s.holdings.0.iter().any(|(_, h)| h.autoLease == Some(true) && h.groundLeased != Some(true))))),
        _ => return None,
    })
}
