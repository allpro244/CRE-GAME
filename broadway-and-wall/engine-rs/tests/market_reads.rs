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
        // Compare the published sheet with the full search. Then put the
        // LTV ceiling one representable dollar amount either side of a tie
        // with the risk model. Isolate that test by removing other ceilings.
        for mut p in quote::products().filter(quote::on_income) {
            for i in 0..24 {
                let klass = Some(["office", "multifamily", "industrial"][i % 3]);
                let condition = Some(["worn", "standard"][i % 2]);
                let at = quote::LossAt {
                    yield_pct: Some(1.0 + i as f64 * 0.65),
                    rate_pct: Some(3.0 + i as f64 * 0.2),
                };
                let sheet = |fast| quote::stated_ltv(s, &p, klass, condition, 0.0, at, 1.0, fast);
                assert_eq!(sheet(true).to_bits(), sheet(false).to_bits());
            }
            p.bridge = true;
            p.floating = false;
            p.min_loan = 0.0;
            p.debt_yield = 0.0;
            let price = 21_234_567.0;
            let klass = Some("office");
            for noi in [100_000.0, 1_000_000.0, 3_000_000.0] {
                let at = quote::LossAt {
                    yield_pct: Some(100.0 * noi / price),
                    rate_pct: Some(5.25),
                };
                let model = quote::desk_advance(s, &p, klass, 0.0, at, None) * price;
                let k = if p.term_m <= p.io_m {
                    5.25 / 100.0
                } else {
                    12.0 * quote::monthly_payment(1.0, 5.25, p.amort_years)
                };
                let cover = noi / (k * quote::required_dscr(s, &p, None)).max(1e-6);
                for bits in model.to_bits() - 1..=model.to_bits() + 1 {
                    let cap = f64::from_bits(bits);
                    let (amount, _, reason) =
                        quote::size_rest(s, &p, cap, price, noi, 5.25, None, klass, None);
                    // (a bridge loan is held to its coverage as any other is)
                    assert_eq!(amount, engine_rs::jsnum::round(model.min(cap).min(cover)));
                    let expected = if cover < model.min(cap) {
                        "coverage"
                    } else if model >= cap {
                        "advance rate"
                    } else {
                        "risk model"
                    };
                    assert_eq!(reason, expected);
                }
            }
        }
        Ok(())
    })
    .unwrap();
}
#[cfg(not(test))]
fn main() {
    market_reads();
}
