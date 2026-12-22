//! A building in a firm's hands has one condition, the record the firm keeps of it: the grade word, the value put on it,
//! the listing and a forced sale all read that record, and it goes when the building does.
#![cfg(feature = "typed-state")]

use engine_rs::month::{appraise, buying, deliveries, flats, holding, land, listings, lots, mark, tables, tape, value, with_held};
use engine_rs::state::types::{Condition, GameState, GameStateDeedCondEntry, Listing, ParcelRecord, RivalCondEntry};
use engine_rs::state::{JsMap, JsNum};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn on_the_save(f: impl FnOnce(&mut GameState)) {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m239.state.json.gz"))), "");
    with_held(|s| { f(s); Ok(()) }).unwrap();
}
fn rec_of(s: &GameState, bbl: &str) -> Option<ParcelRecord> {
    lots::with_parcels(|p| { let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, bbl) }).filter(|r| r.bldgArea.0 > 0.0)
}
fn word(q: f64) -> &'static str { tables::COND_BANDS.iter().find(|b| q >= b.1).map_or("obsolete", |b| b.0) }
fn same(a: f64, b: f64) -> bool { (a - b).abs() < 1e-9 }
/// The standing buildings with a record of their own (bought or reworked by the firm that holds them), firm and lot.
fn recorded(s: &GameState) -> Vec<(usize, ParcelRecord)> {
    let mut out = Vec::new();
    for (i, r) in s.rivals.iter().enumerate() {
        for bbl in &r.bbls { if r.cond.as_ref().is_some_and(|c| c.get(bbl).is_some()) { out.extend(rec_of(s, bbl).map(|x| (i, x))); } }
    }
    assert!(out.len() >= 20, "{} firms' buildings with a record: too few to test anything", out.len());
    out
}

/// The word, the appraisal, the book and the listing are the record's; a forced sale's too, whose buyer takes the
/// building in the condition the listing states.
#[cfg_attr(test, test)]
fn a_firms_building_has_one_condition() {
    on_the_save(|s| {
        for (i, rec) in recorded(s) {
            let bbl = rec.bbl.as_str();
            let own = mark::deed_cond_idx(s, &s.rivals[i], &rec);
            let grade = flats::grade_of(s, &rec);
            assert_eq!(grade, word(own), "{bbl}: its record says {own:.3}");
            let read = tape::deed_idx(s, &rec, grade);
            assert!(same(read, own), "{bbl}: its record says {own:.3} and the sales desk reads {read:.3}");
            {
                let mk = land::market_of(&s.econ);
                let lp = value::LandPx::new(&s.econ, mk.as_ref());
                if holding::disclosure_for(s, bbl).is_none() {
                    let (v, at) = (tape::raw_market_appraisal_as(s, &lp, &rec, bbl, Some(grade)), value::asset_value(&lp, &rec, &s.econ, grade, Some(own)));
                    assert!(v == at, "{bbl}: appraised at {v:.0}, and at {at:.0} in the condition on its record");
                }
                for forced in [false, true] {
                    let q = appraise::conveyed_deed(s, &lp, &rec, forced, Some(grade)).1.cond_idx.unwrap();
                    assert!(same(q, own), "{bbl}: its record says {own:.3} and its sale (forced: {forced}) is priced at {q:.3}");
                }
            }
            for forced in [false, true] {
                let mut li: Listing = serde_json::from_value(serde_json::json!({ "bbl": bbl, "ask": 1e6, "listedM": s.month.0, "expiresM": s.month.0 + 12.0, "distress": forced })).unwrap();
                let was = s.clone();
                listings::stamp_li(s, &rec, &mut li, Some(grade));
                *s = was;
                let q = li.condIdx.unwrap().0;
                assert!(same(q, own) && li.cond.unwrap().as_str() == grade, "{bbl}: its record says {own:.3} and its listing (forced: {forced}) states {q:.3}");
            }
        }
    });
}

/// The building does not change the month its owner fails: the record stands until the deed moves.
#[cfg_attr(test, test)]
fn a_failed_firms_building_keeps_its_condition() {
    on_the_save(|s| {
        for (i, rec) in recorded(s) {
            if holding::disclosure_for(s, &rec.bbl).is_some() { continue; }
            let own = mark::deed_cond_idx(s, &s.rivals[i], &rec);
            let was = s.rivals[i].failedM;
            s.rivals[i].failedM = Some(s.month);
            let (q, grade) = (buying::conveyed_cond_idx(s, &rec), flats::grade_of(s, &rec));
            s.rivals[i].failedM = was;
            assert!(same(q, own) && grade == word(own), "{}: its record says {own:.3} and once its owner failed it reads {q:.3}, {grade}", rec.bbl);
        }
    });
}

/// A new building opens in its own condition, not in that of the one that stood on the lot.
#[cfg_attr(test, test)]
fn a_new_building_does_not_take_the_old_ones_record() {
    on_the_save(|s| {
        let month = s.month;
        let mut opening = Vec::new();
        for j in s.cityJobs.iter_mut().flatten() {
            let Some(id) = j.firmId.clone() else { continue };
            j.deliverM = month;
            opening.push((j.bbl.clone(), id));
        }
        assert!(!opening.is_empty());
        for (bbl, id) in &opening {
            let old = JsNum(0.30);
            s.deedCond.get_or_insert_with(JsMap::new).set(bbl, GameStateDeedCondEntry { q: old, m: JsNum(month.0 - 30.0) });
            let r = s.rivals.iter_mut().find(|r| r.id == *id).unwrap();
            let c0 = r.condIdx.unwrap();
            r.cond.get_or_insert_with(JsMap::new).set(bbl, RivalCondEntry { grade: Condition::from_js("obsolete").unwrap(), m: JsNum(month.0 - 30.0), q: old, c0 });
        }
        lots::with_parcels(|p| deliveries::tick_deliveries(s, p));
        for (bbl, id) in &opening {
            let rec = rec_of(s, bbl).expect("the new building stands");
            let r = s.rivals.iter().find(|r| r.id == *id).unwrap();
            assert!(r.bbls.contains(bbl));
            let q = mark::deed_cond_idx(s, r, &rec);
            assert!(q >= tables::COND_BANDS[0].1, "{bbl}: opened this month and reads {q:.3}, the condition of the building it replaced");
            assert!(s.deedCond.as_ref().unwrap().get(bbl).is_none(), "{bbl}: the street still has the old building's record");
        }
    });
}

/// A save made before demolitions took the record: this one has a building opened in month 155 under a record of 138.
#[cfg_attr(test, test)]
fn an_old_saves_outlived_records_go_at_the_load() {
    on_the_save(|s| {
        let (n, bbl) = (recorded(s).len(), "1000400003");
        let r = s.rivals.iter().position(|r| r.bbls.iter().any(|b| b == bbl)).unwrap();
        assert_eq!((s.rivals[r].cond.as_ref().unwrap().get(bbl).unwrap().m.0, s.deedCond.as_ref().unwrap().get(bbl).unwrap().m.0), (138.0, 138.0));
        engine_rs::creation::load::load_save(s).unwrap();
        assert!(s.rivals[r].cond.as_ref().unwrap().get(bbl).is_none(), "{bbl}: its owner still has the record of the building before it");
        assert!(s.deedCond.as_ref().unwrap().get(bbl).is_none(), "{bbl}: the street still has the record of the building before it");
        assert_eq!(recorded(s).len(), n - 1, "every other building keeps its record");
    });
}

#[cfg(not(test))]
fn main() {
    a_firms_building_has_one_condition();
    a_failed_firms_building_keeps_its_condition();
    a_new_building_does_not_take_the_old_ones_record();
    an_old_saves_outlived_records_go_at_the_load();
}
