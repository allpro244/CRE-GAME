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

/// syncSupplyViews (supply.ts): the per-class views rebuilt from the queue, the cohorts written over the rows they had.
pub fn sync_supply_views(e: &mut Econ, refresh_pipeline: bool) {
    let mut was = e.cohorts.take().unwrap_or_default();
    let mut cohorts = BUILT_CLASSES.map(|k| was.get_mut(k).map(std::mem::take).unwrap_or_default());
    let (mut n, mut pipeline) = ([0usize; 4], [0.0f64; 4]);
    for p in e.deliveryQueue.iter().flatten() {
        if p.status.as_str() != "active" { continue; }
        for (i, k) in BUILT_CLASSES.iter().enumerate() {
            let sf = max(0.0, round(p.sfByUse.get(k).map_or(0.0, |v| v.0)));
            if sf == 0.0 || sf.is_nan() { continue; }
            match cohorts[i].get_mut(n[i]) {
                Some(row) => { row.m = p.deliverM; row.sf = JsNum(sf); if row.bbl != p.bbl { row.bbl.clone_from(&p.bbl); } }
                None => cohorts[i].push(EconCohortsEntryItem { m: p.deliverM, sf: JsNum(sf), bbl: p.bbl.clone() }),
            }
            n[i] += 1;
            pipeline[i] += sf;
        }
    }
    for (rows, n) in cohorts.iter_mut().zip(n) { rows.truncate(n); }
    e.cohorts = Some(JsMap::of(BUILT_CLASSES.iter().map(|k| k.to_string()).zip(cohorts).collect()));
    if refresh_pipeline { e.pipeline = JsMap::of(BUILT_CLASSES.iter().map(|k| k.to_string()).zip(pipeline.map(JsNum)).collect()); }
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

/// rentableFromSpec (value.ts): rentable feet of a planned shell.
pub fn rentable_from_spec(gsf: f64, floors: f64) -> f64 {
    if !(gsf > 0.0) { return 0.0; }
    let fl1 = if floors == 0.0 || floors.is_nan() { 1.0 } else { floors };
    gsf * super::lots::rentable_ratio(gsf / max(1.0, floors), Some(max(1.0, fl1)))
}

/// A job's rentable feet: at the share it was planned at, else (a job from before it was kept) the old rule.
pub fn job_rentable(gsf: f64, floors: f64, net: Option<JsNum>) -> f64 { match net { Some(n) if gsf > 0.0 => gsf * n.0, _ => rentable_from_spec(gsf, floors) } }

/// programmeSf (supply.ts): a job's rentable feet split by its mix, legs over zero only.
pub fn programme_sf(sf: f64, mix: &JsMap<JsNum>) -> JsMap<JsNum> {
    let mut out = JsMap::new();
    for k in BUILT_CLASSES {
        let leg = round(sf * mix.get(k).map_or(0.0, |v| v.0));
        if leg > 0.0 { out.set(k, JsNum(leg)); }
    }
    out
}

/// queueSupplyProject (supply.ts): a project on the queue, replacing the row of the same id; a new one is a start.
pub fn queue_supply_project(s: &mut GameState, bbl: &str, source: SupplySource, start_m: Option<f64>, deliver_m: f64, sf_by_use: JsMap<JsNum>) {
    ensure_queue(&mut s.econ);
    let month = s.month.0;
    let start_m = start_m.unwrap_or(month);
    let id = format!("{}:{bbl}:{}", source.as_str(), crate::fmt::number_to_string(start_m));
    let q = s.econ.deliveryQueue.as_mut().unwrap();
    if let Some(p) = q.iter_mut().find(|p| p.id == id) {
        p.bbl = Some(bbl.to_string()); p.source = source; p.startM = JsNum(start_m); p.deliverM = JsNum(deliver_m);
        p.sfByUse = sf_by_use; p.status = SupplyProjectStatus::from_js("active").unwrap();
    } else {
        let mut row = SupplyProject { id, bbl: Some(bbl.to_string()), source, startM: JsNum(start_m), deliverM: JsNum(deliver_m),
            sfByUse: sf_by_use, status: SupplyProjectStatus::from_js("active").unwrap(), broke: None, awaiting: None };
        if start_m > month { row.awaiting = Some(true); } else {
            let b = s.econ.brokeMonth.get_or_insert_with(|| by_class(JsNum(0.0)));
            for k in BUILT_CLASSES {
                let add = max(0.0, row.sfByUse.get(k).map_or(0.0, |v| v.0));
                // `b[k] += …` on a key the record lacks is NaN
                let cur = b.get(k).map_or(f64::NAN, |v| v.0);
                b.set(k, JsNum(cur + add));
            }
            row.broke = Some(true);
        }
        s.econ.deliveryQueue.as_mut().unwrap().push(row);
    }
    sync_supply_views(&mut s.econ, false);
}

/// reconcileSupplyQueue (supply.ts): the queue squared with the physical jobs before the month settles.
pub fn reconcile_supply_queue(s: &mut GameState) {
    ensure_queue(&mut s.econ);
    let mut q = s.econ.deliveryQueue.take().unwrap();
    super::lots::with_parcels(|parcels| {
        for p in q.iter_mut() {
            let Some(bbl) = p.bbl.as_deref().filter(|b| !b.is_empty()) else { continue };
            if p.source.as_str() == "legacy" { continue; }
            if let Some(d) = s.developments.get(bbl) {
                p.deliverM = d.deliverM;
                p.status = SupplyProjectStatus::from_js("active").unwrap();
                continue;
            }
            // `new Map(jobs.map((j) => [j.bbl, j]))`: the last job on a parcel
            let Some(j) = s.cityJobs.iter().flatten().rev().find(|j| j.bbl == bbl) else {
                p.status = SupplyProjectStatus::from_js("cancelled").unwrap();
                continue;
            };
            let standing = s.built.get(bbl).is_some_and(|b| b.bldgArea.0 > 0.0);
            let blocked = parcels.get(bbl).is_none() || (s.holdings.get(bbl).is_some() && j.groundLease != Some(true)) || standing;
            if blocked { p.status = SupplyProjectStatus::from_js("cancelled").unwrap(); continue; }
            p.deliverM = j.deliverM;
            p.status = SupplyProjectStatus::from_js(if j.orphaned == Some(true) { "stalled" } else { "active" }).unwrap();
        }
    });
    q.retain(|p| p.status.as_str() != "cancelled");
    s.econ.deliveryQueue = Some(q);
    sync_supply_views(&mut s.econ, true);
}

/// clawbackSlippedDeliveries (supply.ts): a job settled this month and slipped after, put back on the queue and out of
/// stock: the player's, and a city job that did not open (its sponsor stopped or failed in the month it was due).
pub fn clawback_slipped_deliveries(s: &mut GameState) {
    let settled = s.econ.settledBbls.take().unwrap_or_default();
    if settled.is_empty() { return; }
    let month = s.month.0;
    let mut changed = false;
    for bbl in &settled {
        let slipped = match s.developments.get(bbl) {
            Some(d) => if d.deliverM.0 <= month { None } else {
                let source = if d.mode.as_ref().is_some_and(|m| m.as_str() == "reuse") { "reuse" } else { "player" };
                Some((programme_sf(job_rentable(d.sf.0, d.floors.0, d.net), &d.mix), SupplySource::from_js(source).unwrap(), d.startM.0, d.deliverM.0, false))
            },
            // a city job that opened has left the list (deliveries.rs)
            None => s.cityJobs.iter().flatten().rev().find(|j| j.bbl == *bbl).and_then(|j| {
                let source = if j.groundLease == Some(true) { SupplySource::GroundLease } else { SupplySource::City };
                Some((programme_sf(job_rentable(j.sf.0, j.floors.0, j.net), j.mix.as_ref()?), source, j.startM.0, j.deliverM.0, j.orphaned == Some(true)))
            }),
        };
        let Some((sf_by_use, source, start_m, deliver_m, stalled)) = slipped else { continue };
        for k in BUILT_CLASSES {
            let sf = max(0.0, round(sf_by_use.get(k).map_or(0.0, |v| v.0)));
            if sf == 0.0 || sf.is_nan() { continue; }
            let st = s.econ.stock.get(k).map_or(0.0, |v| v.0);
            s.econ.stock.set(k, JsNum(max(0.0, st - sf)));
            if let Some(c) = s.econ.completions12.as_mut() {
                let cur = c.get(k).map_or(0.0, |v| v.0);
                c.set(k, JsNum(max(0.0, cur - sf)));
            }
        }
        queue_supply_project(s, bbl, source, Some(start_m), deliver_m, sf_by_use);
        if stalled { super::cityjobs::stall_supply_project(s, bbl); }
        changed = true;
    }
    if changed { sync_supply_views(&mut s.econ, true); }
}
