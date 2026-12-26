//! THE LAND INDEX IS WHAT LAND DOES. It was read off the bids over the map generator's own number for each lot, which no price
//! uses any more: on one Great City map it rose 42 times in the first year while the lots rose 1.7 times, and that is what the
//! Market page drew. A new town's index now moves with the prices of its own lots.
#![cfg(feature = "typed-state")]

use engine_rs::month;
use std::collections::HashMap;
use std::io::Read;

fn gz(name: &str) -> String {
    let p = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("regress").join(name);
    let mut s = String::new();
    flate2::read::GzDecoder::new(std::fs::File::open(p).unwrap()).read_to_string(&mut s).unwrap();
    s
}

#[test]
fn the_index_moves_with_the_lots_own_prices() {
    engine_rs::parcels_load(&gz("town0.parcels-6a0d2a4c.json.gz"));
    engine_rs::adjacency_load(&gz("town0.adjacency.json.gz"));
    let made = engine_rs::creation_json("newGame", "[12007,2500000,null,null,true]", "null");
    let state: String = serde_json::from_str(made.split_once('\u{1}').expect(&made).1).unwrap();
    let open = engine_rs::creation_json("firstListings", "[]", &state);
    let held = engine_rs::state_hold(open.split_once('\u{1}').expect(&open).0);
    assert!(held.is_empty(), "{held}");
    // (each lot's price in real dollars and its size, the index, the price level)
    let read = || month::with_held(|s| {
        let lots: HashMap<String, (f64, f64)> = s.landKept.iter().flat_map(|k| k.0.iter()).map(|(b, k)| (b.clone(), (k.0.0, k.1.0))).collect();
        Ok((lots, s.econ.landIdx.0, s.econ.history.last().unwrap().cpi.unwrap().0))
    }).unwrap();
    // Month by month, each lot against itself: a lot counts in every month it stands whole, as the index counts it, so lots
    // joined or split on the way do not open a gap (32 of 1,473 did in one run, and had risen far more than the rest).
    let mut was: Option<(HashMap<String, (f64, f64)>, f64, f64)> = None;
    let (mut lots_rose, mut idx_rose) = (1.0, 1.0);
    for m in 0..24 {
        let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(!r.starts_with("error"), "{r}");
        month::with_held(|s| { s.gameOver = engine_rs::state::Nullable::Null; Ok(()) }).unwrap();
        let now = read();
        if let Some((lots0, idx0, cpi0)) = &was {
            let rose: Vec<f64> = now.0.iter().filter_map(|(b, k)| lots0.get(b).filter(|w| w.1 == k.1).map(|w| (k.0 / w.0).ln())).collect();
            assert!(rose.len() > 100, "{} lots", rose.len());
            lots_rose *= (rose.iter().sum::<f64>() / rose.len() as f64).exp() * now.2 / cpi0;
            idx_rose *= now.1 / idx0;
            assert!((idx_rose / lots_rose).ln().abs() < 0.001, "month {m}: the index has moved {idx_rose:.4} times and the lots {lots_rose:.4}");
        }
        was = Some(now);
    }
    println!("the lots rose {lots_rose:.4} times in 23 months, the index {idx_rose:.4}");
}
