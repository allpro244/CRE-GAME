//! A building has one value whether it is sold alone, in a package or out of a failed firm: the one its owner's own
//! book carries, on its rent roll and recorded condition (month/mark.rs deed_value).
#![cfg(feature = "typed-state")]

use engine_rs::month::{bidround, mark, maturities::Town, portfolios, rivaldebt, stress, with_held};
use engine_rs::state::{JsMap, JsNum, types::{GameState, ParcelRecord}};
use std::io::Read;

fn inflate(bytes: &[u8]) -> String {
    let mut text = String::new();
    flate2::read::GzDecoder::new(bytes).read_to_string(&mut text).unwrap();
    text
}
fn town() -> JsMap<ParcelRecord> {
    let text = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    engine_rs::parcels_load(&text);
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    serde_json::from_str(&text).unwrap()
}
/// The living firms with a book big enough to go as a package.
fn firms(s: &GameState) -> Vec<usize> {
    (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none() && (4..=20).contains(&s.rivals[i].bbls.len())).collect()
}
/// What the firm's own books carry its deeds at.
fn book(s: &GameState, town: &Town, i: usize) -> Vec<(String, f64)> {
    town.read(s, |lp, recs, _| s.rivals[i].bbls.iter().filter_map(|b| recs(b).map(|rec| (b.clone(), mark::mark_asset(s, lp, &s.rivals[i], &rec, false).v))).collect())
}
fn total(x: &[(String, f64)]) -> f64 { x.iter().map(|d| d.1).sum() }

#[cfg_attr(test, test)]
fn a_package_is_worth_its_deeds_on_their_owners_books() {
    let p = town();
    with_held(|s| {
        let town = Town::new(s, &p);
        let ix = firms(s);
        assert!(ix.len() >= 10, "only {} firms have a book to sell whole", ix.len());
        let mut apart = Vec::new();
        for &i in &ix {
            let (whole, parts) = (portfolios::gross_of(s, &p, &s.rivals[i].bbls), total(&book(s, &town, i)));
            if (whole / parts - 1.0).abs() > 1e-9 { apart.push(format!("{} {:.2}", s.rivals[i].name, whole / parts)); }
        }
        assert!(apart.is_empty(), "{} of {} books are worth something else as a package (package over book): {}", apart.len(), ix.len(), apart.join(", "));
        // yours is worth the year's appraisal in a package too
        let (bbl, h) = s.holdings.0.iter().next().expect("a deed of yours");
        assert_eq!(portfolios::gross_of(s, &p, &[bbl.to_string()]), h.yrApprV.expect("appraised this year").0, "your building {bbl} in a package");
        // and a desk's, taken back from a firm, is still read on the roll and condition it came with
        let i = ix[0];
        let bbls: Vec<String> = s.rivals[i].bbls.iter().cloned().collect();
        let before = portfolios::gross_of(s, &p, &bbls);
        let mut s = s.clone();
        s.rivals[i].bbls.clear();
        let after = portfolios::gross_of(&s, &p, &bbls);
        assert!((after / before - 1.0).abs() < 0.25, "a desk took {} deeds worth {before:.0} and they are worth {after:.0}", bbls.len());
        Ok(())
    })
    .unwrap();
}

#[cfg_attr(test, test)]
fn a_failed_firm_is_charged_off_against_its_own_book() {
    let p = town();
    with_held(|s| {
        let bank = s.lenders.as_ref().unwrap().iter().find(|l| l.failedM.is_none() && l.book.0 > 0.0).unwrap().name.clone();
        let (mut tried, mut wrong) = (0, Vec::new());
        for i in firms(s).into_iter().take(8) {
            let mut s = s.clone();
            // all it owes is one line, more than everything it owns would fetch
            let id = s.rivals[i].id.clone();
            s.cityLoans.as_mut().unwrap().retain(|_, x| x.obligorId != id);
            for j in s.cityJobs.iter_mut().flatten() { if j.firmId.as_deref() == Some(id.as_str()) { j.debt = None; } }
            let town = Town::new(&s, &p);
            let owed = (total(&book(&s, &town, i)) * 3.0).round();
            let r = &mut s.rivals[i];
            (r.cash, r.lineBal, r.lineBank, r.estate) = (JsNum(0.0), Some(JsNum(owed)), Some(bank.clone()), None);
            rivaldebt::sync_debt(&mut s, i);
            let marks = book(&s, &town, i);
            let sale: f64 = town.read(&s, |lp, recs, lot_for| marks.iter().map(|(b, v)| { let rec = recs(b).unwrap(); bidround::forced_sale_price(&s, lp, recs, &rec, b, *v, lot_for(&rec).as_ref()) }).sum());
            if !(sale > 0.0) { continue; }
            tried += 1;
            stress::charge_sponsor_failure(&mut s, &town, i);
            let charged = s.rivals[i].estate.as_ref().and_then(|e| e.get(&bank)).map_or(0.0, |v| v.0);
            if (owed - charged - sale).abs() > 1.0 { wrong.push(format!("{} {:.0} for {:.0}", s.rivals[i].name, owed - charged, sale)); }
        }
        assert!(tried >= 5, "only {tried} failed firms have buildings anybody would bid on");
        assert!(wrong.is_empty(), "{} of {tried} failed firms' creditors were credited something else than forced sales at the firm's own book (credited, for): {}", wrong.len(), wrong.join(", "));
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    a_package_is_worth_its_deeds_on_their_owners_books();
    a_failed_firm_is_charged_off_against_its_own_book();
}
