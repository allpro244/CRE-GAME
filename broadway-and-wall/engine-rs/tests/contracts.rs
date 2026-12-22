//! A SIGNED SITE PASSES ITS OWN START. A firm signs a site and starts it 19 months later on one sum
//! (month/streetread.rs site_worth). When the two were different sums, four contracts in ten failed the start's on the
//! day they were signed. This plays the recorded town forward and holds each month's new contracts to the start's test.
#![cfg(feature = "typed-state")]

use engine_rs::month::{self, devplan, land, lots, streetread};
use std::io::Read;

fn gz(name: &str) -> String {
    let p = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("regress").join(name);
    let mut s = String::new();
    flate2::read::GzDecoder::new(std::fs::File::open(p).unwrap()).read_to_string(&mut s).unwrap();
    s
}

#[test]
fn contracts_pass_the_start_they_were_signed_for() {
    engine_rs::state::load_parcels(&gz("town0.parcels-6a0d2a4c.json.gz")).unwrap();
    engine_rs::state::load_adjacency(&gz("town0.adjacency.json.gz")).unwrap();
    month::hold_state(serde_json::from_str(&gz("conserve-550991-m060.state.json.gz")).unwrap());
    let (mut signed, mut fail) = (0, 0);
    for _ in 0..18 {
        let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(!r.starts_with("error"), "{r}");
        month::with_held(|s| {
            let mk = land::market_of(&s.econ).unwrap();
            let stretch = streetread::equity_stretch(s);
            lots::with_parcels(|p| for pl in s.cityPlans.iter().flatten() {
                let (Some(c), Some(id)) = (&pl.contract, &pl.firmId) else { continue };
                // a site put together from several lots, and one with a building to clear, are priced on more than the plan
                if pl.decidedM.0 != s.month.0 || pl.assemble.is_some() || pl.redev == Some(true) { continue; }
                let Some(r) = s.rivals.iter().find(|r| r.id == *id) else { continue };
                let u = devplan::underwrite_development(s, p, &pl.bbl, &pl.r#use, pl.floors.0, pl.plate.0, Some(c.price.0), 0.0, None, pl.spec.0, Some(pl.ltc.0));
                signed += 1;
                if !u.is_some_and(|u| streetread::site_worth(s, r, &u.plan, &pl.r#use, &mk, stretch) >= c.price.0) { fail += 1; }
            });
            Ok(())
        }).unwrap();
    }
    println!("{fail} of {signed} contracts fail their start on the day they were signed");
    assert!(signed >= 10, "only {signed} contracts signed: the test has nothing to hold");
    // (what is left is the 19 months: the start reads vacancy nearer than the signing did)
    assert!(fail * 10 <= signed, "{fail} of {signed} contracts fail the start's sum on the day they were signed");
}
