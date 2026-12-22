//! The rent index and the quality bands are read off NEW leases (ECONOMY.md, "The indices are read-outs"). A month in
//! which only sitting tenants renew moves neither.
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

#[cfg(not(test))]
fn main() {
    a_month_of_renewals_moves_no_index();
}
