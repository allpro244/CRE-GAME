//! A PACKAGE BID THAT CANNOT CLOSE IS GONE ONCE YOU HAVE SAID YES (FINDINGS_TWENTY_YEARS.md): it stood, so the same card came back 49
//! times for the same refusal. An unsolicited one ends with its last bid; a package you listed stays listed for the others.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::with_held;
use engine_rs::state::types::{GameState, PortfolioSale, PortfolioSaleBidsItem};
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn accept(who: &str) -> String {
    let out = actions::act_held("acceptPortfolioBid", &json!([who]).to_string()).unwrap();
    let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    head["err"].as_str().unwrap_or_default().to_string()
}

#[cfg_attr(test, test)]
fn a_package_bid_that_cannot_close_goes() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    look(|s| s.cash = JsNum(2e8));
    let list: Vec<(String, f64)> = look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect());
    for (b, px) in list { let _ = actions::act_held("executePurchase", &json!([b, px, "cash", true, 1]).to_string()); }
    let names = look(|s| {
        let live: Vec<usize> = (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none()).take(2).collect();
        let bids = live.iter().map(|&i| {
            s.rivals[i].cash = JsNum(0.0);
            PortfolioSaleBidsItem { name: s.rivals[i].name.clone(), price: JsNum(18_860_000.0), expiresM: JsNum(s.month.0 + 4.0), countered: None, firmId: Some(s.rivals[i].id.clone()), limit: None }
        }).collect::<Vec<_>>();
        let names: Vec<String> = bids.iter().map(|b| b.name.clone()).collect();
        let bbls: Vec<String> = s.holdings.0.iter().map(|(b, _)| b.to_string()).take(2).collect();
        assert_eq!((names.len(), bbls.len()), (2, 2), "two firms and two buildings of yours");
        s.portfolioSale = Some(PortfolioSale { bbls, ask: JsNum(18_860_000.0), listedM: s.month, sumOfParts: JsNum(18_860_000.0), unsolicited: Some(true), bids });
        names
    });
    let (cash, owned) = look(|s| (s.cash.0, s.holdings.0.len()));
    let why = accept(&names[0]);
    assert!(why.starts_with(&names[0]) && why.ends_with("Its bid is withdrawn."), "{why}");
    look(|s| {
        let left: Vec<&str> = s.portfolioSale.as_ref().expect("the other bid stands").bids.iter().map(|b| b.name.as_str()).collect();
        assert_eq!(left, [names[1].as_str()], "the bid that could not close stands to be accepted again");
        assert_eq!(s.news[0].text, why);
    });
    assert!(!accept(&names[1]).is_empty());
    assert!(look(|s| s.portfolioSale.is_none()), "an unsolicited approach with nobody left in it");
    // your own listing outlives a bid
    look(|s| {
        let bbls: Vec<String> = s.holdings.0.iter().map(|(b, _)| b.to_string()).take(2).collect();
        let r = s.rivals.iter().find(|r| r.name == names[0]).unwrap();
        let bid = PortfolioSaleBidsItem { name: r.name.clone(), price: JsNum(1e7), expiresM: JsNum(s.month.0 + 4.0), countered: None, firmId: Some(r.id.clone()), limit: None };
        s.portfolioSale = Some(PortfolioSale { bbls, ask: JsNum(1.2e7), listedM: s.month, sumOfParts: JsNum(1.2e7), unsolicited: None, bids: vec![bid] });
    });
    assert!(!accept(&names[0]).is_empty());
    assert!(look(|s| s.portfolioSale.as_ref().is_some_and(|x| x.bids.is_empty())), "your package stays listed");
    assert_eq!(look(|s| (s.cash.0, s.holdings.0.len())), (cash, owned), "nothing sold and no money moved");
}

#[cfg(not(test))]
fn main() { a_package_bid_that_cannot_close_goes(); }
