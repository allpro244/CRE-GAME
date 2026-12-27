//! WHAT AN OFFICE LANDLORD ASKS A TENANT TO STAY, AND WHY THE TENANT GOES (FINDINGS_TWENTY_YEARS.md 6).
#![cfg(feature = "typed-state")]

use engine_rs::month::{streetmonth, tenantmkt as tm, with_held};
use engine_rs::state::types::{GameState, LandlordAsk};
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

/// An office tenant's cash, the month its lease ends and whether its owners have settled on closing, by firm
fn offices(s: &GameState) -> HashMap<u64, (f64, f64, bool)> {
    s.econ.streetRolls.as_ref().unwrap().0.iter().flat_map(|(_, r)| &r.t).filter(|t| t.r#use.map(|u| u.as_str()) == Some("office"))
        .filter_map(|t| Some((t.fid?.0 as u64, (t.fin.as_ref()?.cash.0, t.endM.0, t.nonRenewWhy.as_deref() == Some(streetmonth::CLOSING))))).collect()
}
#[cfg_attr(test, test)]
fn an_office_closes_with_money_in_the_bank() {
    town();
    let (mut firm_years, mut settled, mut shut, mut early) = (0.0, 0, 0, 0);
    for _ in 0..72 {
        let was = look(|s| offices(s));
        let run: Value = serde_json::from_str(&engine_rs::month_run_held(r#"{"prologue":true}"#, 0)).unwrap();
        assert!(run["at"].is_null());
        firm_years += was.len() as f64 / 12.0;
        let (m, now) = look(|s| (s.month.0, offices(s)));
        settled += now.iter().filter(|(id, x)| x.2 && was.get(id).is_some_and(|w| !w.2)).count();
        for (id, (cash, end, closing)) in &was {
            if !closing || now.contains_key(id) { continue; }
            // (one that runs out of money first goes then, as any company does)
            if *end <= m { shut += 1; } else if *cash >= 50_000.0 { early += 1; }
        }
        assert!(now.values().all(|x| !x.2 || x.1 >= m), "an office that is closing stayed on past its lease");
    }
    let yr = 100.0 * settled as f64 / firm_years;
    println!("in {firm_years:.0} firm years the owners of {settled} offices settled on closing, {yr:.2}% a year; {shut} have closed with their lease, {early} failed before it");
    // Settling on closing does not shut a company before its lease is over. Any company can fail with money in the bank (`fail_of`,
    // streetmonth.rs), one that is closing too: a few in a hundred, where all of them would go early if settling shut them.
    assert!(early * 10 < settled, "{early} of {settled} offices closed with money in the bank before their lease was over");
    // (a third of the Census's 5.5% is 1.8%)
    assert!((1.0..=2.7).contains(&yr) && shut >= 5, "{yr:.2}% a year, {shut} closed");
}

/// How many people an office tenant has against what it opened with, for those of about 20 and up
fn staffed(s: &GameState) -> HashMap<u64, (f64, f64)> {
    s.econ.streetRolls.as_ref().unwrap().0.iter().flat_map(|(_, r)| &r.t).filter(|t| t.r#use.map(|u| u.as_str()) == Some("office"))
        .filter_map(|t| Some((t.fid?.0 as u64, (t.staff.map_or(1.0, |v| v.0), t.sf.0)))).collect()
}
/// Of US companies with 20 to 499 people, 11.8% add a fifth or more to their staff in a year and 17.1% lose one (Census, 2000 to 2019: https://www2.census.gov/ces/bds/experimental/bds2022_gr_ifzc.csv).
/// Good and bad years faded too fast here and staff followed 70% of them, so too few outgrew their space.
#[cfg_attr(test, test)]
fn office_companies_grow_and_shrink_as_in_life() {
    town();
    let (mut n, mut up, mut down) = (0.0, 0.0, 0.0);
    for _ in 0..8 {
        let was = look(|s| staffed(s));
        for _ in 0..12 {
            let run: Value = serde_json::from_str(&engine_rs::month_run_held(r#"{"prologue":true}"#, 0)).unwrap();
            assert!(run["at"].is_null());
        }
        let now = look(|s| staffed(s));
        for (id, (a, sf)) in &was {
            if *sf < 4_600.0 { continue; }
            let Some((b, _)) = now.get(id) else { continue };
            // (the Census's own measure of growth, over the middle of the two years)
            let g = (b - a) / (0.5 * (a + b));
            n += 1.0;
            if g >= 0.2 { up += 1.0; }
            if g <= -0.2 { down += 1.0; }
        }
    }
    let (up, down) = (100.0 * up / n, 100.0 * down / n);
    println!("{n:.0} company years: {up:.1}% grew by a fifth, {down:.1}% shrank by one");
    assert!((8.0..=17.0).contains(&up) && (10.0..=24.0).contains(&down), "{up:.1}% grew by a fifth in a year and {down:.1}% shrank by one");
}
