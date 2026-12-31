//! THE OPENING STREET (streetRolls.ts growOpeningStreet): before the game the town's street is grown, twelve years of
//! the street's month (tickStreetRolls, tickStreetFlats) run with its opening flag set (month/streetmonth.rs
//! `with_opening`: the town's firms sign one by one on the opening economy held still, toward the feet the opening
//! space market says are held), and the rents, concessions and occupancy are then read off what grew.
use crate::jsnum::{fixed, max, min};
use crate::month::street::{ensure_firm, firm_hc, use_of};
use crate::state::types::{GameState, ParcelRecord};
use crate::state::{JsMap, JsNum};

const COMM: [&str; 3] = ["office", "retail", "industrial"];
const OPENING_YEARS: f64 = 12.0;

/// streetRolls.ts growOpeningStreet.
pub fn grow_opening_street(s: &mut GameState, parcels: &JsMap<ParcelRecord>) {
    let m0 = s.month;
    let em0 = s.econ.m;
    let mut refs: [Option<f64>; 3] = [None; 3];
    for (ki, k) in COMM.iter().enumerate() {
        let (mut hc, mut cap) = (0.0, 0.0);
        let bbls: Vec<String> = s.econ.streetRolls.as_ref().map_or(Vec::new(), |r| r.keys().map(String::from).collect());
        {
            let mut snap = crate::month::lots::TownSnap::new(s, parcels);
            for bbl in &bbls { if let Some(rec) = crate::month::lots::resolve_rec(parcels, s, &mut snap, bbl) { cap += crate::month::lots::use_rentable_sf(&rec, k); } }
        }
        for bbl in &bbls {
            let mut ts = std::mem::take(&mut s.econ.streetRolls.as_mut().unwrap().get_mut(bbl).unwrap().t);
            for t in ts.iter_mut() { if use_of(t) == *k { ensure_firm(s, t); hc += firm_hc(t); } }
            s.econ.streetRolls.as_mut().unwrap().get_mut(bbl).unwrap().t = ts;
        }
        let hb: Vec<String> = s.holdings.keys().map(String::from).collect();
        for b in &hb {
            let mut ts = std::mem::take(&mut s.holdings.get_mut(b).unwrap().tenants);
            for t in ts.iter_mut() { if use_of(t) == *k { ensure_firm(s, t); hc += firm_hc(t); } }
            s.holdings.get_mut(b).unwrap().tenants = ts;
        }
        let e = &s.econ;
        let p_cap = e.playerNow.as_ref().and_then(|p| p.sf.get(k)).map_or(0.0, |x| x.0);
        let share = min(1.0, (cap + p_cap) / max(1.0, e.stock.get(k).map_or(cap, |x| x.0)));
        let held = e.occupied.get(k).map_or(0.0, |x| x.0) * share;
        let want = if held > 0.0 { held * crate::month::streetmonth::OPENING_GROW } else { hc };
        if want > 0.0 && share > 0.0 { refs[ki] = Some(want / share); }
    }
    let housed = s.econ.flatRolls.as_ref().map_or(0.0, |f| f.0.iter().fold(0.0, |a, (_, r)| a + r.occ.0));
    crate::month::heldviews::standing(|| crate::month::streetmonth::with_opening(refs, || {
        let n = (OPENING_YEARS * 12.0) as i64;
        for i in 0..n {
            s.month = JsNum(m0.0 - OPENING_YEARS * 12.0 + i as f64 + 1.0);
            s.econ.m = Some(s.month);
            crate::month::streetmonth::tick_street_rolls(s, parcels);
            crate::month::flats::tick_street_flats(s, parcels, Some(housed));
            crate::creation::dealt::months(i as i32 + 1, n as i32);
        }
    }));
    s.month = m0;
    s.econ.m = em0;
    s.econ.streetFailed = Some(Vec::new());
    s.econ.deals = None;
    for k in COMM {
        crate::month::bands::read_climb(&mut s.econ, k, m0.0);
        let Some((face, eff_r, _, _, _)) = crate::month::econ::read_out(&mut s.econ, k, m0.0) else { continue };
        if s.econ.effRentIdx.is_none() || s.econ.concIdx.is_none() { continue; }
        s.econ.rentIdx.set(k, JsNum(fixed(face, 4)));
        let eff = face * (1.0 - max(0.0, min(0.35, 1.0 - eff_r / max(1e-9, face))));
        s.econ.effRentIdx.as_mut().unwrap().set(k, JsNum(fixed(eff, 4)));
        s.econ.concIdx.as_mut().unwrap().set(k, JsNum(fixed(max(0.0, min(1.0, (1.0 - eff / max(1e-9, face)) / crate::month::tables::CONC_DEPTH)), 4)));
        let (r, ef) = (s.econ.rentIdx.get(k).unwrap().0, s.econ.effRentIdx.as_ref().unwrap().get(k).unwrap().0);
        let a = crate::month::tenant::rev_anchor(&mut s.econ);
        a.rent.set(k, JsNum(r));
        a.eff.get_or_insert_with(JsMap::new).set(k, JsNum(ef));
        // the feet a worker answers rent from the rent the town opens at, not the one its street was first drawn at
        let real = ef / max(0.05, s.econ.cpi.map_or(1.0, |v| v.0));
        if real > 0.0 { s.econ.spwRent0.get_or_insert_with(JsMap::new).set(k, JsNum(real)); }
    }
    for k in COMM {
        let Some(sp) = s.econ.streetSpace.as_ref().and_then(|x| x.get(k)).cloned() else { continue };
        let stock = s.econ.stock.get(k).map_or(0.0, |x| x.0);
        if !(stock > 0.0) { continue; }
        let player = s.econ.playerNow.as_ref();
        let p_sf = player.and_then(|p| p.sf.get(k)).map_or(0.0, |x| x.0);
        let p_occ = player.and_then(|p| p.occ.get(k)).map_or(0.0, |x| x.0);
        let off_sf = max(0.0, stock - sp.cap.0 - p_sf);
        // The opening is the base of the demand index. The first live month
        // reanchors it to the economy and measures absorption from this count.
        let off = crate::month::econ::initial_off_map(&s.econ, k, off_sf, off_sf / stock, 1.0);
        let occ = min(stock, sp.r#let.0 + p_occ + off.occ.0);
        s.econ.offMap.get_or_insert_with(JsMap::new).set(k, off);
        s.econ.occupied.set(k, JsNum(occ));
        s.econ.cityVac.set(k, JsNum(1.0 - occ / stock));
        if let Some(sv) = s.econ.streetVac.as_mut() {
            sv.set(k, JsNum(max(0.0, 1.0 - sp.r#let.0 / max(1.0, sp.cap.0))));
        }
        if let Some(pool) = s.econ.pool.as_mut() { pool.set(k, JsNum(occ + sp.seek.0)); }
    }
}
