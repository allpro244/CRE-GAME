//! The clients of a pension or core account take money back when buildings have run ahead of the rest of what they hold
//! (month/clients.rs): the firm pays from what it has over and sells buildings for the rest. It never had to.
#![cfg(feature = "typed-state")]

use engine_rs::month::with_held;
use engine_rs::state::types::*;
use engine_rs::state::JsNum;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
/// Two years of the same town. `fall`: what is left of the rest of the clients' money. For each account: what it has paid
/// out, what it still owes its clients, and the buildings it gave up.
fn play(fall: f64) -> Vec<(String, f64, f64, usize)> {
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    let months = |n: usize| for _ in 0..n {
        let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(r.starts_with("{\"at\":null"), "the runner stops: {}", &r[..r.len().min(200)]);
        with_held(|s| { s.gameOver = engine_rs::state::Nullable::Null; Ok(()) }).unwrap();
    };
    // the first review, in June, writes down what the clients hold
    months(12);
    let start: Vec<(String, f64, Vec<String>)> = with_held(|s| {
        let mut out = Vec::new();
        for r in s.rivals.iter_mut().filter(|r| r.failedM.is_none() && r.retiredM.is_none()) {
            let Some(c) = r.clients.as_mut() else { continue };
            c.other = JsNum(c.other.0 * fall);
            out.push((r.id.clone(), r.distributed.map_or(0.0, |v| v.0), r.bbls.to_vec()));
        }
        Ok(out)
    }).unwrap();
    months(24);
    with_held(|s| Ok(start.iter().filter_map(|(id, paid, had)| {
        let r = s.rivals.iter().find(|r| r.id == *id)?;
        Some((r.name.clone(), r.distributed.map_or(0.0, |v| v.0) - paid, r.clients.as_ref()?.due.0, had.iter().filter(|b| !r.bbls.contains(b)).count()))
    }).collect())).unwrap()
}

#[cfg_attr(test, test)]
fn clients_whose_other_money_falls_are_paid_back() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    let (same, fell) = (play(1.0), play(0.5));
    for (a, b) in same.iter().zip(&fell) { println!("{}: paid out {:.1}M and {:.1}M, gave up {} and {} buildings, owes {:.1}M", a.0, a.1 / 1e6, b.1 / 1e6, a.3, b.3, b.2 / 1e6); }
    assert!(!fell.is_empty(), "no pension or core account in the town");
    let sum = |x: &[(String, f64, f64, usize)]| (x.iter().map(|r| r.1).sum::<f64>(), x.iter().map(|r| r.3).sum::<usize>());
    let ((paid0, sold0), (paid1, sold1)) = (sum(&same), sum(&fell));
    assert!(paid1 > 1.5 * paid0.max(1.0), "the clients' other money halved and the accounts paid out {paid1:.0} against {paid0:.0}");
    // money raised for the clients goes to them, not into other buildings
    for x in fell.iter().filter(|x| x.3 >= 5) { assert!(x.1 > 0.0, "{} gave up {} buildings, owes its clients {:.0} and paid out nothing", x.0, x.3, x.2); }
    assert!(sold1 > sold0, "the accounts gave up {sold1} buildings against {sold0}");
}

#[cfg(not(test))]
fn main() {
    clients_whose_other_money_falls_are_paid_back();
}
