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
