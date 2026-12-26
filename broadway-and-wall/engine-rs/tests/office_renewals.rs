//! WHAT AN OFFICE LANDLORD ASKS A TENANT TO STAY, AND WHY THE TENANT GOES (FINDINGS_TWENTY_YEARS.md 6).
#![cfg(feature = "typed-state")]

use engine_rs::month::{tenantmkt as tm, with_held};
use engine_rs::state::types::{EconStreetFailedItemWhy, GameState, LandlordAsk};
use engine_rs::state::JsNum;
use serde_json::Value;
use std::collections::HashMap;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn town() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
}

#[cfg_attr(test, test)]
fn a_full_office_building_asks_what_others_sign_for() {
    town();
    look(|s| {
        let e = &s.econ;
        let (mkt, m) = (30.0, s.month.0);
        let review = |k: f64| tm::Review { m: k, months_to_let: 24.0, dark_m: None, stressed: false, infl12: 0.025, hold_face: false, going: 1.0, cap: 1.5 };
        let comps = tm::comps_face(e, mkt, "office");
        for start in [1.5, 1.0, 0.7] {
            let mut l = LandlordAsk { a: JsNum(comps * start), c: JsNum(0.1), t: JsNum(12.0), m: JsNum(m) };
            for k in 1..=48 { tm::review_ask(&mut l, e, "office", mkt, &review(m + k as f64)); }
            assert!((l.a.0 / comps - 1.0).abs() < 0.06, "opened at {start} of what others sign for, it asks {:.2} of it four years on", l.a.0 / comps);
        }
    });
}

/// An office tenant's cash and the month its lease ends, by firm
fn offices(s: &GameState) -> HashMap<u64, (f64, f64)> {
    s.econ.streetRolls.as_ref().unwrap().0.iter().flat_map(|(_, r)| &r.t).filter(|t| t.r#use.map(|u| u.as_str()) == Some("office"))
        .filter_map(|t| Some((t.fid?.0 as u64, (t.fin.as_ref()?.cash.0, t.endM.0)))).collect()
}
#[cfg_attr(test, test)]
fn an_office_closes_with_money_in_the_bank() {
    town();
    let (mut firm_years, mut solvent, mut early) = (0.0, 0, 0);
    for _ in 0..48 {
        let was = look(|s| offices(s));
        let run: Value = serde_json::from_str(&engine_rs::month_run_held(r#"{"prologue":true}"#, 0)).unwrap();
        assert!(run["at"].is_null());
        firm_years += was.len() as f64 / 12.0;
        let m = look(|s| s.month.0);
        let shut: Vec<u64> = look(|s| s.econ.streetFailed.iter().flatten()
            .filter(|x| x.m.0 == m && x.why == Some(EconStreetFailedItemWhy::Dark) && x.credit.is_none()).filter_map(|x| Some(x.fid?.0 as u64)).collect());
        // (one that ran out of money is written down with its credit)
        for id in shut { if let Some((cash, end)) = was.get(&id) { if *cash > 0.0 { solvent += 1; if *end > m { early += 1; } } } }
    }
    let yr = 100.0 * solvent as f64 / firm_years;
    println!("{solvent} offices closed with money in the bank in {firm_years:.0} firm years: {yr:.2}% a year");
    assert_eq!(early, 0, "an office closed with its lease still running");
    // (a third of the Census's 5.5%; the few closed by then make it a wide band)
    assert!((0.8..=3.0).contains(&yr), "{yr:.2}% of offices a year closed with money in the bank");
}
