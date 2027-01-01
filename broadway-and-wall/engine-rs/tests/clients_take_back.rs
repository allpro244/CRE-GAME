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
/// An account over two years: its name, what its clients asked back and what they were paid of it, all it paid out, the
/// buildings it gave up.
struct Account { id: String, name: String, asked: f64, back: f64, paid: f64, sold: usize, due: f64 }
/// Two years of the same town. `fall`: what is left of the rest of the clients' money.
fn play(fall: f64) -> Vec<Account> {
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    let month = || {
        let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(r.starts_with("{\"at\":null"), "the runner stops: {}", &r[..r.len().min(200)]);
        with_held(|s| { s.gameOver = engine_rs::state::Nullable::Null; Ok(()) }).unwrap();
    };
    // the first review, in June, writes down what the clients hold
    for _ in 0..12 { month(); }
    let mut start: Vec<(Account, f64, Vec<String>)> = with_held(|s| {
        let mut out = Vec::new();
        for r in s.rivals.iter_mut().filter(|r| r.failedM.is_none() && r.retiredM.is_none()) {
            let Some(c) = r.clients.as_mut() else { continue };
            c.other = JsNum(c.other.0 * fall);
            out.push((Account { id: r.id.clone(), name: r.name.clone(), asked: 0.0, back: 0.0, paid: 0.0, sold: 0, due: c.due.0 }, r.distributed.map_or(0.0, |v| v.0), r.bbls.to_vec()));
        }
        Ok(out)
    }).unwrap();
    for _ in 0..24 {
        month();
        with_held(|s| {
            for (a, paid, had) in start.iter_mut() {
                let Some(r) = s.rivals.iter().find(|r| r.id == a.id) else { continue };
                let due = r.clients.as_ref().map_or(0.0, |c| c.due.0);
                // (a review writes the ask anew; between two of them it only falls, by what they are paid)
                if due > a.due { a.asked += due - a.due; } else { a.back += a.due - due; }
                a.due = due;
                a.paid = r.distributed.map_or(0.0, |v| v.0) - *paid;
                a.sold = had.iter().filter(|b| !r.bbls.contains(b)).count();
            }
            Ok(())
        }).unwrap();
    }
    start.into_iter().map(|x| x.0).collect()
}

#[cfg_attr(test, test)]
fn clients_whose_other_money_falls_are_paid_back() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    let (same, fell) = (play(1.0), play(0.5));
    for (which, v) in [("as it was", &same), ("halved", &fell)] {
        for a in v { println!("{which}: {}: asked back {:.1}M, had {:.1}M of it, paid out {:.1}M in all, gave up {} buildings, owes {:.1}M", a.name, a.asked / 1e6, a.back / 1e6, a.paid / 1e6, a.sold, a.due / 1e6); }
    }
    assert!(!fell.is_empty(), "no pension or core account in the town");
    let sum = |x: &[Account], f: fn(&Account) -> f64| x.iter().map(f).sum::<f64>();
    // (money with no use goes home whether they ask for it or not, payout.rs: what counts is what they asked for)
    let (back0, back1) = (sum(&same, |a| a.back), sum(&fell, |a| a.back));
    assert!(back1 > 3.0 * back0.max(1.0), "the clients' other money halved and they had {back1:.0} back against {back0:.0}");
    assert!(sum(&fell, |a| a.paid) > sum(&same, |a| a.paid), "and the accounts paid out no more in all");
    // money raised for the clients goes to them, not into other buildings
    for a in &fell { assert!(a.due <= 0.1 * a.asked || a.back >= 0.5 * a.asked, "{} was asked for {:.0} and has paid {:.0} of it back in two years", a.name, a.asked, a.back); }
}

#[cfg(not(test))]
fn main() {
    clients_whose_other_money_falls_are_paid_back();
}
