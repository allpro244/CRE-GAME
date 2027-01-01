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

/// What a firm can pay is worked out on the loan it takes at that price, and no price it could pay is left out: checked
/// against every price in turn.
#[test]
fn a_firm_reaches_as_far_as_the_loan_it_takes_at_that_price() {
    use engine_rs::month::room::equity_on;
    hold();
    with_held(|s| {
        let i = s.rivals.iter().position(|r| r.failedM.is_none() && r.mind.is_some()).unwrap();
        let (mut borrowed, mut seen) = (0, 0);
        for target in [0.15, 0.2, 0.28, 0.35, 0.55] {
            for owes in [0.0, 0.1, 0.2, 0.3] {
                for avail in [4e5, 2e6, 9e6] {
                    let r = &mut s.rivals[i];
                    let m = r.mind.as_mut().unwrap();
                    (m.ltvTarget, m.ltvMax) = (JsNum(target), JsNum(0.6));
                    (r.debt, r.aum, r.fundTerms) = (JsNum(owes * 2e7), Some(JsNum(2e7)), None);
                    let book = borrows(s, &s.rivals[i]);
                    let need = |p: f64| equity_on(s, p, book.on_new(p).min(0.65), 4e7);
                    let most = book.reach(avail, 0.65, 4e7, 0.0);
                    let tried = (1..4000).map(|k| k as f64 * 1e4).filter(|p| need(*p) <= avail).fold(0.0, f64::max);
                    assert!((most - tried).abs() <= 1.1e4, "target {target}, owes {owes}, {avail} in hand: {most} against {tried}");
                    seen += 1;
                    if target < 0.4 && book.on_new(1e8) == 0.0 && most > avail { borrowed += 1; }
                    // a price it could only pay by borrowing more than it would is not one it can pay
                    for upto in [avail * 0.9, avail * 1.3, avail * 1.9] {
                        let r = book.reach(avail, 0.65, 4e7, upto);
                        assert!(r < upto || need(upto) <= avail * 1.0001, "target {target}, owes {owes}: told it can pay {upto} with {avail}, which takes {}", need(upto));
                    }
                }
            }
        }
        // (the fault: no loan on a building dearer than it can buy, and so none on the one it can)
        assert!(borrowed > 0, "none of {seen} books borrows on what it can reach and not on a dearer building");
        Ok(())
    }).unwrap();
}
