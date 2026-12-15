//! THE LOAD PATH (group (c)): what a saved or generated town goes through before play. normalizeParcels works on
//! the table's JSON (a "mixed" lot is not a ParcelRecord the typed table can hold), in JavaScript's key order.
use crate::jsnum::{fixed, max, min};
use crate::jsvalue::{self as jv, JsStr, KeyRef, Obj, Value};

/// mix.ts hash01: a stable per-parcel jitter, in ten-thousandths.
fn mix_hash01(key: &str) -> f64 {
    let mut h: i32 = 2166136261u32 as i32;
    for c in key.encode_utf16() { h ^= c as i32; h = h.wrapping_mul(16777619); }
    ((h as u32) % 10000) as f64 / 10000.0
}
fn num(o: &Obj, k: &str) -> f64 { match o.get_str(k) { Some(Value::Num(x)) => *x, _ => f64::NAN } }
fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }
const MATERIAL: f64 = 0.04;

/// mix.ts deriveMix: a mixed building's legs from its floors and its flats.
fn derive_mix(bbl: &str, floors: f64, units_res: f64) -> Vec<(&'static str, f64)> {
    let j = mix_hash01(bbl);
    let floors = max(1.0, if truthy(floors) { floors } else { 1.0 });
    let retail = max(0.06, min(0.42, (1.0 / floors) * (1.05 + 0.3 * j)));
    let rest = 1.0 - retail;
    let res_lean = if units_res > 0.0 { 0.58 + 0.3 * j } else { 0.18 + 0.34 * j };
    let multifamily = rest * res_lean;
    let office = rest - multifamily;
    // mix.ts normalize
    let raw = [("retail", retail), ("multifamily", multifamily), ("office", office)];
    let kept: Vec<(&'static str, f64)> = raw.into_iter().filter(|(_, v)| *v > MATERIAL).collect();
    let total = kept.iter().fold(0.0, |a, (_, v)| a + v);
    if total <= 0.0 { return vec![("office", 1.0)]; }
    kept.into_iter().map(|(k, v)| (k, fixed(v / total, 4))).collect()
}

/// mix.ts normalizeParcels on a parcel table's JSON: each "mixed" lot given its derived mix, filed under its
/// biggest leg.
pub fn normalize_parcels(text: &str) -> Result<String, String> {
    let mut t = jv::parse(text).map_err(|e| format!("parcels: {e:?}"))?;
    let Value::Obj(table) = &mut t else { return Err("parcels: not an object".into()) };
    let mut fixes: Vec<(JsStr, Value)> = Vec::new();
    for (k, v) in table.iter() {
        let Value::Obj(rec) = v else { continue };
        if !matches!(rec.get_str("class"), Some(Value::Str(c)) if c.to_string_lossy() == "mixed") { continue; }
        let bbl = match rec.get_str("bbl") { Some(Value::Str(b)) => b.to_string_lossy(), _ => String::new() };
        let m = derive_mix(&bbl, num(rec, "floors"), num(rec, "unitsRes"));
        let mut mix = Obj::new();
        for (leg, share) in &m { mix.set(JsStr::from_str(leg), Value::Num(*share)); }
        // (Object.keys(m)).sort((a, b) => m[b] - m[a])[0]: a stable sort, biggest first
        let mut order: Vec<(&str, f64)> = m.clone();
        order.sort_by(|a, b| { let d = b.1 - a.1; if d > 0.0 { std::cmp::Ordering::Greater } else if d < 0.0 { std::cmp::Ordering::Less } else { std::cmp::Ordering::Equal } });
        let mut r = rec.clone();
        r.set(JsStr::from_str("mix"), Value::Obj(mix));
        r.set(JsStr::from_str("class"), Value::Str(JsStr::from_str(order[0].0)));
        let key = match k { KeyRef::Int(i) => JsStr::from_str(&i.to_string()), KeyRef::Str(s) => s.clone() };
        fixes.push((key, Value::Obj(r)));
    }
    for (k, v) in fixes { table.set(k, v); }
    Ok(jv::stringify(&t))
}

/// sim.ts restoreCuts: the recorded splits' lots put back into the parcel table (state::PARCELS) in the order they
/// were cut, then every recorded split (each is idempotent). The lots added, in order.
pub fn restore_cuts(s: &crate::state::types::GameState) -> Vec<String> {
    let mut added = Vec::new();
    if let Some(order) = s.cutOrder.as_ref().filter(|o| !o.is_empty()) {
        for c in order {
            if !c.starts_with('s') { continue; }
            let k: String = c.chars().skip(2).collect();
            // splits.get(k): the recorded split whose String(id) is k
            if let Some(sp) = s.splits.iter().flatten().find(|sp| crate::fmt::number_to_string(sp.id.0) == k) {
                crate::month::splits::materialize_split(sp, &mut added);
            }
        }
    }
    if s.splits.is_some() { crate::month::splits::materialize_splits(s, &mut added); }
    added
}
