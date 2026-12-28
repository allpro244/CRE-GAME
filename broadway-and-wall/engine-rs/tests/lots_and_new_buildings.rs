//! A lot that waits its turn to be built on parks cars until then, and a competitor's new building opens in its own condition.
#![cfg(feature = "typed-state")]

use engine_rs::land::{self as kernel, value as lv};
use engine_rs::month::{land, lots, with_held};
use engine_rs::state::types::GameState;
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn town(state: &[u8]) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(state)), "");
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }

/// Land worth building on was priced at the builder's bid, discounted for the lots built ahead of it, and its car park at
/// nothing: with a long enough line, a lot earning $53K a year was on sale for $5K.
#[cfg_attr(test, test)]
fn a_lot_in_line_is_worth_its_car_park() {
    town(include_bytes!("../regress/conserve-550991-m120.state.json.gz"));
    let read = || look(|s| {
        let mk = land::market_of(&s.econ).unwrap();
        let cx = kernel::Ctx::new(&mk);
        lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            p.0.iter().filter(|(_, r)| !(r.bldgArea.0 > 0.0)).filter_map(|(b, _)| {
                let r = land::rec_of(&lots::resolve_rec(p, s, &mut snap, b)?, &s.econ)?;
                let park = lv::interim_value_psf(&r, &mk);
                let w = kernel::land_read_whole(&r, &cx);
                (park > 0.0).then(|| (b.clone(), park, w.income, w.opt.is_some_and(|o| o.exercise) && w.builder > 0.0))
            }).collect::<Vec<_>>()
        })
    });
    look(|s| {
        // a car park in every district as full as its offices, and twenty years of lots ahead of each, whatever is built on it
        s.econ.parkingFill = None;
        let line = json!({ "psf": [1000.0], "ahead": [20.0], "total": 20.0, "absYr": 1.0, "r": 0.08 });
        s.econ.landQueue = Some(serde_json::from_value(json!({ "office": line, "retail": line, "multifamily": line, "industrial": line })).unwrap());
    });
    let all = read();
    let ripe = all.iter().filter(|x| x.3).count();
    println!("{} lots park cars, {ripe} of them worth building on", all.len());
    assert!(ripe > 0, "no lot worth building on parks cars: nothing was tested");
    for (b, park, income, _) in &all { assert!(income >= &(park - 1e-9), "{b}: read at {income} a foot, and its car park alone is worth {park}"); }
}

/// The record a purchase leaves is of the building bought. The one put up in its place opened as worn as the old one.
#[cfg_attr(test, test)]
fn a_new_building_opens_in_its_own_condition() {
    town(include_bytes!("../regress/conserve-550991-m120.state.json.gz"));
    let jobs: Vec<(String, String)> = look(|s| s.cityJobs.iter().flatten().filter(|j| j.orphaned != Some(true)).filter_map(|j| Some((j.firmId.clone()?.to_string(), j.bbl.to_string()))).collect());
    assert!(!jobs.is_empty());
    look(|s| {
        let month = s.month;
        for (id, b) in &jobs {
            let Some(r) = s.rivals.iter_mut().find(|r| r.id == *id) else { continue };
            s.deedCond.get_or_insert_with(engine_rs::state::JsMap::new).set(b, serde_json::from_value(json!({ "q": 0.3, "m": month })).unwrap());
            r.cond.get_or_insert_with(engine_rs::state::JsMap::new).set(b, serde_json::from_value(json!({ "grade": "obsolete", "m": month, "q": 0.3, "c0": 0.7 })).unwrap());
        }
    });
    let mut opened = 0;
    for _ in 0..30 {
        let run: Value = serde_json::from_str(&engine_rs::month_run_held(r#"{"prologue":true}"#, 0)).unwrap();
        assert!(run["at"].is_null());
        look(|s| for (id, b) in &jobs {
            let Some(r) = s.rivals.iter().find(|r| r.id == *id) else { continue };
            if r.deliveredM.as_ref().and_then(|d| d.get(b)) != Some(&s.month) { continue; }
            opened += 1;
            assert!(r.cond.as_ref().is_none_or(|c| c.get(b).is_none()), "{b} opened with the old building's condition");
            assert!(s.deedCond.as_ref().is_none_or(|c| c.get(b).is_none()), "{b}: the city still has the old building's condition");
        });
    }
    println!("{opened} opened");
    assert!(opened > 0, "nothing opened");
}
