//! WHAT PENCILS IN THIS TOWN (dev.ts `refreshDevelopmentFeasibility`;
//! RUST_PORT_PLAN.md phase 3 item 5). Each January (and the first month), a
//! fixed sample of vacant lots and of lots whose building is worth replacing,
//! drawn by an LCG off the seed, is underwritten at every use and every rung of
//! its floor ladder (devplan.rs); the street's best hurdle for each scheme is
//! read (streetread.rs). The market keeps the upper tail of what pencils
//! (`sitePencil`), of the street's hurdles (`siteHurdle`) and the median infill
//! (`infillShare`).
use std::collections::HashSet;
use crate::fmath::pow;
use crate::jsnum::{fixed, max, min};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::appr::BUILT_CLASSES;
use super::maturities::Town;

const LAND_N: usize = 96;
const REDEV_N: usize = 72;

/// value.ts buildFloorLadder (schemeFloorLadder): the rungs a builder prices.
pub fn floor_ladder(use_: &str, env: f64) -> Vec<f64> {
    if matches!(use_, "retail" | "industrial") {
        let cap = if use_ == "retail" { crate::land::value::RETAIL_FLOORS_MAX } else { crate::land::value::INDUSTRIAL_FLOORS_MAX };
        return (1..=cap as usize).map(|i| i as f64).collect();
    }
    let mut out: Vec<f64> = Vec::new();
    for f in [1.0, 2.0, 4.0, 8.0, 14.0].iter().map(|f| min(*f, env)).chain(std::iter::once(env)) {
        if !out.iter().any(|x| x.to_bits() == f.to_bits() || (*x == f && !f.is_nan()) || (x.is_nan() && f.is_nan())) { out.push(f); }
    }
    out
}
fn coverage_of(use_: &str) -> f64 { super::appr::BUILT_CLASSES.iter().position(|c| *c == use_).map_or(1.0, |i| min(1.0, crate::land::value::MAX_COVERAGE[i])) }
fn use_ix(use_: &str) -> usize { super::appr::BUILT_CLASSES.iter().position(|c| *c == use_).unwrap() }
fn start_plan(p: &super::devplan::Plan) -> super::streetread::StartPlan {
    super::streetread::StartPlan { yield_on_cost: p.yield_on_cost, exit_cap: p.exit_cap, months: p.months, sf: p.sf, tax_load_pct: p.tax_load_pct, upkeep: Some(p.upkeep) }
}
fn sort_num(v: &mut [f64]) { v.sort_by(|a, b| { let d = a - b; if d < 0.0 { std::cmp::Ordering::Less } else if d > 0.0 { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal } }); }

/// dev.ts redevelopmentBasis: what the site is worth as it stands, against the dirt cleared.
fn redevelopment_basis(s: &GameState, rec: &ParcelRecord, mk: &crate::land::market::Market) -> f64 {
    let e = &s.econ;
    let lp = super::value::LandPx::new(e, Some(mk));
    let grade = super::flats::grade_of(s, rec);
    let as_building = super::value::income_value_as_is(&lp, rec, e, grade, None);
    let kr = super::land::rec_of(rec, e).unwrap_or_else(|| panic!("devfeas: a lot the land kernel will not take"));
    let (psf, winner) = crate::land::land_read(&kr, &crate::land::Ctx::new(mk));
    if winner != 0 { return max(as_building, psf * rec.lotArea.0); }
    let cleared = psf * rec.lotArea.0 - if rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 { super::value::wreck_cost(rec.bldgArea.0, e.costIdx.0) } else { 0.0 };
    max(as_building, cleared)
}

/// dev.ts refreshDevelopmentFeasibility (bbls: the parcel table's keys).
pub fn refresh_development_feasibility(s: &mut GameState) {
    if s.econ.sitePencil.is_some() && s.month.0 % 12.0 != 0.0 { return; }
    super::lots::with_parcels(|p| {
        let keys: Vec<String> = p.0.iter().map(|(k, _)| k.clone()).collect();
        let n = keys.len();
        let mut scores: [Vec<f64>; 4] = Default::default();
        let mut hurdles: [Vec<f64>; 4] = Default::default();
        let mut infill_ratios: Vec<f64> = Vec::new();
        let own_money = s.rivals.iter().any(|r| r.failedM.is_none() && super::streetread::builds_without_bank(s, r));
        let mut chosen: HashSet<String> = HashSet::new();
        let mut x: u32 = crate::jsnum::to_uint32(s.seed.0) ^ 0x9e3779b1;
        let (mut land_count, mut redev_count) = (0usize, 0usize);
        let max_attempts = std::cmp::min(n * 3, (LAND_N + REDEV_N) * 24);
        let town = Town::new(s, p);
        if town.m.is_none() { panic!("devfeas: the land market cannot be read here"); }
        let mut attempt = 0;
        while attempt < max_attempts && (land_count < LAND_N || redev_count < REDEV_N) {
            attempt += 1;
            x = x.wrapping_mul(1664525).wrapping_add(1013904223);
            let bbl = &keys[(x as usize) % n];
            if chosen.contains(bbl) { continue; }
            if s.holdings.get(bbl).is_some() || s.developments.get(bbl).is_some() || s.cityJobs.iter().flatten().any(|j| &j.bbl == bbl) { continue; }
            if s.civicLand.as_ref().is_some_and(|c| c.get(bbl).is_some()) { continue; }
            let Some(rec) = town.rec(s, bbl) else { continue };
            if rec.lotArea.0 < 1_500.0 || s.rivals.iter().any(|r| r.bbls.iter().any(|b| b == bbl)) { continue; }
            let kr = super::land::rec_of(&rec, &s.econ).unwrap_or_else(|| panic!("devfeas: a lot the land kernel will not take"));
            let infill = crate::land::value::physical_max_floors(rec.lotArea.0 * 0.62, kr.lot_front, kr.lot_depth);
            if rec.class == AssetClass::Land {
                if land_count >= LAND_N { continue; }
                chosen.insert(bbl.clone());
                land_count += 1;
                for (ui, use_) in BUILT_CLASSES.iter().enumerate() {
                    let plate = coverage_of(use_);
                    let legal = crate::land::max_floors_for(&kr, plate, use_ix(use_));
                    let floors = max(2.0, min(infill, legal));
                    if legal > 0.0 { infill_ratios.push(max(0.05, min(1.0, floors / legal))); }
                    let mut best: Option<f64> = None;
                    let mut h = f64::NEG_INFINITY;
                    for fl in floor_ladder(use_, floors) {
                        let Some(u) = super::devplan::underwrite_development(s, p, bbl, use_, fl, plate, None, 0.0) else { continue };
                        if !u.financeable && !own_money { continue; }
                        let hi = super::streetread::street_read(s, &town, &start_plan(&u.plan), use_, u.financeable, false, None).0;
                        if hi > h { h = hi; best = Some(hi); }
                    }
                    if best.is_some() {
                        if h >= 1.0 { scores[ui].push(min(3.0, pow(h, 1.2))); }
                        hurdles[ui].push(h);
                    }
                }
                continue;
            }
            if redev_count >= REDEV_N { continue; }
            if rec.bldgArea.0 == 0.0 || rec.bldgArea.0.is_nan() { continue; }
            let lead = rec.class.as_str();
            let target_sf = rec.lotArea.0 * coverage_of(lead) * infill;
            if target_sf < rec.bldgArea.0 * 1.12 { continue; }
            chosen.insert(bbl.clone());
            redev_count += 1;
            let opp = redevelopment_basis(s, &rec, town.m.as_ref().unwrap());
            for (ui, use_) in BUILT_CLASSES.iter().enumerate() {
                let plate = coverage_of(use_);
                let floors = min(infill, crate::land::max_floors_for(&kr, plate, use_ix(use_)));
                let mut best = 0.0;
                let mut best_h = f64::NEG_INFINITY;
                for fl in floor_ladder(use_, floors) {
                    if rec.lotArea.0 * plate * fl < rec.bldgArea.0 * 1.08 { continue; }
                    let u = super::devplan::underwrite_development(s, p, bbl, use_, fl, plate, Some(opp), 0.0);
                    if let Some(u) = &u { if u.clears && u.appetite > best { best = u.appetite; } }
                    if let Some(u) = u.filter(|u| u.financeable || own_money) {
                        best_h = max(best_h, super::streetread::street_read(s, &town, &start_plan(&u.plan), use_, u.financeable, false, None).0);
                    }
                }
                if best > 0.0 { scores[ui].push(best); }
                if best_h.is_finite() { hurdles[ui].push(best_h); }
            }
        }
        let mut pencil = JsMap::new();
        for k in BUILT_CLASSES { pencil.set(k, JsNum(0.0)); }
        if infill_ratios.len() >= 8 {
            sort_num(&mut infill_ratios);
            s.econ.infillShare = Some(JsNum(fixed(infill_ratios[infill_ratios.len() / 2], 4)));
        }
        let mut sh = s.econ.siteHurdle.take().unwrap_or_default();
        for (ui, use_) in BUILT_CLASSES.iter().enumerate() {
            let xs = &mut scores[ui];
            sort_num(xs);
            let at = if xs.is_empty() { 0 } else { (((xs.len() - 1) as f64) * (36.0 / 37.0)).floor() as usize };
            pencil.set(use_, JsNum(xs.get(at).copied().unwrap_or(0.0)));
            let hs = &mut hurdles[ui];
            sort_num(hs);
            if hs.len() >= 4 { sh.set(use_, JsNum(fixed(hs[(((hs.len() - 1) as f64) * (36.0 / 37.0)).floor() as usize], 4))); } else { sh.remove(use_); }
        }
        s.econ.sitePencil = Some(pencil);
        s.econ.siteHurdle = Some(sh);
    });
}
