//! THE MONTH'S TAPE (sim.ts refreshListings), piece by piece on the typed state:
//! `landSales` (the land tape: a private owner's dirt listed at its review when a
//! builder or a land fund would clear its reservation), with `deedBasisMonth`,
//! value.ts `ownerAskPsf` and rivals.ts `landFundBid`. Each is the TypeScript
//! function of the same name, line for line, its operations in the same order.
use std::cell::RefCell;
use std::collections::HashSet;
use crate::fmath::exp;
use crate::jsnum::{max, round};
use crate::land::Ctx;
use crate::state::types::{AssetClass, GameState, Listing, ParcelRecord};
use crate::state::{JsMap, JsNum};
use super::{bidder, firmplans, holderlife, land, lots, mind, owners, room, value};
use super::firmplans::BankerView;
use super::tables as T;

/// rivals.ts LISTING_TERM_M: a listing agreement's term.
const LISTING_TERM_M: f64 = super::firmops::LISTING_TERM;

fn truthy(x: Option<JsNum>) -> bool { x.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) }
fn mod12(x: f64) -> f64 { ((x % 12.0) + 12.0) % 12.0 }
fn owned_by_firm(s: &GameState, bbl: &str) -> bool { s.rivals.iter().any(|r| r.bbls.iter().any(|b| b == bbl)) }
/// demand.ts isCivicLand
pub fn is_civic_land(s: &GameState, bbl: &str) -> bool { s.civicLand.as_ref().is_some_and(|c| c.get(bbl).is_some()) }

/// sim.ts deedBasisMonth: the month the deed last traded, else its holder's basis month (holderLife.ts).
pub fn deed_basis_month(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str) -> Option<f64> {
    if let Some(t) = s.lastTradeM.as_ref().and_then(|m| m.get(bbl)) { return Some(t.0); }
    let h = owners::holder_of(s, p, snap, bbl)?;
    Some(holderlife::holder_basis_month(s, &h, bbl))
}

/// value.ts ownerAskPsf: what the owner believes its dirt is worth, $/sf.
pub fn owner_ask_psf(lp: &value::LandPx, rec: &ParcelRecord, s: &GameState) -> f64 {
    let e = &s.econ;
    let belief = match (e.landMkt, e.landBelief) { (Some(m), Some(b)) if m.0 != 0.0 && !m.0.is_nan() && b.0 != 0.0 && !b.0.is_nan() => b.0 / m.0, _ => 1.0 };
    lp.psf(rec) * belief * exp(0.15 * super::tenant::hash_normal(&rec.bbl))
}

/// rivals.ts landFundBid: the best a land fund on the street would pay to hold the lot (bankerHoldValue).
pub fn land_fund_bid(s: &GameState, recs: room::Recs, mk: Option<&crate::land::market::Market>, rec: &ParcelRecord) -> f64 {
    let mut best = 0.0;
    let lot = mk.and_then(|m| firmplans::lot_of(s, rec, m));
    for r in s.rivals.iter() {
        if r.failedM.is_some() { continue; }
        let m = mind::mind_of(s, r);
        let banker = m.r#box.land.as_str() == "to_bank";
        let builds = serde_json::to_value(m.build).unwrap().as_str() != Some("none");
        if !banker || builds || truthy(r.stressMs) { continue; }
        if !(r.cash.0 - room::contracted_equity(s, recs, r, None) > 0.0) { continue; }
        let b = bidder::bidder_of(s, r);
        let bv = BankerView { id: &r.id, lean: b.lean, eq_prem: b.eq_prem, ltv_cap: b.ltv_cap, file_spread: b.file_spread, own: None };
        let v = match lot.as_ref() { Some(l) => firmplans::hold_value_for(s, &bv, rec, l, false), None => f64::NAN };
        best = max(best, v);
    }
    best
}

/// sim.ts landSales: each private owner's vacant lot, at its review, comes to market when a builder's residual
/// wins its read (ripe) or a land fund would clear its reservation. `listed` is the tape as refreshListings left it.
pub fn land_sales(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let bbls: Vec<String> = p.keys().map(|k| k.to_string()).collect();
    let mut listed: HashSet<String> = s.listings.iter().map(|l| l.bbl.clone()).collect();
    let jobs: HashSet<String> = s.cityJobs.iter().flatten().filter(|j| !j.orphaned.unwrap_or(false)).map(|j| j.bbl.clone()).collect();
    let mut vacant: Vec<String> = Vec::new();
    for bbl in &bbls {
        if listed.contains(bbl) || s.holdings.get(bbl).is_some() || s.cityGroundLeases.as_ref().is_some_and(|g| g.get(bbl).is_some()) || is_civic_land(s, bbl) { continue; }
        if jobs.contains(bbl) { continue; }
        if owned_by_firm(s, bbl) { continue; }
        if let Some(t) = s.lastTradeM.as_ref().and_then(|m| m.get(bbl)) { if s.month.0 - t.0 < 24.0 { continue; } }
        let Some(rec) = lots::resolve_rec_only(p, s, bbl) else { continue };
        if rec.class != AssetClass::Land || !(rec.lotArea.0 > 0.0) { continue; }
        vacant.push(bbl.clone());
    }
    if vacant.is_empty() { return; }
    let mk = land::market_of(&s.econ);
    let mut puts: Vec<Listing> = Vec::new();
    {
        let st: &GameState = s;
        let snap = RefCell::new(lots::TownSnap::new(st, p));
        let lp = value::LandPx::new(&st.econ, mk.as_ref());
        let recs = |b: &str| lots::resolve_rec(p, st, &mut snap.borrow_mut(), b);
        for bbl in &vacant {
            let basis = { let mut sn = snap.borrow_mut(); deed_basis_month(st, p, &mut sn, bbl) };
            let Some(basis_m) = basis else { continue };
            if mod12(st.month.0 - basis_m) != 0.0 { continue; }
            let Some(rec) = recs(bbl) else { continue };
            let ripe = match (mk.as_ref(), land::rec_of(&rec, &st.econ)) {
                // landRead's winner is "builder" only where the lot is ripe, which needs a builder's residual over 0
                (Some(m), Some(kr)) => crate::land::land_read(&kr, &Ctx::new(m)).1 == 0,
                _ => false,
            };
            if !ripe {
                let reservation = max(lp.value(&rec), owner_ask_psf(&lp, &rec, st) * rec.lotArea.0);
                if !(reservation > 0.0) || land_fund_bid(st, &recs, mk.as_ref(), &rec) < reservation * (1.0 + T::BUY_CLOSING) { continue; }
            }
            // put
            let belief = owner_ask_psf(&lp, &rec, st) * rec.lotArea.0;
            let v = max(lp.value(&rec), belief);
            if !(v > 0.0) { continue; }
            let ask = round(v / 1000.0) * 1000.0;
            let li: Listing = serde_json::from_value(serde_json::json!({
                "bbl": bbl, "ask": JsNum(ask), "listedM": st.month, "expiresM": JsNum(st.month.0 + LISTING_TERM_M),
                "reserve": JsNum(round(belief / 1000.0) * 1000.0),
            })).expect("listing");
            puts.push(li);
        }
    }
    for li in puts { listed.insert(li.bbl.clone()); s.listings.push(li); }
}

