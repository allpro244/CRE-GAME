//! A LISTING STAYS FOR SALE UNTIL YOU SELL OR WITHDRAW IT, AND NO DAY IS SET FOR OFFERS (owner, 2026-12-29): buyers bid in
//! the month they are ready, the asking price moves at any time, withdrawing and listing again gains nothing, and a save
//! from when offers had a date opens with its listings for sale and its bids on them.
#![cfg(feature = "typed-state")]
use engine_rs::actions;
use engine_rs::month::{lots, sales, with_held};
use engine_rs::state::types::{GameState, HoldingSale, HoldingSaleMode};
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::collections::BTreeSet;
use std::io::Read;
fn inflate(data: &[u8]) -> String { let mut s = String::new(); flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap(); s }
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn month() { let run: Value = serde_json::from_str(&engine_rs::month_run_held(r#"{"prologue":true}"#, 0)).unwrap(); assert!(run["at"].is_null()); }
fn act(name: &str, args: Value) -> Result<Value, String> {
    let out = actions::act_held(name, &args.to_string()).unwrap();
    let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    match head["err"].as_str() { Some(e) => Err(e.to_string()), None => Ok(head) }
}
fn appraised(b: &str) -> Option<f64> {
    look(|s| lots::with_parcels(|p| {
        let h = s.holdings.get(b).filter(|h| h.sale.is_none() && h.groundLeased != Some(true))?.clone();
        let mut snap = lots::TownSnap::new(s, p);
        if !(lots::resolve_rec(p, s, &mut snap, b)?.bldgArea.0 > 0.0) { return None; }
        let mut dv = engine_rs::month::streetmonth::DeskViews::new(p);
        Some(engine_rs::month::credit::owned_holding_value(s, &mut dv, p, &mut snap, &h).round())
    }))
}
/// Ten buildings of yours in the town as it stands in this month, bought for cash, with their appraisals.
fn town(state: &str) -> Vec<(String, f64)> {
    engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz")));
    engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz")));
    let path = format!("{}/regress/conserve-550991-{state}.state.json.gz", env!("CARGO_MANIFEST_DIR"));
    assert_eq!(engine_rs::state_hold(&inflate(&std::fs::read(path).unwrap())), "");
    look(|s| s.cash = JsNum(2e9));
    let on: Vec<(String, f64)> = look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect());
    let mut mine = Vec::new();
    for (b, px) in on.iter().step_by((on.len() / 14).max(1)) {
        if mine.len() == 10 { break; }
        if act("executePurchase", json!([b, px, "cash", true, 1])).is_ok() && appraised(b).is_some() { mine.push(b.clone()); }
    }
    month();
    mine.into_iter().filter_map(|b| appraised(&b).map(|v| (b, v))).collect()
}
fn sale(b: &str) -> HoldingSale { look(|s| s.holdings.get(b).unwrap().sale.clone()).expect("still for sale") }
/// The firms bidding on it and their prices.
fn bids(b: &str) -> Vec<(String, f64)> { sale(b).bids.iter().flatten().filter(|x| x.dropped != Some(true)).map(|x| (x.firmId.clone().unwrap(), x.price.0)).collect() }

#[cfg_attr(test, test)]
fn it_stays_for_sale_and_buyers_come_when_they_are_ready() {
    let mine = town("m060");
    assert!(mine.len() >= 8);
    // one asks fifty times what it is worth and gets no fair bid, the others their appraisal
    for (k, (b, v)) in mine.iter().enumerate() { act("listForSale", json!([b, if k == 0 { v * 50.0 } else { *v }, "marketed"])).unwrap(); }
    let mut came: Vec<BTreeSet<String>> = vec![BTreeSet::new(); mine.len()];
    let (mut at_once, mut later, mut most) = (0, 0, 0);
    for m in 1..=30 {
        month();
        for (k, (b, _)) in mine.iter().enumerate() {
            let x = sale(b);
            assert!(x.mode == Some(HoldingSaleMode::Marketed) && x.callM.is_none() && x.offer.is_none(), "{b}, month {m}");
            let on = bids(b);
            most = most.max(on.len());
            for (id, _) in on { if came[k].insert(id) { if m == 1 { at_once += 1 } else { later += 1 } } }
        }
        let said = look(|s| { let q = s.month; s.news.iter().filter(|n| n.q == q).map(|n| n.text.to_lowercase()).chain(s.alerts.iter().flatten().filter(|a| a.q == q).map(|a| a.body.to_lowercase())).collect::<Vec<_>>() });
        for w in ["offers due", "bids due", "early bid", "call for offers", "called for offers", "nobody bid", "offer date"] { assert!(!said.iter().any(|t| t.contains(w)), "{w}: {said:?}"); }
    }
    println!("{at_once} buyers in the first month, {later} later, {most} side by side at most");
    assert!(came[1..].iter().filter(|c| !c.is_empty()).count() >= mine.len() - 2, "most fair listings draw a bid");
    assert!(at_once > 0 && later > 0 && most >= 3, "{at_once} at once, {later} later, {most} side by side");
}

#[cfg_attr(test, test)]
fn the_price_moves_at_any_time_and_a_cut_brings_buyers() {
    let mine = town("m060");
    for (b, v) in &mine { act("listForSale", json!([b, v * 3.0, "marketed"])).unwrap(); }
    for _ in 0..4 { month(); }
    let before: usize = mine.iter().filter(|(b, _)| bids(b).iter().any(|x| x.1 >= 0.85 * mine.iter().find(|m| m.0 == *b).unwrap().1)).count();
    let since = sale(&mine[0].0).listedM;
    for (b, v) in &mine { act("repriceListing", json!([b, v])).unwrap(); act("repriceListing", json!([b, v * 1.01])).unwrap(); act("repriceListing", json!([b, v])).unwrap(); }
    assert_eq!(sale(&mine[0].0).listedM, since, "a new price is not a new listing");
    for _ in 0..3 { month(); }
    let after = mine.iter().filter(|(b, _)| !bids(b).is_empty()).count();
    println!("{before} of {} with a fair bid at three times the appraisal, {after} with one at the appraisal", mine.len());
    assert!(after > before && after * 2 > mine.len(), "{before} before the cut, {after} after");
    for (b, _) in &mine { act("delist", json!([b])).unwrap(); assert!(look(|s| s.holdings.get(b).unwrap().sale.is_none())); }
}

#[cfg_attr(test, test)]
fn withdrawing_and_listing_again_gains_nothing() {
    let run = |again: bool| -> Vec<Vec<(String, f64)>> {
        let mine = town("m060");
        let list = |b: &str, v: f64| act("listForSale", json!([b, v, "marketed"])).unwrap();
        for (b, v) in &mine { list(b, *v); }
        (0..6).map(|_| {
            month();
            let had: Vec<_> = mine.iter().map(|(b, _)| bids(b)).collect();
            if again { for (k, (b, v)) in mine.iter().enumerate() { act("delist", json!([b])).unwrap(); list(b, *v); assert_eq!(bids(b), had[k], "{b}: its bids changed"); } }
            had.concat()
        }).collect()
    };
    let (kept, churned) = (run(false), run(true));
    assert!(kept.iter().any(|m| !m.is_empty()));
    assert_eq!(kept, churned, "the bids each month, with the listing left alone and withdrawn and listed again every month");
    // nor is a best and final taken back that way
    let b = look(|s| s.holdings.0.iter().find(|(_, h)| h.sale.as_ref().is_some_and(|x| x.bids.iter().flatten().filter(|b| b.dropped != Some(true)).count() > 1)).map(|(b, _)| b.to_string())).expect("two bids on one building");
    act("bestAndFinal", json!([b])).unwrap();
    let x = sale(&b);
    act("delist", json!([b])).unwrap();
    act("listForSale", json!([b, x.ask.0, "marketed"])).unwrap();
    assert_eq!(bids(&b), x.bids.iter().flatten().filter(|x| x.dropped != Some(true)).map(|x| (x.firmId.clone().unwrap(), x.price.0)).collect::<Vec<_>>());
    assert!(act("bestAndFinal", json!([b])).is_err() && act("counterBid", json!([b, 0, x.ask.0 * 2.0])).is_err());
}

#[cfg_attr(test, test)]
fn a_save_with_a_bid_date_opens_as_an_open_listing() {
    let mine = town("m060");
    for (b, v) in &mine { act("listForSale", json!([b, v, "marketed"])).unwrap(); }
    month();
    let with = mine.iter().find(|(b, _)| !bids(b).is_empty()).expect("a building with bids").0.clone();
    let had = bids(&with);
    let mut rest = mine.iter().map(|x| x.0.clone()).filter(|b| *b != with);
    let (fell, off) = (rest.next().unwrap(), rest.next().unwrap());
    look(|s| {
        let m = s.month.0;
        // as they were saved: bids in before their date; fallen to off market after a date with no bids; listed off market by you
        s.holdings.get_mut(&with).unwrap().sale.as_mut().unwrap().callM = Some(JsNum(m + 1.0));
        let old = |v: Value| Some(serde_json::from_value::<HoldingSale>(v).unwrap());
        s.holdings.get_mut(&fell).unwrap().sale = old(json!({ "ask": 1e6, "listedM": m - 5.0, "mode": "quiet", "round": 0 }));
        s.holdings.get_mut(&off).unwrap().sale = old(json!({ "ask": 1e6, "listedM": m - 5.0, "mode": "quiet" }));
        sales::open_listings(s);
    });
    let x = sale(&with);
    assert!(x.callM.is_none() && x.mode == Some(HoldingSaleMode::Marketed) && bids(&with) == had, "its bids are on it");
    assert!(sale(&fell).mode == Some(HoldingSaleMode::Marketed) && sale(&off).mode == Some(HoldingSaleMode::Quiet));
}

#[cfg_attr(test, test)]
fn a_package_stays_for_sale() {
    let mut mine = town("m060");
    mine.sort_by(|a, b| a.1.total_cmp(&b.1));
    let two: Vec<&str> = mine.iter().take(2).map(|x| x.0.as_str()).collect();
    let worth: f64 = mine.iter().take(2).map(|x| x.1).sum();
    act("listPortfolio", json!([two, worth * 3.0])).unwrap();
    for _ in 0..14 { month(); }
    assert!(look(|s| s.portfolioSale.as_ref().is_some_and(|p| p.bids.is_empty())), "a package nobody wants is still for sale after 14 months");
    let likely = || look(|s| lots::with_parcels(|p| engine_rs::month::portfolio::portfolio_quote(s, p, &two.iter().map(|b| b.to_string()).collect::<Vec<_>>()).1));
    act("repricePortfolio", json!([likely()])).unwrap();
    let first = || (0..6).find_map(|_| { month(); look(|s| s.portfolioSale.as_ref().unwrap().bids.first().map(|b| (b.name.clone(), b.price.0, b.limit))) }).expect("no bid on it at a fair price");
    // withdrawn and listed again in the same month, the same firm comes with the same share of the price and the same limit
    let was = look(|s| s.clone());
    let (who, px, limit) = first();
    look(|s| *s = was.clone());
    let ask = look(|s| s.portfolioSale.as_ref().unwrap().ask.0);
    act("delistPortfolio", json!([])).unwrap();
    act("listPortfolio", json!([two, ask])).unwrap();
    let again = first();
    println!("{who} {px} {limit:?}, listed again {again:?}");
    assert!(again.0 == who && again.2 == limit && again.1 <= px * 1.05);
}

#[cfg(not(test))]
fn main() { it_stays_for_sale_and_buyers_come_when_they_are_ready(); the_price_moves_at_any_time_and_a_cut_brings_buyers(); withdrawing_and_listing_again_gains_nothing(); a_save_with_a_bid_date_opens_as_an_open_listing(); a_package_stays_for_sale(); }
