//! A BUILDING'S USES AS THE SCREENS NAME THEM (mix.ts): mixOf, overShops, mixName, readsMixed, mixLabel and
//! districtLabelOf. All reads on the parcel record (`resolveRec(parcels, game, bbl)`, the record passed as its
//! bbl; a parcel not in the table answers null) or, for districtLabelOf, on the parcel table itself. The mix and
//! the order of its uses are lots.rs's (`mix_of`, `uses`). Proved by test/rs-action.mjs (test/rs-action/mix.mjs).
use serde_json::Value;
use crate::fmt::number_to_string;
use crate::jsnum::{max, round};
use crate::month::lots;
use crate::state::types::*;
use crate::state::JsMap;
use super::{text, Outcome};

fn ans(v: Value) -> Outcome { Outcome { ret: Some(v), ..Default::default() } }
fn with_rec<R>(s: &GameState, bbl: &str, f: impl FnOnce(&ParcelRecord) -> R) -> Option<R> {
    lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        lots::resolve_rec(p, s, &mut snap, bbl).map(|rec| f(&rec))
    })
}
/// `m[u] ?? 0`: a use the mix lacks reads 0 (a NaN share stays NaN).
fn share(m: &[(String, f64)], u: &str) -> f64 { m.iter().find(|(k, _)| k == u).map_or(0.0, |(_, v)| *v) }
/// mix.ts USE_WORD.
fn use_word(u: &str) -> &str { if u == "multifamily" { "apartments" } else { u } }

/// mix.ts overShops: the use upstairs when the building is that use over ground-storey retail, else None.
fn over_shops(rec: &ParcelRecord) -> Option<String> {
    if rec.class == AssetClass::Land { return None; }
    let m = lots::mix_of(rec);
    let r = share(&m, "retail");
    if !(r > 0.001) { return None; }
    let others: Vec<&String> = m.iter().filter(|(u, v)| u != "retail" && *v > 0.001).map(|(u, _)| u).collect();
    if others.len() != 1 || (others[0] != "office" && others[0] != "multifamily") { return None; }
    let f = rec.floors.0;
    let floors = max(1.0, if f != 0.0 && !f.is_nan() { f } else { 1.0 });
    if floors >= 2.0 && r <= 1.25 / floors { Some(others[0].clone()) } else { None }
}
/// mix.ts mixLabel: "58% office · 27% apartments · 15% retail".
fn mix_label(rec: &ParcelRecord) -> String {
    let m = lots::mix_of(rec);
    lots::uses(rec).iter().map(|u| format!("{}% {}", number_to_string(round(share(&m, u) * 100.0)), use_word(u))).collect::<Vec<_>>().join(" · ")
}
/// mix.ts isMixedUse: no single use carries the building.
fn is_mixed_use(rec: &ParcelRecord) -> bool {
    rec.class != AssetClass::Land && lots::mix_of(rec).iter().fold(0.0, |a, (_, v)| max(a, *v)) < 0.85
}
/// mix.ts districtLabelOf: the name the map prints for a district key (the first record in the table that names
/// it), else the key.
fn district_label_of(p: &JsMap<ParcelRecord>, key: &str) -> String {
    p.0.iter().map(|(_, r)| r).find(|r| r.district == key && r.districtName.as_deref().is_some_and(|n| !n.is_empty()))
        .and_then(|r| r.districtName.clone()).unwrap_or_else(|| key.to_string())
}

/// The reads this module answers; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    let b = text(args, 0);
    let or_null = |v: Option<Value>| ans(v.unwrap_or(Value::Null));
    Some(match name {
        "mixOf" => or_null(with_rec(s, &b, |rec| {
            let mut o = serde_json::Map::new();
            for (k, v) in lots::mix_of(rec) { o.insert(k, serde_json::to_value(v).unwrap_or(Value::Null)); }
            Value::Object(o)
        })),
        "overShops" => or_null(with_rec(s, &b, |rec| over_shops(rec).map_or(Value::Null, Value::String))),
        "mixName" => or_null(with_rec(s, &b, |rec| Value::String(match over_shops(rec) {
            Some(up) => format!("{} over ground-floor retail", use_word(&up)),
            None => mix_label(rec),
        }))),
        "readsMixed" => or_null(with_rec(s, &b, |rec| Value::Bool(is_mixed_use(rec) && over_shops(rec).is_none()))),
        "mixLabel" => or_null(with_rec(s, &b, |rec| Value::String(mix_label(rec)))),
        // (parcels, key): the district key is the argument
        "districtLabelOf" => ans(Value::String(lots::with_parcels(|p| district_label_of(p, &b)))),
        _ => return None,
    })
}
