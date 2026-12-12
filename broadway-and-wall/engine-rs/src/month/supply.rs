//! supply.ts: the one construction queue, and what it delivers this month.
use crate::jsnum::{max, round};
use crate::state::types::{Econ, EconCohortsEntryItem, GameState, SupplyProject, SupplyProjectStatus, SupplySource};
use crate::state::{JsMap, JsNum};
use super::appr::BUILT_CLASSES;

fn by_class<T: Clone>(v: T) -> JsMap<T> { let mut m = JsMap::new(); for k in BUILT_CLASSES { m.set(k, v.clone()); } m }

/// ensureQueue (supply.ts): an old save's class cohorts lifted into project rows, once.
pub fn ensure_queue(e: &mut Econ) {
    if e.deliveryQueue.is_some() { return; }
    let mut grouped: Vec<(String, SupplyProject)> = Vec::new();
    let mut anon = 0;
    for k in BUILT_CLASSES {
        let rows = e.cohorts.as_ref().and_then(|c| c.get(k)).cloned().unwrap_or_default();
        for c in rows {
            let key = match &c.bbl {
                Some(b) if !b.is_empty() => format!("legacy:{b}:{}", crate::fmt::number_to_string(c.m.0)),
                _ => { let k = format!("legacy:anon:{anon}"); anon += 1; k }
            };
            let at = match grouped.iter().position(|(x, _)| *x == key) {
                Some(i) => i,
                None => {
                    grouped.push((key.clone(), SupplyProject { id: key, bbl: c.bbl.clone(), source: SupplySource::from_js("legacy").unwrap(),
                        startM: JsNum(max(0.0, c.m.0 - 30.0)), deliverM: c.m, sfByUse: JsMap::new(), status: SupplyProjectStatus::from_js("active").unwrap(), broke: None, awaiting: None }));
                    grouped.len() - 1
                }
            };
            let p = &mut grouped[at].1;
            let cur = p.sfByUse.get(k).map_or(0.0, |v| v.0);
            p.sfByUse.set(k, JsNum(cur + c.sf.0));
        }
    }
    e.deliveryQueue = Some(grouped.into_iter().map(|(_, p)| p).collect());
    sync_supply_views(e, true);
}

/// syncSupplyViews (supply.ts): the per-class views rebuilt from the queue.
pub fn sync_supply_views(e: &mut Econ, refresh_pipeline: bool) {
    let mut cohorts: JsMap<Vec<EconCohortsEntryItem>> = by_class(Vec::new());
    let mut pipeline = by_class(JsNum(0.0));
    for p in e.deliveryQueue.iter().flatten() {
        if p.status.as_str() != "active" { continue; }
        for k in BUILT_CLASSES {
            let sf = max(0.0, round(p.sfByUse.get(k).map_or(0.0, |v| v.0)));
            if sf == 0.0 || sf.is_nan() { continue; }
            cohorts.get_mut(k).unwrap().push(EconCohortsEntryItem { m: p.deliverM, sf: JsNum(sf), bbl: p.bbl.clone() });
            let v = pipeline.get_mut(k).unwrap(); v.0 += sf;
        }
    }
    e.cohorts = Some(cohorts);
    if refresh_pipeline { e.pipeline = pipeline; }
}

/// settleSupplyDeliveries (supply.ts): the projects due this month, booked as stock; the rest stay queued.
pub fn settle_supply_deliveries(s: &mut GameState) -> JsMap<JsNum> {
    let mut delivered = by_class(JsNum(0.0));
    let mut still: Vec<SupplyProject> = Vec::new();
    let mut settled: Vec<String> = Vec::new();
    let month = s.month.0;
    ensure_queue(&mut s.econ);
    let queue = s.econ.deliveryQueue.take().unwrap();
    for p in queue {
        if p.status.as_str() != "active" || p.deliverM.0 > month { still.push(p); continue; }
        if let Some(bbl) = p.bbl.as_deref().filter(|b| !b.is_empty()) {
            if p.source.as_str() != "legacy" {
                let d = s.developments.get(bbl);
                // `new Map(cityJobs.map((j) => [j.bbl, j]))`: the last job on a parcel
                let j = s.cityJobs.iter().flatten().rev().find(|j| j.bbl == bbl);
                if d.is_some_and(|d| d.deliverM.0 > month) { still.push(p); continue; }
                if j.is_some_and(|j| j.orphaned == Some(true) || j.deliverM.0 > month) { still.push(p); continue; }
            }
        }
        for k in BUILT_CLASSES {
            let v = delivered.get_mut(k).unwrap();
            v.0 += max(0.0, round(p.sfByUse.get(k).map_or(0.0, |v| v.0)));
        }
        if let Some(b) = p.bbl.as_deref().filter(|b| !b.is_empty()) { settled.push(b.to_string()); }
    }
    s.econ.deliveryQueue = Some(still);
    s.econ.settledBbls = Some(settled);
    sync_supply_views(&mut s.econ, true);
    delivered
}
