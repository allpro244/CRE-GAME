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
use super::{appraise, appr, dealview, land, lots, rent, stamps};

const GRADES: [&str; 3] = ["worn", "standard", "good"];
fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }
fn built(rec: &ParcelRecord) -> bool { rec.class != AssetClass::Land && truthy(rec.bldgArea.0) }
fn own<'a>(r: &'a Rival, bbl: &str) -> Option<&'a RivalCondEntry> { r.cond.as_ref().and_then(|c| c.get(bbl)) }

/// assetGrade: a building with a record of its own is graded on that record as it stands today (deedCondIdx), so the
/// word and the index are one condition; with none, its age's grade notched by the firm's care.
pub fn asset_grade(s: &GameState, r: &Rival, rec: &ParcelRecord) -> &'static str {
    if own(r, &rec.bbl).is_some() { return holding::cond_grade(deed_cond_idx(s, r, rec)); }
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
    rent::initial_cond_idx(rec, s.month.0, Some(asset_grade(s, r, rec)))
}
/// deedCondIdx of the firm that holds the deed (None: no firm does). A failed firm's stands until the deed leaves it.
pub fn firm_cond_idx(s: &GameState, rec: &ParcelRecord) -> Option<f64> {
    Some(deed_cond_idx(s, &s.rivals[crate::state::firm_of(&s.rivals, &rec.bbl)?], rec))
}
/// The condition a building is offered and sold in: its grade and its index. One with a record, its firm's or the
/// street's, goes as the record stands. One with none is read from its age, and a distressed owner's is worse than its
/// age says by the repairs it put off. That tenth is real damage and the buyer takes it over, so it is not taken off a
/// record: a firm's falls by the upkeep it does not pay for (assetmgmt.rs), and would lose a tenth more at each forced sale.
pub fn offer_cond(s: &GameState, rec: &ParcelRecord, distress: bool, grade: Option<&'static str>) -> (&'static str, f64) {
    let firm = crate::state::firm_of(&s.rivals, &rec.bbl).map(|i| &s.rivals[i]);
    let (word, q, recorded) = match (firm, grade) {
        (Some(r), _) => (asset_grade(s, r, rec), deed_cond_idx(s, r, rec), own(r, &rec.bbl).is_some()),
        (None, Some(g)) => (g, rent::initial_cond_idx(rec, s.month.0, Some(g)), false),
        (None, None) => {
            let q = stamps::street_cond_idx_at(s, rec);
            (holding::cond_grade(q), q, s.deedCond.as_ref().is_some_and(|c| c.get(&rec.bbl).is_some()))
        }
    };
    if recorded || !distress { return (word, q); }
    let q = min(q, max(0.30, q - 0.10));
    (holding::cond_grade(q), q)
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
/// bookAppraisal, and the assetValue under it (assessedValue's, before the sales' evidence), struck on the way.
fn book_appraisal(s: &GameState, lp: &LandPx, rec: &ParcelRecord, cond: &'static str) -> (f64, f64) {
    if !built(rec) { let v = value::asset_value(lp, rec, &s.econ, cond, None); return (v, v); }
    // the deed conveyed at `cond` with no distress is assessed at `cond`: the vessel's `assessed` is that assetValue
    let (v, vessel) = appraise::conveyed_deed(s, lp, rec, false, Some(cond));
    (v * market_adj(s, rec), vessel.assessed.unwrap_or(f64::NAN))
}
/// A mark's key: the deed's class, area and grade.
fn mark_key(rec: &ParcelRecord, cond: &str) -> String { format!("{}|{}|{}", rec.class.as_str(), crate::fmt::number_to_string(rec.bldgArea.0), cond) }
/// `k == mark_key(rec, cond)` without writing the key out: a whole area is read off its digits, any other is written.
fn has_key(k: &str, rec: &ParcelRecord, cond: &str) -> bool {
    let area = k.strip_prefix(rec.class.as_str()).and_then(|k| k.strip_prefix('|')).and_then(|k| k.strip_suffix(cond)).and_then(|k| k.strip_suffix('|'));
    let a = rec.bldgArea.0;
    let same = area.is_some_and(|area| {
        if !(a >= 0.0 && a < 9e15 && a.fract() == 0.0) { return area == crate::fmt::number_to_string(a); }
        let mut n = a as u64;
        for (left, c) in area.bytes().enumerate().rev() {
            if c != b'0' + (n % 10) as u8 { return false; }
            n /= 10;
            if n == 0 { return left == 0; }
        }
        false
    });
    debug_assert_eq!(same, k == mark_key(rec, cond));
    same
}
/// The deed's value on the firm's book: its last appraisal while its key stands (never `fresh`), else a new one, with
/// the assetValue a new one struck.
fn book_value(s: &GameState, lp: &LandPx, r: &Rival, rec: &ParcelRecord, cond: &'static str, fresh: bool) -> (f64, Option<f64>) {
    let held = if fresh { None } else { r.marks.as_ref().and_then(|m| m.get(&rec.bbl)).filter(|h| has_key(&h.k, rec, cond)).map(|h| h.v.0) };
    match held { Some(v) => (v, None), None => { let (v, a) = book_appraisal(s, lp, rec, cond); (v, Some(a)) } }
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
/// One deed's mark: value, contract income, what arrived (None: the income), occupancy (None for dirt).
pub struct MarkOut { pub v: f64, pub noi: f64, pub cash: Option<f64>, pub occ: Option<f64> }
/// markAsset (markAssetNow; the window's memo gives the same answer)
pub fn mark_asset(s: &GameState, lp: &LandPx, r: &Rival, rec: &ParcelRecord, fresh: bool) -> MarkOut {
    let e = &s.econ;
    let cond = asset_grade(s, r, rec);
    let (v, struck) = book_value(s, lp, r, rec, cond, fresh);
    if rec.class == AssetClass::Land || !truthy(rec.bldgArea.0) {
        let noi = if site_at_work(s, &rec.bbl) { value::lot_statement_noi_at(&s.econ, lp, rec, true) } else { value::lot_statement_noi_at(&s.econ, lp, rec, false) };
        return MarkOut { v, noi, cash: None, occ: None };
    }
    // assessedValue, on the assetValue the appraisal has just struck where there was one
    let assessed = struck.unwrap_or_else(|| value::asset_value(lp, rec, e, cond, None)) * market_adj(s, rec);
    debug_assert_eq!(assessed.to_bits(), assessed_value(s, lp, rec, cond).to_bits());
    // streetVessel: the roll in the building, the flats at the block's own occupancy
    let street = e.streetRolls.as_ref().and_then(|m| m.get(&rec.bbl));
    let flats = e.flatRolls.as_ref().and_then(|m| m.get(&rec.bbl));
    if built(rec) && (street.is_some() || flats.is_some()) && rec.bldgArea.0 > 0.0 {
        const NONE: &[crate::state::types::Tenant] = &[];
        let mut vh = HoldView {
            tenants: street.map_or(NONE, |st| &st.t[..]), condition: cond, cond_idx: Some(deed_cond_idx(s, r, rec)), occ: None, res_rent_psf: None,
            service: None, stance: None, stance_by: None, landmarked: false, assessed: Some(assessed), cost_basis: 0.0, tax_abate: None,
            systems_done: false, ground_rent_out: None, renovating_until: None, ground_leased: false, delivered_m: None, program: None, gro: None, parts: None, res_free: None,
        };
        if lots::mix_of(rec).iter().any(|(k, sh)| k == "multifamily" && *sh > 0.0) {
            vh.occ = Some(rent::use_occupancy(rec, e, "multifamily", false));
            vh.res_rent_psf = Some(holding::flats_mark_psf(rec, e, &vh));
        }
        let m = s.month.0;
        return MarkOut { v, noi: holding::contract_noi_yr(rec, e, &vh, m), cash: Some(holding::holding_noi_yr(rec, e, &vh, m)), occ: Some(holding::physical_occ(rec, &vh)) };
    }
    let (actual, ratio) = off_roll(s, r, rec);
    MarkOut { v: v * (0.42 + 0.58 * ratio), noi: dealview::noi_after_tax_yr(rec, e, cond, assessed) * ratio, cash: None, occ: Some(actual) }
}
/// A building with no roll on record: its occupancy (the market's, moved by the firm's own), and that over the market's.
fn off_roll(s: &GameState, r: &Rival, rec: &ParcelRecord) -> (f64, f64) {
    let book_mkt = max(0.35, r.mktOcc.map_or(0.88, |v| v.0));
    let local_mkt = max(0.20, value::occupancy(rec, &s.econ));
    let actual = max(0.15, min(0.995, local_mkt + r.occ.map_or(book_mkt, |v| v.0) - book_mkt));
    (actual, max(0.35, min(1.2, actual / local_mkt)))
}
/// mark_asset(..).v alone, for a reader that takes no income: no assessment or statement is struck for it.
pub fn mark_value(s: &GameState, lp: &LandPx, r: &Rival, rec: &ParcelRecord, fresh: bool) -> f64 {
    let e = &s.econ;
    let v = book_value(s, lp, r, rec, asset_grade(s, r, rec), fresh).0;
    let on_roll = e.streetRolls.as_ref().is_some_and(|m| m.get(&rec.bbl).is_some()) || e.flatRolls.as_ref().is_some_and(|m| m.get(&rec.bbl).is_some());
    let v = if !built(rec) || (on_roll && rec.bldgArea.0 > 0.0) { v } else { v * (0.42 + 0.58 * off_roll(s, r, rec).1) };
    debug_assert_eq!(v.to_bits(), mark_asset(s, lp, r, rec, fresh).v.to_bits());
    v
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
    // every deed is read, on one state, so the marks are shared out; the sums run in the book's order
    let marks = super::lanes::read(s, lp, recs, r.bbls.len(), 2, |lp, recs, i| recs(&r.bbls[i]).map(|rec| (mark_asset(s, lp, r, &rec, false), built(&rec))));
    for (b, m) in r.bbls.iter().zip(marks) {
        let Some((a, built)) = m else { continue };
        let c = a.cash.unwrap_or(a.noi);
        by.push((b.clone(), a.v, a.noi, c));
        aum += a.v; noi += a.noi; cash += c;
        if !built { land_v += a.v; }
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
        let snap = std::cell::RefCell::new(lots::TownSnap::new(st, parcels));
        let m = land::market_of(&st.econ);
        let lp = LandPx::new(&st.econ, m.as_ref());
        let recs = |b: &str| lots::resolve_rec(parcels, st, &mut snap.borrow_mut(), b);
        // every deed on every book is read, on one state: shared out, and put back on the books in their order
        let deeds: Vec<(&Rival, &String)> = st.rivals.iter().flat_map(|r| r.bbls.iter().map(move |b| (r, b))).collect();
        let mut marks = super::lanes::read(st, &lp, &recs, deeds.len(), 8, |lp, recs, i| {
            let (r, bbl) = deeds[i];
            let rec = recs(bbl)?;
            let cond = asset_grade(st, r, &rec);
            let was = r.marks.as_ref().and_then(|m| m.get(bbl)).filter(|w| !jan && has_key(&w.k, &rec, cond)).cloned();
            Some(was.unwrap_or_else(|| RivalMarksEntry { v: JsNum(book_appraisal(st, lp, &rec, cond).0), m: st.month, k: mark_key(&rec, cond) }))
        }).into_iter();
        st.rivals.iter().map(|r| {
            let mut out = JsMap::new();
            for bbl in &r.bbls { if let Some(m) = marks.next().flatten() { out.set(bbl, m); } }
            out
        }).collect()
    };
    for (r, out) in s.rivals.iter_mut().zip(outs) { r.marks = Some(out); }
}
