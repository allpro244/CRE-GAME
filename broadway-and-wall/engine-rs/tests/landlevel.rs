//! LAND IS PRICED BY WHAT LOTS SOLD FOR, NOT BY THIS MONTH'S BUILDER'S SUM. A past sale keeps the level it was struck at whatever
//! rents and yields do after it, a jump in every builder's sum reaches the price slowly, and like lots on a street are priced alike.
#![cfg(feature = "typed-state")]

use engine_rs::month::{self, apprmonth, land, lots, value};
use std::io::Read;

fn gz(name: &str) -> String {
    let p = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("regress").join(name);
    let mut s = String::new();
    flate2::read::GzDecoder::new(std::fs::File::open(p).unwrap()).read_to_string(&mut s).unwrap();
    s
}

#[test]
fn a_jump_in_the_builders_sum_does_not_jump_the_price() {
    engine_rs::state::load_parcels(&gz("town0.parcels-6a0d2a4c.json.gz")).unwrap();
    engine_rs::state::load_adjacency(&gz("town0.adjacency.json.gz")).unwrap();
    month::hold_state(serde_json::from_str(&gz("conserve-550991-m060.state.json.gz")).unwrap());
    for _ in 0..14 { let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0); assert!(!r.starts_with("error"), "{r}"); }
    month::with_held(|s| {
        lots::with_parcels(|p| {
            let total = |s: &engine_rs::state::types::GameState| -> (f64, usize, usize) {
                let mk = land::market_of(&s.econ).unwrap();
                let lp = value::LandPx::new(&s.econ, Some(&mk));
                let mut snap = lots::TownSnap::new(s, p);
                let (mut t, mut n, mut zero) = (0.0, 0, 0);
                for (b, _) in p.0.iter() { let Some(r) = lots::resolve_rec(p, s, &mut snap, b) else { continue }; if !(r.lotArea.0 > 0.0) { continue; } let v = lp.value(&r); n += 1; if !(v > 0.0) { zero += 1; } t += v; }
                (t, n, zero)
            };
            let (was, n, zero) = total(s);
            assert!(n > 500 && zero == 0, "{zero} of {n} lots are worth nothing");
            let sales: Vec<_> = s.econ.landLevel.as_ref().unwrap().sales.iter().map(|c| (c.d.clone(), c.m.0, c.lv.0)).collect();
            assert!(sales.len() >= 5, "only {} lots sold: the test has nothing to hold", sales.len());
            // yields up a third overnight: a builder's sum on most lots falls to a fraction
            for k in ["office", "retail", "multifamily", "industrial"] { let c = s.econ.capRate.get(k).unwrap().0; s.econ.capRate.set(k, engine_rs::state::JsNum(c * 1.33)); }
            let (same, _, _) = total(s);
            assert!((same / was - 1.0).abs() < 1e-9, "the price moved {:.1}% before any sale or month", 100.0 * (same / was - 1.0));
            s.month.0 += 1.0;
            apprmonth::tick_land_comps(s, p);
            let (after, _, _) = total(s);
            println!("a month after yields rose a third, land moved {:+.1}% on {} sales", 100.0 * (after / was - 1.0), sales.len());
            assert!(after < was, "the shock must reach the price");
            assert!(after / was > 0.93, "land fell {:.0}% in a month", 100.0 * (1.0 - after / was));
let kept: Vec<_> = s.econ.landLevel.as_ref().unwrap().sales.iter().map(|c| (c.d.clone(), c.m.0, c.lv.0)).collect();
            assert_eq!(kept, sales, "a past sale was re-read");
        });
        Ok(())
    }).unwrap();
}
