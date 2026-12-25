//! A competitor's loan is tested while it runs, as yours is (month/rivaltests.rs): signed with the tests its kind of lender
//! asks, paid down or swept when it fails one, and free again after two clean quarters.
#![cfg(feature = "typed-state")]

use engine_rs::month::{balloon, quote, rivaldebt, with_held};
use engine_rs::state::{types::*, JsNum};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn town() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
}
fn read<T>(f: impl FnOnce(&mut GameState) -> T) -> T {
    let mut out = None;
    with_held(|s| { out = Some(f(s)); Ok(()) }).unwrap();
    out.unwrap()
}
fn play() { let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0); assert!(r.starts_with("{\"at\":null"), "{}", &r[..r.len().min(200)]); }

/// Every building loan of a firm that earns its payments, for a firm that is current: (deed, firm).
fn sound(s: &GameState) -> Vec<(String, usize)> {
    s.cityLoans.as_ref().unwrap().0.iter().filter_map(|(b, x)| {
        let i = s.rivals.iter().position(|r| r.id == x.obligorId && r.failedM.is_none() && r.stressMs.is_none_or(|m| m.0 == 0.0) && r.bbls.iter().any(|d| d == b))?;
        (x.klass != "land" && x.heldBy.is_none() && x.maturityM.0 > s.month.0 + 24.0 && x.balance.0 > 100_000.0 && !s.listings.iter().any(|l| l.bbl == *b)).then(|| (b.clone(), i))
    }).collect()
}
/// A bank's test written on the loan, the building's last year at `cover` times what the loan costs a year.
fn write_test(s: &mut GameState, b: &str, asks: f64) {
    let m = s.month.0;
    let x = s.cityLoans.as_mut().unwrap().get_mut(b).unwrap();
    x.originM = JsNum(m - 24.0);
    x.test = Some(serde_json::from_value(serde_json::json!({ "minDSCR": asks, "maxLTV": 0 })).unwrap());
}

/// The loan a firm closes carries the coverage your loan from that lender would, on the same months.
#[cfg_attr(test, test)]
fn a_firm_signs_the_tests_you_sign() {
    town();
    read(|s| {
        let (mut bank, mut none) = (0, 0);
        for (b, i) in sound(s) {
            let mut t = s.clone();
            let (v, noi) = (4e6, 3.2e5);
            t.cityLoans.as_mut().unwrap().remove(&b);
            if !(rivaldebt::originate_row(&mut t, i, &b, 2e6, v, noi, rivaldebt::Ask { klass: Some("office"), ..Default::default() }, false) > 0.0) { continue; }
            let x = t.cityLoans.as_ref().unwrap().get(&b).unwrap().clone();
            let p = quote::product_by_id(x.product.as_deref().unwrap()).unwrap();
            let got = x.test.expect("a new loan has its tests");
            let (keeps, every) = balloon::coverage_kept(s, &p, None, x.balance.0, x.ratePct.0, noi);
            assert!((got.minDSCR.0 - keeps).abs() < 0.011 && got.testM == every, "{}: {:?}, yours keeps {keeps} every {every:?}", p.id, got);
            if keeps > 0.0 { bank += 1; } else { none += 1; }
        }
        assert!(bank + none > 0, "no loan was closed");
    });
}

/// A building that fails its test and a firm without the cash to cure it: the spare rent goes to the loan, and stops
/// going there after two clean quarters.
#[cfg_attr(test, test)]
fn a_failed_test_sweeps_the_rent_until_it_passes() {
    town();
    // (a firm with no free cash: what it holds is under its bills)
    let picks = read(|s| { let p = sound(s); for (b, i) in &p { write_test(s, b, 50.0); s.rivals[*i].cash = JsNum(1_000.0); } p });
    let was: Vec<f64> = read(|s| picks.iter().map(|(b, _)| s.cityLoans.as_ref().unwrap().get(b).unwrap().balance.0).collect());
    for _ in 0..3 { play(); }
    let on: Vec<String> = read(|s| picks.iter().zip(&was).filter_map(|((b, _), was)| {
        let x = s.cityLoans.as_ref().unwrap().get(b)?;
        let t = x.test.as_ref()?;
        (t.sweep == Some(true) && t.swept.is_some_and(|v| v.0 > 0.0) && x.balance.0 < *was).then(|| b.clone())
    }).collect());
    assert!(on.len() * 2 > picks.len() / 2, "{} of {} failing loans take the building's spare rent", on.len(), picks.len());
    read(|s| for b in &on { if let Some(t) = s.cityLoans.as_mut().unwrap().get_mut(b).and_then(|x| x.test.as_mut()) { t.minDSCR = JsNum(0.01); } });
    for _ in 0..9 { play(); }
    let left = read(|s| on.iter().filter(|b| s.cityLoans.as_ref().unwrap().get(b).and_then(|x| x.test.as_ref()).is_some_and(|t| t.sweep == Some(true) && t.minDSCR.0 == 0.01)).count());
    assert_eq!(left, 0, "loans that pass again are still swept");
}

/// With the cash for it, the firm pays the loan down to where it passes: no more, and no sweep.
#[cfg_attr(test, test)]
fn a_firm_with_the_cash_pays_the_loan_down() {
    town();
    let picks = read(|s| { let p = sound(s); for (b, i) in &p { write_test(s, b, 0.01); s.rivals[*i].cash = JsNum(5e7); } p });
    for _ in 0..2 { play(); }
    // now a test each building just fails
    read(|s| for (b, _) in &picks {
        let Some(x) = s.cityLoans.as_mut().unwrap().get_mut(b) else { continue };
        let io = x.balance.0 * x.ratePct.0 / 100.0;
        let Some(t) = x.test.as_mut() else { continue };
        let earns = t.noi12.as_ref().map_or(0.0, |n| n.iter().map(|v| v.0).sum::<f64>() * 12.0 / n.len() as f64);
        t.minDSCR = JsNum(if earns > 0.0 { earns / io * 1.2 } else { 0.01 });
    });
    let was: Vec<f64> = read(|s| picks.iter().map(|(b, _)| s.cityLoans.as_ref().unwrap().get(b).map_or(0.0, |x| x.balance.0)).collect());
    for _ in 0..3 { play(); }
    let cured = read(|s| picks.iter().zip(&was).filter(|((b, _), was)| s.cityLoans.as_ref().unwrap().get(b).is_some_and(|x| x.balance.0 < **was * 0.9 && x.balance.0 > **was * 0.4 && x.test.as_ref().is_some_and(|t| t.sweep.is_none()))).count());
    assert!(cured * 2 >= picks.len(), "{cured} of {} failing loans were paid down to pass", picks.len());
}

#[cfg(not(test))]
fn main() {}
