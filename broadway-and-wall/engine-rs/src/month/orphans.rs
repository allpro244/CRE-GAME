//! THE FRAME NOBODY OWNS (rivals.ts `frameBid`, `orphanToTape`, `rescueOrphan`; RUST_PORT_PLAN.md phase 3 item 5).
//! A sponsor that dies mid-job leaves a part-built building; the receiver lists it at what the room's builders
//! would pay for it (each builder's number is the finished building at its own margin less the cost to finish),
//! and relists it, cheaper, every two years it does not sell.
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::JsNum;

const LISTING_TERM_M: f64 = 6.0;

fn use_ix(u: &str) -> usize { super::appr::BUILT_CLASSES.iter().position(|c| *c == u).unwrap_or(crate::land::MIXED) }

/// The finished building as the street values it, as if vacant, at the job's use, floors and plate (the pro forma
/// every scheme runs): (value, the exit yield, the tax load, the income forgone while it lets, its upkeep).
fn frame_finished(s: &GameState, j: &GameStateCityJobsItem, rec: &ParcelRecord, mk: &crate::land::market::Market) -> Option<(f64, f64, f64, f64, super::firmplans::Upkeep)> {
    let kr = super::land::rec_of(rec, &s.econ)?;
    let floors = max(1.0, if j.floors.0 != 0.0 && !j.floors.0.is_nan() { j.floors.0 } else { 1.0 });
    let coverage = min(1.0, j.sf.0 / max(1.0, rec.lotArea.0 * floors));
    let far = max(max(rec.farMaxComm.0, rec.farMaxRes.0), 2.0);
    let sc = crate::land::Scheme { use_: use_ix(&j.r#use), floors, coverage, envelope_far: far, product: None, cost_mult: 1.0, lead_m: 0.0 };
    let ext = crate::land::Ext { spec: Some(j.spec.map_or(0.5, |v| v.0)), ..Default::default() };
    // a mixed job is the street's mixed stack (proforma.ts devMix("mixed"): MIXED_STACK, in its key order)
    let desk = if sc.use_ == crate::land::MIXED {
        let mut mix = crate::land::value::Mix::empty();
        mix.set(crate::land::market::RETAIL, 0.15); mix.set(crate::land::market::OFFICE, 0.45); mix.set(crate::land::market::MULTIFAMILY, 0.40);
        crate::land::Desk { mix: Some(mix), ..Default::default() }
    } else { crate::land::Desk::default() };
    let pf = crate::land::pro_forma_ext(&kr, &crate::land::Ctx::new(mk), &sc, &desk, &ext)?;
    if !(pf.exit_yield_pct > 0.0) { return None; }
    let (lease_share, load, loc_g, _) = super::land::scheme_upkeep(&s.econ, &super::land::as_built(rec, &pf.built), pf.stab_noi, s.month.0);
    Some((pf.stab_noi / (pf.exit_yield_pct / 100.0), pf.exit_yield_pct / 100.0, (pf.exit_yield_pct - pf.exit_cap) / 100.0, pf.lease_up_forgone,
        super::firmplans::Upkeep { lease_share, load, loc_g }))
}

/// rivals.ts frameBid: what a builder would pay for somebody else's half-built frame; 0 when finishing it does not pay.
pub fn frame_bid(s: &GameState, r: &Rival, j: &GameStateCityJobsItem, rec: &ParcelRecord, mk: &crate::land::market::Market) -> f64 {
    if !super::streetread::box_builds(s, r, &j.r#use) { return 0.0; }
    let Some((value, exit_yield, tax, forgone, up)) = frame_finished(s, j, rec, mk) else { return 0.0 };
    let to_finish = max(0.0, j.cost.map_or(0.0, |v| v.0) - j.spent.map_or(0.0, |v| v.0));
    let left = max(0.0, j.deliverM.0 - s.month.0);
    let m = super::mind::mind_of(s, r);
    let margin = super::firmplans::margin_at(s, r, &m, super::firmplans::asset_rate(s, r, &m), &j.r#use, left / 12.0, exit_yield, tax, &up);
    max(0.0, value / (1.0 + margin) - to_finish - forgone)
}

/// rivals.ts orphanToTape: each orphaned frame not listed in the last two years goes on the tape at the room's
/// second-best number (the best where only one would bid), never under the dirt.
pub fn orphan_to_tape(s: &mut GameState) {
    let Some(mk) = super::land::market_of(&s.econ) else { return };
    super::lots::with_parcels(|p| {
        let n = s.cityJobs.as_ref().map_or(0, |v| v.len());
        for ji in 0..n {
            let j = s.cityJobs.as_ref().unwrap()[ji].clone();
            if j.orphaned != Some(true) { continue; }
            if j.listedM.is_some_and(|m| s.month.0 - m.0 < 24.0) { continue; }
            let mut snap = super::lots::TownSnap::new(s, p);
            let Some(rec) = super::lots::resolve_rec(p, s, &mut snap, &j.bbl) else { continue };
            if s.holdings.get(&j.bbl).is_some() || s.listings.iter().any(|l| l.bbl == j.bbl) { continue; }
            let sunk = j.spent.map_or(0.0, |v| v.0);
            let progress = min(0.95, sunk / max(1.0, j.cost.map_or(1.0, |v| v.0)));
            let mut bids: Vec<f64> = s.rivals.iter()
                .filter(|r| r.failedM.is_none() && j.firmId.as_deref() != Some(r.id.as_str()) && !r.stressMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan())
                    && super::mind::mind_of(s, r).build != BuildMode::None)
                .map(|r| frame_bid(s, r, &j, &rec, &mk)).filter(|b| *b > 0.0).collect();
            bids.sort_by(|a, b| b.partial_cmp(a).unwrap());
            let dirt = super::value::LandPx::new(&s.econ, Some(&mk)).value(&rec);
            let ask = round(max(dirt, bids.get(1).or(bids.first()).copied().unwrap_or(0.0)) / 1000.0) * 1000.0;
            if !(ask > 0.0) { continue; }
            let relist = j.listedM.is_some();
            let month = s.month.0;
            s.cityJobs.as_mut().unwrap()[ji].listedM = Some(JsNum(month));
            let mut hb = serde_json::json!({ "use": j.r#use, "sf": j.sf.0, "floors": j.floors.0, "progress": progress, "costToComplete": max(0.0, j.cost.map_or(0.0, |v| v.0) - sunk) });
            if let Some(g) = j.gcBid { hb["gcBid"] = serde_json::json!(g.0); }
            let li: Listing = serde_json::from_value(serde_json::json!({
                "bbl": j.bbl, "ask": ask, "listedM": month, "expiresM": month + LISTING_TERM_M, "distress": true,
                "reserve": min(ask, round(dirt / 1000.0) * 1000.0), "halfBuilt": hb,
            })).expect("orphanToTape: the receiver's listing");
            s.listings.push(li);
            let money = super::demand::money;
            let text = if relist { format!("Stalled project relisted · {} · {}. No buyer last time.", rec.address, money(ask)) }
                else { format!("Receiver sale · {} · {}% complete, {} for the site and frame.", rec.address, crate::fmt::to_fixed(progress * 100.0, 0), money(ask)) };
            s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::from_js("event").unwrap(), text, bbl: None, why: None, lease: None });
        }
    });
}
