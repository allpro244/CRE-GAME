//! A PACKAGE IS SOLD WITH THE SAME OPTIONS AS ONE BUILDING (owner, 2027-01-01: "When you sell a portfolio you should get the same
//! details and options as you do when you sell an individual building"): your broker's limits, the standing counter order, a sale off
//! market, one counter to every bidder, and best and final.
#![cfg(feature = "typed-state")]
use engine_rs::actions;
use engine_rs::month::{lots, with_held};
use engine_rs::state::types::{GameState, PortfolioSale, PortfolioSaleBidsItem};
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::io::Read;

fn inflate(data: &[u8]) -> String { let mut s = String::new(); flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap(); s }
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn act(name: &str, args: Value) -> Result<Value, String> {
    let out = actions::act_held(name, &args.to_string()).unwrap();
    let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    match head["err"].as_str() { Some(e) => Err(e.to_string()), None => Ok(head) }
}
/// A month of the package's market and nothing else, so no value moves.
fn month() { look(|s| lots::with_parcels(|p| { s.month = JsNum(s.month.0 + 1.0); engine_rs::month::portfolio::tick_portfolio(s, p) })); }
fn answer() { look(|s| lots::with_parcels(|p| engine_rs::actions::portfolio::broker_answers(s, p))); }
fn sale() -> PortfolioSale { look(|s| s.portfolioSale.clone()).expect("still for sale") }
fn bids() -> Vec<PortfolioSaleBidsItem> { sale().bids }
fn said() -> Vec<String> { look(|s| { let q = s.month; s.news.iter().filter(|n| n.q == q).map(|n| n.text.clone()).collect() }) }
fn cards() -> usize { look(|s| s.alerts.iter().flatten().filter(|a| a.title.starts_with("Package bid")).count()) }
fn order(v: Value) { let r = engine_rs::iface_call("setStanding", &json!([v]).to_string(), false); assert!(!r.starts_with("error"), "{}", &r[..r.len().min(200)]); }
fn rows() -> Vec<(String, bool)> {
    look(|s| lots::with_parcels(|p| engine_rs::attention::attention_items(s, Some(p)))).into_iter().filter(|i| i.key.starts_with("portfolio-bid:") || i.key.starts_with("package-for-sale:")).map(|i| (i.key, i.soft == Some(true))).collect()
}
/// Two buildings of yours, what a package of them would likely bring, and a town of firms with the money for it.
fn two() -> (Vec<String>, f64) {
    engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz")));
    engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz")));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    look(|s| s.cash = JsNum(2e8));
    let list: Vec<(String, f64)> = look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect());
    for (b, px) in list { let _ = act("executePurchase", json!([b, px, "cash", true, 1])); }
    let bbls: Vec<String> = look(|s| { for r in s.rivals.iter_mut() { r.cash = JsNum(1e9); } s.holdings.0.iter().map(|(b, _)| b.to_string()).take(2).collect() });
    let likely = look(|s| lots::with_parcels(|p| engine_rs::month::portfolio::portfolio_quote(s, p, &bbls).1));
    (bbls, likely)
}
/// The package for sale at this share of its likely price, and three bids on it.
fn three_bids(share: f64) -> (Vec<String>, f64, Vec<PortfolioSaleBidsItem>) {
    let (bbls, likely) = two();
    let ask = (likely * share).round();
    act("listPortfolio", json!([bbls, ask])).unwrap();
    for _ in 0..12 { month(); if bids().len() == 3 { break; } }
    let b = bids();
    assert!(b.len() == 3 && b[0].price.0 > b[2].price.0, "{b:?}");
    (bbls, ask, b)
}

#[cfg_attr(test, test)]
fn the_best_bid_at_or_over_your_limit_is_signed() {
    let (bbls, _, was) = three_bids(1.12);
    act("setPortfolioInstructions", json!([{ "acceptAtOrAbove": was[2].price.0 }])).unwrap();
    answer();
    let b = bids();
    assert!(b.len() == 1 && b[0].signedM.is_some() && b[0].price.0 >= was[0].price.0, "{b:?}");
    assert!(look(|s| bbls.iter().all(|b| s.holdings.get(b).is_some())), "sold at the signing");
    let t = said();
    assert!(t.iter().any(|t| t.contains("Your broker accepted") && t.contains(&b[0].name) && t.contains("the best of 3 bids")), "{t:?}");
    // it closes on its month, and the limits cannot be changed until then
    assert!(act("setPortfolioInstructions", json!([null])).unwrap_err().contains("under contract"));
    for _ in 0..4 { if look(|s| s.portfolioSale.is_some()) { month(); } }
    assert!(look(|s| bbls.iter().all(|b| s.holdings.get(b).is_none())), "it never closed");

    // given at the listing: nothing under the limit is signed, and the first at it is, with no card
    let (bbls, likely) = two();
    let limit = (likely * 0.95).round();
    act("listPortfolio", json!([bbls, (likely * 1.12).round(), "marketed", { "acceptAtOrAbove": limit }])).unwrap();
    let seen = cards();
    for _ in 0..12 {
        month();
        let b = bids();
        if b.iter().any(|b| b.signedM.is_some()) { assert!(b[0].price.0 >= limit); break; }
        assert!(b.iter().all(|b| b.price.0 < limit), "{b:?}");
        assert_eq!(cards() - seen, b.len().min(3), "a bid under the limit is yours to hear of");
        if b.len() == 3 { break; }
    }
    assert!(bids()[0].signedM.is_some() || bids().iter().all(|b| b.price.0 < limit));
    for (bad, why) in [(json!({ "acceptAtOrAbove": 0 }), "accept price"), (json!({ "acceptAtOrAbove": 5, "declineBelow": 9 }), "above the accept price")] {
        let (bbls, _) = two();
        assert!(act("listPortfolio", json!([bbls, 1e6, "quiet", bad])).unwrap_err().contains(why));
        assert!(look(|s| s.portfolioSale.is_none()));
    }
}

#[cfg_attr(test, test)]
fn a_bid_under_your_lower_limit_goes_and_stays_away() {
    let (_, _, was) = three_bids(1.12);
    let (low, floor) = (was[2].clone(), was[1].price.0);
    act("setPortfolioInstructions", json!([{ "declineBelow": floor }])).unwrap();
    for i in 0..36 {
        // (the limit taken off after two years: it is still not back at the number it left with)
        if i == 24 { act("setPortfolioInstructions", json!([null])).unwrap(); assert!(sale().instructions.is_none()); }
        month();
        for b in bids() {
            if i < 24 { assert!(b.price.0 >= floor, "{b:?} under {floor}"); }
            assert!(b.name != low.name || b.price.0 > low.price.0, "{} is back at {}", b.name, b.price.0);
        }
    }
    assert!(bids().iter().any(|b| b.name == was[0].name), "the others stand");
}

#[cfg_attr(test, test)]
fn a_package_sale_that_leaves_you_short_waits_for_you() {
    let (bbls, _, was) = three_bids(1.12);
    look(|s| {
        let (m, px) = (s.month.0, was[0].price.0);
        s.cash = JsNum(1e5);
        let mut h = serde_json::to_value(s.holdings.get(&bbls[0]).unwrap()).unwrap();
        h["loan"] = json!({ "product": "harbor", "principal": px * 3.0 + 1e9, "balance": px * 3.0 + 1e9, "ratePct": 0.01, "spread": 2, "ioUntilM": m + 36.0, "amortYears": 30, "maturityM": m + 60.0,
            "monthlyPmt": 500, "minDSCR": 0.0, "maxLTV": 100.0, "sweep": false, "cleanQs": 0, "originM": m - 12.0, "origValue": px, "prepay": "open", "prepayUntilM": m - 1.0 });
        *s.holdings.get_mut(&bbls[0]).unwrap() = serde_json::from_value(h).unwrap();
    });
    act("setPortfolioInstructions", json!([{ "acceptAtOrAbove": 1 }])).unwrap();
    let cash = look(|s| s.cash.0);
    let mut told = 0;
    for _ in 0..2 {
        answer();
        let b = bids();
        assert!(b.iter().all(|b| b.signedM.is_none()) && b[0].held == Some(true) && b[0].heldWhy.as_ref().is_some_and(|w| w.contains("short")), "{b:?}");
        told = said().iter().filter(|t| t.contains("Bid held") && t.contains("Needs your signature")).count();
    }
    assert_eq!(told, 1, "said once: {:?}", said());
    assert_eq!(look(|s| s.cash.0), cash, "money moved");
    // a new limit is a new question
    act("setPortfolioInstructions", json!([{ "acceptAtOrAbove": was[0].price.0 * 2.0 }])).unwrap();
    assert!(bids().iter().all(|b| b.held.is_none() && b.heldWhy.is_none()));
}

#[cfg_attr(test, test)]
fn your_broker_counters_each_package_bid_once_and_shows_you_the_near_ones() {
    let run = |within: Option<f64>| {
        let (bbls, likely) = two();
        if let Some(w) = within { order(json!({ "counterWithin": w })); }
        let ask = (likely * 1.12).round();
        let seen = cards();
        act("listPortfolio", json!([bbls, ask])).unwrap();
        let (mut last, mut shown, mut kept) = (BTreeMap::<String, PortfolioSaleBidsItem>::new(), 0, 0);
        for _ in 0..24 {
            month();
            let rows = rows();
            let now = bids();
            for b in &now {
                let loud = rows.iter().any(|(k, soft)| k.starts_with(&format!("portfolio-bid:{}:", b.name)) && !soft);
                if let Some(w) = within {
                    assert!(b.countered == Some(true) || ask / b.price.0 <= 1.005, "{b:?} was not countered at {ask}");
                    assert_eq!(loud, b.price.0 >= (ask * (1.0 - w)).round(), "{b:?} of {ask}");
                    // (once: what it said then is what it still says)
                    if let Some(x) = last.get(&b.name) { assert_eq!(x.price, b.price, "countered again"); }
                } else { assert!(loud && b.countered.is_none()); }
                if loud { shown += 1 } else { kept += 1 }
            }
            if within.is_some() && !now.is_empty() && !now.iter().any(|b| b.price.0 >= (ask * 0.95).round()) { assert!(rows.iter().any(|(k, soft)| k.starts_with("package-for-sale:") && *soft), "{rows:?}"); }
            last = now.into_iter().map(|b| (b.name.clone(), b)).collect();
        }
        let log = look(|s| s.standingLog.iter().flatten().filter(|x| x.k == "bid" && x.bbl.is_none()).count());
        println!("{within:?}: {shown} shown, {kept} kept, {log} came into range on a counter");
        (shown, kept, log, cards() - seen)
    };
    let (shown, kept, log, rung) = run(None);
    assert!(shown > 0 && kept == 0 && log == 0 && rung > 0);
    let (shown, kept, log, rung) = run(Some(0.05));
    assert!(shown > 0 && kept > 0 && log > 0 && rung == 0, "{shown} shown, {kept} kept, {log} logged, {rung} cards");
    // given in the middle of a month it is carried out at once, and never on a bid nobody asked for
    let (_, ask, _) = three_bids(1.12);
    order(json!({ "counterWithin": 0.05 }));
    assert!(bids().iter().all(|b| b.countered == Some(true)), "{:?} at {ask}", bids());
    let (_, _, was) = three_bids(1.12);
    look(|s| s.portfolioSale.as_mut().unwrap().unsolicited = Some(true));
    order(json!({ "counterWithin": 0.05 }));
    assert_eq!(bids(), was);
}

#[cfg_attr(test, test)]
fn off_market_has_one_buyer_at_a_time() {
    let (bbls, likely) = two();
    act("listPortfolio", json!([bbls, (likely * 1.12).round(), "quiet"])).unwrap();
    assert!(sale().mode.is_some_and(|m| m.as_str() == "quiet"));
    let mut stood: BTreeMap<String, f64> = BTreeMap::new();
    let mut turns: Vec<String> = Vec::new();
    for _ in 0..30 {
        month();
        let b = bids();
        assert!(b.len() <= 1, "{b:?}");
        let Some(b) = b.into_iter().next() else { continue };
        if turns.last() != Some(&b.name) {
            assert!(stood.get(&b.name).is_none_or(|px| b.price.0 > *px), "{} is back at {}", b.name, b.price.0);
            stood.insert(b.name.clone(), b.price.0);
            turns.push(b.name);
        }
    }
    println!("{turns:?}");
    assert!(turns.len() > 2, "one unanswered buyer kept the others out: {turns:?}");
    assert!(act("portfolioBestAndFinal", json!([])).is_err());
}

// (owner's rule, one for everyone: a package pays the brokerage one building does, marketed or off market. One from an older save keeps its rate)
#[cfg_attr(test, test)]
fn a_package_pays_the_fee_one_building_does() {
    let (bbls, likely) = two();
    let read = |mode: Value| -> Value { let out = actions::act_held("portfolioSettlement", &json!([bbls, likely, mode]).to_string()).unwrap(); serde_json::from_str(out.split('\u{1}').nth(1).unwrap()).unwrap() };
    let net = |v: &Value| v["legs"].as_array().unwrap().iter().map(|l| l["net"].as_f64().unwrap()).sum::<f64>();
    let (quiet, marketed) = (read(json!("quiet")), read(json!("marketed")));
    let rate = look(|s| engine_rs::month::sale::quiet_fee_rate(s));
    let less = (net(&quiet) - net(&marketed)) / likely;
    assert!(rate < 0.025 && (less - (0.025 - rate)).abs() < 1e-6, "{less} less off market, at {rate}");
    assert_eq!(read(Value::Null), marketed, "nothing for sale: as it would be listed");
    // each package reads its own, which its bids and its closing go by
    for (mode, want) in [("quiet", &quiet), ("marketed", &marketed)] {
        act("listPortfolio", json!([bbls, likely, mode])).unwrap();
        assert_eq!(sale().mode.map(|m| m.as_str()), Some(mode));
        assert_eq!(&read(Value::Null), want);
        act("delistPortfolio", json!([])).unwrap();
    }
    act("listPortfolio", json!([bbls, likely])).unwrap();
    assert_eq!(sale().mode.map(|m| m.as_str()), Some("marketed"));
    look(|s| s.portfolioSale.as_mut().unwrap().mode = None);
    assert_eq!(read(Value::Null), quiet, "one listed before packages had a mode");
    // and the closing pays it: the same bid taken, both ways
    let (bbls, _, was) = three_bids(1.12);
    let kept = look(|s| s.clone());
    let got = |mode: &str| {
        look(|s| { *s = kept.clone(); s.portfolioSale.as_mut().unwrap().mode = engine_rs::state::types::HoldingSaleMode::from_js(mode); });
        act("acceptPortfolioBid", json!([was[0].name])).unwrap();
        look(|s| { let m = s.month; s.portfolioSale.as_mut().unwrap().bids[0].signedM = Some(m); });
        act("acceptPortfolioBid", json!([was[0].name])).unwrap();
        look(|s| { assert!(bbls.iter().all(|b| s.holdings.get(b).is_none())); let n = s.exits.len(); s.exits[n - 2..].iter().map(|e| e.gain.0).sum::<f64>() })
    };
    let (q, m) = (got("quiet"), got("marketed"));
    assert!(((q - m) / was[0].price.0 - (0.025 - rate)).abs() < 1e-6, "gain {q} off market, {m} marketed");
}

#[cfg_attr(test, test)]
fn one_counter_to_every_bidder_for_the_package() {
    let (_, _, was) = three_bids(1.12);
    let kept = look(|s| s.clone());
    let px = (was[0].price.0 * 1.03).round();
    for b in &was { act("counterPortfolio", json!([px, b.name])).unwrap(); }
    let alone = bids();
    look(|s| *s = kept.clone());
    let msg = act("counterAllPortfolio", json!([px])).unwrap()["msg"].as_str().unwrap().to_string();
    assert_eq!(bids(), alone, "each answers as it would alone");
    assert!(msg.starts_with("Countered 3 bidders at $") && msg.contains("High bid"), "{msg}");
    assert!(act("counterAllPortfolio", json!([px * 1.1])).unwrap_err().contains("best and final"));
    look(|s| *s = kept);
    assert!(act("counterAllPortfolio", json!([1000])).unwrap_err().contains("Accept one instead"));
    assert!(act("counterAllPortfolio", json!([null])).unwrap_err().contains("valid price"));
    assert_eq!(bids(), was);
}

#[cfg_attr(test, test)]
fn best_and_final_is_called_once_and_is_their_last_word() {
    let (_, ask, was) = three_bids(1.12);
    let r = act("portfolioBestAndFinal", json!([])).unwrap();
    let now = bids();
    println!("{} · {:?} from {:?}", r["msg"], now.iter().map(|b| b.price.0).collect::<Vec<_>>(), was.iter().map(|b| b.price.0).collect::<Vec<_>>());
    assert!(now[0].price.0 > was[0].price.0, "nobody raised");
    assert!(now.windows(2).all(|w| w[0].price.0 >= w[1].price.0));
    for b in &now {
        let old = was.iter().find(|x| x.name == b.name).unwrap();
        // (its limit is on what the package would bring today, which has moved a little since it bid)
        assert!(b.countered == Some(true) && b.price.0 >= old.price.0 && b.price.0 <= old.price.0 * old.limit.unwrap().0 * 1.005, "{old:?} became {b:?}");
    }
    assert!(act("portfolioBestAndFinal", json!([])).unwrap_err().contains("once"));
    assert!(act("counterAllPortfolio", json!([ask])).is_err() && act("counterPortfolio", json!([ask * 2.0, now[0].name])).is_err());
}

#[cfg(not(test))]
fn main() {
    the_best_bid_at_or_over_your_limit_is_signed(); a_bid_under_your_lower_limit_goes_and_stays_away(); a_package_sale_that_leaves_you_short_waits_for_you();
    your_broker_counters_each_package_bid_once_and_shows_you_the_near_ones(); off_market_has_one_buyer_at_a_time(); a_package_pays_the_fee_one_building_does();
    one_counter_to_every_bidder_for_the_package(); best_and_final_is_called_once_and_is_their_last_word();
}
