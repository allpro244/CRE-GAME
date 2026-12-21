//! Switching towns and financial inputs must leave no stale market reads.
#![cfg(feature = "typed-state")]

use engine_rs::month::{lots, owners, quote, with_held};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data)
        .read_to_string(&mut s)
        .unwrap();
    s
}

#[cfg_attr(test, test)]
fn market_reads() {
    let original = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    let mut empty: engine_rs::state::JsMap<engine_rs::state::types::ParcelRecord> =
        serde_json::from_str(&original).unwrap();
    for (_, lot) in &mut empty.0 {
        lot.bldgArea.0 = 0.0;
    }
    let land = serde_json::to_string(&empty).unwrap();
    let load = |text: &str| assert_eq!(engine_rs::parcels_load(text), empty.0.len().to_string());
    let save = inflate(include_bytes!(
        "../regress/conserve-550991-m120.state.json.gz"
    ));
    load(&original);
    assert_eq!(engine_rs::state_hold(&save), "");
    let count = || {
        with_held(|s| {
            Ok(lots::with_parcels(|p| {
                owners::base_register(s, p).holders.len()
            }))
        })
        .unwrap()
    };
    let built = count();
    let vacant = with_held(|s| Ok(owners::base_register(s, &empty).holders.len())).unwrap();
    assert!(built > vacant);
    assert_eq!(count(), built);
    load(&land);
    assert_eq!(count(), vacant);
    load(&original);
    assert_eq!(count(), built);

    // Evaluate in both orders to catch risk factors leaking between products,
    // collateral types, rates or yields.
    with_held(|s| {
        let sweep = |i: usize| {
            let input = quote::LossAt {
                rate_pct: Some(2.0 + (i % 17) as f64 * 0.25),
                yield_pct: Some(3.0 + (i % 23) as f64 * 0.375),
            };
            let class = ["office", "retail", "land"][i % 3];
            quote::products()
                .map(|p| {
                    quote::desk_advance(s, &p, Some(class), (i % 2) as f64 * 0.3, input, None)
                        .to_bits()
                })
                .collect::<Vec<_>>()
        };
        let rows: Vec<_> = (0..96).map(sweep).collect();
        assert!(rows.windows(2).any(|w| w[0] != w[1]));
        for i in (0..rows.len()).rev() {
            assert_eq!(rows[i], sweep(i));
        }
        Ok(())
    })
    .unwrap();
}
#[cfg(not(test))]
fn main() {
    market_reads();
}
