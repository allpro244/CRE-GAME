//! zoning.ts's reads for the Build desk's planning card: varianceQuote, varianceUse, varianceFindings,
//! approvalChance, findingsLine and landmarkHardship. Each runs the board's own computation (month/planning.rs:
//! quoteCore, useCore, findingsOf, the hardship test) on the state as handed and leaves it untouched; null where
//! TypeScript answers null. The arguments are TypeScript's less `parcels` (the loaded table): (bbl, targetFar?,
//! monthsLeft?); findingsLine takes the findings object. Proved by test/rs-action.mjs
//! (test/rs-action/zoning.mjs, `read: true`).
use serde_json::{json, Value};
use crate::jsnum::{fixed, max, min, round};
use crate::month::{lots, planning as P};
use crate::state::types::GameState;
use super::{arg, text, Outcome};

fn ans(v: Value) -> Outcome { Outcome { ret: Some(v), ..Default::default() } }
fn opt(args: &[Value], i: usize) -> Option<f64> { arg(args, i).as_f64() }

fn findings_json(f: &P::Findings) -> Value {
    json!({ "need": f.need, "grantTo": f.grant_to, "grant": f.grant, "areaFar": f.area_far, "areaBuiltFar": f.area_built,
        "areaZonedFar": f.area_zoned, "character": f.character, "priorUnused": f.prior, "granted": f.why == "granted", "why": f.why })
}
fn use_json(u: &P::Use) -> Value {
    json!({ "builtFar": u.built_far, "usableNow": u.usable_now, "usableAt": u.usable_at, "residualNowPsf": u.now, "residualAtPsf": u.at,
        "standingPsf": u.standing, "dirt": u.dirt, "adds": u.adds })
}
/// negotiation.ts normCdf.
fn ncdf(z: f64) -> f64 { crate::month::mind::norm_cdf(z) }

/// zoning.ts approvalChance.
fn approval_chance(s: &mut GameState, p: &crate::state::JsMap<crate::state::types::ParcelRecord>, bbl: &str, target: Option<f64>, months_left: Option<f64>) -> Value {
    let Some(q) = P::quote_core(s, p, bbl, target) else { return Value::Null };
    let base = P::use_core_at(s, p, bbl, &q, 1.0, None);
    let today = P::findings_in(s, p, bbl, &q, &base, None);
    let area = Some((today.area_built, today.area_zoned));
    let months = max(0.0, months_left.unwrap_or(q.months));
    let rec_class = q.rec.class.as_str();
    let cls: &str = base.scheme_use.unwrap_or(if rec_class == "land" { "office" } else { rec_class });
    let rv = crate::month::quote::desk_risk_view(s, Some(cls));
    let (sigma, mu) = (rv.sigma, rv.mu);
    let yrs = months / 12.0;
    let drift = (mu - (sigma * sigma) / 2.0) * yrs;
    let sd = sigma * yrs.sqrt();
    let standing = if base.dirt { 0.0 } else { base.standing };
    let grants_at = |s: &mut GameState, z: f64| -> bool {
        let f = crate::fmath::exp(drift + sd * z);
        let u = P::use_core_at(s, p, bbl, &q, f, Some(standing));
        P::findings_in(s, p, bbl, &q, &u, area).why == "granted"
    };
    const Z: f64 = 4.0;
    const STEP: f64 = 0.5;
    let mut zs: Vec<f64> = Vec::new();
    let mut z = -Z;
    while z <= Z + 1e-9 { zs.push(fixed(z, 2)); z += STEP; }
    let at: Vec<bool> = zs.iter().map(|&z| grants_at(s, z)).collect();
    let mut pr = 0.0;
    if at[0] { pr += ncdf(-Z); }
    if at[at.len() - 1] { pr += 1.0 - ncdf(Z); }
    for i in 0..zs.len() - 1 {
        let (a, b) = (zs[i], zs[i + 1]);
        if at[i] == at[i + 1] { if at[i] { pr += ncdf(b) - ncdf(a); } continue; }
        let (mut lo, mut hi) = (a, b);
        for _ in 0..8 {
            let mid = (lo + hi) / 2.0;
            if grants_at(s, mid) == at[i] { lo = mid; } else { hi = mid; }
        }
        let x = (lo + hi) / 2.0;
        pr += if at[i] { ncdf(x) - ncdf(a) } else { ncdf(b) - ncdf(x) };
    }
    let pct = round(max(0.0, min(1.0, pr)) * 100.0);
    json!({ "pct": pct, "months": months, "sigma": fixed(sigma, 3), "use": cls, "today": today.why == "granted" })
}

/// The reads this module answers; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    let b = text(args, 0);
    Some(match name {
        "varianceQuote" => ans(lots::with_parcels(|p| {
            let Some(q) = P::quote_core(s, p, &b, opt(args, 1)) else { return Value::Null };
            let u = P::use_core_at(s, p, &b, &q, 1.0, None);
            let f = P::findings_in(s, p, &b, &q, &u, None);
            json!({ "cost": q.cost, "months": q.months, "grant": q.grant, "envFar": q.env, "targetFar": q.target, "currentFar": q.current,
                "minFar": q.min, "maxFar": q.max, "findings": findings_json(&f) })
        })),
        "varianceUse" => ans(lots::with_parcels(|p| {
            let Some(q) = P::quote_core(s, p, &b, opt(args, 1)) else { return Value::Null };
            use_json(&P::use_core_at(s, p, &b, &q, 1.0, None))
        })),
        "varianceFindings" => ans(lots::with_parcels(|p| {
            let Some(q) = P::quote_core(s, p, &b, opt(args, 1)) else { return Value::Null };
            let u = P::use_core_at(s, p, &b, &q, 1.0, None);
            findings_json(&P::findings_in(s, p, &b, &q, &u, None))
        })),
        "approvalChance" => ans(lots::with_parcels(|p| approval_chance(s, p, &b, opt(args, 1), opt(args, 2)))),
        "landmarkHardship" => ans(lots::with_parcels(|p| match P::landmark_hardship_read(s, p, &b) {
            None => Value::Null,
            Some((noi, assessed, needed, hardship, counsel)) => json!({ "noi": noi, "assessed": assessed, "needed": needed, "hardship": hardship, "counsel": counsel }),
        })),
        // (f): the findings object; a `why` no case names answers undefined (null)
        "findingsLine" => {
            let f = arg(args, 0);
            let g = |k: &str| f.get(k).and_then(Value::as_f64).unwrap_or(f64::NAN);
            let why = match f.get("why").and_then(Value::as_str) {
                Some("granted") => "granted", Some("need") => "need", Some("neighbourhood") => "neighbourhood", Some("prior") => "prior", Some("nil") => "nil",
                _ => return Some(ans(Value::Null)),
            };
            let x = P::Findings { need: false, grant_to: g("grantTo"), grant: g("grant"), area_far: g("areaFar"), area_built: g("areaBuiltFar"),
                area_zoned: g("areaZonedFar"), character: false, prior: false, why };
            let line = P::findings_line(&x);
            ans(Value::String(if why == "granted" { line } else { format!("refused: {line}") }))
        }
        _ => return None,
    })
}
