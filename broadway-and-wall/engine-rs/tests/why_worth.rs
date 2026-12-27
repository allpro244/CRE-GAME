//! Why net worth moved (month/nwwhy.rs): every row adds up to the dollar, nothing is left unnamed, and keeping the record
//! moves nothing else in the game.
//!
//!   CARGO_PROFILE_TYPED_PANIC=unwind cargo test --profile typed --features typed-state --test why_worth
#![cfg(feature = "typed-state")]

use engine_rs::month::{lots, monthclose, nwwhy};
use engine_rs::state::types::{GameState, NwRow};
use serde_json::{json, Value};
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
fn month() {
    let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
    assert!(r.starts_with(r#"{"at":null"#), "{r}");
}
fn with_held<R>(f: impl FnOnce(&mut GameState) -> R) -> R {
    let mut out = None;
    engine_rs::month::with_held(|s| { out = Some(f(s)); Ok(()) }).unwrap();
    out.unwrap()
}
fn record() { with_held(|s| lots::with_parcels(|p| nwwhy::start(s, p))); }
fn worth(s: &mut GameState) -> f64 { lots::with_parcels(|p| monthclose::portfolio_mark(s, p).0) }
fn total(r: &NwRow) -> f64 { r.firm.iter().map(|x| x.0).sum::<f64>() + r.deeds.0.iter().flat_map(|(_, v)| v.iter().take(7)).map(|x| x.0).sum::<f64>() }
fn act(name: &str, args: Value) -> String { engine_rs::iface_call(name, &args.to_string(), false) }

#[test]
fn a_month_is_the_month_it_was() {
    hold("conserve-550991-m060.state.json.gz");
    month();
    let plain = engine_rs::state_held();
    assert!(!plain.contains("\"nwM"), "a save that never asked for a record has one");
    hold("conserve-550991-m060.state.json.gz");
    record();
    month();
    with_held(|s| { s.nwMark = None; s.nwMonths = None; s.nwYears = None; });
    assert!(engine_rs::state_held() == plain, "keeping the record moved the game");
}

#[test]
fn every_row_adds_up() {
    hold("conserve-550991-m060.state.json.gz");
    record();
    let (mut sold, mut bought, mut told) = (Vec::new(), 0, 0);
    for i in 0..14 {
        month();
        // deals between two closes, as a player makes them: a building bought, and one sold to a buyer
        if i % 3 == 0 {
            let pick = with_held(|s| { s.cash.0 += 0.0; lots::with_parcels(|p| {
                let mut snap = lots::TownSnap::new(s, p);
                s.listings.iter().find(|l| l.halfBuilt.is_none() && l.ask.0 < s.cash.0 * 0.5 && lots::resolve_rec(p, s, &mut snap, &l.bbl).is_some_and(|r| r.bldgArea.0 > 0.0)).map(|l| (l.bbl.clone(), l.ask.0))
            }) });
            if let Some((bbl, ask)) = pick { act("executePurchase", json!([bbl, ask, "cash", false, 1])); if with_held(|s| s.holdings.get(&bbl).is_some()) { bought += 1; } }
        }
        with_held(|s| {
            let r = s.nwMonths.as_ref().unwrap().last().unwrap().clone();
            assert_eq!(total(&r), r.nw1.0 - r.nw0.0, "month {} does not add up", r.to.0);
            assert_eq!(r.nw1.0, s.nwHistory.last().unwrap().0, "the row ends on the month's own net worth");
            if s.fund.as_ref().and_then(|f| f.val()).is_none() { assert_eq!(r.firm[10].0, 0.0, "month {}: {} with no name", r.to.0, r.firm[10].0); }
            // January's own account of a change of value is that change
            for (b, v) in r.deeds.0.iter().filter(|(_, v)| v.len() > 7) { assert!((v[2].0 - v[7..].iter().map(|x| x.0).sum::<f64>()).abs() < 0.5, "{b}: {v:?}"); told += 1; }
            for e in &s.exits { if e.soldM.0 == s.month.0 { sold.push(e.bbl.clone()); } }
        });
    }
    with_held(|s| {
        assert!(bought > 0 && told > 0, "{bought} bought, {told} appraisals told");
        let years = s.nwYears.clone().unwrap();
        for y in &years { assert_eq!(total(y), y.nw1.0 - y.nw0.0, "the year to {}", y.to.0); }
        let now = worth(s);
        let all = lots::with_parcels(|p| nwwhy::read(s, p, 0.0, s.month.0));
        assert_eq!(all["nw1"].as_f64().unwrap(), now.round());
        assert_eq!(all["by"].as_array().unwrap().iter().map(|x| x.as_f64().unwrap()).sum::<f64>(), all["nw1"].as_f64().unwrap() - all["nw0"].as_f64().unwrap());
        assert_eq!(all["from"].as_f64().unwrap(), years[0].from.0);
        let (a, b) = (s.month.0 - 5.0, s.month.0 - 2.0);
        let part = lots::with_parcels(|p| nwwhy::read(s, p, a, b));
        assert_eq!(part["nw0"].as_f64().unwrap(), s.nwHistory[s.nwHistory.len() - 6].0);
        assert_eq!(part["nw1"].as_f64().unwrap(), s.nwHistory[s.nwHistory.len() - 3].0);
    });
}
