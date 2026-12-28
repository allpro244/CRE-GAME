//! What your creditors take when cash stays below zero (month/insolvency.rs): the least valuable building that pays what
//! you owe them, never one that would pay them nothing; what their sale brings over their claim is yours, less its tax;
//! and one month at $1 does not send them away.
#![cfg(feature = "typed-state")]

use engine_rs::month::{insolvency, lots, portfolios, with_held};
use engine_rs::state::types::GameState;
use engine_rs::state::{JsNum, Nullable};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
/// The saved town ten years in, its firm with a full line of credit and no cash for five months.
fn broke(f: impl Fn(&mut GameState, &engine_rs::state::JsMap<engine_rs::state::types::ParcelRecord>)) {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| {
        s.facility = None;
        s.fund = None;
        s.syndications = None;
        s.developments = engine_rs::state::JsMap::new();
        s.workouts = None;
        s.loc.balance = JsNum(1e9);
        s.cash = JsNum(-20_000.0);
        s.insolventMs = JsNum(5.0);
        s.underwaterMs = Some(JsNum(5.0));
        for (_, h) in s.holdings.0.iter_mut() { h.mezz = None; h.jv = None; h.fundOwned = None; h.fundShare = None; }
        lots::with_parcels(|p| {
            // it holds one building: two like it more, off a firm's book
            let h0 = s.holdings.0[0].1.clone();
            for _ in 0..2 {
                let (i, b) = s.rivals.iter().enumerate().find_map(|(i, r)| r.bbls.iter().find(|b| p.get(b).is_some_and(|x| x.bldgArea.0 > 5_000.0 && x.class.as_str() == "multifamily")).map(|b| (i, b.clone()))).unwrap();
                s.rivals[i].bbls.retain(|x| *x != b);
                s.listings.retain(|l| l.bbl != b);
                let mut h = h0.clone();
                h.bbl = b.clone();
                s.holdings.set(&b, h);
            }
            f(s, p);
            Ok(())
        })
    })
    .unwrap();
}
/// Every building free and clear, worth $1M, $2M, $3M, ...
fn free_and_clear(s: &mut GameState) -> Vec<String> {
    let y = (s.month.0 / 12.0).floor();
    let mut out = Vec::new();
    for (k, (b, h)) in s.holdings.0.iter_mut().enumerate() {
        h.loan = Nullable::Null;
        h.yrApprV = Some(JsNum(1e6 * (k + 1) as f64));
        h.yrApprY = Some(JsNum(y));
        out.push(b.clone());
    }
    out
}

#[cfg_attr(test, test)]
fn the_smallest_that_pays_them_and_the_rest_is_yours() {
    broke(|s, p| {
        let own = free_and_clear(s);
        assert!(own.len() > 1, "{} buildings", own.len());
        let named = insolvency::next_taken(&mut s.clone(), p);
        insolvency::insolvency_month(s, p);
        let taken: Vec<&String> = own.iter().filter(|b| s.holdings.get(b).is_none()).collect();
        assert_eq!(taken, vec![&own[0]], "a $20,000 hole takes the $1M building alone");
        assert_eq!(named.as_ref(), Some(&own[0]), "and the Debt page named it");
        assert!(s.cash.0 >= 0.0, "and it is paid: {}", s.cash.0);
        let price = s.exits.last().unwrap().price.0;
        let li = s.listings.iter().find(|l| l.bbl == own[0]).cloned();
        let Some(li) = li else { assert!(price > 400_000.0, "sold at once for {price}"); return };
        // they hold it for what they are owed: its resale brings you the rest, taxed
        assert!(li.reserve.unwrap().0 > 400_000.0 || price > 400_000.0, "they would let it go for {:?}", li.reserve);
        let (cash, taxes) = (s.cash.0, s.taxesPaid.0);
        portfolios::settle_reo_surplus(s, &own[0], li.reoSurplus.as_ref(), 900_000.0);
        let (more, tax) = (s.cash.0 - cash, s.taxesPaid.0 - taxes);
        assert!((more + tax - (900_000.0 * 0.97 - price)).abs() <= 2.0, "{more} and {tax} tax, on a claim of {price}");
    });
}

#[cfg_attr(test, test)]
fn a_building_that_would_pay_them_nothing_stays() {
    broke(|s, p| {
        let own = free_and_clear(s);
        // one that owes all it is worth, and one that owes nothing; the first is the cheaper
        let loan = serde_json::json!({ "product": "harbor", "principal": 1_000_000, "balance": 1_000_000, "ratePct": 7, "originM": s.month, "maturityM": s.month.0 + 60.0,
            "ioUntilM": s.month, "amortYears": 25, "monthlyPmt": 7_000, "minDSCR": 1.2, "maxLTV": 0.75, "recourse": false, "sweep": false });
        s.holdings.get_mut(&own[0]).unwrap().loan = Nullable::Val(serde_json::from_value(loan).unwrap());
        insolvency::insolvency_month(s, p);
        assert!(s.holdings.get(&own[0]).is_some(), "it would leave them nothing, and they took it");
        assert!(s.holdings.get(&own[1]).is_none(), "the $2M one pays them");
        // and where nothing would pay them, nothing goes and the count to the end runs on
        let keep: Vec<String> = own[1..].to_vec();
        s.holdings.0.retain(|(b, _)| !keep.contains(b));
        s.cash = JsNum(-20_000.0);
        s.insolventMs = JsNum(5.0);
        insolvency::insolvency_month(s, p);
        assert!(s.holdings.get(&own[0]).is_some() && matches!(s.gameOver, Nullable::Null));
        assert!(s.news[0].text.contains("took nothing"), "{}", s.news[0].text);
    });
}

#[cfg_attr(test, test)]
fn one_month_above_zero_takes_one_month_back() {
    broke(|s, p| {
        s.insolventMs = JsNum(4.0);
        s.underwaterMs = Some(JsNum(14.0));
        s.cash = JsNum(71.0);
        insolvency::insolvency_month(s, p);
        assert_eq!((s.insolventMs.0, s.underwaterMs.unwrap().0), (3.0, 13.0));
        s.cash = JsNum(-1.0);
        insolvency::insolvency_month(s, p);
        assert_eq!((s.insolventMs.0, s.underwaterMs.unwrap().0), (4.0, 14.0));
    });
}

#[cfg(not(test))]
fn main() {
    the_smallest_that_pays_them_and_the_rest_is_yours();
    a_building_that_would_pay_them_nothing_stays();
    one_month_above_zero_takes_one_month_back();
}
