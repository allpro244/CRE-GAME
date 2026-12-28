//! WHERE A SELLER IS READ TO SETTLE (actions/acquire.rs settle_read): one low offer told a buyer the least the seller takes, to
//! the dollar. One counter now leaves the read as wide as the street's own record; the seller's pace, seen over two months, fixes it.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::{heldviews, with_held};
use engine_rs::state::{types::GameState, JsNum};
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn read(b: &str) -> Value {
    actions::drop_copy();
    let t = actions::call_held("settleRead", &json!([b]).to_string(), true).unwrap();
    serde_json::from_str(t.split('\u{1}').nth(1).unwrap()).unwrap()
}
fn f(v: &Value, k: &str) -> f64 { v[k].as_f64().unwrap() }

#[cfg_attr(test, test)]
fn one_counter_does_not_give_away_the_sellers_price() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    look(|s| s.cash = JsNum(9e7));
    let s0 = look(|s| s.clone());
    let (mut ranged, mut paced, mut widths) = (0, 0, Vec::new());
    for li in s0.listings.iter().filter(|l| l.expiresM.0 > s0.month.0 + 3.0) {
        let id = engine_rs::month::tapetalk::player_neg_id(&li.bbl);
        let _ = actions::act_held("negotiate", &json!([li.bbl, (li.ask.0 * 0.86).round(), false]).to_string());
        let said = look(|s| s.negs.as_ref().and_then(|m| m.get(&id)).and_then(|n| n.offers.iter().rev().find(|o| o.by == engine_rs::month::tapetalk::by_seller()).map(|o| (n.A0.0, n.t0.0, n.T.0, o.price.0, o.m.0))));
        if let Some((a0, t0, t, c, m)) = said {
            let r = read(&li.bbl);
            assert!(f(&r, "hi") <= c + 1.0 && f(&r, "lo") <= f(&r, "hi"), "{r}");
            if t0 == m && t > m + 2.0 {
                assert_eq!(r["paced"], json!(false), "one counter shows no pace: {r}");
                // (one already under what sellers here usually take is not read at all)
                assert_eq!(r["known"], json!(f(&r, "lo") < f(&r, "hi")), "{r}");
                if r["known"] == json!(true) { widths.push(1.0 - f(&r, "lo") / f(&r, "hi")); }
                ranged += 1;
                // the seller's next counter, a month further down its own line to `end`
                let end = c - (a0 - c) * 2.0;
                look(|s| {
                    s.month = JsNum(m + 1.0);
                    let n = s.negs.as_mut().unwrap().get_mut(&id).unwrap();
                    let mut o = n.offers.iter().rev().find(|o| o.by == engine_rs::month::tapetalk::by_seller()).unwrap().clone();
                    let end_m = engine_rs::jsnum::max(t, li.expiresM.0 - 1.0);
                    o.m = JsNum(m + 1.0); o.price = JsNum(a0 - (a0 - end) * (m + 2.0 - t0) / (end_m - t0));
                    n.offers.push(o);
                });
                let r = read(&li.bbl);
                assert!(r["paced"] == json!(true) && f(&r, "lo") == f(&r, "hi") && (f(&r, "G") - end).abs() < 2.0, "two months of counters: {r}, want {end}");
                // a month on and no lower: that is its price
                look(|s| {
                    s.month = JsNum(m + 2.0);
                    let n = s.negs.as_mut().unwrap().get_mut(&id).unwrap();
                    let mut o = n.offers.last().unwrap().clone();
                    o.m = JsNum(m + 2.0);
                    let same = o.price;
                    n.offers.retain(|x| x.m.0 != m || x.by != engine_rs::month::tapetalk::by_seller());
                    n.offers.push(o); n.T = JsNum(t + 6.0);
                    n.offers.last_mut().unwrap().price = same;
                });
                let r = read(&li.bbl);
                assert!((f(&r, "G") - f(&r, "hi")).abs() < 1.0 && f(&r, "G") >= end, "a seller that has stopped is at its price: {r}, not {end}");
                paced += 1;
            }
        }
        look(|x| *x = s0.clone()); heldviews::new_hold(); actions::drop_copy();
    }
    widths.sort_by(f64::total_cmp);
    assert!(ranged >= 5 && paced == ranged, "{ranged} countered once, {paced} twice");
    let mid = widths[widths.len() / 2];
    assert!(mid > 0.02, "the middle read is {:.1}% wide", mid * 100.0);
    println!("{ranged} listings, middle width {:.1}%", mid * 100.0);
}
