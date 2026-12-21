//! The annual survey must reconsider builder capacity on each run and
//! observe construction leverage only when a bank-dependent firm qualifies.
#![cfg(feature = "typed-state")]

use engine_rs::month::{devfeas, with_held};
use std::io::Read;

fn inflate(bytes: &[u8]) -> String {
    let mut text = String::new();
    flate2::read::GzDecoder::new(bytes)
        .read_to_string(&mut text)
        .unwrap();
    text
}

#[cfg_attr(test, test)]
fn survey_rechecks_capacity() {
    let parcels = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&parcels).parse::<usize>().unwrap() > 0);
    let adj = inflate(include_bytes!("../regress/town0.adjacency.json.gz"));
    assert!(!engine_rs::adjacency_load(&adj).starts_with("error"));
    let start = inflate(include_bytes!(
        "../regress/conserve-550991-m060.state.json.gz"
    ));
    let run = |no_cash: bool| {
        assert_eq!(engine_rs::state_hold(&start), "");
        with_held(|s| {
            s.econ.ltcUsualM = None;
            if no_cash {
                for firm in &mut s.rivals {
                    firm.cash.0 = 0.0;
                }
            }
            devfeas::refresh_development_feasibility(s);
            let hurdles = s.econ.siteHurdle.as_ref().unwrap();
            if no_cash {
                assert!(hurdles.0.is_empty());
                assert!(s.econ.ltcUsualM.is_none());
            } else {
                assert!(!hurdles.0.is_empty());
                assert_eq!(s.econ.ltcUsualM.unwrap().0, s.month.0);
            }
            Ok(())
        })
        .unwrap();
        engine_rs::state_held()
    };
    let first = run(false);
    run(true);
    assert!(first == run(false));
}

#[cfg(not(test))]
fn main() {
    survey_rechecks_capacity();
}
