//! The standing orders (month/standingorders.rs): each does its chore inside the player's limit, leaves the rest to the
//! player, and says what it did. Renewals are played in test/standing-orders.mjs.
//!
//!   CARGO_PROFILE_TYPED_PANIC=unwind cargo test --profile typed --features typed-state --test standing_orders
#![cfg(feature = "typed-state")]

use engine_rs::state::types::{GameState, LOIKind};
use engine_rs::state::JsNum;
use serde_json::json;
use std::io::Read;

fn gz(name: &str) -> String {
    let f = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("regress").join(name);
    let mut text = String::new();
    flate2::read::GzDecoder::new(std::fs::File::open(&f).unwrap()).read_to_string(&mut text).unwrap();
    text
}
fn hold(state: &str) {
    assert!(!engine_rs::parcels_load(&gz("town0.parcels-6a0d2a4c.json.gz")).starts_with("error"));
    assert!(!engine_rs::adjacency_load(&gz("town0.adjacency.json.gz")).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&gz(state)), "");
}
fn with<R>(f: impl FnOnce(&mut GameState) -> R) -> R {
    let mut out = None;
    engine_rs::month::with_held(|s| { out = Some(f(s)); Ok(()) }).unwrap();
    out.unwrap()
}
fn month() { let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0); assert!(r.starts_with(r#"{"at":null"#), "{r}"); }
fn order(v: serde_json::Value) { let r = engine_rs::iface_call("setStanding", &json!([v]).to_string(), false); assert!(!r.starts_with("error"), "{}", &r[..r.len().min(200)]); }
/// Nobody else answers: no building on auto-lease, no part replaced building by building.
fn by_hand(s: &mut GameState) { for (_, h) in s.holdings.0.iter_mut() { h.autoLease = None; h.autoReplace = None; } }
#[test]
fn parts_are_replaced_when_due_up_to_the_limit() {
    let run = |set: serde_json::Value| {
        hold("conserve-550991-m120.state.json.gz");
        with(|s| { by_hand(s); s.cash = JsNum(5e7); for (_, h) in s.holdings.0.iter_mut() { if let Some(p) = h.parts.as_mut() { p.mech = JsNum(0.05); } } });
        if !set.is_null() { order(set); }
        month();
        with(|s| s.standingLog.iter().flatten().filter(|x| x.k == "parts").map(|x| x.v.0).collect::<Vec<_>>())
    };
    assert!(run(serde_json::Value::Null).is_empty());
    let all = run(json!({ "parts": true }));
    assert!(!all.is_empty(), "nothing replaced");
    let cap = all.iter().cloned().fold(f64::INFINITY, f64::min);
    let some = run(json!({ "parts": true, "partsMax": cap }));
    assert!(!some.is_empty() && some.iter().all(|v| *v <= cap), "{some:?} over {cap}");
    assert!(run(json!({ "parts": true, "partsMax": 1.0 })).is_empty());
}

#[test]
fn the_sweep_leaves_the_cash_kept() {
    let run = |set: serde_json::Value| {
        hold("conserve-550991-m120.state.json.gz");
        if !set.is_null() { order(set); }
        with(|s| { s.cash = JsNum(1.4e6); s.loc.balance = JsNum(1e6); });
        with(|s| { engine_rs::month::loc::sweep_loc_idle_cash(s, true); (s.cash.0, s.loc.balance.0, s.standingLog.iter().flatten().map(|x| x.v.0).sum::<f64>()) })
    };
    let (_, line, said) = run(serde_json::Value::Null);
    assert!(line == 0.0 && said == 0.0);
    let (cash, line, said) = run(json!({ "keep": 1e6 }));
    assert!(cash == 1e6 && line == 6e5 && said == 4e5, "cash {cash}, line {line}, said {said}");
}

#[test]
fn an_order_taken_off_leaves_nothing() {
    hold("conserve-550991-m060.state.json.gz");
    order(json!({ "renewAt": 0.95, "parts": true, "keep": 250000 }));
    with(|s| assert!(s.standing.is_some()));
    order(json!({}));
    with(|s| assert!(s.standing.is_none()));
}

/// The share in the order is the one on the letter: rent after free months and fit-out over the market after both. It was held to the
/// asking rent, so a tenant shown at 4% over market came to a player who had said to sign at 90% (Great City, seed 42, March 2000).
#[test]
fn a_renewal_the_page_puts_over_the_order_is_signed() {
    use engine_rs::month::{autolease, leasedesk, lots, rent};
    let (mut over, mut under) = (0, 0);
    for state in ["conserve-550991-m060.state.json.gz", "conserve-550991-m120.state.json.gz"] {
        hold(state);
        with(|s| s.cash = JsNum(3e8));
        // the shops, offices and sheds for sale, for their tenants
        let list: Vec<(String, f64)> = with(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect());
        for (b, px) in list { let _ = engine_rs::actions::act_held("executePurchase", &json!([b, px, "cash", true, 1]).to_string()); }
        with(by_hand);
        for _ in 0..24 {
            order(json!({}));
            month();
            order(json!({ "renewAt": 0.9 }));
            let left = |s: &mut GameState| s.lois.iter().filter(|l| l.kind == LOIKind::Renewal && l.countered != Some(true)).cloned().collect::<Vec<_>>();
            let shares: Vec<(f64, f64)> = with(|s| {
                let all = left(s);
                lots::with_parcels(|p| all.iter().filter_map(|l| {
                    let rec = lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), &l.bbl)?;
                    if autolease::is_major_lease(&rec, l) { return None; }
                    let h = s.holdings.get(&l.bbl)?;
                    let u = l.r#use.map_or_else(|| rec.class.as_str().to_string(), |u| u.as_str().to_string());
                    let market = rent::use_rent_psf_yr(&rec, &s.econ, h.condition.as_str(), &u, h.condIdx.map(|v| v.0));
                    Some((l.id.0, leasedesk::owner_effective_psf(l, l.rentPsf.0, l.tiPsf.0, None, None) / market))
                }).collect())
            });
            let after: Vec<f64> = with(|s| { lots::with_parcels(|p| autolease::auto_lease_desk(s, p, &mut lots::TownSnap::new(s, p))); left(s).iter().map(|l| l.id.0).collect() });
            for (id, share) in shares {
                let signed = !after.contains(&id);
                assert_eq!(signed, share >= 0.9, "{state}: a renewal at {:.0}% of market, order at 90%", share * 100.0);
                if signed { over += 1 } else { under += 1 }
            }
        }
    }
    println!("{over} signed, {under} left");
    assert!(over >= 3, "{over} signed, {under} left");
}

fn act(name: &str, args: serde_json::Value) -> Result<(), String> {
    let out = engine_rs::actions::act_held(name, &args.to_string()).unwrap();
    let head: serde_json::Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    match head["err"].as_str() { Some(e) => Err(e.to_string()), None => Ok(()) }
}
/// The player's own let building with the most tenants, every part worn to a twentieth, and money to work on it.
fn worn() -> String {
    hold("conserve-550991-m120.state.json.gz");
    with(|s| {
        by_hand(s);
        s.cash = JsNum(1e9);
        let b = s.holdings.0.iter().filter(|(b, h)| h.fundOwned.is_none() && h.fundShare.is_none() && h.jv.is_none() && h.program.is_none() && h.renovatingUntilM.is_none() && h.groundLeased.is_none()
            && h.condition.as_str() != "good" && h.parts.is_some() && s.syndications.as_ref().is_none_or(|m| m.get(b).is_none())).max_by_key(|(_, h)| h.tenants.len()).expect("a building").0.clone();
        let p = s.holdings.get_mut(&b).unwrap().parts.as_mut().unwrap();
        (p.roof, p.facade, p.mech, p.lobby) = (JsNum(0.05), JsNum(0.05), JsNum(0.05), JsNum(0.05));
        b
    })
}
fn running(b: &str) -> Vec<(String, f64)> { with(|s| engine_rs::month::parts::jobs_on(s.holdings.get(b).unwrap()).map(|p| (p.id.clone(), p.untilM.0)).collect()) }

#[test]
fn several_parts_are_replaced_side_by_side() {
    let one = |id: &str| { let b = worn(); let c = with(|s| s.cash.0); act("startProgram", json!([b, id])).unwrap(); c - with(|s| s.cash.0) };
    let alone: f64 = ["roof", "facade", "systems", "lobby"].map(one).iter().sum();
    let b = worn();
    let (cash, m) = with(|s| (s.cash.0, s.month.0));
    act("startPrograms", json!([b, [{ "id": "roof" }, { "id": "facade" }, { "id": "systems" }, { "id": "lobby" }]])).unwrap();
    // each at its full price, all done together
    assert_eq!(cash - with(|s| s.cash.0), alone);
    assert_eq!(running(&b).len(), 4);
    // a part under way is not begun again, and one refused starts none of the others
    assert!(act("startPrograms", json!([b, [{ "id": "roof" }]])).is_err());
    let ends = running(&b);
    for (id, until) in &ends { assert_eq!(*until, m + if id == "roof" || id == "lobby" { 3.0 } else { 6.0 }); }
    for _ in 0..3 { month(); }
    assert_eq!(running(&b).iter().map(|x| x.0.as_str()).collect::<Vec<_>>(), ["facade", "systems"]);
    for _ in 0..3 { month(); }
    assert!(running(&b).is_empty());
    with(|s| { let p = s.holdings.get(&b).unwrap().parts.as_ref().unwrap(); assert!([p.roof, p.facade, p.mech, p.lobby].iter().all(|x| x.0 > 0.6), "{p:?}"); });
}

#[test]
fn an_order_replaces_every_part_due_and_a_funds_from_the_fund() {
    let run = |fund_cash: Option<f64>| {
        let b = worn();
        with(|s| if let Some(c) = fund_cash {
            s.fund = serde_json::from_value(json!({ "raisedM": 100, "size": 1e8, "uncalled": 0, "cash": c, "called": 1e8, "distributed": 0, "promotePaid": 0, "prefAccrued": 0, "investEndM": 180, "lifeEndM": 240, "pref": 0.08, "promote": 0.2, "gpCommit": 2e6, "lend": true })).unwrap_or_else(|e| panic!("{e}"));
            s.holdings.get_mut(&b).unwrap().fundOwned = Some(true);
        });
        order(json!({ "parts": true }));
        let before = with(|s| s.cash.0);
        with(engine_rs::month::devmonth::tick_auto_replace);
        (running(&b).len(), with(|s| before - s.cash.0), with(|s| s.standingLog.iter().flatten().filter(|x| x.bbl.as_deref() == Some(&*b)).map(|x| x.v.0).sum::<f64>()))
    };
    assert_eq!(run(None).0, 4);
    assert_eq!(run(Some(0.0)).0, 0, "the order spent the player's money on the fund's building");
    let (jobs, _, paid) = run(Some(1e8));
    assert!(jobs == 4 && paid > 0.0);
    assert_eq!(with(|s| s.fund.as_ref().unwrap().val().unwrap().cash.0), 1e8 - paid);
}

#[test]
fn a_let_building_is_bought_out_and_renovated_in_one_act() {
    let b = worn();
    let tenants = with(|s| s.holdings.get(&b).unwrap().tenants.len());
    assert!(tenants > 1);
    act("startPrograms", json!([b, [{ "id": "lobby" }, { "id": "roof" }]])).unwrap();
    // the buyout inside the renovation costs what buying the leases out alone does
    let q: Vec<serde_json::Value> = ["renovationFunding", "buyoutQuote"].iter().map(|n| serde_json::from_str(engine_rs::actions::call_held(n, &json!([b]).to_string(), true).unwrap().split('\u{1}').nth(1).unwrap()).unwrap()).collect();
    assert_eq!(q[0]["buyout"].as_f64().unwrap() + q[0]["refunds"].as_f64().unwrap(), q[1]["total"].as_f64().unwrap(), "{q:?}");
    act("setLeasingHold", json!([b, true])).unwrap();
    act("startRenovation", json!([b])).unwrap();
    let until = with(|s| { let h = s.holdings.get(&b).unwrap(); assert!(h.tenants.is_empty()); h.renovatingUntilM.unwrap().0 });
    assert!(running(&b).is_empty());
    with(|s| { s.month = JsNum(until); engine_rs::month::devmonth::finish_renovations(s); });
    with(|s| { let h = s.holdings.get(&b).unwrap(); assert!(h.renovatingUntilM.is_none() && h.leasingHold.is_none() && h.condition.as_str() == "good"); });
    // bought out alone, the space is let again, unless the player stops it
    for keep in [true, false] {
        let b = worn();
        act("buyOutTenants", json!([b, keep])).unwrap();
        assert_eq!(with(|s| s.holdings.get(&b).unwrap().leasingHold), if keep { None } else { Some(true) });
    }
}
