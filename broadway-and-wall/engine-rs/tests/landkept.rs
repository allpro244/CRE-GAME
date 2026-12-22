//! A LOT'S PRICE FOLLOWS THE EVIDENCE OVER A YEAR (apprmonth.rs tick_land_kept): a jump in yields does not jump the price of
//! land, it does reach it, and a lot that changes its size is priced afresh.
#![cfg(feature = "typed-state")]

use engine_rs::month::{self, apprmonth, land, lots, value};
use engine_rs::state::{types::GameState, JsNum};
use std::io::Read;

fn gz(name: &str) -> String {
    let p = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("regress").join(name);
    let mut s = String::new();
    flate2::read::GzDecoder::new(std::fs::File::open(p).unwrap()).read_to_string(&mut s).unwrap();
    s
}
fn town(s: &GameState) -> f64 {
    lots::with_parcels(|p| {
        let mk = land::market_of(&s.econ).unwrap();
        let lp = value::LandPx::new(&s.econ, Some(&mk));
        p.0.iter().filter_map(|(b, _)| lots::resolve_rec_only(p, s, b)).filter(|r| r.lotArea.0 > 0.0).map(|r| { let v = lp.value(&r); assert!(v > 0.0, "{} is worth {v}", r.bbl); v }).sum()
    })
}

#[test]
fn a_jump_in_yields_reaches_the_price_of_land_over_a_year() {
    engine_rs::state::load_parcels(&gz("town0.parcels-6a0d2a4c.json.gz")).unwrap();
    engine_rs::state::load_adjacency(&gz("town0.adjacency.json.gz")).unwrap();
    month::hold_state(serde_json::from_str(&gz("conserve-550991-m060.state.json.gz")).unwrap());
    month::with_held(|s| {
        lots::with_parcels(|p| apprmonth::tick_land_kept(s, p));
        let was = town(s);
        for k in ["office", "retail", "multifamily", "industrial"] { let c = s.econ.capRate.get(k).unwrap().0; s.econ.capRate.set(k, JsNum(c * 1.33)); }
        assert!((town(s) / was - 1.0).abs() < 1e-9, "the price moved before any month");
        let mut at = vec![1.0];
        for _ in 0..24 { lots::with_parcels(|p| apprmonth::tick_land_kept(s, p)); at.push(town(s) / was); }
        println!("yields up a third: land at {:.3} after a month, {:.3} after a year, {:.3} after two", at[1], at[12], at[24]);
        assert!(at[1] < 1.0 && at[1] > 0.93, "the first month took it to {:.3}", at[1]);
        // half of the change in a year, a quarter more in the next
        let (one, two) = (1.0 - at[12], 1.0 - at[24]);
        assert!((two / one - 1.5).abs() < 0.02, "a year took {one:.3}, two took {two:.3}");
        // joined to another, it is a new lot
        lots::with_parcels(|p| {
            let mk = land::market_of(&s.econ).unwrap();
            let lp = value::LandPx::new(&s.econ, Some(&mk));
            let mut r = p.0.iter().filter_map(|(b, _)| lots::resolve_rec_only(p, s, b)).find(|r| r.landKept.is_some() && r.lotArea.0 > 5000.0).unwrap();
            r.lotArea = JsNum(r.lotArea.0 * 2.0);
            let joined = lp.psf(&r);
            r.landKept = None;
            assert_eq!(joined, lp.psf(&r));
        });
        Ok(())
    }).unwrap();
}

/// A bad lot is still worth what the cheapest places pay for a house lot.
#[test]
fn no_lot_is_worth_less_than_a_house_lot() {
    engine_rs::state::load_parcels(&gz("town0.parcels-6a0d2a4c.json.gz")).unwrap();
    engine_rs::state::load_adjacency(&gz("town0.adjacency.json.gz")).unwrap();
    let mut s: GameState = serde_json::from_str(&gz("conserve-550991-m060.state.json.gz")).unwrap();
    // nothing pays to build: rents at a tenth
    for k in ["office", "retail", "multifamily", "industrial"] {
        for m in [Some(&mut s.econ.rentIdx), s.econ.effRentIdx.as_mut()].into_iter().flatten() { let v = m.get(k).unwrap().0; m.set(k, JsNum(v * 0.1)); }
    }
    s.landKept = None;
    let cpi = s.econ.cpi.map_or(1.0, |v| v.0);
    lots::with_parcels(|p| {
        let mk = land::market_of(&s.econ).unwrap();
        let lp = value::LandPx::new(&s.econ, Some(&mk));
        let mut least = f64::INFINITY;
        for (b, _) in p.0.iter() {
            let Some(r) = lots::resolve_rec_only(p, &s, b) else { continue };
            if r.lotArea.0 >= 1_000.0 { least = least.min(lp.value(&r) / cpi); }
        }
        println!("with rents at a tenth the cheapest lot is worth {least:.0} opening dollars");
        assert!(least > 3_000.0, "{least:.0}");
    });
}
