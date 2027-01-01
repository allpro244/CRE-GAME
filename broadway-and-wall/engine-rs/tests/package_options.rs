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

/// A package of two listed this way, a month at a time until `done` says so (two years at the most).
fn listed(bbls: &[String], ask: f64, mode: &str, ins: Value, done: impl Fn(&[PortfolioSaleBidsItem]) -> bool) -> Vec<PortfolioSaleBidsItem> {
    act("listPortfolio", json!([bbls, ask.round(), mode, ins])).unwrap();
    for _ in 0..24 { month(); if done(&bids()) { break; } }
    bids()
}
fn settlement(bbls: &[String], px: f64) -> Value { let out = actions::act_held("portfolioSettlement", &json!([bbls, px]).to_string()).unwrap(); serde_json::from_str(out.split('\u{1}').nth(1).unwrap()).unwrap() }

#[cfg_attr(test, test)]
fn a_buyer_that_would_pay_your_lower_limit_bids_it_and_stands_by_what_it_says() {
    // 3% over what the package would bring, which no firm opens at and several would go to
    let (bbls, likely) = two();
    let floor = (likely * 1.03).round();
    let was = listed(&bbls, likely * 1.12, "marketed", json!({ "declineBelow": floor }), |b| b.len() == 3);
    assert!(was.len() > 1 && was.iter().all(|b| b.price.0 == floor), "{floor}: {was:?}");
    // as far as each can be countered is what it would pay: the best and final that follows turns none of them out
    for b in &was[1..] { let _ = act("counterPortfolio", json!([(b.price.0 * b.limit.unwrap().0 * 0.995).floor(), b.name])); }
    let raised = bids();
    assert!(raised.iter().any(|b| b.price.0 > floor), "nobody could be countered: {was:?}");
    act("portfolioBestAndFinal", json!([])).unwrap();
    for b in &raised { assert!(bids().iter().any(|x| x.name == b.name && x.price.0 >= b.price.0), "{b:?} is gone from {:?}", bids()); }
}

#[cfg_attr(test, test)]
fn two_buyers_at_the_asking_price_bid_each_other_up() {
    let (bbls, likely) = two();
    let ask = (likely * 0.85).round();
    let b = listed(&bbls, ask, "marketed", Value::Null, |b| b.len() > 1);
    println!("{:?} at {ask}", b.iter().map(|b| b.price.0).collect::<Vec<_>>());
    assert!(b[0].price.0 > ask && b[0].price.0 <= likely * 1.03 && b[1].price.0 == ask, "{b:?}");
    assert!(said().iter().any(|t| t.contains(&b[0].name) && (t.contains("raised its package bid") || t.contains(" bid $"))), "{:?}", said());
    // so an accept price over the asking price can be met
    let (bbls, _) = two();
    let take = (ask * 1.01).round();
    let b = listed(&bbls, ask, "marketed", json!({ "acceptAtOrAbove": take }), |b| b.iter().any(|b| b.signedM.is_some()));
    assert!(b.len() == 1 && b[0].signedM.is_some() && b[0].price.0 >= take, "{b:?}");
    // one buyer has nobody to beat
    let (bbls, _) = two();
    assert_eq!(listed(&bbls, ask, "quiet", Value::Null, |b| !b.is_empty())[0].price.0, ask);
}

#[cfg_attr(test, test)]
fn an_off_market_bid_can_be_declined() {
    let (bbls, likely) = two();
    let first = listed(&bbls, likely * 1.12, "quiet", Value::Null, |b| !b.is_empty())[0].clone();
    assert!(act("declinePortfolioBid", json!(["Nobody & Co"])).is_err());
    act("declinePortfolioBid", json!([first.name])).unwrap();
    assert!(bids().is_empty());
    for _ in 0..3 { month(); if !bids().is_empty() { break; } }
    let next = bids()[0].clone();
    assert!(next.name != first.name, "the next buyer waits: {next:?}");
    // one that had refused a price of yours comes back to that price, not to more than it bid
    let px = (next.price.0 * (next.limit.unwrap().0 * 1.5 - 0.5)).round();
    act("counterPortfolio", json!([px, next.name])).unwrap();
    assert_eq!(bids()[0].refused.map(|x| x.0), Some(px));
    act("declinePortfolioBid", json!([next.name])).unwrap();
    let ps = sale();
    let (f, n) = (first.firmId.as_deref().unwrap(), next.firmId.as_deref().unwrap());
    assert_eq!(ps.passed.as_ref().unwrap().get(n).map(|v| v.0), Some(px));
    assert!(ps.declined.as_ref().unwrap().get(f).map(|v| v.0) == Some(first.price.0) && ps.declined.as_ref().unwrap().get(n).is_none());
    // only the one buyer of a quiet package, not yet signed
    let (_, _, was) = three_bids(1.12);
    assert!(act("declinePortfolioBid", json!([was[0].name])).unwrap_err().contains("decline price"));
    look(|s| s.portfolioSale.as_mut().unwrap().mode = engine_rs::state::types::HoldingSaleMode::from_js("quiet"));
    let kept = look(|s| s.clone());
    look(|s| s.portfolioSale.as_mut().unwrap().unsolicited = Some(true));
    assert!(act("declinePortfolioBid", json!([was[0].name])).is_err());
    look(|s| *s = kept);
    act("acceptPortfolioBid", json!([was[0].name])).unwrap();
    assert!(act("declinePortfolioBid", json!([was[0].name])).unwrap_err().contains("under contract"));
    assert_eq!(bids().len(), 1);
}

#[cfg_attr(test, test)]
fn a_buyer_turned_away_returns_once_the_package_is_worth_more() {
    let (bbls, likely) = two();
    let b = listed(&bbls, likely * 1.12, "quiet", Value::Null, |b| !b.is_empty())[0].clone();
    let id = b.firmId.clone().unwrap();
    // it had refused a price of yours when the package was worth a third less, came back at it, and is turned away now
    let low = (likely * 0.7).round();
    look(|s| {
        for r in s.rivals.iter_mut().filter(|r| r.id != id) { r.cash = JsNum(0.0); }
        let ps = s.portfolioSale.as_mut().unwrap();
        ps.bids[0].price = JsNum(low);
        ps.passed.get_or_insert_with(engine_rs::state::JsMap::new).set(&id, JsNum(low));
    });
    act("declinePortfolioBid", json!([b.name])).unwrap();
    for _ in 0..3 { month(); if !bids().is_empty() { break; } }
    assert!(bids().first().is_some_and(|x| x.name == b.name && x.price.0 > likely * 0.87), "{:?}", bids());
}

#[cfg_attr(test, test)]
fn a_building_a_lender_takes_leaves_the_package_and_so_do_the_bids_for_it() {
    // three of yours for sale, a bid on them, your limits, and a firm that had refused a price for all three
    let three = || {
        two();
        let bbls: Vec<String> = look(|s| s.holdings.0.iter().map(|(b, _)| b.to_string()).take(3).collect());
        assert_eq!(bbls.len(), 3);
        let likely = look(|s| lots::with_parcels(|p| engine_rs::month::portfolio::portfolio_quote(s, p, &bbls).1));
        let ask = (likely * 1.1).round();
        let b = listed(&bbls, ask, "marketed", json!({ "acceptAtOrAbove": ask * 2.0, "declineBelow": (likely * 0.5).round() }), |b| !b.is_empty());
        look(|s| s.portfolioSale.as_mut().unwrap().passed.get_or_insert_with(engine_rs::state::JsMap::new).set("someone", JsNum(ask)));
        (bbls, ask, b[0].clone())
    };
    let cut = |bbls: &[String], ask: f64| {
        let ps = sale();
        assert_eq!(ps.bbls, bbls[1..]);
        let (share, i) = (ps.ask.0 / ask, ps.instructions.unwrap());
        assert!(share < 0.97, "two buildings are asked at the price of three");
        assert!((i.acceptAtOrAbove.unwrap().0 / (ask * 2.0) - share).abs() < 1e-3 && i.declineBelow.unwrap().0 < ask * 0.5, "{i:?}");
        assert!(ps.passed.is_none() && ps.declined.is_none(), "{:?} {:?}", ps.passed, ps.declined);
    };
    // the month's own steps: taken by a lender, and no bid for three is left for you to sign on two
    let (bbls, ask, bid) = three();
    look(|s| { s.holdings.remove(&bbls[0]); });
    engine_rs::month::step_held("insolvencyMonth").unwrap();
    cut(&bbls, ask);
    assert!(act("acceptPortfolioBid", json!([bid.name])).is_err());
    // handed back by you
    let (bbls, ask, bid) = three();
    let b = &bbls[0];
    look(|s| {
        let m = s.month;
        let mut h = serde_json::to_value(s.holdings.get(b).unwrap()).unwrap();
        h["loan"] = json!({ "product": "harbor", "principal": 3e6, "balance": 3e6, "ratePct": 6, "spread": 2, "ioUntilM": m.0 + 36.0, "amortYears": 30, "maturityM": m.0 + 60.0, "recourse": false,
            "monthlyPmt": 500, "minDSCR": 0.0, "maxLTV": 100.0, "sweep": false, "cleanQs": 0, "originM": m.0 - 12.0, "origValue": 3e6, "prepay": "open", "prepayUntilM": m.0 - 1.0 });
        *s.holdings.get_mut(b).unwrap() = serde_json::from_value(h).unwrap();
        s.workouts.get_or_insert_with(engine_rs::state::JsMap::new).set(b, serde_json::from_value(json!({ "bbl": b, "lender": "First Harbor Bank", "startM": m, "stage": "notice", "cause": "arrears",
            "cure": 50_000, "decideM": m.0 + 6.0, "asks": 0, "missedMs": 3 })).unwrap());
    });
    act("deedInLieu", json!([b])).unwrap();
    cut(&bbls, ask);
    assert!(act("acceptPortfolioBid", json!([bid.name])).is_err());
    // signed for: the contract is over, and the rest are back for sale
    let (bbls, ask, bid) = three();
    act("acceptPortfolioBid", json!([bid.name])).unwrap();
    look(|s| { s.holdings.remove(&bbls[0]); });
    month();
    assert!(said().iter().any(|t| t.starts_with("Package contract ended")), "{:?}", said());
    cut(&bbls, ask);
    // a bid you never asked for was for them all
    let (bbls, _, _) = three();
    look(|s| { s.noUnsolicited = Some(true); s.portfolioSale.as_mut().unwrap().unsolicited = Some(true); s.holdings.remove(&bbls[0]); });
    month();
    assert!(look(|s| s.portfolioSale.is_none()) && said().iter().any(|t| t.starts_with("Unsolicited package bid ended")), "{:?}", said());
}

#[cfg_attr(test, test)]
fn what_a_package_nets_you_leaves_out_your_funds_part() {
    // a building owned with your fund, with a broker still to pay on it; then the same with an advance the fund owes you
    for advance in [0.0, 250_000.0] {
        let (bbls, _, was) = three_bids(1.12);
        look(|s| {
            let m = s.month.0;
            s.fund = Some(serde_json::from_value(json!({ "raisedM": m - 12.0, "size": 10_000_000, "called": 5_000_000, "cash": 2_000_000, "uncalled": 0, "gpCommit": 300_000, "ffCommit": 0, "gpAdvance": advance,
                "distributed": 0, "promotePaid": 0, "prefAccrued": 0, "investEndM": m + 40.0, "lifeEndM": m + 100.0, "pref": 0.08, "promote": 0.20 })).unwrap());
            s.holdings.get_mut(&bbls[0]).unwrap().fundShare = Some(JsNum(0.55));
            s.leasingPayables = Some(vec![serde_json::from_value(json!({ "bbl": bbls[0], "amount": 20_000, "m": m })).unwrap()]);
            s.loc.balance = JsNum(0.0);
        });
        act("acceptPortfolioBid", json!([was[0].name])).unwrap();
        look(|s| { let m = s.month; s.portfolioSale.as_mut().unwrap().bids[0].signedM = Some(m); });
        let st = settlement(&bbls, was[0].price.0);
        let n = |v: &Value, k: &str| v[k].as_f64().unwrap_or_else(|| panic!("no {k}"));
        let legs = st["legs"].as_array().unwrap();
        let (leg, mine) = (&legs[0], &legs[1]);
        // 55% of what the building brings, less 55% of its broker's bill and the advance it pays you back
        assert!((n(leg, "coFund") - (n(leg, "toSeller") * 0.55 - 11_000.0 - advance)).abs() < 2.0, "{leg}");
        assert!(n(mine, "coFund") == 0.0 && n(leg, "coFund") > 0.0 && n(leg, "partner") == 0.0 && n(leg, "forgiven") == 0.0);
        assert_eq!(n(&st, "coFund"), n(leg, "coFund"));
        let cash = look(|s| s.cash.0);
        act("acceptPortfolioBid", json!([was[0].name])).unwrap();
        let got = look(|s| s.cash.0) - cash;
        println!("${} to you, ${} to the fund", n(&st, "netToYou"), n(&st, "coFund"));
        assert!((got - n(&st, "netToYou")).abs() < 0.01, "{got} reached you, and the page said {}", n(&st, "netToYou"));
        assert!(said().iter().any(|t| t.contains(" to your fund after loan payoffs")), "{:?}", said());
    }
    let (bbls, likely) = two();
    assert_eq!(settlement(&bbls, likely)["coFund"], json!(0.0), "nothing is owned with a fund");
}

#[cfg_attr(test, test)]
fn a_closing_that_fails_says_why_on_the_bid() {
    let (bbls, _, was) = three_bids(1.12);
    act("acceptPortfolioBid", json!([was[0].name])).unwrap();
    look(|s| {
        let (m, px) = (s.month.0, was[0].price.0);
        s.cash = JsNum(1e5);
        let mut h = serde_json::to_value(s.holdings.get(&bbls[0]).unwrap()).unwrap();
        h["loan"] = json!({ "product": "harbor", "principal": px * 3.0 + 1e9, "balance": px * 3.0 + 1e9, "ratePct": 0.01, "spread": 2, "ioUntilM": m + 36.0, "amortYears": 30, "maturityM": m + 60.0,
            "monthlyPmt": 500, "minDSCR": 0.0, "maxLTV": 100.0, "sweep": false, "cleanQs": 0, "originM": m - 12.0, "origValue": px, "prepay": "open", "prepayUntilM": m - 1.0 });
        *s.holdings.get_mut(&bbls[0]).unwrap() = serde_json::from_value(h).unwrap();
    });
    for _ in 0..4 { month(); if bids().first().is_some_and(|b| b.held == Some(true)) { break; } }
    let b = bids()[0].clone();
    assert!(b.held == Some(true) && b.signedM.is_some() && b.heldWhy.as_ref().is_some_and(|w| w.contains("short")), "{b:?}");
}

#[cfg(not(test))]
fn main() {
    the_best_bid_at_or_over_your_limit_is_signed(); a_bid_under_your_lower_limit_goes_and_stays_away(); a_package_sale_that_leaves_you_short_waits_for_you();
    your_broker_counters_each_package_bid_once_and_shows_you_the_near_ones(); off_market_has_one_buyer_at_a_time(); a_package_pays_the_fee_one_building_does();
    one_counter_to_every_bidder_for_the_package(); best_and_final_is_called_once_and_is_their_last_word();
    a_buyer_that_would_pay_your_lower_limit_bids_it_and_stands_by_what_it_says(); two_buyers_at_the_asking_price_bid_each_other_up(); an_off_market_bid_can_be_declined();
    a_buyer_turned_away_returns_once_the_package_is_worth_more(); a_building_a_lender_takes_leaves_the_package_and_so_do_the_bids_for_it();
    what_a_package_nets_you_leaves_out_your_funds_part(); a_closing_that_fails_says_why_on_the_bid();
}
