//! Each January the city assesses a building at the condition on record for it, for a firm's deed and a private
//! owner's: works raise the assessment and decay lowers it.
#![cfg(feature = "typed-state")]

use engine_rs::jsnum::round;
use engine_rs::month::{apprmonth, land, lots, mark, stamps, value, with_held};
use engine_rs::state::{firm_of, types::{GameState, GameStateDeedCondEntry, ParcelRecord}, JsMap, JsNum};
use std::io::Read;

fn inflate(bytes: &[u8]) -> String {
    let mut text = String::new();
    flate2::read::GzDecoder::new(bytes).read_to_string(&mut text).unwrap();
    text
}

/// The city's model of the building at a condition, brought to the year's sales.
fn model_at(s: &GameState, rec: &ParcelRecord, q: f64) -> f64 {
    let m = land::market_of(&s.econ);
    let lp = value::LandPx::new(&s.econ, m.as_ref());
    round(value::asset_value(&lp, rec, &s.econ, "standard", Some(q)) * mark::market_adj(s, rec))
}

/// January's roll with every deed's record set to `q`, or as the save has it.
fn roll_at(was: &GameState, p: &JsMap<ParcelRecord>, q: Option<f64>) -> GameState {
    let mut s = was.clone();
    let m = s.month;
    if let Some(q) = q {
        for (_, e) in s.deedCond.as_mut().unwrap().0.iter_mut() { *e = GameStateDeedCondEntry { q: JsNum(q), m }; }
        for r in s.rivals.iter_mut() {
            let care = r.condIdx.map_or(0.72, |v| v.0);
            for (_, e) in r.cond.iter_mut().flat_map(|c| c.0.iter_mut()) { e.q = JsNum(q); e.c0 = JsNum(care); }
        }
    }
    apprmonth::annual_appraisals(&mut s, p);
    s
}

#[cfg_attr(test, test)]
fn the_city_assesses_a_building_as_it_stands() {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| {
        let was = s.clone();
        lots::with_parcels(|p| {
            let now = roll_at(&was, p, None);
            let (good, poor) = (roll_at(&was, p, Some(0.85)), roll_at(&was, p, Some(0.40)));
            let on = |x: &GameState, b: &str| x.econ.assessRoll.as_ref().unwrap().get(b).unwrap().0;
            // (buildings, those whose assessment the condition moves) of the firms and of the private owners
            let (mut firms, mut street) = ((0, 0), (0, 0));
            let mut snap = lots::TownSnap::new(&now, p);
            for (b, v) in now.econ.assessRoll.as_ref().unwrap().0.iter() {
                let rec = lots::resolve_rec(p, &now, &mut snap, b).unwrap();
                let firm = firm_of(&now.rivals, b).map(|i| &now.rivals[i]).filter(|r| r.failedM.is_none());
                let q = match firm { Some(r) => mark::deed_cond_idx(&now, r, &rec), None => stamps::street_cond_idx_at(&now, &rec) };
                let whose = if firm.is_some() { "a firm's" } else { "a private" };
                assert!((v.0 - model_at(&now, &rec, q)).abs() <= 1.0, "{whose} building {b} at condition {q:.3} is worth {} and assessed at {}", model_at(&now, &rec, q), v.0);
                let recorded = match firm { Some(r) => r.cond.as_ref().is_some_and(|c| c.get(b).is_some()), None => now.deedCond.as_ref().unwrap().get(b).is_some() };
                if !recorded { continue; }
                assert!(on(&good, b) >= on(&poor, b), "{b} is assessed at {} in good order and {} run down", on(&good, b), on(&poor, b));
                let n = if firm.is_some() { &mut firms } else { &mut street };
                n.0 += 1;
                if on(&good, b) > on(&poor, b) * 1.05 { n.1 += 1; }
            }
            for (who, (n, moved)) in [("firms'", firms), ("private", street)] {
                assert!(n >= 10 && moved * 2 > n, "the condition moves the assessment of {moved} of {n} {who} buildings");
            }
        });
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    the_city_assesses_a_building_as_it_stands();
}
