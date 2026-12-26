//! Re-underwrite each planned approach from scratch on the opening book.
//! Restoring the inputs also restores the reach draws and the firms' doors.
#![cfg(feature = "typed-state")]

use engine_rs::month::{deskcalls, firmplans, lots, maturities::Town, room, with_held};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data)
        .read_to_string(&mut s)
        .unwrap();
    s
}

#[cfg_attr(test, test)]
fn offmarket_calls_match_fresh_underwriting() {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    let adj = inflate(include_bytes!("../regress/town0.adjacency.json.gz"));
    assert!(!engine_rs::adjacency_load(&adj).starts_with("error"));
    for save in [
        &include_bytes!("../regress/conserve-550991-m060.state.json.gz")[..],
        &include_bytes!("../regress/conserve-550991-m120.state.json.gz")[..],
    ] {
        let start = inflate(save);
        assert_eq!(engine_rs::state_hold(&start), "");
        let calls = with_held(|s| Ok(lots::with_parcels(|p| deskcalls::desk_calls(s, p)))).unwrap();
        assert!(!calls.is_empty());
        assert_eq!(engine_rs::state_hold(&start), "");
        with_held(|s| {
            lots::with_parcels(|p| {
                for call in calls {
                    let buyer = &s.rivals[call.r];
                    let town = Town::new(s, p);
                    let (limit, keep) = town.read(s, |lp, recs, lot_for| {
                        let lot = lot_for(&call.rec);
                        let limit = firmplans::firm_limit(
                            s,
                            lp,
                            recs,
                            buyer,
                            &call.rec,
                            None,
                            &firmplans::PlanOpts::default(),
                            lot.as_ref(),
                        )
                        .unwrap();
                        // (its own scheme here, or what its schemes on file still need)
                        let build = limit.plan.inputs.build.unwrap_or(0.);
                        let keep = room::build_keep(s, lp, recs, buyer, build, &call.rec.bbl);
                        (limit, keep)
                    });
                    assert_eq!(limit.max.to_bits(), call.max.to_bits());
                    assert_eq!(keep.to_bits(), call.keep.to_bits());
                }
            });
            Ok(())
        })
        .unwrap();
    }
}

#[cfg(not(test))]
fn main() {
    offmarket_calls_match_fresh_underwriting();
}
