//! A FIRM IS NOT YOURS FOR WHAT NOBODY ELSE WAS ASKED (month/takeovers.rs `most_others_pay`): an offer under a board's asking
//! price is shown to the other firms first, one that would pay more goes over it and closes next month, a refusal says what
//! beats it, and the terms say what a closing leaves you.
#![cfg(feature = "typed-state")]

use engine_rs::month::{corporate, lots, maturities, position, takeovers, with_held};
use engine_rs::state::types::GameState;
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn town(state: &[u8]) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(state)), "");
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn ask(name: &str, args: Value) -> Value {
    let out = engine_rs::iface_call(name, &args.to_string(), true);
    assert!(!out.starts_with("error"), "{name}: {out}");
    serde_json::from_str(out.split_once('\u{1}').unwrap().1).unwrap()
}
fn n(v: &Value, k: &str) -> f64 { v[k].as_f64().unwrap_or(f64::NAN) }
fn ids() -> Vec<String> { look(|s| s.rivals.iter().filter(|r| r.failedM.is_none() && !r.bbls.is_empty()).map(|r| r.id.clone()).collect()) }
fn offer(id: &str, price: f64) -> Value {
    let out = engine_rs::actions::act_held("offerTakePrivate", &json!([id, price, "cash"]).to_string()).unwrap();
    serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap()
}
fn yours(id: &str) -> bool { look(|s| s.rivals.iter().any(|r| r.id == id && r.takenPrivateM.is_some())) }
fn bid() -> Option<(String, f64)> { look(|s| s.takePrivate.as_ref().and_then(|t| t.bids.as_ref()?.first()).map(|b| (b.byId.clone(), b.price.0))) }

/// Every firm one month late, one at a time: its quote, the best and the next best that another firm would pay.
fn late() -> Vec<(Value, f64, f64)> {
    let start = look(|s| s.clone());
    let out = ids().into_iter().filter_map(|id| {
        look(|s| { *s = start.clone(); s.cash = JsNum(1e9); s.rivals.iter_mut().find(|r| r.id == id).unwrap().stressMs = Some(JsNum(1.0)); });
        let q = ask("takePrivateQuote", json!([id]));
        if q["available"] != true { return None; }
        let others = look(|s| lots::with_parcels(|p| {
            let ti = s.rivals.iter().position(|r| r.id == id).unwrap();
            let q = engine_rs::month::corporate::quote_of(s, p, ti);
            takeovers::most_others_pay(s, p, ti, &q)
        }));
        Some((q, others.first().map_or(0.0, |x| x.1), others.get(1).map_or(0.0, |x| x.1)))
    }).collect();
    look(|s| *s = start);
    out
}

const M060: &[u8] = include_bytes!("../regress/conserve-550991-m060.state.json.gz");
const M120: &[u8] = include_bytes!("../regress/conserve-550991-m120.state.json.gz");
const M239: &[u8] = include_bytes!("../regress/conserve-550991-m239.state.json.gz");

/// The floors and the bids, firm by firm: `cargo test ... -- --ignored --nocapture`.
#[cfg_attr(test, test)]
#[cfg_attr(test, ignore)]
fn figures() {
    for (m, state) in [(60, M060), (120, M120), (239, M239)] {
        town(state);
        for (q, a, b) in late() {
            println!("m{m} {:28} deeds {:3} gross {:6.2}M debt {:6.2}M cash {:5.2}M ask {:6.2}M | floor {:3.0}%  best other {:3.0}%  next {:3.0}%", q["name"].as_str().unwrap(), q["deeds"].as_array().unwrap().len(),
                n(&q, "gross") / 1e6, n(&q, "debt") / 1e6, n(&q, "cash") / 1e6, n(&q, "ask") / 1e6, 100.0 * n(&q, "keep") / n(&q, "ask"), 100.0 * a / n(&q, "ask"), 100.0 * b / n(&q, "ask"));
        }
    }
}

/// `months` behind for every firm with equity in its buildings, one at a time: the most it owes against them, its quote.
fn behind(months: f64) -> Vec<Value> {
    let start = look(|s| s.clone());
    let out = ids().into_iter().filter_map(|id| {
        look(|s| { *s = start.clone(); s.cash = JsNum(1e9); let r = s.rivals.iter_mut().find(|r| r.id == id).unwrap(); r.stressMs = Some(JsNum(months)); r.cash = JsNum(0.0); });
        let q = ask("takePrivateQuote", json!([id]));
        (q["available"] == true && n(&q, "propertyEquity") > 0.3 * n(&q, "gross")).then_some(q)
    }).collect();
    look(|s| *s = start);
    out
}

#[cfg_attr(test, test)]
fn a_firm_a_month_late_is_no_giveaway() {
    town(M239);
    let start = look(|s| s.clone());
    let (one, fourteen) = (behind(1.0), behind(14.0));
    assert!(one.len() > 20);
    for q in &one { assert!(n(q, "keep") > 0.3 * n(q, "propertyEquity"), "{}: a month late, it would take {:.0} for {:.0} of equity", q["name"], n(q, "keep"), n(q, "propertyEquity")); }
    // (once a sale takes longer than the lender will, it goes by what buyers in town have the money for)
    let cheap = fourteen.iter().filter(|q| n(q, "keep") < 0.5 * n(q, "propertyEquity")).count();
    println!("{} firms with equity: {cheap} would take under half of it 14 months late", fourteen.len());
    assert!(cheap > 0);
    let q = one.iter().max_by(|a, b| n(a, "ask").total_cmp(&n(b, "ask"))).unwrap();
    let id = q["firmId"].as_str().unwrap();
    look(|s| { *s = start; s.cash = JsNum(1e9); let r = s.rivals.iter_mut().find(|r| r.id == id).unwrap(); r.stressMs = Some(JsNum(1.0)); r.cash = JsNum(0.0); });
    let said = offer(id, 0.05 * n(q, "ask"));
    assert!(!yours(id), "a firm one month late sold for 5% of its asking price");
    println!("{}", said["msg"]);
}

#[cfg_attr(test, test)]
fn a_competitor_that_would_pay_more_goes_over_you() {
    let (q, best) = in_time(|| late().into_iter().filter(|(q, best, _)| *best > n(q, "keep") + 20_000.0 && *best < n(q, "ask") - 5_000.0).max_by(|a, b| a.1.total_cmp(&b.1)).map(|x| (x.0, x.1))).expect("a firm another would pay more for");
    let start = look(|s| s.clone());
    let id = q["firmId"].as_str().unwrap().to_string();
    let put = || look(|s| { *s = start.clone(); s.cash = JsNum(1e9); s.rivals.iter_mut().find(|r| r.id == id).unwrap().stressMs = Some(JsNum(1.0)); });
    put();
    let first = (best * 0.9 / 1000.0).floor() * 1000.0;
    let said = offer(&id, first);
    println!("{}: asks {:.0}, offered {first:.0}. {}", q["name"], n(&q, "ask"), said["msg"]);
    let (by, price) = bid().expect("nobody went over a low offer");
    assert!(!yours(&id) && price > first && price <= best && price >= n(&q, "keep"));
    assert!(offer(&id, price)["err"].is_string(), "the same price again was taken as an offer");
    // over it, until it stops: the firm is yours at your price
    let outbid = look(|s| s.clone());
    offer(&id, best + 1_000.0);
    assert!(yours(&id), "refused what beats every other buyer");
    assert!(bid().is_none(), "a bid stands for a firm that is gone");
    // left alone, it closes the month after, at its own price
    // (a month's rent moves what the owners would keep, and a refusal of yours changes nothing: the board took the bid)
    look(|s| { *s = outbid; s.month.0 += 1.0; s.rivals.iter_mut().find(|r| r.id == id).unwrap().cash.0 += 40_000.0; let m = s.month.0; s.takePrivate.as_mut().unwrap().cool = Some(engine_rs::state::JsMap::of(vec![(id.clone(), JsNum(m + 12.0))])); });
    let cash = |id: &str| look(|s| s.rivals.iter().find(|r| r.id == id).map(|r| (r.cash.0, r.bbls.len())).unwrap());
    let deeds = cash(&id).1;
    let had = cash(&by).1;
    let ready = look(|s| s.clone());
    look(|s| lots::with_parcels(|p| takeovers::close_standing_bids(s, p)));
    assert!(look(|s| s.rivals.iter().any(|r| r.id == id && r.takenOverBy.as_deref() == Some(by.as_str()) && r.distributed.is_some_and(|v| v.0 >= price))), "the bid did not close");
    assert_eq!(cash(&by).1, had + deeds);
    assert!(bid().is_none());
    // a bidder that needs its credit line for it has it: read after the closing on its old buildings and everybody's debt, it
    // had none, and the account went below zero
    look(|s| {
        *s = ready;
        lots::with_parcels(|p| {
            let at = |s: &GameState, id: &str| s.rivals.iter().position(|r| r.id == id).unwrap();
            let (ti, ri) = (at(s, &id), at(s, &by));
            (s.rivals[ri].cash, s.rivals[ri].uncalled) = (JsNum(0.0), None);
            let need = takeovers::bid_need(s, &corporate::quote_of(s, p, ti), &s.rivals[ri], price);
            let line = position::could_pay(s, &maturities::Town::new(s, p), &s.rivals[ri]);
            s.rivals[ri].cash = JsNum((need - line).max(0.0) + 50_000.0);
            takeovers::close_standing_bids(s, p);
            assert_eq!(s.rivals[ti].takenOverBy.as_ref(), Some(&by), "needs {need:.0}, its line {line:.0}");
            assert!(s.rivals[ri].cash.0 >= 0.0, "{:.0} left, on a line of {line:.0} toward {need:.0}", s.rivals[ri].cash.0);
        });
    });
}

#[cfg_attr(test, test)]
fn the_terms_say_what_is_left_after() {
    town(M120);
    let start = look(|s| s.clone());
    let mut grew = 0;
    for id in ids().iter().take(20) {
        look(|s| { *s = start.clone(); s.cash = JsNum(3e7); });
        let q = ask("takePrivateQuote", json!([id]));
        if q["available"] != true { continue; }
        let t = ask("takePrivateTerms", json!([id, q["ask"], "cash"]));
        if t["after"].is_null() { assert!(n(&t, "short") > 0.0 || t["blocked"].is_string()); continue; }
        if n(&t["after"], "left") > n(&t, "purse") - n(&t, "need") + 1_000.0 { grew += 1; }
        let said = offer(id, n(&q, "ask"));
        assert!(yours(id), "{}: {said}, {t}", q["name"]);
        let (cash, line) = look(|s| (s.cash.0, s.loc.balance.0));
        assert!((cash - n(&t["after"], "cash")).abs() < 1.0 && (line - n(&t["after"], "line")).abs() < 1.0, "said {}, and it is {cash:.0} with {line:.0} drawn", t["after"]);
    }
    assert!(grew > 0, "no closing left more credit than it began with less what it took");
}

#[cfg_attr(test, test)]
fn a_price_its_own_cash_covers_is_refused_in_those_words() {
    town(M120);
    look(|s| s.cash = JsNum(1e9));
    let q = ids().iter().map(|id| ask("takePrivateQuote", json!([id]))).find(|q| q["available"] == true && n(q, "cash") > n(q, "debt") + 1e5).expect("a firm with more cash than debt");
    let t = ask("takePrivateTerms", json!([q["firmId"], n(&q, "cash") - n(&q, "debt") - 1_000.0, "cash"]));
    println!("{}", t["blocked"]);
    assert!(t["blocked"].as_str().unwrap().contains("cash"), "{}", t["blocked"]);
}

#[cfg_attr(test, test)]
fn a_listed_building_counts_at_no_more_than_its_listing() {
    town(M239);
    look(|s| s.cash = JsNum(1e9));
    let q = ids().iter().map(|id| ask("takePrivateQuote", json!([id]))).find(|q| q["available"] == true && q["listed"] == 0 && q["deeds"].as_array().unwrap().len() == 1 && n(q, "propertyEquity") > 0.0).expect("a firm of one building");
    let id = q["firmId"].as_str().unwrap();
    let (bbl, px) = (q["deeds"][0]["bbl"].clone(), n(&q, "debt") + 0.5 * n(&q, "propertyEquity"));
    look(|s| s.listings.push(serde_json::from_value(json!({ "bbl": bbl, "ask": px, "listedM": s.month.0, "expiresM": s.month.0 + 6.0, "sellerId": id })).unwrap()));
    let after = ask("takePrivateQuote", json!([id]));
    let whole = n(&after, "ask") + n(&after, "debt") - n(&after, "cash");
    println!("{}: listed at {px:.0}, the firm {whole:.0} with its debt (it was {:.0})", q["name"], n(&q, "ask") + n(&q, "debt") - n(&q, "cash"));
    assert!(whole <= px + 1_000.0, "the firm costs {whole:.0} and its one building {px:.0}");
    assert_eq!((after["listed"].clone(), n(&after, "listedAsk")), (json!(1), px));
}

#[cfg_attr(test, test)]
fn the_parts_are_counted_at_what_bidders_would_pay() {
    town(M120);
    look(|s| s.cash = JsNum(3e9));
    let start = look(|s| s.clone());
    let mut shares: Vec<f64> = Vec::new();
    let mut checked = 0;
    for id in ids() {
        look(|s| *s = start.clone());
        let q = ask("takePrivateQuote", json!([id]));
        if q["available"] != true || q["deeds"].as_array().unwrap().len() > 25 { continue; }
        let t = std::time::Instant::now();
        let parts = ask("takePrivateParts", json!([id]));
        let took = t.elapsed().as_millis();
        let bids = parts["bids"].as_array().unwrap();
        assert_eq!(bids.len(), q["deeds"].as_array().unwrap().len());
        let sum: f64 = bids.iter().map(|b| n(b, "bid")).sum();
        println!("{}: {} buildings, bids {:.0}% of appraisals, net {:.0} and {:.0} at appraisals, {took} ms", q["name"], bids.len(), 100.0 * sum / n(&q, "gross"), n(&parts, "net"), n(&q, "apart"));
        shares.push(sum / n(&q, "gross"));
        // the figure said before the purchase is what the Sell page says after it
        if checked < 3 && n(&q, "cash") >= 0.0 {
            offer(&id, n(&q, "ask"));
            assert!(yours(&id));
            for (b, d) in bids.iter().zip(q["deeds"].as_array().unwrap()) {
                if !d["work"].is_null() { assert_eq!(n(b, "bid"), n(&d["work"], "sells")); continue; }
                let now = ask("streetBestBid", json!([d["bbl"], { "ask": d["value"] }]));
                assert!((now.as_f64().unwrap() - n(b, "bid")).abs() <= 1.0, "{}: said {}, and it is {now}", d["address"], b["bid"]);
            }
            checked += 1;
        }
    }
    assert!(checked == 3);
    shares.sort_by(f64::total_cmp);
    println!("{} firms, the middle one's bids {:.0}% of its appraisals", shares.len(), 100.0 * shares[shares.len() / 2]);
}

#[cfg(not(test))]
fn main() {
    the_parts_are_counted_at_what_bidders_would_pay();
    figures();
    a_firm_a_month_late_is_no_giveaway();
    a_competitor_that_would_pay_more_goes_over_you();
    the_terms_say_what_is_left_after();
    a_price_its_own_cash_covers_is_refused_in_those_words();
    a_listed_building_counts_at_no_more_than_its_listing();
    a_bid_its_board_took_is_paid_for_and_closes();
    a_bid_that_falls_through_is_told_and_the_firm_can_be_bid_for_again();
}

fn month() { let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0); assert!(!r.starts_with("error"), "{r}"); }
/// What `find` finds in the saved towns, looked for each quarter of the three years after each save. (Most firms' buildings
/// are worth no more to another firm than sold one at a time, so there is not a company to buy every month.)
fn in_time<T>(find: impl Fn() -> Option<T>) -> Option<T> {
    for state in [M239, M120, M060] {
        town(state);
        for _ in 0..12 {
            let start = look(|s| s.clone());
            if let Some(x) = find() { return Some(x); }
            look(|s| *s = start);
            for _ in 0..3 { month(); look(|s| s.gameOver = engine_rs::state::Nullable::Null); }
        }
    }
    None
}
/// A low offer for a firm that another would pay more for: the firm, the bidder, its price.
fn outbid() -> (String, String, f64) {
    in_time(|| {
        look(|s| s.cash = JsNum(1e9));
        for id in ids() {
            let q = ask("takePrivateQuote", json!([id]));
            if q["available"] != true { continue; }
            offer(&id, (n(&q, "keep") * 0.95 / 1000.0).floor() * 1000.0);
            if let Some((by, price)) = bid() { return Some((id, by, price)); }
        }
        None
    }).expect("somebody to bid over a low offer")
}
fn talks(id: &str) -> Vec<String> { look(|s| s.firmTalks.iter().flatten().filter(|x| x.firmId == id).map(|x| x.k.clone()).collect()) }
fn open_again(id: &str) -> bool { look(|s| lots::with_parcels(|p| engine_rs::attention::attention_items(s, Some(p)).iter().any(|x| x.key.starts_with(&format!("take-private:{id}:")) && x.key.ends_with(":open")))) }

#[cfg_attr(test, test)]
fn a_bid_its_board_took_is_paid_for_and_closes() {
    let (id, by, price) = outbid();
    assert_eq!((talks(&id).pop().unwrap(), talks(&by).pop().unwrap()), ("outbid".to_string(), "overbid".to_string()));
    // the bidder's money is spoken for: it was still counted as free, and was spent on something else before the closing
    let (free, held) = look(|s| {
        let free = |s: &GameState| lots::with_parcels(|p| { let r = s.rivals.iter().find(|r| r.id == by).unwrap(); engine_rs::month::position::position_of(s, Some(&engine_rs::month::maturities::Town::new(s, p)), r).committed });
        let with = free(s);
        let need = s.takePrivate.as_ref().unwrap().bids.as_ref().unwrap()[0].need.unwrap().0;
        let kept = s.takePrivate.take();
        let without = free(s);
        s.takePrivate = kept;
        (with - without, need)
    });
    assert!(held > 0.0 && (free - held).abs() < 1.0, "{free} held of {held}");
    // no building of it is sold on its own meanwhile
    let bbl = look(|s| s.rivals.iter().find(|r| r.id == id).unwrap().bbls[0].clone());
    look(|s| s.listings.retain(|l| l.bbl != bbl)); // (an owner is not asked about a building it has listed)
    let said: Value = serde_json::from_str(engine_rs::actions::act_held("approachOwner", &json!([bbl]).to_string()).unwrap().split('\u{1}').next().unwrap()).unwrap();
    assert!(said["err"].as_str().is_some_and(|x| x.contains("is buying")), "{said}");
    // ...nor its price agreed: that deed would have gone to you and the bidder paid for it
    look(|s| s.listings.push(serde_json::from_value(json!({ "bbl": bbl, "ask": 1e8, "listedM": s.month.0, "expiresM": s.month.0 + 6.0, "sellerId": id })).unwrap()));
    let said: Value = serde_json::from_str(engine_rs::actions::act_held("negotiate", &json!([bbl, 1e8]).to_string()).unwrap().split('\u{1}').next().unwrap()).unwrap();
    assert!(said["err"].as_str().is_some_and(|x| x.contains("is buying")), "{said}");
    look(|s| s.listings.retain(|l| l.bbl != bbl));
    month();
    assert!(look(|s| s.rivals.iter().any(|r| r.id == id && r.takenOverBy.as_deref() == Some(by.as_str()) && r.distributed.is_some_and(|v| v.0 >= price))), "the bid did not close");
    assert_eq!((talks(&id).pop().unwrap(), talks(&by).pop().unwrap()), ("lost".to_string(), "won".to_string()));
    assert!(!open_again(&id));
}

#[cfg_attr(test, test)]
fn a_bid_that_falls_through_is_told_and_the_firm_can_be_bid_for_again() {
    let (id, by, _) = outbid();
    look(|s| {
        s.rivals.iter_mut().find(|r| r.id == by).unwrap().stressMs = Some(JsNum(3.0));
        // (you were refused while the board had the bid)
        let m = s.month.0; s.takePrivate.as_mut().unwrap().cool = Some(engine_rs::state::JsMap::of(vec![(id.clone(), JsNum(m + 12.0))]));
        s.month.0 += 1.0;
    });
    look(|s| lots::with_parcels(|p| takeovers::close_standing_bids(s, p)));
    assert!(bid().is_none() && look(|s| s.rivals.iter().any(|r| r.id == id && r.failedM.is_none())));
    assert!(open_again(&id), "nobody told you the bid was gone");
    assert_eq!(talks(&id).pop().unwrap(), "lapsed");
    let q = ask("takePrivateQuote", json!([id]));
    assert_eq!(q["available"], true, "{}", q["why"]);
    offer(&id, n(&q, "ask"));
    assert!(yours(&id));
    assert!(!open_again(&id));
}
