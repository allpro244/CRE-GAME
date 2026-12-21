//! Check the shared borrower reads against independent full-book reads at the
//! exact lending limit, including the opening book and a later paydown.
#![cfg(feature = "typed-state")]

use engine_rs::month::{maturities::Town, position, rivaldebt, with_held, workout};
use std::io::Read;

fn inflate(bytes: &[u8]) -> String {
    let mut text = String::new();
    flate2::read::GzDecoder::new(bytes)
        .read_to_string(&mut text)
        .unwrap();
    text
}

#[cfg_attr(test, test)]
fn borrower_capacity_matches_full_book() {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    let parcels = serde_json::from_str(&table).unwrap();
    for save in [
        &include_bytes!("../regress/conserve-550991-m000.state.json.gz")[..],
        &include_bytes!("../regress/conserve-550991-m120.state.json.gz")[..],
    ] {
        assert_eq!(engine_rs::state_hold(&inflate(save)), "");
        with_held(|s| {
            let i = s.rivals.iter().position(|r| r.debt.0 > 0.0).unwrap();
            for after_payment in [false, true] {
                if after_payment {
                    let debt = s.rivals[i].debt.0;
                    rivaldebt::pay_down(s, i, debt);
                    assert!(s.rivals[i].debt.0 < debt);
                }
                let town = Town::new(s, &parcels);
                for r in &s.rivals {
                    for opening in [false, true] {
                        let limit = s
                            .lenders
                            .as_ref()
                            .unwrap()
                            .iter()
                            .filter(|l| l.failedM.is_none())
                            .map(|l| rivaldebt::desk_room(s, l, &r.id, opening))
                            .reduce(f64::max)
                            .unwrap();
                        assert!(limit.is_finite());
                        assert!(rivaldebt::desk_with_room(s, &r.id, limit, opening));
                        assert!(!rivaldebt::desk_with_room(s, &r.id, limit + 1.0, opening));
                    }
                    let p = position::position_of(s, Some(&town), r);
                    let full = workout::line_room(
                        s,
                        r,
                        r.aum.map_or(0., |x| x.0),
                        p.noi12,
                        r.markLand.map_or(0., |x| x.0),
                    );
                    assert_eq!(p.line.to_bits(), full.max(0.).to_bits());
                }
            }
            Ok(())
        })
        .unwrap();
    }
}

#[cfg(not(test))]
fn main() {
    borrower_capacity_matches_full_book();
}
