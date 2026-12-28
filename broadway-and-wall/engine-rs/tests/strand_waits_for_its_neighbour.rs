//! SPACE TOO SMALL TO LET WAITS FOR A NEIGHBOUR (month/value.rs own_to_let_months): less than the smallest suite a use lets is
//! let only with the space beside it, when that lease ends. The appraisal had it let in the market's usual months, so a page
//! that called 1,630 sf unleasable added $154K for letting it.
#![cfg(feature = "typed-state")]

use engine_rs::month::{lots, value, with_held};
use engine_rs::state::types::GameState;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }

#[cfg_attr(test, test)]
fn a_strand_is_let_when_the_first_lease_beside_it_ends() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    look(|s| lots::with_parcels(|p| {
        let now = s.month.0;
        let mut snap = lots::TownSnap::new(s, p);
        let (mut strands, mut suites, mut waited) = (0, 0, 0.0);
        for (bbl, roll) in s.econ.streetRolls.as_ref().unwrap().0.iter() {
            let Some(rec) = lots::resolve_rec(p, s, &mut snap, bbl) else { continue };
            for u in ["office", "retail", "industrial"] {
                let on: Vec<_> = roll.t.iter().filter(|t| t.r#use.map_or(rec.class.as_str(), |x| x.as_str()) == u).collect();
                let empty = lots::use_rentable_sf(&rec, u) - on.iter().map(|t| t.sf.0).sum::<f64>();
                if on.is_empty() || !(empty > 0.0) { continue; }
                let market = value::own_to_let_months(&rec, &s.econ, u, None, &[], None);
                let here = value::own_to_let_months(&rec, &s.econ, u, None, &roll.t, None);
                // the smallest suite any use lets is under 2,000 sf (tables.rs COMMERCIAL_SUITE_MIN), and 200 sf is under all of them
                if empty >= 2000.0 { assert_eq!(here, market, "{bbl} {u}: {empty} sf is a suite"); suites += 1; }
                else if empty < 200.0 {
                    let first = on.iter().map(|t| t.endM.0).fold(f64::INFINITY, f64::min);
                    let wait = (first - now).max(0.0);
                    assert!((here - market - wait).abs() < 1e-9, "{bbl} {u}: {empty} sf, {here} months, market {market}, first lease ends in {wait}");
                    strands += 1; waited += wait;
                }
            }
        }
        assert!(strands >= 10 && suites >= 10 && waited > 0.0, "{strands} strands, {suites} suites");
        println!("{strands} strands wait {:.0} months on average before they can be let, {suites} suites", waited / strands as f64);
    }))
}
