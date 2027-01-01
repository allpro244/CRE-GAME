//! SELLING A BUILDING OF YOURS (FINDINGS_MANY_PLAYERS.md): the backup buyer behind an offer (BACKUP), best and final (TIES),
//! a bid at its renewal (FROZEN-BID-a), and the firm that has just sold you the building (RIVAL-FLIP-a).
#![cfg(feature = "typed-state")]
use engine_rs::actions;
use engine_rs::month::{lots, sales, with_held};
use engine_rs::state::types::{GameState, HoldingSaleOffer};
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::collections::HashMap;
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
/// Every building on the market in a saved town bought at its ask, each with the firm that sold it and the price.
fn town(state: &str) -> Vec<(String, f64, Option<String>)> {
    engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz")));
    engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz")));
    let path = format!("{}/regress/conserve-550991-{state}.state.json.gz", env!("CARGO_MANIFEST_DIR"));
    assert_eq!(engine_rs::state_hold(&inflate(&std::fs::read(path).unwrap())), "");
    let on: Vec<(String, f64, Option<String>)> = look(|s| {
        s.cash = JsNum(2e9);
        s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0, s.rivals.iter().find(|r| r.bbls.contains(&l.bbl)).map(|r| r.id.clone()))).collect()
    });
    on.into_iter().filter(|(b, px, _)| act("executePurchase", json!([b, px, "cash", true, 1])).is_ok()).collect()
}
fn offer(b: &str) -> Option<HoldingSaleOffer> { look(|s| s.holdings.get(b)?.sale.as_ref()?.offer.clone()) }

#[cfg_attr(test, test)]
fn the_backup_is_the_offer_once_the_first_buyer_is_gone() {
    let (mut backed, mut stepped, mut higher) = (0, 0, 0);
    for (state, from) in ["m000", "m012", "m060", "m120", "m239"].into_iter().flat_map(|x| [(x, 0), (x, 1), (x, 2)]) {
        // eight on the market at a time: one firm is the backup on only so many
        let mut mine = town(state);
        let n = (mine.len() / 8).max(3);
        mine = mine.into_iter().skip(from).step_by(n).collect();
        for (b, px, _) in &mine { let _ = act("listForSale", json!([b, px.round(), "quiet"])); }
        for _ in 0..3 {
            month();
            for (b, ..) in &mine {
                let Some(o) = offer(b) else { continue };
                let Some(c) = o.cover.clone() else { continue };
                backed += 1;
                if c.price.0 > o.price.0 { higher += 1; }
                act("declineSaleOffer", json!([b])).unwrap();
                let Some(now) = offer(b) else {
                    let why = look(|s| s.news[0].text.clone());
                    assert!(why.starts_with("Backup gone"), "{why}");
                    if std::env::var_os("SAY").is_some() { println!("{}", why.rsplit(": ").next().unwrap()); }
                    continue;
                };
                stepped += 1;
                assert_eq!((now.from.as_deref(), now.price.0), (Some(c.from.as_str()), c.price.0));
                assert_eq!(look(|s| s.rivals.iter().find(|r| Some(&r.id) == now.firmId.as_ref()).unwrap().name.clone()), c.from);
            }
        }
    }
    println!("{backed} offers with a backup turned down, {stepped} backups stepped up, {higher} stood under their backup");
    assert!(backed >= 10);
    assert!(stepped * 10 >= backed * 7, "{stepped} of {backed}");
    assert_eq!(higher, 0, "the best offer is the one in front");
}

#[cfg_attr(test, test)]
fn best_and_final_rarely_ends_in_a_tie() {
    let (mut rounds, mut ties) = (0, 0);
    for state in ["m012", "m060", "m120"] {
        let mine = town(state);
        for (b, px, _) in mine.iter().step_by(3) { let _ = act("listForSale", json!([b, px.round(), "marketed"])); }
        for _ in 0..3 {
            month();
            for (b, ..) in &mine {
                if act("bestAndFinal", json!([b])).is_err() { continue; }
                let mut px: Vec<f64> = look(|s| s.holdings.get(b).unwrap().sale.as_ref().unwrap().bids.iter().flatten().filter(|b| b.dropped != Some(true)).map(|b| b.price.0).collect());
                px.sort_by(|a, b| b.total_cmp(a));
                if px.len() < 2 { continue; }
                rounds += 1;
                if px[0] == px[1] { ties += 1; }
            }
        }
    }
    println!("{ties} ties in {rounds} rounds");
    assert!(rounds >= 20);
    assert!(ties * 10 <= rounds, "{ties} ties in {rounds} rounds");
}

#[cfg_attr(test, test)]
fn a_bid_goes_up_at_renewal_where_the_building_is_worth_more_to_the_bidder() {
    let mine = town("m120");
    for (b, px, _) in &mine { let _ = act("listForSale", json!([b, (px * 1.1).round(), "marketed"])); }
    month(); month();
    // each bidder's own number and price as they stood: a bid made when the building was worth a tenth less to it
    let mut before: HashMap<(String, String), (f64, f64)> = HashMap::new();
    look(|s| for (b, ..) in &mine {
        let Some(x) = s.holdings.get_mut(b).and_then(|h| h.sale.as_mut()) else { continue };
        for q in x.bids.iter_mut().flatten().filter(|q| q.dropped != Some(true)) {
            let was = q.max.unwrap().0 * 0.9;
            q.price = JsNum((q.price.0 * 0.9 / 1000.0).floor() * 1000.0);
            q.max = Some(JsNum(was));
            q.open = Some(q.price);
            before.insert((b.clone(), q.name.clone()), (q.price.0, was));
        }
    });
    let (mut up, mut same) = (0, 0);
    for _ in 0..3 { month(); }
    look(|s| for ((b, who), (px, was)) in &before {
        let Some(q) = s.holdings.get(b).and_then(|h| h.sale.as_ref()).and_then(|x| x.bids.iter().flatten().find(|q| &q.name == who && q.dropped != Some(true)).cloned()) else { continue };
        // (one that withdrew and came back opened anew: it did not renew)
        if q.open.is_none_or(|v| v.0 != *px) { continue; }
        let max = q.max.unwrap().0;
        assert!(q.price.0 <= max + 1.0, "{who} bids {} over its own {max}", q.price.0);
        if max <= was * 1.05 { continue; }
        if q.price.0 > *px { up += 1; assert!(q.note.starts_with("Raised from"), "{}", q.note); } else { same += 1; }
    });
    println!("{} bids: at renewal {up} up, {same} the same, where the bidder's own number had risen by a twentieth or more", before.len());
    assert!(up >= 5 && up > same * 3, "{up} up, {same} the same");
}

#[cfg_attr(test, test)]
fn the_firm_that_sold_it_does_not_bid_less_than_it_was_paid() {
    let (mut rooms, mut back) = (0, 0);
    for state in ["m012", "m060", "m120"] {
        let mine = town(state);
        for (b, px, _) in &mine { let _ = act("listForSale", json!([b, px.round(), "quiet"])); }
        month();
        for (b, px, seller) in &mine {
            let Some(seller) = seller else { continue };
            let room = look(|s| lots::with_parcels(|p| {
                let rec = lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), b)?;
                s.holdings.get(b)?.sale.as_ref()?;
                sales::room_for_your_sale(s, p, &rec, b, true)
            }));
            let Some(room) = room else { continue };
            rooms += 1;
            let ids: Vec<(String, f64)> = look(|s| room.iter().map(|x| (s.rivals[x.ri].id.clone(), x.walk)).collect());
            if ids.iter().any(|(id, walk)| id == seller && *walk < px * 0.999) { back += 1; }
        }
    }
    println!("{rooms} buildings bought from a firm and listed again, {back} with the seller bidding less than it was paid");
    assert!(rooms >= 20);
    assert_eq!(back, 0);
}

#[cfg_attr(test, test)]
fn a_buyer_cuts_only_to_a_price_somebody_might_take() {
    let mine = town("m120");
    for (b, px, _) in mine.iter().step_by(8) { let _ = act("listForSale", json!([b, px.round(), "marketed"])); }
    month(); month();
    let (mut small, mut walked) = (0, 0);
    for (b, px, _) in mine.iter().step_by(8) {
        let Some((id, bid)) = look(|s| s.holdings.get(b)?.sale.as_ref()?.bids.as_ref()?.iter().find(|x| x.dropped != Some(true)).map(|x| (x.firmId.clone(), x.price.0))) else { continue };
        let mut answer = |price: f64| look(|s| lots::with_parcels(|p| sales::answer_to_yes(s, p, b, id.as_deref(), price)));
        // a price a little over its number, and one no number of its own comes near
        if let sales::Answered::Cuts(to) = answer(bid * 1.2) { small += 1; assert!(to > px * 0.4, "cut to {to} on {px}"); }
        // its money gone but for a tenth of the building: it lets go rather than offer that
        let was = look(|s| s.clone());
        look(|s| for r in s.rivals.iter_mut().filter(|r| Some(&r.id) == id.as_ref()) { r.cash = JsNum(px * 0.1); r.uncalled = None; });
        match look(|s| lots::with_parcels(|p| sales::answer_to_yes(s, p, b, id.as_deref(), bid))) { sales::Answered::Walks { .. } => walked += 1, sales::Answered::Cuts(to) => assert!(to > px * 0.4, "cut to {to} on {px}"), _ => {} }
        look(|s| *s = was);
    }
    println!("{small} asked for a little less, {walked} with no money left walked away");
    assert!(small + walked >= 5);
}

#[cfg_attr(test, test)]
fn a_building_sold_in_the_month_it_was_bought_goes_on_record_at_the_money_put_in() {
    let mine = town("m060");
    for (b, px, _) in mine.iter().step_by(3) { let _ = act("listForSale", json!([b, px.round(), "quiet"])); }
    // an offer of a tenth under, taken the day the building was bought
    let (mut sold, was) = (0, look(|s| s.clone()));
    for (b, px, _) in mine.iter().step_by(3) {
        look(|s| *s = was.clone());
        let firms: Vec<(String, String)> = look(|s| s.rivals.iter().map(|r| (r.id.clone(), r.name.clone())).collect());
        let done = firms.iter().any(|(id, name)| {
            look(|s| { let m = s.month.0; if let Some(x) = s.holdings.get_mut(b).and_then(|h| h.sale.as_mut()) {
                x.offer = Some(serde_json::from_value(json!({ "price": (px * 0.9).round(), "expiresM": m, "from": name, "firmId": id, "contract": true, "held": true })).unwrap());
            } });
            act("acceptSaleOffer", json!([b])).is_ok()
        });
        if !done { continue; }
        sold += 1;
        let e = look(|s| s.exits.iter().rev().find(|e| &e.bbl == b).unwrap().clone());
        let (put, back) = (e.equityIn.unwrap().0, e.equityOut.unwrap().0);
        assert!(put >= px * 0.99, "{put} put in on a price of {px}");
        assert!(back > put * 0.7 && back < put, "{back} back on {put}");
        if sold == 5 { break; }
    }
    println!("{sold} sold the month they were bought");
    assert!(sold >= 3);
}

#[cfg_attr(test, test)]
fn a_month_of_free_rent_does_not_move_a_packages_income() {
    let mine = town("m120");
    let set: Vec<String> = mine.iter().filter(|(b, ..)| look(|s| s.holdings.get(b).is_some_and(|h| !h.tenants.is_empty()))).take(5).map(|x| x.0.clone()).collect();
    let quote = || { let out = actions::act_held("portfolioQuote", &json!([set]).to_string()).unwrap(); serde_json::from_str::<Value>(out.split('\u{1}').nth(1).unwrap()).unwrap() };
    let before = quote();
    look(|s| { let m = s.month.0; s.holdings.get_mut(&set[0]).unwrap().tenants[0].freeUntilM = Some(JsNum(m + 2.0)); });
    let after = quote();
    assert!(before["noiYr"].as_f64().unwrap() > 0.0);
    // (the price itself may take the two free months off)
    let cap = |q: &Value| q["noiYr"].as_f64().unwrap() / q["indicative"].as_f64().unwrap();
    assert!((cap(&after) / cap(&before) - 1.0).abs() < 0.03, "cap {} then {}", cap(&before), cap(&after));
}
