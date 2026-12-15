//! THE PLAYER'S LISTINGS AND SALES (actions.ts tickSales and what it calls; RUST_PORT_PLAN.md phase 3).
//!
//! So far: the holdout. An assembler that owns lots around your deed prices the site your deed completes
//! (actions.ts holdoutAssembler, assemblageGain).
use crate::state::types::*;
use crate::state::JsMap;
use super::lots::{self, TownSnap};
use super::value::LandPx;

/// `adjacency?.[bbl] ?? []` (state::ADJACENCY; none when the city has none, as TS's null).
pub fn neighbours(bbl: &str) -> Vec<String> {
    crate::state::ADJACENCY.with(|a| a.borrow().as_ref().and_then(|m| m.get(bbl)).cloned().unwrap_or_default())
}

/// actions.ts assemblageGain: the block with the holdout in it, cleared, on the firm's own plans, less the
/// demolition of every building on it, less its own number as owner on each lot it already holds there.
pub fn assemblage_gain(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, ri: usize, rec: &ParcelRecord) -> f64 {
    let nbrs = neighbours(&rec.bbl);
    let mut lot = rec.lotArea.0;
    let mut demo = if rec.bldgArea.0 > 0.0 { super::value::wreck_cost(rec.bldgArea.0, s.econ.costIdx.0) } else { 0.0 };
    // the lots it holds there, and each building's view at the market's appraisal (read first: plans.ts
    // planValues builds it when handed none, and the player's own deed reads the state mutably)
    let mut held_lots: Vec<(String, ParcelRecord, Option<super::dealview::DealView>)> = Vec::new();
    let bbls = s.rivals[ri].bbls.clone();
    for b in &bbls {
        if !nbrs.contains(b) { continue; }
        let Some(pr) = lots::resolve_rec(p, s, snap, b) else { continue };
        let v = super::firmdeals::default_view(s, p, &pr, false);
        held_lots.push((b.clone(), pr, v));
    }
    let st: &GameState = s;
    let r = &st.rivals[ri];
    let m = super::land::market_of(&st.econ);
    let lp = LandPx::new(&st.econ, m.as_ref());
    let snap_c = std::cell::RefCell::new(&mut *snap);
    let recs = |b: &str| lots::resolve_rec(p, st, &mut **snap_c.borrow_mut(), b);
    let mut held = 0.0;
    for (b, pr, v) in &held_lots {
        lot += pr.lotArea.0;
        if pr.bldgArea.0 > 0.0 { demo += super::value::wreck_cost(pr.bldgArea.0, st.econ.costIdx.0); }
        let o = super::firmplans::PlanOpts { owner: true, income: false, held_m: Some(super::seller::deed_held_m(st, r, b)), end_m: super::team::deed_end_m(st, r, b), exit_px: None };
        let lt = m.as_ref().and_then(|mk| super::firmplans::lot_of(st, pr, mk));
        held += super::firmplans::firm_limit(st, &lp, &recs, r, pr, v.as_ref(), &o, lt.as_ref()).map_or(0.0, |l| l.max);
    }
    let mut block = rec.clone();
    block.class = AssetClass::Land;
    block.bldgArea = crate::state::JsNum(0.0);
    block.lotArea = crate::state::JsNum(lot);
    let lt = m.as_ref().and_then(|mk| super::firmplans::lot_of(st, &block, mk));
    let whole = super::firmplans::firm_limit(st, &lp, &recs, r, &block, None, &super::firmplans::PlanOpts::default(), lt.as_ref()).map_or(0.0, |l| l.max);
    whole - demo - held
}

/// actions.ts holdoutAssembler: the living assembler (its plans assemble or redevelop) that owns a lot next to
/// yours and whose assemblage gain is largest (ties by id): (its index, the lots it owns there, the gain).
pub fn holdout_assembler(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, rec: &ParcelRecord, bbl: &str, skip: &[String]) -> Option<(usize, f64, f64)> {
    let nbrs = neighbours(bbl);
    if nbrs.is_empty() { return None; }
    let mut best: Option<(usize, f64, f64)> = None;
    for ri in 0..s.rivals.len() {
        let r = &s.rivals[ri];
        if r.failedM.is_some() { continue; }
        if r.stressMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) || skip.contains(&r.id) { continue; }
        let plans = super::mind::mind_of(s, r).r#box.plans;
        if !plans.iter().any(|k| matches!(k, PlanKind::Assemble | PlanKind::Redevelop)) { continue; }
        let n = s.rivals[ri].bbls.iter().filter(|b| nbrs.contains(b)).count() as f64;
        if n < 1.0 { continue; }
        let gain = assemblage_gain(s, p, snap, ri, rec);
        if !(gain > 0.0) { continue; }
        let better = match best { None => true, Some((bi, _, bg)) => gain > bg || (gain == bg && s.rivals[ri].id < s.rivals[bi].id) };
        if better { best = Some((ri, n, gain)); }
    }
    best
}
