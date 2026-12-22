//! The rent index and the quality bands are read off NEW leases (ECONOMY.md, "The indices are read-outs"). A month in
//! which only sitting tenants renew moves neither, a new town opens on its new leases, and the reason the player reads
//! counts new leases only.
#![cfg(feature = "typed-state")]

use engine_rs::month::{bands, econ, with_held};
use engine_rs::state::{JsMap, types::{Comp, GameState}};
use std::io::Read;

fn inflate(bytes: &[u8]) -> String {
    let mut text = String::new();
    flate2::read::GzDecoder::new(bytes).read_to_string(&mut text).unwrap();
    text
}

/// A lease signed in month `m` at `x` times the office index, in the middle band.
fn lease(m: f64, idx: f64, x: f64, renewal: bool) -> Comp {
    serde_json::from_value(serde_json::json!({ "m": m, "f": idx * x, "e": idx * x, "b": 2, "nb": idx * x, "sf": 5000,
        "r": if renewal { 1 } else { 0 }, "lb": 2 })).unwrap()
}

#[cfg_attr(test, test)]
fn a_month_of_renewals_moves_no_index() {
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| {
        let m = s.month.0;
        let idx = s.econ.rentIdx.get("office").unwrap().0;
        // five older new leases round the index, so the window has a real spread, then three signed this month
        let read = |s: &mut GameState, now: Option<bool>| {
            let mut list: Vec<Comp> = (0..5).map(|i| lease(m - 1.0, idx, 0.9 + 0.05 * i as f64, false)).collect();
            if let Some(renewal) = now { list.extend((0..3).map(|_| lease(m, idx, 1.3, renewal))); }
            s.econ.comps.get_or_insert_with(JsMap::new).set("office", list);
            econ::rents(s);
            bands::tick_bands(&mut s.econ, "office", Some(m));
            (s.econ.rentIdx.get("office").unwrap().0, s.econ.bands.as_ref().unwrap().get("office").unwrap().rent[2].0)
        };
        let was = s.clone();
        let (_, still) = read(s, None);
        *s = was.clone();
        let (index, band) = read(s, Some(true));
        *s = was;
        let (heard, heard_band) = read(s, Some(false));
        assert!(heard > idx * 1.005 && heard_band != still, "three new leases at 1.3 times the index moved it only {idx} to {heard}: the test reads nothing");
        assert!((index - idx).abs() <= 0.0001, "nobody new signed, and the office index went {idx} to {index} on renewals");
        assert!(band == still, "nobody new signed, and the middle band went {still} to {band} on renewals");
        Ok(())
    })
    .unwrap();
}

#[cfg_attr(test, test)]
fn a_new_town_opens_on_its_new_leases() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    let mut s = engine_rs::creation::new_game(550991.0, 1_000_000.0, None, None, true).unwrap();
    engine_rs::creation::first_listings(&mut s).unwrap();
    let mut thin = 0;
    for k in ["office", "retail", "industrial"] {
        // the six months before the game opens
        let window: Vec<&Comp> = s.econ.comps.as_ref().unwrap().get(k).unwrap().iter().filter(|c| c.m.0 >= -7.0).collect();
        let new: Vec<&&Comp> = window.iter().filter(|c| c.r.is_none_or(|r| r.0 == 0.0)).collect();
        if new.is_empty() { continue; }
        if new.len() < 3 && window.len() > new.len() { thin += 1; }
        let feet = new.iter().fold(0.0, |a, c| a + c.sf.0);
        let signed = new.iter().fold(0.0, |a, c| a + c.f.0 * c.sf.0) / feet;
        let open = s.econ.rentIdx.get(k).unwrap().0;
        assert!((open / signed - 1.0).abs() < 1e-4, "{k}: {} new leases among {} signed at ${signed:.2}, and the town opened at ${open:.2}", new.len(), window.len());
    }
    assert!(thin > 0, "the town changed: no class opens on one or two new leases among renewals, so this checks nothing");
}

#[cfg_attr(test, test)]
fn the_reason_counts_new_leases_and_goes_when_nobody_signs() {
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| {
        let m = s.month.0;
        let idx = s.econ.rentIdx.get("office").unwrap().0;
        // three new leases this month at 1.3 times the index, among five older new ones and seven renewals of 5,000 feet
        let mut list: Vec<Comp> = (0..5).map(|i| lease(m - 1.0, idx, 0.9 + 0.05 * i as f64, false)).collect();
        list.extend((0..7).map(|_| lease(m - 1.0, idx, 1.0, true)));
        list.extend((0..3).map(|_| lease(m, idx, 1.3, false)));
        s.econ.comps.get_or_insert_with(JsMap::new).set("office", list);
        econ::rents(s);
        let line = |s: &GameState| s.econ.rentWhy.as_ref().and_then(|w| w.get("office")).cloned();
        let why = line(s).expect("the rent moved and no reason was given");
        assert!(why.contains(" 8 new leases in the last six months, 40k sf,"), "eight new leases and seven renewals were told as: {why}");
        // the next month nobody new signs
        s.month.0 += 1.0;
        s.econ.comps.as_mut().unwrap().get_mut("office").unwrap().push(lease(m + 1.0, idx, 1.0, true));
        econ::rents(s);
        assert_eq!(line(s), None, "nobody new signed, and last month's reason still stands as this month's");
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    a_month_of_renewals_moves_no_index();
    a_new_town_opens_on_its_new_leases();
    the_reason_counts_new_leases_and_goes_when_nobody_signs();
}
