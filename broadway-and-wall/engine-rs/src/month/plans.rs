//! dev.ts: the plans on file, as this month's public record shows them.
use crate::jsnum::max;
use crate::state::types::GameState;
use crate::state::{JsMap, JsNum};
use super::appr::BUILT_CLASSES;

// market.ts: PLAN_LEAD_ALL_M = round((ENTITLE_MONTHS[0] + ENTITLE_MONTHS[1]) / 2) + CONSTRUCTION_CLOSE_M, every class.
const PLAN_LEAD_M: f64 = 17.0 + 2.0;

/// `dominantOf(devMix(use))` (proforma.ts) for a plan's use: a single use is
/// itself; "mixed" is the canonical stack's largest leg (office, 45%).
fn dominant_of_use(u: &str) -> &str { if u == "mixed" { "office" } else { u } }

/// Two maps as JSON.stringify writes them: the same keys in the same order, numbers alike (NaN and the infinities as null).
fn same_json(a: &JsMap<JsMap<JsNum>>, b: &JsMap<JsMap<JsNum>>) -> bool {
    let num = |x: f64, y: f64| if x.is_finite() || y.is_finite() { x == y } else { true };
    a.len() == b.len() && a.0.iter().zip(b.0.iter()).all(|((ka, va), (kb, vb))| {
        ka == kb && va.len() == vb.len() && va.0.iter().zip(vb.0.iter()).all(|((x, p), (y, q))| x == y && num(p.0, q.0))
    })
}

/// syncFiledPlans (dev.ts).
pub fn sync_filed_plans(s: &mut GameState) {
    let mut filed: JsMap<JsNum> = JsMap::new();
    for k in BUILT_CLASSES { filed.set(k, JsNum(0.0)); }
    let mut at: JsMap<JsMap<JsNum>> = JsMap::new();
    let mut add = |bbl: &str, k: &str, sf: f64| {
        if !(sf > 0.0) { return; }
        // `filed[k] += sf` (a key outside the four classes is added as JavaScript would: undefined + sf)
        match filed.get_mut(k) { Some(v) => v.0 += sf, None => filed.set(k, JsNum(f64::NAN)) }
        if at.get(bbl).is_none() { at.set(bbl, JsMap::new()); }
        let a = at.get_mut(bbl).unwrap();
        let cur = a.get(k).map_or(0.0, |v| v.0);
        a.set(k, JsNum(cur + sf));
    };
    for p in s.cityPlans.iter().flatten() {
        let k = match &p.lead { Some(l) => l.as_str(), None => dominant_of_use(&p.r#use) };
        add(&p.bbl, k, max(0.0, p.sf.map_or(0.0, |v| v.0)));
    }
    for (bbl, r) in s.raises.iter().flat_map(|m| m.0.iter()) {
        for k in BUILT_CLASSES { add(bbl, k, max(0.0, r.filed.as_ref().and_then(|f| f.get(k)).map_or(0.0, |v| v.0))); }
    }
    let month = s.month.0;
    let e = &mut s.econ;
    let keep_from = month - PLAN_LEAD_M;
    let out: Vec<_> = e.planOutcomes.iter().flatten().filter(|o| o.m.0 > keep_from).cloned().collect();
    if e.planOutcomes.is_some() { e.planOutcomes = Some(out.clone()); }
    let mut rho: JsMap<JsNum> = JsMap::new();
    for k in BUILT_CLASSES {
        let (mut n, mut st) = (0.0, 0.0);
        for o in &out { if o.k.as_str() == k && o.m.0 > month - PLAN_LEAD_M { n += 1.0; if o.started { st += 1.0; } } }
        rho.set(k, JsNum((st + 1.0) / (n + 1.0)));
    }
    let same = |a: &Option<JsMap<JsNum>>, b: &JsMap<JsNum>| match a {
        // `a[k] === b[k]` over the four classes: undefined on both sides is equal; NaN never is
        Some(a) => BUILT_CLASSES.iter().all(|k| match (a.get(k), b.get(k)) { (None, None) => true, (Some(x), Some(y)) => x.0 == y.0, _ => false }),
        None => false,
    };
    if !same(&e.filed, &filed) { e.filed = Some(filed); }
    if !same(&e.planRho, &rho) { e.planRho = Some(rho); }
    let empty = JsMap::new();
    if !same_json(e.filedAt.as_ref().unwrap_or(&empty), &at) {
        e.filedAt = Some(at);
        e.filedStamp = Some(JsNum(e.filedStamp.map_or(0.0, |v| v.0) + 1.0));
    }
}
