//! plans.ts sellerReadOf: the seller's own read of what the market pays for a building (ρ), from the firm's own
//! comps and income, or a holder's through its shop; the roll the owner holds where nothing is on the table yet
//! (leasing.ts ownerDisclosure), and ownReadOf on it.

use crate::jsnum::max;
use crate::state::types::{AssetClass, GameState, ParcelRecord, Rival};
use crate::state::JsMap;
use super::holding::{self, Disclosure};
use super::value::{self, LandPx};
use super::{appraise, dealview, firmplans, mark, tables as T};

fn cond_grade(idx: f64) -> &'static str {
    for &(g, lo) in T::COND_BANDS { if idx >= lo { return g; } }
    "obsolete"
}

fn owner_idx(s: &GameState, bbl: &str) -> Option<usize> { crate::state::firm_of(&s.rivals, bbl) }

/// plans.ts ownReadOf: a party's read of a building at `p_ref` (land at its land value; with no reference price,
/// the building's stabilised income at the party's own cap read), or its site where a builder would pay more.
#[allow(clippy::too_many_arguments)]
pub fn own_read_of(s: &GameState, lp: &LandPx, r: &Rival, rec: &ParcelRecord, bbl: &str, p_ref: f64, cond: Option<&'static str>, cond_idx: Option<f64>, own: Option<Disclosure>) -> f64 {
    let land = lp.value(rec);
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { return land; }
    let ground = appraise::ground_on(s, rec);
    let mut rf = p_ref;
    if !(rf > 0.0) {
        let c = cond.unwrap_or_else(|| cond_grade(holding::deed_idx(s, rec)));
        let q = cond_idx.unwrap_or_else(|| holding::cond_idx_for_grade(s, rec, Some(c)));
        rf = value::noi_yr(rec, &s.econ, c, true, Some(q))
            / max(0.01, firmplans::own_cap_read(s, &r.id, Some(&r.name), rec, rec.class.as_str(), q) + value::tax_rate(&s.econ) * value::tax_borne_share(rec)) - ground.pv;
    }
    let v = if rf > 0.0 { dealview::deal_view_own(s, lp, rec, bbl, rf, cond, cond_idx, false, false, own, true, false) } else { None };
    let own = firmplans::own_read(s, r, rec, v.as_ref());
    match &v { Some(v) => super::seller::seller_read(s, lp, rec, v, own), None if ground.pv > 0.0 => own, None => value::read_with_site(lp, rec, &s.econ, 0.0, own) }
}

/// plans.ts sellerReadOf.
#[allow(clippy::too_many_arguments)]
pub fn seller_read_of(s: &GameState, lp: &LandPx, _p: &JsMap<ParcelRecord>, rec: &ParcelRecord, bbl: &str, p_ref: f64, holder: Option<&str>) -> f64 {
    let firm = owner_idx(s, bbl).map(|i| &s.rivals[i]);
    let reader;
    let who = match firm { Some(f) => f, None => { reader = firmplans::street_reader(&holder.map_or_else(|| "street".to_string(), |h| format!("holder:{h}")), None); &reader } };
    let li = s.listings.iter().find(|l| l.bbl == bbl);
    let vessel;
    let own = if holding::disclosure_for(s, bbl).is_some() { None } else if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { None } else {
        let grade = firm.map(|f| mark::asset_grade(s, f, rec));
        let q = firm.map(|f| mark::deed_cond_idx(s, f, rec));
        vessel = appraise::conveyed_vessel(s, rec, false, grade);
        appraise::owner_disclosure(rec, &vessel, q)
    };
    let cond = li.and_then(|l| l.cond.map(|c| c.as_str())).or_else(|| own.as_ref().and_then(|d| d.cond));
    let cond_idx = li.and_then(|l| l.condIdx.map(|v| v.0)).or_else(|| own.as_ref().and_then(|d| d.cond_idx));
    let read = own_read_of(s, lp, who, rec, bbl, p_ref, cond, cond_idx, own);
    // (an owner that need not sell goes by last year's market)
    let forced = li.is_some_and(|l| l.distress == Some(true) || l.receiverFor.is_some());
    if forced || rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { read } else { read * dealview::owners_late(&s.econ, rec.class.as_str()) }
}
