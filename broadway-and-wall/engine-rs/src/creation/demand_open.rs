//! THE MAP AGREES WITH ITSELF (demand.ts reconcileDemand): what is built on a block is part of what makes it valuable,
//! so each block's demand is nudged by how far its emergence rank stands from the generator's gravity rank.
use crate::jsnum::{fixed, max};
use crate::month::demand::demand_model;
use crate::month::firmops::js_sort_by;
use crate::state::types::{GameState, ParcelRecord};
use crate::state::{JsMap, JsNum};

/// rank: each value's place in the sorted list, 0 to 1 (ties in their order).
fn rank(vals: &[f64]) -> Vec<f64> {
    let mut sorted: Vec<(f64, usize)> = vals.iter().copied().enumerate().map(|(i, v)| (v, i)).collect();
    js_sort_by(&mut sorted, |a, b| a.0 - b.0);
    let mut out = vec![0.0; vals.len()];
    let d = max(1.0, sorted.len() as f64 - 1.0);
    for (k, x) in sorted.iter().enumerate() { out[x.1] = k as f64 / d; }
    out
}

/// demand.ts reconcileDemand.
pub fn reconcile_demand(s: &mut GameState, parcels: &JsMap<ParcelRecord>) {
    let model = demand_model(parcels);
    if model.blocks.is_empty() { return; }
    let mut rows: Vec<(String, f64, f64)> = Vec::new();
    for b in &model.blocks {
        let Some(&e) = model.e0.get(&b.id) else { continue };
        let (mut g, mut n) = (0.0, 0.0);
        for bbl in &b.bbls { if let Some(rec) = parcels.get(bbl) { g += rec.demandScore.0; n += 1.0; } }
        if n == 0.0 { continue; }
        rows.push((b.id.clone(), e, g / n));
    }
    if rows.len() < 8 { return; }
    let er = rank(&rows.iter().map(|r| r.1).collect::<Vec<_>>());
    let gr = rank(&rows.iter().map(|r| r.2).collect::<Vec<_>>());
    const WEIGHT: f64 = 34.0;
    s.blockA.get_or_insert_with(JsMap::new);
    for (i, r) in rows.iter().enumerate() {
        let delta = fixed((er[i] - gr[i]) * WEIGHT, 2);
        if delta.abs() >= 0.5 {
            s.blockA.as_mut().unwrap().set(&r.0, JsNum(delta));
            s.blockD.set(&r.0, JsNum(delta));
        }
    }
}
