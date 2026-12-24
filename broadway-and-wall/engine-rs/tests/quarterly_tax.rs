//! A firm pays its income tax in four estimated payments, in April, June, September and December (month/firmend.rs
//! tax_installment, 26 USC 6655), and never a year of it in one January bill.
#![cfg(feature = "typed-state")]

use engine_rs::month::with_held;
use std::collections::HashMap;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}

#[cfg_attr(test, test)]
fn no_january_bill() {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    let paid = || with_held(|s| Ok((s.month.0, s.rivals.iter().map(|r| (r.id.clone(), r.taxPaid.map_or(0.0, |v| v.0))).collect::<HashMap<_, _>>()))).unwrap();
    let mut by = [0.0; 12];
    let (_, mut was) = paid();
    for _ in 0..12 {
        let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(!r.starts_with("error"), "{r}");
        let (m, now) = paid();
        by[(m % 12.0) as usize] += now.iter().map(|(k, v)| v - was.get(k).copied().unwrap_or(0.0)).sum::<f64>();
        was = now;
    }
    let year: f64 = by.iter().sum();
    println!("tax paid by month, January first: {by:?}");
    assert!(year > 0.0, "nobody paid tax");
    // (a sale's gains tax is still paid in the month of the sale)
    assert!(by[0] < 0.4 * year, "January took {} of the year's {year}", by[0]);
    for m in [3, 5, 8, 11] { assert!(by[m] > 0.08 * year, "month {m} took {} of the year's {year}", by[m]); }
}

#[cfg(not(test))]
fn main() {
    no_january_bill();
}
