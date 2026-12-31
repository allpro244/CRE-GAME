//! A LANDLORD PRICES ON ITS OWN LETTINGS, NOT ONLY ON THE TOWN'S (FLATS_SEARCH_PLAN.md, step 7). On a kept town with
//! nothing changed but what one building's flats have done of late.
#![cfg(feature = "typed-state")]

use engine_rs::month::with_held;
use engine_rs::state::types::{FlatRoll, GameState};
use engine_rs::state::JsNum;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn live(months: usize) {
    for _ in 0..months {
        let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(r.starts_with("{\"at\":null"), "the runner stops: {}", &r[..r.len().min(200)]);
        look(|s| s.gameOver = engine_rs::state::Nullable::Null);
    }
}
fn town() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
}
fn rolls(s: &mut GameState) -> &mut Vec<(String, FlatRoll)> { &mut s.econ.flatRolls.as_mut().unwrap().0 }
fn n(x: Option<JsNum>) -> f64 { x.map_or(0.0, |v| v.0) }

/// The largest building's ask over its market rent (log), a month after its last six months read `looked_for` lettings and it signed `signed`.
fn ask_after(looked_for: f64, signed: f64) -> f64 {
    town();
    live(6);
    let at = look(|s| {
        let l = rolls(s);
        let at = (0..l.len()).max_by(|&p, &q| l[p].1.occ.0.total_cmp(&l[q].1.occ.0)).unwrap();
        (l[at].1.lx, l[at].1.ln) = (Some(JsNum(looked_for)), Some(JsNum(signed)));
        at
    });
    live(1);
    look(|s| n(rolls(s)[at].1.px))
}

#[cfg_attr(test, test)]
fn a_building_that_lets_faster_than_the_town_asks_more_and_a_slow_one_less() {
    let (fast, slow) = (ask_after(10.0, 40.0), ask_after(40.0, 10.0));
    println!("ask over the market's: {:+.2}% where flats go four times as fast, {:+.2}% where they take four times as long", 100.0 * fast, 100.0 * slow);
    assert!(fast > slow + 0.005, "both ask alike: {fast} and {slow}");
}

/// A full building goes on from the rent it asks. It used to be put back to the street's at every month's end, whatever
/// its own flats had let for, so none of them could learn that it was too cheap.
#[cfg_attr(test, test)]
fn a_full_building_keeps_the_rent_it_learned() {
    town();
    live(6);
    let set = look(|s| {
        let l = rolls(s);
        let mut full = 0;
        for (_, r) in l.iter_mut().filter(|x| x.1.vac.is_none()) {
            (r.px, r.lx, r.ln) = (Some(JsNum(0.05)), Some(JsNum(4.0)), Some(JsNum(4.0)));
            full += 1;
        }
        assert!(full > 0, "a town with no full building");
        l.iter().map(|x| x.1.vac.is_none()).collect::<Vec<_>>()
    });
    live(1);
    let (kept, all) = look(|s| {
        let l: Vec<_> = rolls(s).iter().zip(&set).filter(|x| *x.1 && x.0.1.vac.is_none()).map(|x| n(x.0.1.px)).collect();
        // (the index takes the town's mean out of every building's)
        let rest: Vec<_> = rolls(s).iter().zip(&set).filter(|x| !*x.1).map(|x| n(x.0.1.px)).collect();
        let mean = |v: &[f64]| v.iter().sum::<f64>() / v.len().max(1) as f64;
        (mean(&l) - mean(&rest), l.len())
    });
    println!("{all} full buildings ask {:.1}% more than the rest a month on", 100.0 * kept);
    assert!(kept > 0.025, "full buildings went back to the street's rent: {kept}");
}

/// What the buildings sign is counted as the town counts it: all of them together let at about the town's pace.
#[cfg_attr(test, test)]
fn the_buildings_lettings_add_up_to_the_towns() {
    town();
    live(24);
    let (x, signed) = look(|s| rolls(s).iter().fold((0.0, 0.0), |t, r| (t.0 + n(r.1.lx), t.1 + n(r.1.ln))));
    println!("over six months the town's buildings signed {signed:.0} flats, against {x:.0} looked for");
    assert!(x > 0.0 && (signed / x - 1.0).abs() < 0.5, "the town's buildings signed {signed:.0} against {x:.0} looked for");
}
