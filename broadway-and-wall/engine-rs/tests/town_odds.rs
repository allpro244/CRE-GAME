//! A town's market for work is held against the nation's usual one, not against what the town is used to
//! (month/households.rs NAT_THETA_USUAL). The same town with a tighter past used to find its people work more slowly.
#![cfg(feature = "typed-state")]

use engine_rs::month::with_held;
use engine_rs::state::JsNum;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
/// A year of the same town, whose past was `past` times as tight: its unemployment by month.
fn year(past: f64) -> Vec<f64> {
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
    with_held(|s| {
        let was = s.households.as_ref().and_then(|h| h.thetaRef).expect("a town with a past");
        s.households.as_mut().unwrap().thetaRef = Some(JsNum(was.0 * past));
        Ok(())
    }).unwrap();
    (0..12).map(|_| {
        let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(r.starts_with("{\"at\":null"), "the runner stops: {}", &r[..r.len().min(200)]);
        with_held(|s| { s.gameOver = engine_rs::state::Nullable::Null; Ok(s.econ.unemployment.unwrap().0) }).unwrap()
    }).collect()
}

#[cfg_attr(test, test)]
fn a_towns_past_does_not_set_its_odds_of_work() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    let (own, tight) = (year(1.0), year(3.0));
    println!("unemployment after a year: {:.2}% and {:.2}%", 100.0 * own[11], 100.0 * tight[11]);
    assert!(own.iter().any(|u| *u != own[0]), "unemployment never moved: the year tests nothing");
    assert_eq!(own, tight, "the same town finds its people work at another rate for having been three times as tight before");
}

#[cfg(not(test))]
fn main() {
    a_towns_past_does_not_set_its_odds_of_work();
}
