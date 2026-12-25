//! An owner that owes little takes an ordinary loan on some of its buildings and none on the rest (month/room.rs Borrows).
#![cfg(feature = "typed-state")]

use engine_rs::month::room::{borrows, WHOLE_LOAN};
use engine_rs::month::with_held;
use engine_rs::state::JsNum;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn hold() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
}

#[test]
fn the_loans_are_ordinary_and_the_book_keeps_its_target() {
    hold();
    with_held(|s| {
        let i = s.rivals.iter().position(|r| r.failedM.is_none() && r.mind.is_some()).unwrap();
        for target in [0.1, 0.14, 0.21, 0.3, 0.35, 0.4] {
            let r = &mut s.rivals[i];
            let m = r.mind.as_mut().unwrap();
            (m.ltvTarget, m.ltvMax) = (JsNum(target), JsNum(0.6));
            (r.debt, r.aum, r.fundTerms) = (JsNum(0.0), Some(JsNum(0.0)), None);
            let (mut debt, mut assets, mut lent) = (0.0, 0.0, Vec::new());
            for k in 0..60 {
                let price = 1e6 * (1.0 + (k * 7 % 5) as f64);
                let book = borrows(s, &s.rivals[i]);
                let a = book.on_new(price);
                if a > 0.0 { lent.push(a); }
                debt += a * price;
                assets += price;
                s.rivals[i].debt = JsNum(debt);
                s.rivals[i].aum = Some(JsNum(assets));
            }
            assert!(lent.iter().all(|a| (*a - WHOLE_LOAN).abs() < 1e-9), "{target}: {lent:?}");
            assert!((debt / assets - target).abs() < 0.03, "{target}: the book came to {}", debt / assets);
        }
        // an owner that aims at an ordinary mortgage borrows its target on each
        s.rivals[i].mind.as_mut().unwrap().ltvTarget = JsNum(0.55);
        assert_eq!(borrows(s, &s.rivals[i]).on_new(1e6), 0.55);
        Ok(())
    }).unwrap();
}

#[test]
fn an_owner_that_owes_little_buys_with_an_ordinary_loan_or_with_cash() {
    hold();
    let mut lent: Vec<f64> = Vec::new();
    for _ in 0..48 {
        let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(r.starts_with("{\"at\":null"), "{}", &r[..r.len().min(200)]);
        with_held(|s| {
            s.gameOver = engine_rs::state::Nullable::Null;
            let m = s.month.0;
            for (b, l) in s.cityLoans.iter().flat_map(|x| &x.0) {
                if l.originM.0 != m || l.klass == "land" || l.klass == "construction" || !(l.origValue.0 > 0.0) { continue; }
                if !s.comps.iter().flatten().any(|c| c.m.0 == m && c.bbl == *b) { continue; }
                let low = s.rivals.iter().any(|r| r.id == l.obligorId && r.mind.as_ref().is_some_and(|x| x.ltvTarget.0 < 0.4));
                if low { lent.push(l.balance.0 / l.origValue.0); }
            }
            Ok(())
        }).unwrap();
    }
    assert!(lent.len() >= 3, "{lent:?}");
    let mean = lent.iter().sum::<f64>() / lent.len() as f64;
    assert!(mean > 0.38, "loans of {:.0}% of the price on average, over {} loans", 100.0 * mean, lent.len());
}
