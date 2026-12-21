//! A rival's opening reserve must be identical to reading its bills alone.
#![cfg(feature = "typed-state")]

use engine_rs::{
    self as engine,
    month::{firmbills, lots, maturities::Town, with_held},
};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data)
        .read_to_string(&mut s)
        .unwrap();
    s
}

#[cfg_attr(test, test)]
fn finance_batch() {
    let parcels = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine::parcels_load(&parcels).parse::<usize>().unwrap() > 0);
    engine::adjacency_load(&inflate(include_bytes!(
        "../regress/town0.adjacency.json.gz"
    )));
    let save = inflate(include_bytes!(
        "../regress/conserve-550991-m120.state.json.gz"
    ));
    assert_eq!(engine::state_hold(&save), "");
    with_held(|s| {
        lots::with_parcels(|p| {
            for stress in [false, true] {
                if stress {
                    // A broad maturity wall exercises multiple chunks, firm
                    // limits, a changed lending market and many rows per firm.
                    for (_, loan) in &mut s.cityLoans.as_mut().unwrap().0 {
                        loan.maturityM = s.month;
                    }
                    s.econ.indexRate.0 += 3.0;
                    s.lenders.as_mut().unwrap()[0].appetite.0 = 0.0;
                }
                let mut count = 0;
                let expected = Town::new(s, p).read(s, |lp, recs, _| {
                    s.rivals
                        .iter()
                        .enumerate()
                        .filter(|(_, r)| r.failedM.is_none())
                        .map(|(i, r)| {
                            let bills = firmbills::bills_of(s, lp, recs, r);
                            count += bills.gaps.len();
                            (i, bills.reserve.to_bits())
                        })
                        .collect::<Vec<_>>()
                });
                assert!(count > if stress { 128 } else { 0 });
                assert!(expected.iter().any(|x| x.1 != 0));
                let actual =
                    Town::new(s, p).read(s, |lp, recs, _| firmbills::opening_reserves(s, lp, recs));
                assert_eq!(
                    actual
                        .into_iter()
                        .map(|(i, x)| (i, x.to_bits()))
                        .collect::<Vec<_>>(),
                    expected
                );
            }
        });
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    finance_batch();
}
