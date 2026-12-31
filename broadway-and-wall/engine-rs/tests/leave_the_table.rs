//! YOU CAN LEAVE THE TALKS WITH AN OWNER OFF THE MARKET. It costs nothing, and a call back finds the talks as they stood: the
//! same price, and the one counter still used. Leaving is no way to a second answer.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::{lots, with_held};
use engine_rs::state::types::GameState;
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn act(name: &str, args: Value) -> Result<(), String> {
    let out = actions::act_held(name, &args.to_string()).unwrap();
    let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    match head["err"].as_str() { Some(e) => Err(e.to_string()), None => Ok(()) }
}
fn record(b: &str) -> Value { look(|s| serde_json::to_value(s.approaches.get(b)).unwrap()) }

#[test]
fn leaving_is_free_and_buys_no_second_answer() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
    look(|s| s.cash = JsNum(2e8));
    let lots: Vec<String> = lots::with_parcels(|p| p.keys().map(String::from).collect());
    let (mut named, mut bids) = (0, 0);
    for b in lots {
        if named >= 5 && bids >= 5 { break; }
        if act("approachOwner", json!([b])).is_err() { continue; }
        let a = record(&b);
        if a["refused"] == true { continue; }
        // use the counter, or a bid, where that leaves the owner talking
        let before = look(|s| s.clone());
        match a["ask"].as_f64() {
            Some(x) => { let _ = act("counterOffMarket", json!([b, (x * 0.97).round()])); }
            None => { let _ = act("submitBlindBid", json!([b, 1000])); }
        }
        if record(&b)["refused"] != false || look(|s| s.talks.as_ref().is_some_and(|t| t.get(&b).is_some())) { look(|s| *s = before); }
        let stood = record(&b);
        if stood["ask"].is_number() { named += 1 } else { bids += 1 }
        let (cash, cold) = look(|s| (s.cash.0, s.holderRel.clone()));

        assert_eq!(act("walkAway", json!([b])), Ok(()));
        let gone = record(&b);
        assert_eq!((&gone["refused"], &gone["left"]), (&json!(true), &json!(true)), "{b}");
        look(|s| { assert_eq!(s.cash.0, cash); assert_eq!(s.holderRel, cold, "{b}: the owner took it badly"); });
        // nothing goes on while you are away
        assert!(act("submitBlindBid", json!([b, 1e9])).is_err() && act("counterOffMarket", json!([b, 1e9])).is_err() && act("buyOffMarket", json!([b, "cash", 0])).is_err());

        assert_eq!(act("approachOwner", json!([b])), Ok(()));
        assert_eq!(record(&b), stood, "{b}: a call back is the same talk");

        // gone past its price's date, or the building sold since: a first call, to whoever owns it
        assert_eq!(act("walkAway", json!([b])), Ok(()));
        look(|s| { let m = s.month; s.lastTradeM.get_or_insert_with(Default::default).set(&b, JsNum(m.0 + 1.0)); });
        assert_eq!(act("approachOwner", json!([b])), Ok(()));
        assert_ne!(record(&b)["countered"], json!(true), "{b}: a new owner has heard no counter");
    }
    assert!(named >= 5 && bids >= 1, "{named} prices, {bids} asked for a bid");
}
