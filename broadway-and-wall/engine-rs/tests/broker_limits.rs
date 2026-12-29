//! YOUR BROKER ANSWERS THE BIDS ON A LISTING WITHIN YOUR LIMITS, and a buyer that cuts its price once you accept leaves the
//! other bids standing.
#![cfg(feature = "typed-state")]
use engine_rs::actions;
use engine_rs::month::{lots, with_held};
use engine_rs::state::types::{Bid, GameState, HoldingSale};
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::io::Read;
fn inflate(data: &[u8]) -> String { let mut s = String::new(); flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap(); s }
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn month() { let run: Value = serde_json::from_str(&engine_rs::month_run_held(r#"{"prologue":true}"#, 0)).unwrap(); assert!(run["at"].is_null()); }
fn act(name: &str, args: Value) -> Result<Value, String> {
    let out = actions::act_held(name, &args.to_string()).unwrap();
    let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    match head["err"].as_str() { Some(e) => Err(e.to_string()), None => Ok(head) }
}
fn appraised(b: &str) -> f64 {
    look(|s| lots::with_parcels(|p| {
        let h = s.holdings.get(b).unwrap().clone();
        let mut snap = lots::TownSnap::new(s, p);
        let mut dv = engine_rs::month::streetmonth::DeskViews::new(p);
        engine_rs::month::credit::owned_holding_value(s, &mut dv, p, &mut snap, &h).round()
    }))
}
/// Ten buildings of yours, each for sale with a broker at its appraisal, with these limits as shares of it.
fn town(accept: Option<f64>, decline: Option<f64>) -> Vec<(String, f64)> {
    engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz")));
    engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz")));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
    look(|s| s.cash = JsNum(2e9));
    let on: Vec<(String, f64)> = look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect());
    let mut mine = Vec::new();
    for (b, px) in on.iter().step_by((on.len() / 14).max(1)) {
        let built = look(|s| lots::with_parcels(|p| { let mut snap = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, b).is_some_and(|r| r.bldgArea.0 > 0.0) }));
        if mine.len() < 10 && built && act("executePurchase", json!([b, px, "cash", true, 1])).is_ok() { mine.push(b.clone()); }
    }
    month();
    mine.into_iter().map(|b| {
        let v = appraised(&b);
        let mut ins = serde_json::Map::new();
        if let Some(x) = accept { ins.insert("acceptAtOrAbove".into(), json!((v * x).round())); }
        if let Some(x) = decline { ins.insert("declineBelow".into(), json!((v * x).round())); }
        act("listForSale", json!([b, v, "marketed", if ins.is_empty() { Value::Null } else { Value::Object(ins) }])).unwrap();
        (b, v)
    }).collect()
}
fn sale(b: &str) -> HoldingSale { look(|s| s.holdings.get(b).unwrap().sale.clone()).expect("still for sale") }
fn live(b: &str) -> Vec<Bid> { sale(b).bids.into_iter().flatten().filter(|x| x.dropped != Some(true)).collect() }
/// This month's news and cards about the building.
fn said(b: &str) -> Vec<String> {
    look(|s| {
        let a = lots::with_parcels(|p| { let mut snap = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, b).unwrap().address });
        let q = s.month;
        s.news.iter().filter(|n| n.q == q).map(|n| n.text.clone()).chain(s.alerts.iter().flatten().filter(|x| x.q == q).map(|x| format!("card: {}. {}", x.title, x.body))).filter(|t| t.contains(&a)).collect()
    })
}

#[cfg_attr(test, test)]
fn the_best_bid_at_or_over_your_limit_is_signed_the_month_it_comes() {
    // the same town with no limit: the best bid on each building the month its first bids at the limit come
    let mine = town(None, None);
    month();
    let came: Vec<Vec<Bid>> = mine.iter().map(|(b, _)| live(b)).collect();
    let mine = town(Some(0.5), None);
    month();
    let (mut signed, mut over_one) = (0, 0);
    for ((b, v), bids) in mine.iter().zip(&came) {
        let x = sale(b);
        let limit = (v * 0.5).round();
        let best = bids.iter().map(|b| b.price.0).fold(0.0, f64::max);
        if best < limit { assert!(x.offer.is_none(), "{b}: signed under the limit"); continue; }
        let o = x.offer.unwrap_or_else(|| panic!("{b}: {best} came against a limit of {limit} and nothing was signed: {:?}", said(b)));
        signed += 1;
        assert!(o.contract == Some(true) && o.price.0 >= limit && o.limit == Some(JsNum(limit)), "{b}: {o:?}");
        assert!(o.price.0 >= best || said(b).iter().any(|t| t.contains("walked") || t.contains("withdrew") || t.contains("cut its price")), "{b}: {} signed, {best} was bid", o.price.0);
        if bids.len() > 1 { over_one += 1; }
        let t = said(b);
        assert!(t.iter().any(|t| t.contains("Your broker accepted") && t.contains(o.from.as_deref().unwrap())), "{t:?}");
        assert!(!t.iter().any(|t| t.starts_with("card:")), "the broker has answered: {t:?}");
    }
    println!("{signed} signed, {over_one} of them over other bids");
    assert!(signed >= 3 && over_one >= 2, "{signed} signed, {over_one} over other bids");
}

#[cfg_attr(test, test)]
fn bids_under_your_lower_limit_go_without_a_word() {
    let mine = town(None, Some(5.0));
    for _ in 0..4 {
        month();
        for (b, _) in &mine { let of_bids: Vec<_> = said(b).into_iter().filter(|t| t.starts_with("card:") || t.to_lowercase().contains("bid") || t.contains("broker")).collect(); assert!(live(b).is_empty() && of_bids.is_empty(), "{b}: {of_bids:?}"); }
    }
    assert!(mine.iter().any(|(b, _)| sale(b).est.is_some_and(|e| e.0 > 0.0)), "the broker's estimate still says what buyers would pay");
    // a limit set once bids are in: the ones under it are gone at the month's end, the others stand
    let mine = town(None, None);
    month();
    let (b, bids) = mine.iter().map(|(b, _)| (b.clone(), live(b))).find(|(_, x)| x.len() > 1 && x[0].price.0 > x[x.len() - 1].price.0).expect("two bids at two prices");
    act("setSaleInstructions", json!([b, { "declineBelow": bids[0].price.0 }])).unwrap();
    month();
    let left = live(&b);
    assert!(left.iter().all(|x| x.price.0 >= bids[0].price.0), "{left:?}");
}

#[cfg_attr(test, test)]
fn a_sale_that_leaves_you_short_waits_for_you() {
    let mine = town(None, None);
    month();
    let (b, bids) = mine.iter().map(|(b, _)| (b.clone(), live(b))).find(|(_, x)| !x.is_empty()).unwrap();
    look(|s| {
        let (m, px) = (s.month.0, bids[0].price.0);
        s.cash = JsNum(1e6);
        let mut h = serde_json::to_value(s.holdings.get(&b).unwrap()).unwrap();
        h["loan"] = json!({ "product": "harbor", "principal": px * 3.0 + 5e7, "balance": px * 3.0 + 5e7, "ratePct": 0.01, "spread": 2, "ioUntilM": m + 36.0, "amortYears": 30, "maturityM": m + 60.0,
            "monthlyPmt": 500, "minDSCR": 0.0, "maxLTV": 100.0, "sweep": false, "cleanQs": 0, "originM": m - 12.0, "origValue": px, "prepay": "open", "prepayUntilM": m - 1.0 });
        *s.holdings.get_mut(&b).unwrap() = serde_json::from_value(h).unwrap();
    });
    act("setSaleInstructions", json!([b, { "acceptAtOrAbove": 1 }])).unwrap();
    let mut told = 0;
    for _ in 0..2 {
        look(|s| lots::with_parcels(|p| engine_rs::month::sales::apply_sale_instructions(s, p)));
        assert!(sale(&b).offer.is_none() && live(&b).iter().any(|x| x.held == Some(true)), "{:?}", sale(&b));
        told = said(&b).iter().filter(|t| t.contains("Bid held") && t.contains("Needs your signature")).count();
    }
    assert_eq!(told, 1, "said once: {:?}", said(&b));
}

/// A building with three bids or more, its best put past what the bidder will pay, as when its number has come down since.
fn a_bid_too_high() -> (String, Vec<Bid>) {
    let mine = town(None, None);
    for _ in 0..3 {
        month();
        for (b, _) in &mine {
            if live(b).len() < 3 { continue; }
            look(|s| { let x = &mut s.holdings.get_mut(b).unwrap().sale.as_mut().unwrap().bids.as_mut().unwrap()[0]; x.price = JsNum((x.max.unwrap().0 * 1.1 / 1000.0).round() * 1000.0); });
            return (b.clone(), live(b));
        }
    }
    panic!("no building with three bids");
}

#[cfg_attr(test, test)]
fn the_other_bids_stand_when_a_buyer_cuts_its_price() {
    let (b, bids) = a_bid_too_high();
    let r = act("acceptBid", json!([b, 0, bids[0].name])).unwrap();
    assert!(r["msg"].as_str().unwrap().contains("cut its bid"), "{r}");
    let after = live(&b);
    assert!(sale(&b).offer.is_none() && after.len() == bids.len(), "every bid is still on the list: {after:?}");
    let cut = after.iter().find(|x| x.firmId == bids[0].firmId).unwrap();
    assert!(cut.price.0 < bids[0].price.0 && cut.note.starts_with("Cut from") && cut.r#final == Some(true), "{cut:?}");
    for x in &bids[1..] { assert!(after.iter().any(|y| y == x), "{} changed", x.name); }
    assert!(after.windows(2).all(|w| w[0].price.0 >= w[1].price.0), "best first");
    let at = |id: &Option<String>| after.iter().position(|x| x.firmId == *id).unwrap();
    assert!(act("counterBid", json!([b, at(&cut.firmId), bids[0].price.0 * 2.0])).is_err(), "its last price");
    // another can be taken at once, and so can the one that cut, at the price it cut to
    let kept = look(|s| s.clone());
    let next = &bids[1];
    act("acceptBid", json!([b, at(&next.firmId), next.name])).unwrap();
    assert!(sale(&b).offer.is_some_and(|o| o.contract == Some(true) && o.price == next.price && o.firmId == next.firmId), "{:?}", sale(&b));
    look(|s| *s = kept);
    act("acceptBid", json!([b, at(&cut.firmId), cut.name])).unwrap();
    assert!(sale(&b).offer.is_some_and(|o| o.contract == Some(true) && o.price == cut.price && o.firmId == cut.firmId), "{:?}", sale(&b));
}

#[cfg_attr(test, test)]
fn your_broker_takes_the_next_best_when_the_best_goes_back_on_it() {
    let (b, bids) = a_bid_too_high();
    let limit = bids[1].price.0;
    // the last round has been called, so the best is told yes at the price it bid
    look(|s| s.holdings.get_mut(&b).unwrap().sale.as_mut().unwrap().round = Some(JsNum(1.0)));
    act("setSaleInstructions", json!([b, { "acceptAtOrAbove": limit }])).unwrap();
    look(|s| lots::with_parcels(|p| engine_rs::month::sales::apply_sale_instructions(s, p)));
    let t = said(&b);
    assert!(t.iter().any(|t| t.contains("has cut its price") || t.contains("withdrew")), "{t:?}");
    assert!(sale(&b).offer.is_some_and(|o| o.contract == Some(true) && o.price.0 >= limit && o.price.0 < bids[0].price.0), "{t:?}");
}
