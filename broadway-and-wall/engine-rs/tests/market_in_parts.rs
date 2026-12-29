//! What the market did to a building's appraisal is told in parts: rents, cap rates and recent sales, each priced by
//! putting last time's figure back (month/apprmonth.rs why_moved). A fall in one of them is told as that one's, and the
//! market and the rent lists are left as they were.
#![cfg(feature = "typed-state")]

use engine_rs::month::{apprmonth, lots, with_held};
use engine_rs::state::types::GameState;
use engine_rs::state::JsNum;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
/// What moved the player's buildings, all together, with `turn` done to the market since they were last appraised:
/// (market, rents, cap rates, sales).
fn told(turn: impl Fn(&mut GameState)) -> (f64, f64, f64, f64) {
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| {
        for b in s.holdings.keys().map(|b| b.to_string()).collect::<Vec<_>>() { s.holdings.get_mut(&b).unwrap().apprBase = None; }
        lots::with_parcels(|p| apprmonth::stamp_bases(s, p));
        turn(s);
        Ok(())
    }).unwrap();
    let read = || engine_rs::iface_call("nextAppraisals", "[]", true);
    let (r, again) = (read(), read());
    assert_eq!(r, again, "asking changes nothing");
    let rows: serde_json::Value = serde_json::from_str(r.split('\u{1}').find(|x| x.starts_with('[')).unwrap_or(&r)).unwrap();
    let mut t = (0.0, 0.0, 0.0, 0.0);
    for w in rows.as_array().unwrap().iter().map(|x| &x["why"]).filter(|w| w["rent"].is_number()) {
        let g = |k: &str| w[k].as_f64().unwrap();
        t = (t.0 + g("market"), t.1 + g("rent"), t.2 + g("cap"), t.3 + g("sales"));
    }
    t
}

#[cfg_attr(test, test)]
fn the_market_is_told_in_parts() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    let near = |a: f64, b: f64| (a - b).abs() <= 0.01 * b.abs() + 50.0;
    // cap rates up a tenth, and nothing else
    let c = told(|s| for (_, v) in s.econ.capRate.0.iter_mut() { *v = JsNum(v.0 * 1.1); });
    assert!(c.0 < -10_000.0 && near(c.2, c.0) && c.1.abs() < 50.0 && c.3.abs() < 50.0, "cap rates: {c:?}");
    // rents down a tenth
    let r = told(|s| for (_, v) in s.econ.effRentIdx.as_mut().unwrap().0.iter_mut() { *v = JsNum(v.0 * 0.9); });
    assert!(r.0 < -10_000.0 && near(r.1, r.0) && r.2.abs() < 50.0 && r.3.abs() < 50.0, "rents: {r:?}");
    // buildings selling a tenth under what their income says
    let z = told(|s| for (_, v) in s.apprLag.as_mut().unwrap().0.iter_mut() { v.z = JsNum(v.z.0 * 0.9); });
    assert!(z.0 < -10_000.0 && near(z.3, z.0) && z.1.abs() < 50.0 && z.2.abs() < 50.0, "sales: {z:?}");
    // all at once: the parts still leave next to nothing over
    let a = told(|s| {
        for (_, v) in s.econ.capRate.0.iter_mut() { *v = JsNum(v.0 * 1.1); }
        for (_, v) in s.econ.effRentIdx.as_mut().unwrap().0.iter_mut() { *v = JsNum(v.0 * 0.9); }
        for (_, v) in s.apprLag.as_mut().unwrap().0.iter_mut() { v.z = JsNum(v.z.0 * 0.9); }
    });
    assert!(near(a.1 + a.2 + a.3, a.0) && a.1 < 0.0 && a.2 < 0.0 && a.3 < 0.0, "all: {a:?}");
    println!("{c:?} {r:?} {z:?} {a:?}");
}
