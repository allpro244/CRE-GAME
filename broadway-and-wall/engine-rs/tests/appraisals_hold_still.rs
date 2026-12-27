//! An unchanged building's appraisal does not leap from one month to the next because of the land under it. The site is worth
//! what a builder would pay, a thin remainder that swings many times over with each month's rents and yields, so it is kept as
//! every lot's own price is (month/apprmonth.rs tick_land_kept).
#![cfg(feature = "typed-state")]

use engine_rs::month::{flats, land, lots, value, with_held};
use engine_rs::state::types::AssetClass;
use std::collections::HashMap;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}

#[test]
fn the_land_under_a_building_does_not_make_its_appraisal_leap() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    let (mut on_site, mut swings, mut leaps) = (0, 0, Vec::new());
    // three saved years of the town: few of its buildings are worth their site at any one time
    let saves: [&[u8]; 3] = [include_bytes!("../regress/conserve-550991-m012.state.json.gz"), include_bytes!("../regress/conserve-550991-m060.state.json.gz"), include_bytes!("../regress/conserve-550991-m120.state.json.gz")];
    for save in saves {
        assert_eq!(engine_rs::state_hold(&inflate(save)), "");
        // each building's appraisal, what it is worth on its income, its feet and grade, and what a builder would pay that month
        let mut seen: HashMap<String, (f64, f64, f64, &'static str, f64)> = HashMap::new();
        for month in 0..36 {
            let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
            assert!(r.starts_with("{\"at\":null"), "{}", &r[..r.len().min(200)]);
            with_held(|s| {
                s.gameOver = engine_rs::state::Nullable::Null;
                let s = &*s;
                let mk = land::market_of(&s.econ);
                let lp = value::LandPx::new(&s.econ, mk.as_ref());
                lots::with_parcels(|p| {
                    let mut snap = lots::TownSnap::new(s, p);
                    let mut now = HashMap::new();
                    for (b, _) in &p.0 {
                        let Some(rec) = lots::resolve_rec(p, s, &mut snap, b).filter(|r| r.class != AssetClass::Land && r.bldgArea.0 > 0.0 && r.lotArea.0 > 0.0) else { continue };
                        let grade = flats::grade_of(s, &rec);
                        let (v, earns) = (value::asset_value(&lp, &rec, &s.econ, grade, None), value::income_value_as_is(&rec, &s.econ, grade, None));
                        let mut bare = rec.clone();
                        (bare.bldgArea.0, bare.class) = (0.0, AssetClass::Land);
                        let builder = lp.builder(&bare);
                        // (the first month has nothing kept yet)
                        if let Some(&(v0, e0, sf, g, b0)) = seen.get(b).filter(|_| month > 1) {
                            let moved = |x: f64, y: f64| x > 0.0 && y > 0.0 && (y / x).ln().abs() > 0.15;
                            if sf == rec.bldgArea.0 && g == grade && e0 > 0.0 && (earns / e0).ln().abs() < 0.05 {
                                if v > earns * 1.001 { on_site += 1; if moved(b0, builder) { swings += 1; } }
                                if moved(v0, v) { leaps.push(format!("{b} month {month}: {v0:.0} to {v:.0}, on its income {earns:.0}, a builder {b0:.0} to {builder:.0}")); }
                            }
                        }
                        now.insert(b.clone(), (v, earns, rec.bldgArea.0, grade, builder));
                    }
                    seen = now;
                });
                Ok(())
            }).unwrap();
        }
    }
    assert!(leaps.is_empty(), "{leaps:#?}");
    // (it is a test of something: there are buildings worth their site, and what a builder would pay for those did swing)
    println!("{on_site} appraisals rest on the site, a builder's price swung under {swings}");
    assert!(on_site >= 20 && swings >= 1, "{on_site} appraisals rest on the site, a builder's price swung under {swings}");
}
