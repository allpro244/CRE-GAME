//! YOUR BROKER ANSWERS THE BIDS ON A LISTING WITHIN YOUR LIMITS, and a buyer that cuts its price once you accept leaves the
//! other bids standing. And one counter put to every bidder at once.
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
/// Of several, the one whose best bidder is nearest your asking price: one far under it lets the deal go and makes no cut.
fn a_bid_too_high() -> (String, Vec<Bid>) {
    let mine = town(None, None);
    for _ in 0..3 {
        month();
        let near = |b: &str| live(b)[0].max.unwrap().0 / sale(b).ask.0;
        if let Some((b, _)) = mine.iter().filter(|(b, _)| live(b).len() >= 3).max_by(|x, y| near(&x.0).total_cmp(&near(&y.0))) {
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

#[cfg_attr(test, test)]
fn one_counter_to_every_bidder_is_answered_as_each_would_alone() {
    let mine = town(None, None);
    let b = (0..4).find_map(|_| { month(); mine.iter().map(|x| x.0.clone()).find(|b| live(b).len() >= 4) }).expect("a building with four bids");
    // two of them a year on: at its horizon a firm takes your number or walks
    look(|s| { let m = s.month.0; for x in s.holdings.get_mut(&b).unwrap().sale.as_mut().unwrap().bids.as_mut().unwrap().iter_mut().filter(|x| x.dropped != Some(true)).skip(1).step_by(2) { x.atM = Some(JsNum(m - 24.0)); } });
    let (was, kept) = (live(&b), look(|s| s.clone()));
    let of = |v: &[Bid], x: &Bid| v.iter().find(|y| y.firmId == x.firmId).cloned().unwrap();
    let all = |b: &str| sale(b).bids.unwrap();
    let mut kinds = std::collections::HashSet::new();
    for px in [was[0].price.0, was[0].price.0 * 1.03, was[0].price.0 * 1.6] {
        let px = px.round();
        let under: Vec<&Bid> = was.iter().filter(|x| x.price.0 < px).collect();
        let news = look(|s| s.news.len());
        let r = act("counterAll", json!([b, px])).unwrap();
        let after = all(&b);
        println!("{}", r["msg"]);
        assert!(r["msg"].as_str().unwrap().starts_with(&format!("Countered {} bidders at $", under.len())), "{r}");
        assert!(!r["msg"].as_str().unwrap().contains(".."), "{r}");
        assert_eq!(look(|s| s.news.len()), news + 1, "one line of news");
        let money_dice = |s: &GameState| (s.cash, s.rng, serde_json::to_string(&s.streams).unwrap());
        assert_eq!(look(|s| money_dice(s)), money_dice(&kept), "no money and no dice");
        let live_now: Vec<f64> = after.iter().filter(|x| x.dropped != Some(true)).map(|x| x.price.0).collect();
        assert!(live_now.windows(2).all(|w| w[0] >= w[1]), "best first");
        for x in &was {
            let y = of(&after, x);
            if x.price.0 >= px { assert_eq!(&y, x, "at your price or over it: left alone"); continue; }
            assert!(y.countered == Some(true) && y.counterM == Some(kept.month), "{} was not asked", x.name);
            kinds.insert(if y.dropped == Some(true) { "walked" } else if y.price.0 == px { "agreed" } else if y.price.0 > x.price.0 { "raised" } else { "held" });
        }
        // nobody hears it twice in a month
        if under.len() == was.len() {
            let e = act("counterAll", json!([b, px * 1.1])).unwrap_err();
            assert!(e.contains("already answered this month"), "{e}");
        } else {
            assert!(act("counterAll", json!([b, px])).is_err(), "only the bid at that price is left, and it is not under it");
        }
        assert_eq!(all(&b), after, "a refusal changes nothing");
        // each answered as it would have with your counter put to it alone, on the bids as they stood
        for x in &under {
            look(|s| *s = kept.clone());
            let i = all(&b).iter().position(|y| y.firmId == x.firmId).unwrap();
            act("counterBid", json!([b, i, px])).unwrap();
            assert_eq!(of(&all(&b), x), of(&after, x), "{} alone", x.name);
        }
        // and in whatever order the bids lie
        for turn in 1..=was.len() {
            look(|s| { *s = kept.clone(); let v = s.holdings.get_mut(&b).unwrap().sale.as_mut().unwrap().bids.as_mut().unwrap(); if turn == was.len() { v.reverse() } else { v.rotate_left(turn) } });
            act("counterAll", json!([b, px])).unwrap();
            for x in &was { assert_eq!(of(&all(&b), x), of(&after, x), "{}, turn {turn}", x.name); }
        }
        look(|s| *s = kept.clone());
    }
    println!("{kinds:?}");
    assert!(kinds.len() >= 3, "{kinds:?}");
    // no price under every bid, and none after a best and final
    assert!(act("counterAll", json!([b, 1000])).unwrap_err().contains("Accept one instead"));
    act("bestAndFinal", json!([b])).unwrap();
    assert!(act("counterAll", json!([b, was[0].price.0 * 2.0])).unwrap_err().contains("best and final"));
}

/// Your standing order on bids: every bidder under your asking price hears it from your broker, and only a bid inside the range
/// you set stops the clock or needs an answer.
#[cfg_attr(test, test)]
fn your_broker_counters_every_bid_and_shows_you_the_near_ones() {
    let order = |v: Value| { let r = engine_rs::iface_call("setStanding", &json!([v]).to_string(), false); assert!(!r.starts_with("error"), "{}", &r[..r.len().min(200)]); };
    // (asked a little over its appraisal: some bids come in near that, some well under)
    let town_at = |on: Option<f64>| {
        let mine: Vec<(String, f64)> = town(None, None).into_iter().map(|(b, v)| { let ask = (v * 1.05).round(); act("repriceListing", json!([b, ask])).unwrap(); (b, ask) }).collect();
        if let Some(w) = on { order(json!({ "counterWithin": w })); }
        mine
    };
    let rows = || -> Vec<(String, bool)> { look(|s| lots::with_parcels(|p| engine_rs::attention::attention_items(s, Some(p)))).into_iter().filter(|i| i.key.starts_with("sale-bids:") || i.key.starts_with("for-sale:")).map(|i| (i.key, i.soft == Some(true))).collect() };
    let run = |on: Option<f64>| {
        let mine = town_at(on);
        let (mut shown, mut kept, mut walked_near, mut best) = (0, 0, 0, std::collections::BTreeMap::new());
        let mut took = 0u128;
        for _ in 0..8 {
            let was: Vec<Vec<Bid>> = mine.iter().map(|(b, _)| live(b)).collect();
            let t = std::time::Instant::now();
            month();
            took += t.elapsed().as_millis();
            let rows = rows();
            for ((b, ask), was) in mine.iter().zip(&was) {
                let now = live(b);
                let top = now.iter().map(|x| x.price.0).fold(0.0, f64::max);
                let e = best.entry(b.clone()).or_insert(0.0f64);
                *e = e.max(top / ask);
                let loud = rows.iter().any(|(k, soft)| k.starts_with(&format!("sale-bids:{b}:")) && !soft);
                if let Some(w) = on {
                    for x in now.iter().filter(|x| x.price.0 < *ask) { assert!(x.countered == Some(true), "{b}: {} at {} of {ask} was not countered", x.name, x.price.0); }
                    assert_eq!(loud, top >= (ask * (1.0 - w)).round(), "{b}: best {top} of {ask}, on your desk: {loud}");
                    assert!(!said(b).iter().any(|t| t.starts_with("card:")), "{:?}", said(b));
                    walked_near += was.iter().filter(|x| x.price.0 >= (ask * (1.0 - w)).round() && !now.iter().any(|n| n.name == x.name)).count();
                }
                if loud { shown += 1 } else if !now.is_empty() { kept += 1 }
            }
        }
        let log = look(|s| s.standingLog.iter().flatten().filter(|x| x.k == "bid").count());
        println!("{on:?}: bids on the desk in {shown} building months, with the broker in {kept}, {log} came into range on a counter, {walked_near} near bids gone; {took} ms for 8 months; best bid against asking {:?}", best.values().map(|x| (x * 100.0).round()).collect::<Vec<_>>());
        (shown, kept, log, best)
    };
    let (shown0, kept0, log0, best0) = run(None);
    assert!(kept0 == 0 && log0 == 0);
    let (shown, kept, log, best1) = run(Some(0.1));
    assert!(shown < shown0 && kept > 0, "{shown} of {shown0} still reach you, {kept} kept");
    assert!(log > 0, "no counter brought a bid into range");
    let (a, b): (f64, f64) = (best0.values().sum(), best1.values().sum());
    assert!(b >= a, "countering at asking brought lower bids: {b} against {a}");
    // given in the middle of a month, it is carried out at once, and taken back it leaves every bid with you
    let mine = town_at(None);
    month();
    order(json!({ "counterWithin": 0.1 }));
    assert!(mine.iter().flat_map(|(b, ask)| live(b).into_iter().filter(move |x| x.price.0 < *ask)).all(|x| x.countered == Some(true)));
    order(json!({}));
    for (b, _) in &mine { assert!(live(b).is_empty() || rows().iter().any(|(k, _)| k.starts_with(&format!("sale-bids:{b}:"))), "{b}"); }
}
