//! THE CLOCK STOPS FOR WHAT 24 PLAYERS MISSED (docs/many-players/FINDINGS_DETAIL.md SKIP, NO-LEAVING-NEWS, NO-APPROVAL-NEWS,
//! NO-SUBFAIL-NEWS, NO-BTS-NEWS): a request about to lapse, a tenant that matters going, plans approved, a subcontractor
//! gone under and a tenant signed for a building not yet begun.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::attention::{self, Item, StopRule};
use engine_rs::month::{autolease, leasingmonth, lots, with_held};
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
/// The saved town in its tenth year, money in hand and every building for sale bought for cash.
fn town() -> Vec<String> {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    look(|s| s.cash = JsNum(2e8));
    let list: Vec<(String, f64)> = look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect());
    list.into_iter().filter(|(b, px)| {
        let out = actions::act_held("executePurchase", &json!([b, px, "cash", true, 1]).to_string()).unwrap();
        let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
        head["err"].as_str().is_none()
    }).map(|x| x.0).collect()
}
/// The row under `head` in the held state as `edit` leaves it, and whether it stops a run that began without it.
fn row(head: &str, edit: impl FnOnce(&mut GameState)) -> Option<(Item, bool)> {
    look(|s| {
        let mut c = s.clone();
        c.alerts = None;
        edit(&mut c);
        lots::with_parcels(|p| {
            let all = attention::attention_items(&mut c, Some(p));
            let it = all.iter().find(|a| a.key.starts_with(head)).cloned()?;
            let rule = StopRule { before: all.into_iter().map(|a| a.key).filter(|k| *k != it.key).collect(), ..Default::default() };
            let stops = attention::stop_at(&rule, &mut c, Some(p)).is_some_and(|a| a.key == it.key);
            Some((it, stops))
        })
    })
}

#[cfg_attr(test, test)]
fn a_request_stops_the_clock_in_its_last_month() {
    let mine = town();
    let ask = |left: f64| { let b = mine[0].clone(); row("tenant-ask:", move |s| s.asks = Some(vec![serde_json::from_value(json!({ "id": 9, "bbl": b, "name": "Shop", "tenantStartM": 0, "sf": 2000,
        "currentPsf": 40, "askPsf": 30, "addM": 0, "arrivedM": s.month.0, "expiresM": s.month.0 + left })).unwrap()])).unwrap() };
    assert!(!ask(3.0).1, "it stops with two months left to answer");
    assert!(ask(1.0).1, "it ran out unsaid");
}

#[cfg_attr(test, test)]
fn a_tenant_that_matters_stops_the_clock_as_it_goes() {
    town();
    // the largest and the smallest lease of everything owned; the largest pays ten times its rent below, so it is over a tenth of all of it
    let (big, small, share) = look(|s| lots::with_parcels(|p| {
        let mut sn = lots::TownSnap::new(s, p);
        let all = leasingmonth::rent_collected(s, p, &mut sn);
        let mut v: Vec<(String, usize, f64)> = s.holdings.0.iter().filter(|(_, h)| h.groundLeased != Some(true)).flat_map(|(b, h)| h.tenants.iter().enumerate().map(|(i, t)| (b.clone(), i, t.rentPsf.0 * t.sf.0 / all)).collect::<Vec<_>>()).collect();
        v.sort_by(|a, b| a.2.total_cmp(&b.2));
        let (small, big) = (v[0].clone(), v[v.len() - 1].clone());
        let share = |x: &(String, usize, f64)| { let r = lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), &x.0).unwrap(); s.holdings.get(&x.0).unwrap().tenants[x.1].sf.0 / autolease::commercial_sf(&r) };
        let sh = share(&small);
        (big, small, sh)
    }));
    assert!(10.0 * big.2 / (1.0 + 9.0 * big.2) >= leasingmonth::MAJOR_TENANT && small.2 < 0.01, "{} and {}", big.2, small.2);
    let goes = |x: &(String, usize, f64), head: &str, ago: Option<f64>| { let (x, major) = (x.clone(), x.2 == big.2); row(&format!("{head}:{}:", x.0), move |s| {
        let m = s.month.0;
        for t in s.holdings.get_mut(&x.0).unwrap().tenants.iter_mut() { (t.nonRenewM, t.leavingFor) = (None, None); }
        let t = &mut s.holdings.get_mut(&x.0).unwrap().tenants[x.1];
        t.endM = JsNum(m + 30.0);
        if major { t.rentPsf = JsNum(t.rentPsf.0 * 10.0); }
        if let Some(a) = ago { t.nonRenewM = Some(JsNum(m - a)); } else { t.leavingFor = Some("signed at Acme's new building, 1 Test St".into()); }
    }) };
    assert!(goes(&big, "nonrenew", Some(0.0)).unwrap().1, "its notice went by");
    assert!(goes(&big, "nonrenew", Some(3.0)).is_some(), "its row was gone in three months, the tenant still there");
    let (it, stops) = goes(&big, "leaving", None).expect("signed elsewhere and not a word");
    assert!(stops && it.label.contains("signed at Acme's"), "{}", it.label);
    assert!(!goes(&small, "nonrenew", Some(0.0)).unwrap().1, "a small tenant's notice is a notice");
    if share < 0.25 { assert!(goes(&small, "leaving", None).is_none() && goes(&small, "nonrenew", Some(3.0)).is_none()); }
}

#[cfg_attr(test, test)]
fn a_signed_build_to_suit_has_a_date() {
    let mine = town();
    let bts = |left: f64| { let b = mine[0].clone(); row("bts:", move |s| {
        let m = s.month.0;
        let x = json!({ (b.as_str()): { "name": "Heron Exhaust Systems", "sector": "logistics", "credit": 1, "use": "industrial", "sf": 6100, "rentPsf": 20, "termM": 120, "tiPsf": 0, "recovery": "nnn", "signedM": m, "startByM": m + left } });
        s.btsProspects = Some(serde_json::from_value(x).unwrap());
    }).unwrap() };
    let (it, stops) = bts(12.0);
    assert!(stops && it.label.contains("Break ground by") && it.label.ends_with("or it leaves") && !it.key.ends_with(":near"), "{} {}", it.key, it.label);
    let (it, stops) = bts(6.0);
    assert!(stops && it.key.ends_with(":near"), "{}", it.key);
}

#[cfg_attr(test, test)]
fn a_failed_subcontractor_stops_the_clock_and_stays() {
    let mine = town();
    let set = |kind: &'static str, ago: f64, over: f64, late: f64| { let b = mine[0].clone(); row("job-setback:", move |s| {
        let m = s.month.0;
        let d = json!({ (b.as_str()): { "bbl": b, "use": "office", "mix": { "office": 1 }, "sf": 50000, "floors": 5, "costTotal": 2e7, "hardCost": 1.4e7, "contract": "gmp", "contingency": 7e5, "contingencyUsed": 7e5,
            "commitment": 1.2e7, "drawn": 6e6, "loanBalance": 6e6, "interestReserve": 5e5, "reserveUsed": 1e5, "equityBudget": 8e6, "equitySpent": 8e6, "ratePct": 8, "startM": m - 12.0, "deliverM": m + 12.0, "baseMonths": 24, "events": 1,
            "setbackLog": [{ "m": m - ago, "kind": kind, "cost": 347000, "overrun": over, "months": late }] } });
        s.developments = serde_json::from_value(d).unwrap();
    }) };
    assert!(set("sub", 0.0, 72_000.0, 1.0).unwrap().1, "a subcontractor failed and the clock ran on");
    assert!(set("delay", 0.0, 0.0, 3.0).unwrap().1, "a quarter late and the clock ran on");
    assert!(!set("change", 0.0, 0.0, 0.0).unwrap().1, "a change order the contingency covers is a notice");
    assert!(set("sub", 5.0, 72_000.0, 1.0).is_some_and(|x| x.0.critical.is_none()), "gone from the list with the job still under way");
    assert!(set("change", 1.0, 0.0, 0.0).is_none(), "a covered change order is one month's notice");
    let (gc, stops) = set("gc", 0.0, 0.0, 4.0).unwrap();
    assert!(stops && gc.label.contains("contractor failed"), "{}", gc.label);
}

/// What stops a run that begins as `from` leaves the town, in the month after it, which `then` has changed. Nothing the town has without them counts.
fn next_month(seen: &[&str], from: impl FnOnce(&mut GameState), then: impl FnOnce(&mut GameState, f64)) -> Option<Item> {
    look(|s| lots::with_parcels(|p| {
        let mut c = s.clone();
        (c.alerts, c.goal, c.beaten) = (None, None, None);
        c.lois.clear();
        c.exits.clear();
        from(&mut c);
        let mut rule = attention::stop_rule(&mut c, Some(p), Some(seen.iter().map(|x| x.to_string()).collect()));
        c.month = JsNum(c.month.0 + 1.0);
        let old = attention::attention_items(&mut c.clone(), Some(p)).into_iter().map(|a| a.key).filter(|k| !k.starts_with("loi:"));
        for k in old { rule.before.push(k.clone()); rule.due_at_start.push(k); }
        let m = c.month.0;
        then(&mut c, m);
        attention::stop_at(&rule, &mut c, Some(p))
    }))
}
fn as_json<T: serde::de::DeserializeOwned>(v: Value) -> T { serde_json::from_value(v).unwrap() }
fn a_fund(raised: f64, more: Value) -> engine_rs::state::Nullable<engine_rs::state::types::PlayerFund> {
    let mut f = json!({ "raisedM": raised, "size": 1e7, "uncalled": 1e6, "cash": 0, "called": 9e6, "distributed": 0, "promotePaid": 0, "prefAccrued": 0,
        "investEndM": raised + 60.0, "lifeEndM": raised + 120.0, "pref": 0.08, "promote": 0.2, "gpCommit": 3e5, "deployUnmeasured": true });
    for (k, v) in more.as_object().unwrap() { f[k] = v.clone(); }
    engine_rs::state::Nullable::Val(as_json(f))
}

#[cfg_attr(test, test)]
fn a_card_stops_the_run_in_its_own_month() {
    let mine = town();
    let b = mine[0].clone();
    let key = |x: Option<Item>| x.map_or("nothing".to_string(), |a| a.key.split(':').next().unwrap().to_string());
    assert_eq!(key(next_month(&[], |_| (), |_, _| ())), "nothing", "a quiet month");
    let exit = |m: f64, more: Value| { let mut e = json!({ "bbl": "1", "address": "315 Bell Alley", "boughtM": 1, "soldM": m, "price": 1e6, "basis": 9e5, "gain": 1e5 }); for (k, v) in more.as_object().unwrap() { e[k] = v.clone(); } as_json::<engine_rs::state::types::Exit>(e) };
    assert_eq!(key(next_month(&[], |_| (), |s, m| s.exits.push(exit(m, json!({}))))), "sold");
    assert_eq!(key(next_month(&[], |_| (), |s, m| s.exits.push(exit(m - 1.0, json!({}))))), "nothing", "one closed by hand before the run");
    assert_eq!(key(next_month(&[], |_| (), |s, m| s.exits.push(exit(m - 9.0, json!({ "takenBy": "Harbor", "forced": true, "resold": { "m": m, "cash": 5e4, "tax": 0 } }))))), "resold");
    assert_eq!(key(next_month(&[], |s| s.fund = None, |s, m| s.fund = Some(a_fund(m, json!({}))))), "fund-raised");
    assert_eq!(key(next_month(&[], |_| (), |s, m| s.fund = Some(a_fund(m - 24.0, json!({ "lpEndedM": m }))))), "fund-stop");
    assert_eq!(key(next_month(&[], |_| (), |s, m| s.fundHistory.get_or_insert_with(Vec::new).push(as_json(json!({ "raisedM": 1, "closedM": m, "size": 1e7, "called": 1, "distributed": 1, "gpCommit": 1 }))))), "fund-over");
    assert_eq!(key(next_month(&[], |_| (), |s, m| s.raiseLost = Some(as_json(json!({ "m": m, "target": 1e7, "why": "size" }))))), "no-fund");
    assert_eq!(key(next_month(&[], |_| (), |s, m| s.beaten = Some(vec![as_json(json!({ "bbl": b, "firmId": "x", "firm": "Acme", "m": m, "yours": 1e6, "theirs": 2e6 }))]))), "outbid");
    assert_eq!(key(next_month(&[], |_| (), |s, m| s.goal = Some(as_json(json!({ "id": "space", "setM": 0, "deadlineM": 200, "doneM": m }))))), "goal");
    let swap = |tax: f64| move |s: &mut GameState| s.exchanges = vec![as_json(json!({ "deferredTax": tax, "rolledGain": 1e6, "minPrice": 1e6, "deadlineM": s.month.0, "what": "1 Main St" }))];
    let over = |s: &mut GameState, _: f64| s.exchanges.clear();
    look(|s| s.cash = JsNum(1e6));
    assert_eq!(key(next_month(&[], swap(2e5), over)), "swap-over");
    assert_eq!(key(next_month(&[], swap(4e4), over)), "nothing", "a small tax is a line");
    // a ground lease signed has a card, unless you muted them
    let lease = |s: &mut GameState, m: f64| s.alerts = Some(vec![as_json(json!({ "id": 5, "q": m, "kind": "ground", "tone": "good", "title": "Ground lease signed", "body": "" }))]);
    assert_eq!([key(next_month(&[], |_| (), lease)), key(next_month(&["muted:ground"], |_| (), lease))], ["ground", "nothing"]);
    // a contract left to run out: the deposit goes
    let deal = |s: &mut GameState| { let mut t = engine_rs::state::JsMap::new(); t.set("9999999999", as_json(json!({ "bbl": "9999999999", "sellerKind": "developer", "note": "", "openedM": s.month.0 - 2.0, "round": 1, "maxRounds": 4, "yourPrice": 1.9e6, "theirPrice": 1.9e6, "sellerName": "Aldous Vane",
        "agreed": true, "agreedPrice": 1.9e6, "closeByM": s.month.0 + 1.0, "deposit": 5e4 }))); s.talks = Some(t); };
    assert_eq!(key(next_month(&[], deal, |s, _| s.talks = None)), "deposit-lost");
}

#[cfg_attr(test, test)]
fn a_tenants_last_word_stops_the_clock() {
    let mine = town();
    let b = mine[0].clone();
    look(|s| s.holdings.get_mut(&b).unwrap().autoLease = None);
    let letter = |left: f64, more: Value, s: &GameState| { let mut l = json!({ "id": 77, "bbl": b, "kind": "renewal", "name": "Riverbend", "sf": 4000, "rentPsf": 19, "termM": 60, "sector": "law", "credit": 1, "tiPsf": 0, "freeM": 0, "net": false, "arrivedM": 1, "expiresM": s.month.0 + left });
        for (k, v) in more.as_object().unwrap() { l[k] = v.clone(); } as_json::<engine_rs::state::types::LOI>(l) };
    let is = |x: Option<Item>| x.is_some_and(|a| a.key == "loi:77");
    // countered in the letter's last month, having been put off before
    let out = |s: &mut GameState| { let w = s.month.0 + 1.0; s.lois = vec![letter(2.0, json!({ "awaitM": w, "countered": true }), s)] };
    let seen = ["loi:77", "loi:77:last"];
    assert!(is(next_month(&seen, out, |s, _| s.lois = vec![letter(1.0, json!({ "stage": "countered", "countered": true }), s)])), "its answer came and went by");
    assert!(!is(next_month(&["loi:77", "loi:77:last", "loi:77:final:last"], out, |s, _| s.lois = vec![letter(1.0, json!({ "stage": "countered", "countered": true }), s)])), "put off too, it says no more");
    assert!(!is(next_month(&seen, out, |_, _| ())), "a tenant still weighing it asks nothing of you");
}

#[cfg_attr(test, test)]
fn a_fund_near_its_end_is_said_twice() {
    let mine = town();
    look(|s| { let b = mine[0].clone(); s.holdings.get_mut(&b).unwrap().fundOwned = Some(true); });
    let at = |to_life: f64, ext: Option<f64>| next_month(&[], |s| s.fund = None, |s, m| {
        s.fund = Some(a_fund(m - 120.0 + to_life, ext.map_or(json!({}), |e| json!({ "extendedTo": m + e }))));
    }).filter(|a| a.key.starts_with("fund-end:"));
    assert!(at(0.0, Some(24.0)).is_some_and(|a| a.label.contains("reached its end, 1 building to sell")), "its first end went by");
    assert!(at(-18.0, Some(6.0)).is_some_and(|a| a.label.contains("in 6 months")), "its last months went by");
    for (l, e) in [(24.0, None), (12.0, None), (-12.0, Some(12.0))] { assert!(at(l, e).is_none(), "{l}: a notice"); }
}

#[cfg_attr(test, test)]
fn a_listing_nobody_bids_on_never_stops_the_clock() {
    let mine = town();
    let b = mine[0].clone();
    look(|s| { s.lois.clear(); s.exits.clear(); });
    // listed with a broker at fifty times what it is worth, and the months played as the game plays them
    let ask = look(|s| s.holdings.get(&b).unwrap().costBasis.0 * 50.0);
    let out = actions::act_held("listForSale", &json!([b, ask, "marketed", null]).to_string()).unwrap();
    assert!(serde_json::from_str::<Value>(out.split('\u{1}').next().unwrap()).unwrap()["err"].as_str().is_none(), "{}", &out[..200]);
    let rows = |s: &mut GameState| { let mut c = s.clone(); lots::with_parcels(|p| attention::attention_items(&mut c, Some(p))).into_iter().filter(|a| a.key.contains(&b)
        && (a.key.starts_with("for-sale:") || a.key.starts_with("sale") || a.key.starts_with("offer"))).collect::<Vec<_>>() };
    let mut keys = Vec::new();
    for m in 1..=5 {
        assert!(engine_rs::month_run_held(r#"{"prologue":true}"#, 0).starts_with("{\"at\":null"));
        let row = look(rows);
        assert_eq!(row.len(), 1, "month {m}");
        assert!(row[0].soft == Some(true) && row[0].last_m.is_none() && row[0].label.contains(&format!("for sale {m} month")) && row[0].label.contains("no bids"), "{}", row[0].label);
        keys.push(row[0].key.clone());
        assert!(look(|s| s.holdings.get(&b).unwrap().sale.as_ref().unwrap().mode == Some(engine_rs::state::types::HoldingSaleMode::Marketed)));
        // its row is new the first month, and even then it does not stop the clock
        let stops = look(|s| { let mut c = s.clone(); c.alerts = None; lots::with_parcels(|p| { let old: Vec<String> = attention::attention_items(&mut c, Some(p)).into_iter().map(|a| a.key).filter(|k| *k != row[0].key).collect();
            let rule = StopRule { before: old.clone(), due_at_start: old, ..Default::default() }; attention::stop_at(&rule, &mut c, Some(p)) }) });
        assert_eq!(stops.map(|a| a.key), None);
    }
    keys.dedup();
    assert_eq!(keys.len(), 1, "one row for as long as it is for sale");
}

#[cfg(not(test))]
fn main() { a_request_stops_the_clock_in_its_last_month(); a_tenant_that_matters_stops_the_clock_as_it_goes(); a_signed_build_to_suit_has_a_date(); a_failed_subcontractor_stops_the_clock_and_stays(); a_card_stops_the_run_in_its_own_month(); a_tenants_last_word_stops_the_clock(); a_fund_near_its_end_is_said_twice(); a_listing_nobody_bids_on_never_stops_the_clock(); }

/// A contract to buy a building of the town with tenants, as the day its price was agreed kept it.
fn under_contract(s: &mut GameState, p: &engine_rs::state::JsMap<engine_rs::state::types::ParcelRecord>) -> (String, String) {
    use engine_rs::month::buy;
    let (bbl, price, was) = s.listings.iter().filter(|l| s.holdings.get(&l.bbl).is_none()).find_map(|l| buy::income_when_agreed(s, p, &l.bbl, l.ask.0).filter(|w| !w.tenants.is_empty()).map(|w| (l.bbl.clone(), l.ask, w))).expect("a let building for sale");
    let who = was.tenants[0].clone();
    let mut t = engine_rs::state::JsMap::new();
    t.set(&bbl, as_json(json!({ "bbl": bbl, "sellerKind": "developer", "note": "", "openedM": s.month.0, "round": 1, "maxRounds": 4, "yourPrice": price, "theirPrice": price, "sellerName": "Aldous Vane",
        "agreed": true, "agreedPrice": price, "closeByM": s.month.0 + 3.0, "deposit": 5e4, "incomeThen": was })));
    s.talks = Some(t);
    (bbl, who)
}

#[cfg_attr(test, test)]
fn a_tenant_gone_from_a_building_under_contract_stops_the_clock() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    let (bbl, who) = look(|s| lots::with_parcels(|p| under_contract(s, p)));
    let gone = |edit: fn(&mut engine_rs::state::types::Tenant) -> bool, old: bool| next_month(&[], |_| (), |s, _| {
        if old { s.talks.as_mut().unwrap().get_mut(&bbl).unwrap().incomeThen = None; }
        let l = s.listings.iter_mut().find(|l| l.bbl == bbl).unwrap();
        l.roll.as_mut().unwrap().retain_mut(|t| t.name != who || edit(t));
    });
    let left = gone(|_| false, false).expect("a tenant left and the clock ran on");
    assert!(left.key == format!("contract-tenant:{bbl}:{who}") && left.label.contains(&format!("{who} has left. NOI ")) && left.label.contains(" when agreed"), "{} {}", left.key, left.label);
    let notice = gone(|t| { t.leavingFor = Some("cheaper space".into()); true }, false).expect("it said it was going and the clock ran on");
    assert!(notice.label.contains("is leaving"), "{}", notice.label);
    assert!(gone(|_| true, false).is_none(), "nothing changed");
    assert!(gone(|_| false, true).is_none(), "a contract from an old save has nothing to compare with");
}

#[cfg_attr(test, test)]
fn a_departing_tenant_stops_the_clock_once() {
    let mine = town();
    let b = look(|s| mine.iter().find(|b| s.holdings.get(b).is_some_and(|h| h.groundLeased != Some(true) && !h.tenants.is_empty())).cloned()).unwrap();
    let going = |s: &mut GameState, left: f64| {
        let m = s.month.0;
        let t = &mut s.holdings.get_mut(&b).unwrap().tenants[0];
        (t.rentPsf, t.endM, t.nonRenewM, t.leavingFor) = (JsNum(t.rentPsf.0 * 1000.0), JsNum(m + left), None, Some("signed at Acme's new building".into()));
    };
    let notice = |s: &mut GameState, m: f64| s.holdings.get_mut(&b).unwrap().tenants[0].nonRenewM = Some(JsNum(m));
    let of = |x: Option<Item>| x.map(|a| a.key.split(':').next().unwrap().to_string()).filter(|k| ["leaving", "nonrenew", "lease-roll"].contains(&k.as_str()));
    assert_eq!(of(next_month(&[], |_| (), |s, _| going(s, 30.0))).as_deref(), Some("leaving"));
    assert_eq!(of(next_month(&[], |s| going(s, 12.0), notice)), None, "its notice is not a second departure");
    // and one row: no second one for its lease coming to its end
    let rows = look(|s| lots::with_parcels(|p| { let mut c = s.clone(); going(&mut c, 5.0); let name = c.holdings.get(&b).unwrap().tenants[0].name.clone();
        attention::attention_items(&mut c, Some(p)).into_iter().filter(|a| a.key.contains(&format!(":{b}:{name}:"))).map(|a| a.key.split(':').next().unwrap().to_string()).collect::<Vec<_>>() }));
    assert_eq!(rows, ["leaving"]);
}

#[cfg_attr(test, test)]
fn bids_put_off_stop_the_clock_only_for_better() {
    let mine = town();
    let b = mine[0].clone();
    let bid = |name: &str, price: f64, left: f64, m: f64| json!({ "name": name, "price": price, "credibility": 0.9, "note": "", "expiresM": m + left });
    let sale = |s: &mut GameState, bids: Vec<Value>| s.holdings.get_mut(&b).unwrap().sale = Some(as_json(json!({ "ask": 2e6, "listedM": 7, "mode": "marketed", "bids": bids })));
    let said = format!("bids:{b}:7|1000000|Acme~Rook");
    let stops = |seen: &[&str], left: f64, now: &[(&str, f64)]| next_month(seen, |s| { let m = s.month.0; sale(s, vec![bid("Rook", 1e6, 5.0, m), bid("Acme", 9e5, 5.0, m)]) },
        |s, m| sale(s, now.iter().map(|x| bid(x.0, x.1, left, m)).collect())).is_some_and(|a| a.key.starts_with("sale-bids:"));
    assert!(!stops(&[&said], 3.0, &[("Rook", 9.5e5)]), "a lower price, and a bidder gone");
    assert!(stops(&[&said], 3.0, &[("Rook", 1.1e6), ("Acme", 9e5)]), "a higher best price");
    assert!(stops(&[&said], 3.0, &[("Rook", 1e6), ("Old", 8e5)]), "a new bidder");
    assert!(stops(&[&said], 0.0, &[("Rook", 1e6), ("Acme", 9e5)]), "the best one's last month");
    assert!(!stops(&[&said, &format!("{said}|last")], 0.0, &[("Rook", 1e6), ("Acme", 9e5)]), "said once");
    assert!(stops(&[], 3.0, &[("Rook", 9.5e5)]), "never put off, as before");
}

#[cfg_attr(test, test)]
fn space_handed_back_by_a_tenant_that_can_pay_is_a_notice() {
    let mine = town();
    let (b, name, start) = look(|s| mine.iter().find_map(|b| s.holdings.get(b).filter(|h| h.groundLeased != Some(true)).and_then(|h| h.tenants.iter().find(|t| {
        let bill = engine_rs::month::tenant::rent_bill(t, s.month.0);
        !engine_rs::month::tenant::lasts_m(&s.econ, t, bill).is_finite() && !engine_rs::month::tenant::lasts_least_m(&s.econ, t, bill).is_finite()
    }).map(|t| (b.clone(), t.name.clone(), t.startM.0)))).expect("a tenant that makes money"));
    let ask = |kind: &str| { let (b, name, kind) = (b.clone(), name.clone(), kind.to_string()); row("tenant-ask:", move |s| s.asks = Some(vec![as_json(json!({ "id": 9, "bbl": b, "name": name, "tenantStartM": start, "sf": 2000,
        "currentPsf": 40, "askPsf": 40, "addM": 0, "arrivedM": s.month.0, "expiresM": s.month.0 + 1.0, "kind": kind, "giveSf": 500 }))])).unwrap().1 };
    assert!(!ask("giveback"), "nothing is lost by letting it run out");
    assert!(ask("relief"), "a rent cut asked for still stops it");
}
