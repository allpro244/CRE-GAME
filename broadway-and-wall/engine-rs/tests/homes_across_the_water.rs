//! THE REGION'S HOMES (FLATS_SEARCH_PLAN.md, "Homes for the households a town gains"): none vanishes and none comes from nowhere, a new
//! one can be bought by who will live in it, and the builders build for the households a town gains.
#![cfg(feature = "typed-state")]

use engine_rs::month::with_held;
use engine_rs::state::types::{GameState, HouseholdRegisterMkPipeItem, HouseholdRegisterMkSoldItem};
use engine_rs::state::JsNum;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn town() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn live(months: usize) {
    for _ in 0..months {
        let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(r.starts_with("{\"at\":null"), "the runner stops: {}", &r[..r.len().min(200)]);
        look(|s| s.gameOver = engine_rs::state::Nullable::Null);
    }
}
/// The homes off the island: (lived in by their owners, for sale, to let).
fn homes(s: &GameState) -> (f64, f64, f64) {
    let r = s.households.as_ref().unwrap();
    let (a, mk) = (r.a.as_ref().unwrap(), r.mk.as_ref().unwrap());
    let owned = (0..r.n.0 as usize).filter(|&i| a.ten.get(i) == 1.0).map(|i| a.wt.get(i)).sum();
    (owned, r.resale.map_or(0.0, |v| v.0), mk.homes.0 + mk.hB.iter().flatten().map(|x| x.0).sum::<f64>())
}
/// The homes the builders finish in the months to come, by `to`.
fn due(s: &GameState, to: f64) -> f64 { s.households.as_ref().unwrap().mk.as_ref().unwrap().pipe.iter().filter(|p| p.m.0 <= to).map(|p| p.n.0).sum() }

/// Every home there was is there a year on, with those finished since, and none is bought that was not for sale. When two owners married, the
/// home they left was paid for and then was nowhere: a home in 250 a year.
#[cfg_attr(test, test)]
fn no_home_vanishes_and_none_comes_from_nowhere() {
    town();
    let (had, finished) = look(|s| { let h = homes(s); (h.0 + h.1 + h.2, due(s, s.month.0 + 12.0)) });
    for _ in 0..12 {
        live(1);
        // (a row of the register stands for many households: the month's last buyer can take what is left and some of the next month's)
        let (left, row) = look(|s| { let r = s.households.as_ref().unwrap(); let a = r.a.as_ref().unwrap(); (homes(s).1, (0..r.n.0 as usize).map(|i| a.wt.get(i)).fold(0.0, f64::max)) });
        assert!(left > -row, "{:.0} homes were bought that were not for sale", -left);
    }
    let h = look(|s| homes(s));
    let lost = had + finished - (h.0 + h.1 + h.2);
    println!("{had:.0} homes and {finished:.0} finished in the year; {:.0} there after it: {lost:.1} lost", h.0 + h.1 + h.2);
    assert!(lost.abs() < had * 1e-5, "{lost:.0} of the region's {had:.0} homes are not accounted for after a year");
}

/// Most new homes are lived in by who bought them. Every one was let.
#[cfg_attr(test, test)]
fn a_new_home_can_be_bought() {
    let owners = |share: f64| {
        town();
        let new = look(|s| {
            let h = homes(s);
            let (new, m) = (share * (h.0 + h.1 + h.2), s.month.0);
            if new > 0.0 { s.households.as_mut().unwrap().mk.as_mut().unwrap().pipe.insert(0, HouseholdRegisterMkPipeItem { m: JsNum(m + 1.0), n: JsNum(new) }); }
            new
        });
        live(12);
        (new, look(|s| homes(s).0))
    };
    let ((_, without), (new, with)) = (owners(0.0), owners(0.03));
    println!("{new:.0} new homes; owners a year on {without:.0} without them, {with:.0} with");
    assert!(with - without > 0.5 * new, "of {new:.0} new homes, {:.0} are lived in by their owners a year on", with - without);
}

/// What the builders start in a month: a twelfth of the households the region gained in the year, more where homes sell for more than they
/// cost, and fewer where homes to let stand empty.
#[cfg_attr(test, test)]
fn builders_build_for_the_households_a_region_gains() {
    // (gained in the past year, what homes sold for over their cost, more homes to let)
    let starts = |gained: f64, price: f64, empty: f64| {
        town();
        let (due, all) = look(|s| {
            let r = s.households.as_mut().unwrap();
            let a = r.a.as_ref().unwrap();
            let here: f64 = (0..r.n.0 as usize).filter(|&i| a.ten.get(i) != 0.0).map(|i| a.wt.get(i)).sum();
            let mk = r.mk.as_mut().unwrap();
            mk.homes = JsNum(mk.homes.0 + empty);
            mk.sold = Some((0..12).map(|_| HouseholdRegisterMkSoldItem { w: JsNum(1.0), x: JsNum(price), hh: JsNum(here - gained) }).collect());
            let h = homes(s);
            (s.month.0 + 19.0, h.0 + h.1 + h.2)
        });
        live(1);
        (look(|s| s.households.as_ref().unwrap().mk.as_ref().unwrap().pipe.iter().filter(|p| p.m.0 == due).map(|p| p.n.0).sum::<f64>()), all)
    };
    let (usual, all) = starts(1200.0, 1.0, 0.0);
    let (grown, dear, glut) = (starts(2400.0, 1.0, 0.0).0, starts(1200.0, 1.1, 0.0).0, starts(1200.0, 1.0, 5000.0).0);
    println!("started in a month: {usual:.1}; 1,200 more households gained {grown:.1}; homes 10% dearer {dear:.1}; 5,000 more to let {glut:.1}");
    assert!((grown - usual - 100.0).abs() < 1.0, "1,200 more households in a year start {:.1} more homes a month, not 100", grown - usual);
    let more = 0.1 * 3.0 * 0.0097 * all / 12.0;
    assert!((dear / usual - 1.0 - more / usual).abs() < 0.02, "homes 10% dearer than they cost start {:.1} more a month, not {more:.1}", dear - usual);
    assert!(glut < usual - 20.0, "with 5,000 more homes to let, more than are waited for, the builders start {glut:.1} a month against {usual:.1}");
}

#[cfg(not(test))]
fn main() {
    no_home_vanishes_and_none_comes_from_nowhere();
    a_new_home_can_be_bought();
    builders_build_for_the_households_a_region_gains();
}
