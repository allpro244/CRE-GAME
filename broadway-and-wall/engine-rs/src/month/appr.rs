//! value.ts: the appraisers' lag, carried forward by the year's sales.
use crate::fmath::pow;
use crate::fmt::{to_fixed, to_precision};
use crate::state::types::{GameState, GameStateApprLagEntry};
use crate::state::{JsMap, JsNum};

/// types.ts BUILT_CLASSES, in its order.
pub const BUILT_CLASSES: [&str; 4] = ["office", "retail", "multifamily", "industrial"];

use super::tables::APPR_ALPHA_Q;

/// `+s` for a number JavaScript wrote (toFixed / toPrecision): the nearest double.
pub fn js_num(s: &str) -> f64 {
    match s {
        "NaN" => f64::NAN,
        "Infinity" => f64::INFINITY,
        "-Infinity" => f64::NEG_INFINITY,
        _ => s.parse::<f64>().expect("a number JavaScript wrote"),
    }
}

/// salesEvidence (value.ts): the median sale-to-appraisal ratio of the last year, 1 on thin evidence.
pub fn sales_evidence(s: &GameState, k: &str) -> f64 {
    let mut xs: Vec<f64> = s.apprCheck.as_ref().and_then(|c| c.get(k))
        .map(|v| v.iter().filter(|x| x.m.0 > s.month.0 - 12.0).map(|x| x.r.0).collect())
        .unwrap_or_default();
    if xs.len() < 3 { return 1.0; }
    js_sort_numbers(&mut xs);
    xs[xs.len() / 2]
}

/// `xs.sort((a, b) => a - b)`: stable; a NaN difference counts as equal.
pub fn js_sort_numbers(xs: &mut [f64]) {
    xs.sort_by(|a, b| { let d = a - b; if d < 0.0 { std::cmp::Ordering::Less } else if d > 0.0 { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal } });
}

/// tickApprLag (value.ts).
pub fn tick_appr_lag(s: &mut GameState) {
    let alpha_m = 1.0 - pow(1.0 - APPR_ALPHA_Q, 1.0 / 3.0);
    for k in BUILT_CLASSES {
        let cap = s.econ.capRate.get(k).map(|v| v.0);
        let rent = s.econ.rentIdx.get(k).map(|v| v.0);
        let (cap, rent) = match (cap, rent) { (Some(c), Some(r)) if c > 0.0 && r > 0.0 => (c, r), _ => continue };
        let i = rent / cap;
        let ev = sales_evidence(s, k);
        let prev = s.apprLag.as_ref().and_then(|a| a.get(k)).map(|p| (p.z.0, p.i.0));
        let z = match prev { Some((pz, pi)) if pi > 0.0 && pz > 0.0 => alpha_m * ev + (1.0 - alpha_m) * pz * pi / i, _ => ev };
        let entry = GameStateApprLagEntry { z: JsNum(js_num(&to_fixed(z, 5))), i: JsNum(js_num(&to_precision(i, 8))) };
        s.apprLag.get_or_insert_with(JsMap::new).set(k, entry);
    }
}
