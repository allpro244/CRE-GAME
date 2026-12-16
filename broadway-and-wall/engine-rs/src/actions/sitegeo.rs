//! The site as the city drew it (lotsplitGeom.ts siteGeometry): the deed's ring, the footprints standing on it and
//! the street centrelines within 150 m. Read only, on the map's features as the interface holds them (GeoJSON), not
//! on the state.
use serde_json::{json, Value};
use super::{arg, Outcome};

/// lotsplitGeom.ts STREET_MIN_W: a centreline narrower than this (m) is an alley or a path.
const STREET_MIN_W: f64 = 7.0;
type LL = (f64, f64);

/// JavaScript's String() of a property (a number as JavaScript prints it).
fn js_string(v: &Value) -> String {
    match v { Value::String(s) => s.clone(), Value::Number(n) => crate::fmt::number_to_string(n.as_f64().unwrap_or(f64::NAN)),
        Value::Bool(b) => b.to_string(), Value::Null => "null".into(), _ => "[object Object]".into() }
}
/// JavaScript's Number() of a property (absent: the caller's default).
fn js_number(v: &Value) -> f64 {
    match v { Value::Number(n) => n.as_f64().unwrap_or(f64::NAN), Value::String(s) => { let t = s.trim(); if t.is_empty() { 0.0 } else { t.parse().unwrap_or(f64::NAN) } }
        Value::Bool(b) => if *b { 1.0 } else { 0.0 }, Value::Null => 0.0, _ => f64::NAN }
}
fn ll(v: &Value) -> LL { (v.get(0).and_then(Value::as_f64).unwrap_or(f64::NAN), v.get(1).and_then(Value::as_f64).unwrap_or(f64::NAN)) }
fn ring_of(v: &Value) -> Vec<LL> { v.as_array().map_or_else(Vec::new, |a| a.iter().map(ll).collect()) }
/// lotsplitGeom.ts open: a closed ring without its repeated last point.
fn open(r: Vec<LL>) -> Vec<LL> { if r.len() > 1 && r[0].0 == r[r.len() - 1].0 && r[0].1 == r[r.len() - 1].1 { r[..r.len() - 1].to_vec() } else { r } }
/// lotsplitGeom.ts ringsOf: a polygon's outer ring, or each of a multipolygon's.
fn rings_of(g: &Value) -> Vec<Vec<LL>> {
    let c = &g["coordinates"];
    match g["type"].as_str() {
        Some("Polygon") => vec![open(ring_of(&c[0]))],
        Some("MultiPolygon") => c.as_array().map_or_else(Vec::new, |ps| ps.iter().map(|p| open(ring_of(&p[0]))).collect()),
        _ => Vec::new(),
    }
}
fn feats(fc: &Value) -> &[Value] { fc.get("features").and_then(Value::as_array).map_or(&[], |a| a.as_slice()) }
fn prop<'a>(f: &'a Value, k: &str) -> Option<&'a Value> { f.get("properties").filter(|p| p.is_object()).and_then(|p| p.get(k)) }
fn pts_json(r: &[LL]) -> Value { Value::Array(r.iter().map(|p| json!([p.0, p.1])).collect()) }

/// lotsplitGeom.ts siteGeometry.
fn site_geometry(parcels: &Value, buildings: &Value, context: &Value, bbl: &str) -> Value {
    let is_bbl = |f: &Value| prop(f, "bbl").map_or_else(|| "undefined".to_string(), js_string) == bbl;
    let mut ring: Option<Vec<LL>> = None;
    for f in feats(parcels) {
        if !is_bbl(f) { continue; }
        for r in rings_of(&f["geometry"]) { if ring.as_ref().is_none_or(|x| r.len() > x.len()) { ring = Some(r); } }
    }
    let Some(ring) = ring.filter(|r| r.len() >= 3) else { return Value::Null };
    let mut footprints: Vec<Value> = Vec::new();
    for f in feats(buildings) { if is_bbl(f) { for r in rings_of(&f["geometry"]) { footprints.push(pts_json(&r)); } } }
    // lotsplitGeom.ts frameOf and toXY: metres about the ring's mean point
    let n = ring.len() as f64;
    let (lon0, lat0) = { let (a, b) = ring.iter().fold((0.0, 0.0), |(a, b), p| (a + p.0, b + p.1)); (a / n.max(1.0), b / n.max(1.0)) };
    let kx = 111_320.0 * crate::fmath::cos((lat0 * std::f64::consts::PI) / 180.0);
    let ky = 110_574.0;
    let xy = |p: LL| ((p.0 - lon0) * kx, (p.1 - lat0) * ky);
    let xs: Vec<(f64, f64)> = ring.iter().map(|p| xy(*p)).collect();
    let mn = |v: &dyn Fn(&(f64, f64)) -> f64| xs.iter().map(v).fold(f64::INFINITY, f64::min);
    let mx = |v: &dyn Fn(&(f64, f64)) -> f64| xs.iter().map(v).fold(f64::NEG_INFINITY, f64::max);
    let (min_x, max_x, min_y, max_y) = (mn(&|p| p.0) - 150.0, mx(&|p| p.0) + 150.0, mn(&|p| p.1) - 150.0, mx(&|p| p.1) + 150.0);
    let mut streets: Vec<Value> = Vec::new();
    for (id, f) in feats(context).iter().enumerate() {
        if prop(f, "kind").and_then(Value::as_str) != Some("centerline") || f["geometry"]["type"].as_str() != Some("LineString") { continue; }
        let w = prop(f, "w").map_or(0.0, js_number);
        if !(w >= STREET_MIN_W) { continue; }
        let pts = ring_of(&f["geometry"]["coordinates"]);
        let near = (0..pts.len()).any(|k| {
            let (a, b) = (xy(pts[k]), xy(pts[(k + 1).min(pts.len() - 1)]));
            a.0.max(b.0) >= min_x && a.0.min(b.0) <= max_x && a.1.max(b.1) >= min_y && a.1.min(b.1) <= max_y
        });
        if near { streets.push(json!({ "pts": pts_json(&pts), "w": w, "id": id })); }
    }
    json!({ "bbl": bbl, "ring": pts_json(&ring), "footprints": footprints, "streets": streets })
}

pub fn run(name: &str, _s: &mut crate::state::types::GameState, a: &[Value]) -> Option<Outcome> {
    Some(match name {
        // siteGeometry(parcelFeatures, buildingFeatures, context, bbl)
        "siteGeometry" => Outcome { ret: Some(site_geometry(arg(a, 0), arg(a, 1), arg(a, 2), arg(a, 3).as_str().unwrap_or(""))), ..Outcome::default() },
        _ => return None,
    })
}
