//! The first money a new competitor raises is sized on what it sets out to do (FIRM_CHARACTER_PLAN.md; month/founders.rs,
//! month/syndicators.rs).
#![cfg(feature = "typed-state")]

use engine_rs::month::{lots, syndicators, with_held};
use engine_rs::state::types::*;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn town() { hold(include_bytes!("../regress/conserve-550991-m120.state.json.gz")); }
fn hold(saved: &[u8]) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(saved)), "");
}
fn read<T>(f: impl FnOnce(&mut GameState) -> T) -> T {
    let mut out = None;
    with_held(|s| { out = Some(f(s)); Ok(()) }).unwrap();
    out.unwrap()
}
fn play() { let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0); assert!(r.starts_with("{\"at\":null"), "{}", &r[..r.len().min(200)]); }

/// A new syndicator raises what one building for sale takes, and the lot is there to buy.
#[cfg_attr(test, test)]
fn a_syndicator_raises_for_a_building() {
    town();
    read(|s| lots::with_parcels(|p| {
        let f = syndicators::first_building(s, p, "r9999", 1e9).expect("no building for sale a syndicator would buy");
        let li = s.listings.iter().find(|l| l.bbl == f.bbl).unwrap();
        assert!(f.need < li.ask.0 * 1.6 && f.need > li.ask.0 * 0.1, "{} raised for {}", f.need, li.ask.0);
        assert!(syndicators::first_building(s, p, "r9999", f.need - 1.0).is_none_or(|g| g.need < f.need), "it raised more than there is");
        assert!(syndicators::first_building(s, p, "r9999", 0.0).is_none());
    }));
}

/// Firms founded in play open with what they raised, and it outlasts their first building's plans.
#[cfg_attr(test, test)]
fn a_builder_lives_to_open_its_first_building() {
    // seven years from each of four points in the town's life: a town founds a builder or two in that time, and one is no sample
    let (mut founded, mut early) = (0, 0);
    for saved in [&include_bytes!("../regress/conserve-550991-m012.state.json.gz")[..], &include_bytes!("../regress/conserve-550991-m060.state.json.gz")[..],
        &include_bytes!("../regress/conserve-550991-m120.state.json.gz")[..], &include_bytes!("../regress/conserve-550991-m239.state.json.gz")[..]] {
        hold(saved);
        let n = read(|s| s.rivals.len());
        for _ in 0..84 { play(); }
        read(|s| for r in s.rivals[n..].iter().filter(|r| r.builderProf.is_some() && r.spawnedFrom.is_none() && s.month.0 - r.bornM.0 >= 20.0) {
            founded += 1;
            // (its office and one manager, for the 19 months before it can start)
            if r.failedM.is_some_and(|m| m.0 - r.bornM.0 < 19.0) { early += 1; }
        });
    }
    println!("{early} of {founded} builders closed before they could have started");
    assert!(founded >= 4, "only {founded} builders founded in 28 years: the test has nothing to hold");
    assert!(early * 4 <= founded, "{early} of {founded} closed before they could have started");
}

#[cfg(not(test))]
fn main() {}
