//! WHAT BROKE WHEN THE CHANGES OF 24 DECEMBER MET (FINDINGS_NEW_BREAKAGES.md), the engine's part: parts due are the same
//! before and after a purchase's first month, a swap has a row from the day it opens, a failed buyer's offer is no offer,
//! bids are counted standing, and a letter put off stops the clock once more in its last month.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::attention::{self, Item};
use engine_rs::month::{devmonth, lots, with_held};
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
fn month() {
    let run: Value = serde_json::from_str(&engine_rs::month_run_held(r#"{"prologue":true}"#, 0)).unwrap();
    assert!(run["at"].is_null());
}
fn act(name: &str, args: Value) -> Result<(), String> {
    let out = actions::act_held(name, &args.to_string()).unwrap();
    let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    match head["err"].as_str() { Some(e) => Err(e.to_string()), None => Ok(()) }
}
/// The saved town in its tenth year, money in hand and every building for sale bought for cash.
fn town() -> Vec<String> {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    look(|s| s.cash = JsNum(2e8));
    let list: Vec<(String, f64)> = look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect());
    list.into_iter().filter(|(b, px)| act("executePurchase", json!([b, px, "cash", true, 1])).is_ok()).map(|x| x.0).collect()
}
fn rows() -> Vec<Item> { look(|s| { let mut c = s.clone(); lots::with_parcels(|p| attention::attention_items(&mut c, Some(p))) }) }
fn row(head: &str) -> Option<Item> { rows().into_iter().find(|a| a.key.starts_with(head)) }

#[cfg_attr(test, test)]
fn parts_due_do_not_change_in_the_first_month() {
    let mine = town();
    let due = |b: &str| -> Vec<&'static str> { look(|s| lots::with_parcels(|p| { let mut sn = lots::TownSnap::new(s, p);
        lots::resolve_rec(p, s, &mut sn, b).map_or_else(Vec::new, |r| devmonth::parts_past_due(s, &r, s.holdings.get(b).unwrap()).iter().map(|x| x.0).collect()) })) };
    let before: Vec<(String, Vec<&str>)> = mine.iter().map(|b| (b.clone(), due(b))).collect();
    month();
    let mut worn = 0;
    for (b, was) in &before {
        if look(|s| s.holdings.get(b).is_none()) { continue; }
        let now = due(b);
        // (a part a month from due may fall due in it; none that was due is not)
        assert!(was.iter().all(|x| now.contains(x)), "{b}: {was:?} due as bought, {now:?} a month later");
        worn += was.len();
    }
    println!("{} buildings, {worn} parts due", before.len());
    assert!(worn >= 3, "only {worn} parts due");
}

#[cfg_attr(test, test)]
fn a_swap_has_a_row_from_the_day_it_opens() {
    town();
    let put = |left: f64| look(|s| s.exchanges = vec![serde_json::from_value(json!({ "deferredTax": 374000, "rolledGain": 1.5e6, "minPrice": 3e6, "deadlineM": s.month.0 + left, "what": "209 Front St" })).unwrap()]);
    put(6.0);
    let far = row("exchange-open:").expect("no row the day it opens");
    assert!(far.label.contains("209 Front St") && far.label.contains("$374K of tax"), "{}", far.label);
    assert_eq!(far.soft, Some(true), "it stops the clock six months early");
    let rule = look(|s| { let mut c = s.clone(); lots::with_parcels(|p| attention::stop_rule(&mut c, Some(p), None)) });
    put(2.0);
    assert!(row("exchange-open:").is_none());
    assert!(row("exchange:").is_some_and(|x| x.soft.is_none() && !rule.before.contains(&x.key)), "two months out it does not stop the clock");
}

#[cfg_attr(test, test)]
fn a_failed_buyer_is_no_offer_and_bids_are_counted_standing() {
    let mine = town();
    let b = &mine[0];
    look(|s| {
        let r = s.rivals.iter().position(|r| r.failedM.is_none()).unwrap();
        let (id, name, m) = (s.rivals[r].id.clone(), s.rivals[r].name.clone(), s.month.0);
        s.holdings.get_mut(b).unwrap().sale = Some(serde_json::from_value(json!({ "ask": 2e6, "listedM": m,
            "offer": { "price": 1.92e6, "expiresM": m + 1.0, "from": name, "firmId": id, "contract": true, "held": true } })).unwrap());
    });
    assert!(row("offer:").is_some() && row("sale-off:").is_none());
    look(|s| { let m = s.month; let id = s.holdings.get(b).unwrap().sale.as_ref().unwrap().offer.as_ref().unwrap().firmId.clone().unwrap(); s.rivals.iter_mut().find(|r| r.id == id).unwrap().failedM = Some(m); });
    assert!(row("offer:").is_none());
    let off = row("sale-off:").expect("no word that the sale is off");
    assert!(off.label.contains("failed. Sale at $1.92M is off"), "{}", off.label);
    let bid = |n: &str, px: f64, dropped: bool| json!({ "name": n, "price": px, "credibility": 0.9, "note": "", "dropped": dropped });
    look(|s| s.holdings.get_mut(b).unwrap().sale = Some(serde_json::from_value(json!({ "ask": 2e6, "listedM": s.month.0,
        "bids": [bid("A", 1.9e6, true), bid("B", 1.8e6, false), bid("C", 1.7e6, false)] })).unwrap()));
    let bids = row("sale-bids:").unwrap();
    assert!(bids.label.starts_with("2 bids on ") && bids.label.contains("best $1.80M from B"), "{}", bids.label);
}

#[cfg_attr(test, test)]
fn a_letter_put_off_stops_the_clock_once_more() {
    town();
    let letter = look(|s| s.lois.iter().find(|l| s.holdings.get(&l.bbl).is_some_and(|h| h.autoLease != Some(true))).cloned());
    let Some(l) = letter.or_else(|| { for _ in 0..6 { month(); let l = look(|s| s.lois.iter().find(|l| s.holdings.get(&l.bbl).is_some_and(|h| h.autoLease != Some(true))).cloned()); if l.is_some() { return l; } } None }) else { panic!("no letter in six months") };
    let key = format!("loi:{}", l.id.0);
    let stops = |seen: Vec<String>, last: bool| look(|s| {
        let mut c = s.clone();
        c.lois = vec![l.clone()];
        c.lois[0].expiresM = JsNum(c.month.0 + if last { 1.0 } else { 3.0 });
        c.alerts = None;
        let rule = attention::StopRule { seen: Some(seen), before: attention::attention_items(&mut c, None).into_iter().map(|a| a.key).filter(|k| *k != key).collect(), ..Default::default() };
        attention::stop_at(&rule, &mut c, None).is_some_and(|a| a.key == key)
    });
    assert!(stops(vec![], false), "a new letter stops it");
    assert!(!stops(vec![key.clone()], false), "put off, it does not");
    assert!(stops(vec![key.clone()], true), "in its last month it does again");
    assert!(!stops(vec![key.clone(), format!("{key}:last")], true), "and only once");
}

#[cfg(not(test))]
fn main() { parts_due_do_not_change_in_the_first_month(); a_swap_has_a_row_from_the_day_it_opens(); a_failed_buyer_is_no_offer_and_bids_are_counted_standing(); a_letter_put_off_stops_the_clock_once_more(); }
