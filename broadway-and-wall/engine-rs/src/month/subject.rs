//! The building's own rent, read from its own leases (subjectRent.ts): each new
//! street lease this month is evidence on its building's premium over the
//! model's market rent (noteStreetSubjectRents, run in sim.ts after the street lets).
use crate::fmath::{log, pow};
use crate::jsnum::{fixed, max, round};
use crate::state::types::{Econ, GameState, ParcelRecord, SubjectRead};
use crate::state::{JsMap, JsNum};
use super::{flats, lots, rent, stamps};
use super::tables as T;

fn terms(k: &str) -> Option<(f64, f64, f64)> {
    T::SUBJECT_TERMS.iter().find(|t| t.0 == k).map(|t| (t.1, t.2, t.3))
}

/// carry: the read `dm` months on; the premium fades toward the model, its variance back toward the spread.
fn carry(pb: f64, rho: f64, y: f64, p: f64, dm: f64) -> (f64, f64) {
    let a = pow(rho, max(0.0, dm) / 12.0);
    (y * a, p * a * a + pb * (1.0 - a * a))
}

/// tenantMarket.ts paidShare
fn paid_share(term_m: f64, free_m: f64) -> f64 {
    let t = max(1.0, term_m);
    t / (t + max(0.0, free_m))
}

/// noteSubjectRent: a new lease at effective `eff` against the model's `mkt` moves the building's read.
pub fn note_subject_rent(e: &mut Econ, rec: &ParcelRecord, k: &str, m: f64, eff: f64, mkt: f64) {
    if !(eff > 0.0) || !(mkt > 0.0) || !(rec.bldgArea.0 > 0.0) { return; }
    let Some((pb, r, rho)) = terms(k) else { return };
    let all = e.subjRent.get_or_insert_with(JsMap::new);
    if all.get(&rec.bbl).is_none() { all.set(&rec.bbl, JsMap::new()); }
    let by = all.get_mut(&rec.bbl).unwrap();
    let was = by.get(k).filter(|w| w.yb.0 == rec.yearBuilt.0 && w.a.0 == round(rec.bldgArea.0));
    let (cy, cp) = match was { Some(w) => carry(pb, rho, w.y.0, w.P.0, m - w.m.0), None => (0.0, pb) };
    let kk = cp / (cp + r);
    let y = cy + kk * (log(eff / mkt) - cy);
    by.set(k, SubjectRead { y: JsNum(fixed(y, 5)), P: JsNum(fixed((1.0 - kk) * cp, 6)), m: JsNum(m), yb: rec.yearBuilt, a: JsNum(round(rec.bldgArea.0)) });
}

fn cond_grade(idx: f64) -> &'static str {
    for &(g, lo) in T::COND_BANDS { if idx >= lo { return g; } }
    "obsolete"
}

/// noteStreetSubjectRents with sim.ts's market: the street desk's own view of the building
/// (its owner's grade; a firm's deed at the age curve, a street deed at its own index).
pub fn note_street_subject_rents(s: &mut GameState, parcels: &JsMap<ParcelRecord>) {
    let Some(rolls) = s.econ.streetRolls.as_ref() else { return };
    let m = s.month.0;
    let mut notes: Vec<(ParcelRecord, &'static str, f64, f64)> = Vec::new();
    {
        let st: &GameState = s;
        let mut snap = lots::TownSnap::new(st, parcels);
        for (bbl, roll) in &rolls.0 {
            if st.holdings.get(bbl).is_some() { continue; }
            let mut rec: Option<Option<ParcelRecord>> = None;
            for t in &roll.t {
                if t.startM.0 != m || !(t.sf.0 > 0.0) || !(t.rentPsf.0 > 0.0) { continue; }
                let kk = t.r#use.map_or("office", |u| u.as_str());
                if rec.is_none() { rec = Some(lots::resolve_rec(parcels, st, &mut snap, bbl)); }
                let Some(r) = rec.as_ref().unwrap() else { break };
                if terms(kk).is_none() { continue; }
                let free_until = t.freeUntilM.map_or(t.startM.0, |v| v.0);
                let term_m = max(1.0, t.endM.0 - t.startM.0 - max(0.0, free_until - t.startM.0));
                let free_m = max(0.0, free_until - t.startM.0);
                let cond = flats::grade_of(st, r);
                let owned = st.rivals.iter().any(|f| f.bbls.iter().any(|b| b == bbl));
                let ci = if owned { rent::initial_cond_idx(r, m, Some(cond)) } else {
                    let at = stamps::street_cond_idx_at(st, r);
                    if cond == cond_grade(at) { at } else { rent::initial_cond_idx(r, m, Some(cond)) }
                };
                let mkt = rent::use_rent_psf_yr(r, &st.econ, cond, kk, Some(ci));
                notes.push((r.clone(), kk, t.rentPsf.0 * paid_share(term_m, free_m), mkt));
            }
        }
    }
    for (r, k, eff, mkt) in notes { note_subject_rent(&mut s.econ, &r, k, m, eff, mkt); }
}
