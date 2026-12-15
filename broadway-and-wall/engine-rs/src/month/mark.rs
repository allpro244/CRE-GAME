//! How a firm marks its book (rivals.ts markRival, markAsset): each deed at
//! its last appraisal (bookAppraisal: what the deed conveys, at the sales'
//! evidence), earning what its roll pays (leasing.ts streetVessel run through
//! the player's statement) or, with no roll on record, the market's occupancy
//! moved by the firm's own; dirt at its carry (or nothing, under a job); the
//! work in place at cost (wipOf). With the grade the firm keeps a building at
//! (assetGrade) and its condition index (deedCondIdx).
use crate::jsnum::{max, min};
use crate::state::types::{AssetClass, GameState, ParcelRecord, Rival, RivalCondEntry};
use super::holding::{self, HoldView};
use super::value::{self, LandPx};
use super::{appraise, appr, dealview, land, lots, rent};

const GRADES: [&str; 3] = ["worn", "standard", "good"];
fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }
fn built(rec: &ParcelRecord) -> bool { rec.class != AssetClass::Land && truthy(rec.bldgArea.0) }
fn own<'a>(r: &'a Rival, bbl: &str) -> Option<&'a RivalCondEntry> { r.cond.as_ref().and_then(|c| c.get(bbl)) }

/// assetGrade: a repositioned building's own grade, else its age's notched by the firm's care.
pub fn asset_grade(r: &Rival, rec: &ParcelRecord) -> &'static str {
    if let Some(o) = own(r, &rec.bbl) { return o.grade.as_str(); }
    let base = holding::initial_condition(rec);
    let c = r.condIdx.map_or(0.8, |v| v.0);
    let notch = if c > 0.88 { 1.0 } else if c > 0.70 { 0.0 } else { -1.0 };
    let at = GRADES.iter().position(|g| *g == base).map_or(-1.0, |i| i as f64);
    GRADES[max(0.0, min(2.0, at + notch)) as usize]
}
/// deedCondIdx (condNow for a repositioned building)
pub fn deed_cond_idx(s: &GameState, r: &Rival, rec: &ParcelRecord) -> f64 {
    if let Some(o) = own(r, &rec.bbl) {
        return max(0.20, min(rent::cond_ceiling(rec, s.month.0), o.q.0 + r.condIdx.map_or(o.c0.0, |v| v.0) - o.c0.0));
    }
    rent::initial_cond_idx(rec, s.month.0, Some(asset_grade(r, rec)))
}
/// marketAdj: the appraisers' trailing read of the sales, by class (1 for dirt).
pub fn market_adj(s: &GameState, rec: &ParcelRecord) -> f64 {
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { return 1.0; }
    let k = rec.class.as_str();
    match s.apprLag.as_ref().and_then(|a| a.get(k)).map(|p| p.z.0) { Some(z) if z > 0.0 => z, _ => appr::sales_evidence(s, k) }
}
/// assessedValue
pub fn assessed_value(s: &GameState, lp: &LandPx, rec: &ParcelRecord, cond: &str) -> f64 {
    value::asset_value(lp, rec, &s.econ, cond, None) * market_adj(s, rec)
}
/// bookAppraisal
fn book_appraisal(s: &GameState, lp: &LandPx, rec: &ParcelRecord, cond: &'static str) -> f64 {
    if !built(rec) { return value::asset_value(lp, rec, &s.econ, cond, None); }
    appraise::conveyed_value(s, lp, rec, false, Some(cond)) * market_adj(s, rec)
}
/// value.ts siteAtWork: a job of the player's, or a firm's started, on the lot.
pub fn site_at_work(s: &GameState, bbl: &str) -> bool {
    if s.developments.get(bbl).is_some() { return true; }
    let Some(jobs) = s.cityJobs.as_ref() else { return false };
    let mut at = f64::INFINITY;
    let mut hit = false;
    for j in jobs { if j.bbl == bbl { hit = true; at = at.min(j.startM.0); } }
    hit && at <= s.month.0
}
/// lotStatementYr(...).noi: the car park (none on a site at work) less the carry.
pub fn lot_noi_yr(s: &GameState, lp: &LandPx, rec: &ParcelRecord, site: bool) -> f64 {
    let m = land::market_of(&s.econ);
    let park = if site { 0.0 } else {
        match (&m, land::rec_of(rec, &s.econ)) { (Some(m), Some(r)) => crate::land::value::interim_use_psf_yr(&r, m) * rec.lotArea.0, _ => f64::NAN }
    };
    let carry = lp.value(rec) * (value::tax_rate(&s.econ) + crate::land::value::IDLE_LAND_INS);
    park - carry
}
/// One deed's mark: value, contract income, what arrived (None: the income), occupancy (None for dirt).
pub struct MarkOut { pub v: f64, pub noi: f64, pub cash: Option<f64>, pub occ: Option<f64> }
/// markAsset (markAssetNow; the window's memo gives the same answer)
pub fn mark_asset(s: &GameState, lp: &LandPx, r: &Rival, rec: &ParcelRecord, fresh: bool) -> MarkOut {
    let e = &s.econ;
    let cond = asset_grade(r, rec);
    let key = format!("{}|{}|{}", rec.class.as_str(), crate::fmt::number_to_string(rec.bldgArea.0), cond);
    let held = if fresh { None } else { r.marks.as_ref().and_then(|m| m.get(&rec.bbl)).filter(|h| h.k == key).map(|h| h.v.0) };
    let v = held.unwrap_or_else(|| book_appraisal(s, lp, rec, cond));
    if rec.class == AssetClass::Land || !truthy(rec.bldgArea.0) {
        let noi = if site_at_work(s, &rec.bbl) { lot_noi_yr(s, lp, rec, true) } else { lot_noi_yr(s, lp, rec, false) };
        return MarkOut { v, noi, cash: None, occ: None };
    }
    let assessed = assessed_value(s, lp, rec, cond);
    // streetVessel: the roll in the building, the flats at the block's own occupancy
    let street = e.streetRolls.as_ref().and_then(|m| m.get(&rec.bbl));
    let flats = e.flatRolls.as_ref().and_then(|m| m.get(&rec.bbl));
    if built(rec) && (street.is_some() || flats.is_some()) && rec.bldgArea.0 > 0.0 {
        const NONE: &[crate::state::types::Tenant] = &[];
        let mut vh = HoldView {
            tenants: street.map_or(NONE, |st| &st.t[..]), condition: cond, cond_idx: Some(deed_cond_idx(s, r, rec)), occ: None, res_rent_psf: None,
            service: None, stance: None, stance_by: None, landmarked: false, assessed: Some(assessed), cost_basis: 0.0, tax_abate: None,
            systems_done: false, ground_rent_out: None, renovating_until: None, ground_leased: false, delivered_m: None, program: false, gro: None, parts: None, res_free: None,
        };
        if lots::mix_of(rec).iter().any(|(k, sh)| k == "multifamily" && *sh > 0.0) {
            vh.occ = Some(rent::use_occupancy(rec, e, "multifamily", false));
            vh.res_rent_psf = Some(holding::flats_mark_psf(rec, e, &vh));
        }
        let m = s.month.0;
        return MarkOut { v, noi: holding::contract_noi_yr(rec, e, &vh, m), cash: Some(holding::holding_noi_yr(rec, e, &vh, m)), occ: Some(holding::physical_occ(rec, &vh)) };
    }
    let book_mkt = max(0.35, r.mktOcc.map_or(0.88, |v| v.0));
    let local_mkt = max(0.20, value::occupancy(rec, e));
    let actual = max(0.15, min(0.995, local_mkt + r.occ.map_or(book_mkt, |v| v.0) - book_mkt));
    let ratio = max(0.35, min(1.2, actual / local_mkt));
    MarkOut { v: v * (0.42 + 0.58 * ratio), noi: dealview::noi_after_tax_yr(rec, e, cond, assessed) * ratio, cash: None, occ: Some(actual) }
}
/// wipOf: work in place on the firm's jobs, at cost.
pub fn wip_of(s: &GameState, r: &Rival) -> f64 {
    let mut w = 0.0;
    for j in s.cityJobs.as_deref().unwrap_or(&[]) {
        if j.firmId.as_deref() == Some(r.id.as_str()) { w += max(0.0, j.spent.map_or(0.0, |v| v.0) - j.site.map_or(0.0, |v| v.0)); }
    }
    w
}
/// markRival's totals: aum, noi, cash, land and work in place, ltv.
pub struct BookMark { pub aum: f64, pub noi: f64, pub cash: f64, pub land_v: f64, pub ltv: f64, pub by: Vec<(String, f64, f64, f64)> }
pub fn mark_rival(s: &GameState, lp: &LandPx, recs: &dyn Fn(&str) -> Option<ParcelRecord>, r: &Rival) -> BookMark {
    let (mut aum, mut noi, mut cash, mut land_v) = (0.0, 0.0, 0.0, 0.0);
    let mut by = Vec::new();
    for b in &r.bbls {
        let Some(rec) = recs(b) else { continue };
        let a = mark_asset(s, lp, r, &rec, false);
        let c = a.cash.unwrap_or(a.noi);
        by.push((b.clone(), a.v, a.noi, c));
        aum += a.v; noi += a.noi; cash += c;
        if rec.class == AssetClass::Land || !truthy(rec.bldgArea.0) { land_v += a.v; }
    }
    let wip = wip_of(s, r);
    aum += wip; land_v += wip;
    let ltv = if aum > 0.0 { r.debt.0 / aum } else if r.debt.0 > 0.0 { 9.0 } else { 0.0 };
    BookMark { aum, noi, cash, land_v, ltv, by }
}

/// appraiseBooks: every firm's deeds appraised in January (bookAppraisal), and in
/// any month a deed's key (its class, area or grade) has moved since; the rest
/// keep last appraisal. Marks of deeds no longer held go.
pub fn appraise_books(s: &mut GameState, parcels: &crate::state::JsMap<ParcelRecord>) {
    use crate::state::types::RivalMarksEntry;
    use crate::state::{JsMap, JsNum};
    let jan = s.month.0 % 12.0 == 0.0;
    let outs: Vec<JsMap<RivalMarksEntry>> = {
        let st: &GameState = s;
        let mut snap = lots::TownSnap::new(st, parcels);
        let m = land::market_of(&st.econ);
        let lp = LandPx::new(&st.econ, m.as_ref());
        st.rivals.iter().map(|r| {
            let mut out = JsMap::new();
            for bbl in &r.bbls {
                let Some(rec) = lots::resolve_rec(parcels, st, &mut snap, bbl) else { continue };
                let cond = asset_grade(r, &rec);
                let k = format!("{}|{}|{}", rec.class.as_str(), crate::fmt::number_to_string(rec.bldgArea.0), cond);
                let was = r.marks.as_ref().and_then(|m| m.get(bbl)).filter(|w| !jan && w.k == k).cloned();
                out.set(bbl, was.unwrap_or_else(|| RivalMarksEntry { v: JsNum(book_appraisal(st, &lp, &rec, cond)), m: st.month, k }));
            }
            out
        }).collect()
    };
    for (r, out) in s.rivals.iter_mut().zip(outs) { r.marks = Some(out); }
}
