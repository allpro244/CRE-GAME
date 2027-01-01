//! A SIGNED SITE PASSES ITS OWN START. A firm signs a site, buys it within 3 months and breaks ground the month it buys, on one sum
//! (month/streetread.rs site_worth). When the two were different sums, four contracts in ten failed the start's on the
//! day they were signed. This plays the recorded town forward and holds each month's new contracts to the start's test.
#![cfg(feature = "typed-state")]

use engine_rs::month::{self, devplan, firmreview, land, lots, streetread, tables as T};
use std::io::Read;

/// The town these tests play, at five points in its life.
const STARTS: [&str; 5] = ["conserve-550991-m000.state.json.gz", "conserve-550991-m012.state.json.gz", "conserve-550991-m060.state.json.gz", "conserve-550991-m120.state.json.gz", "conserve-550991-m239.state.json.gz"];
fn gz(name: &str) -> String {
    let p = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("regress").join(name);
    let mut s = String::new();
    flate2::read::GzDecoder::new(std::fs::File::open(p).unwrap()).read_to_string(&mut s).unwrap();
    s
}

#[test]
fn contracts_pass_the_start_they_were_signed_for() {
    engine_rs::state::load_parcels(&gz("town0.parcels-6a0d2a4c.json.gz")).unwrap();
    engine_rs::state::load_adjacency(&gz("town0.adjacency.json.gz")).unwrap();
    let (mut signed, mut fail) = (0, 0);
    // three years from each of five points in the town's life: a town signs few sites a year since #1997, and fewest once it has
    // stopped growing
    for t in 0..36 * STARTS.len() {
        if t % 36 == 0 { month::hold_state(serde_json::from_str(&gz(STARTS[t / 36])).unwrap()); }
        let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(!r.starts_with("error"), "{r}");
        month::with_held(|s| {
            s.gameOver = engine_rs::state::Nullable::Null;
            let mk = land::market_of(&s.econ).unwrap();
            let stretch = streetread::equity_stretch(s);
            lots::with_parcels(|p| for pl in s.cityPlans.iter().flatten() {
                let (Some(c), Some(id)) = (&pl.contract, &pl.firmId) else { continue };
                // a site put together from several lots, and one with a building to clear, are priced on more than the plan
                if pl.decidedM.0 != s.month.0 || pl.assemble.is_some() || pl.redev == Some(true) { continue; }
                let Some(r) = s.rivals.iter().find(|r| r.id == *id) else { continue };
                let u = devplan::underwrite_development(s, p, &pl.bbl, &pl.r#use, pl.floors.0, pl.plate.0, Some(c.price.0), T::CLOSE_WINDOW_M, None, pl.spec.0, Some(pl.ltc.0), pl.firmId.as_deref());
                signed += 1;
                if !u.is_some_and(|u| streetread::site_worth(s, r, &u.plan, &pl.r#use, &mk, stretch) >= c.price.0) { fail += 1; }
            });
            Ok(())
        }).unwrap();
    }
    println!("{fail} of {signed} contracts fail their start on the day they were signed");
    assert!(signed >= 10, "only {signed} contracts signed: the test has nothing to hold");
    // (the start is read at its own month, 3 on, as the signing reads it. Read as if the ground broke the day it was signed, near
    // schemes on cheap land fell short by up to 3% of their cost where sheds were nearly full: 15 of 115 over five towns, 1 of them so)
    assert!(fail * 10 <= signed, "{fail} of {signed} contracts fail the start's sum on the day they were signed");
}

/// SIGNED MEANS SOLD. While a builder holds a site under contract its owner neither lists it nor sells it to anyone else; only
/// a lender's or a court's sale goes through.
#[test]
fn a_site_under_contract_is_off_the_market() {
    engine_rs::state::load_parcels(&gz("town0.parcels-6a0d2a4c.json.gz")).unwrap();
    engine_rs::state::load_adjacency(&gz("town0.adjacency.json.gz")).unwrap();
    // each lot signed since the test began, and its builder
    let mut held: std::collections::BTreeMap<String, String> = Default::default();
    let (mut watched, mut bad) = (0, vec![]);
    // (most sites are signed in the first years from each point, so each is played twice, the second time on other dice)
    for t in 0..36 * 2 * STARTS.len() {
        if t % 36 == 0 {
            let mut s: engine_rs::state::types::GameState = serde_json::from_str(&gz(STARTS[t / 36 % STARTS.len()])).unwrap();
            if t / 36 >= STARTS.len() { s.rng.0 += 1.0; }
            month::hold_state(s);
            held.clear();
        }
        let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(!r.starts_with("error"), "{r}");
        month::with_held(|s| {
            for c in s.comps.iter().flatten().filter(|c| c.m.0 == s.month.0) {
                let Some(firm) = held.get(&c.bbl) else { continue };
                if c.distress != Some(true) && c.forced != Some(true) && c.buyer != *firm { bad.push(format!("month {}: {} {} sold it to {} under {firm}'s contract, off market {:?}", s.month.0, c.bbl, c.seller, c.buyer, c.offMarket)); }
            }
            let now: std::collections::BTreeMap<String, String> = s.cityPlans.iter().flatten()
                .flat_map(|pl| std::iter::once(&pl.bbl).chain(pl.assemble.iter().flatten()).map(move |b| (b, pl)))
                .filter(|(b, pl)| (held.contains_key(*b) || pl.decidedM.0 == s.month.0) && firmreview::under_contract(s, b).is_some())
                .filter_map(|(b, pl)| Some((b.clone(), s.rivals.iter().find(|r| Some(&r.id) == pl.firmId.as_ref())?.name.clone()))).collect();
            for l in s.listings.iter().filter(|l| now.contains_key(&l.bbl)) {
                if l.distress != Some(true) && l.receiverFor.is_none() && l.loanBasis.is_none() { bad.push(format!("month {}: {} is for sale under contract", s.month.0, l.bbl)); }
            }
            watched += now.len();
            held = now;
            Ok(())
        }).unwrap();
    }
    println!("{watched} contract months watched");
    assert!(watched >= 100, "only {watched} contract months: the test has nothing to hold");
    assert!(bad.is_empty(), "{}", bad.join("\n"));
}

/// A SITE OF SEVERAL LOTS IS SIGNED FOR LOT BY LOT: each owner has a price and a deposit, from the day the firm takes the
/// site off the market. It used to be held for three months on no contract, for nothing.
#[test]
fn a_combined_site_pays_every_owner_a_deposit() {
    engine_rs::state::load_parcels(&gz("town0.parcels-6a0d2a4c.json.gz")).unwrap();
    engine_rs::state::load_adjacency(&gz("town0.adjacency.json.gz")).unwrap();
    let mut sites = 0;
    // (the oldest town signs its first within the year; the younger three may sign none)
    for t in 0..144 {
        if t % 36 == 0 { month::hold_state(serde_json::from_str(&gz(["conserve-550991-m012.state.json.gz", "conserve-550991-m060.state.json.gz", "conserve-550991-m120.state.json.gz", "conserve-550991-m239.state.json.gz"][t / 36])).unwrap()); }
        let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(!r.starts_with("error"), "{r}");
        month::with_held(|s| {
            s.gameOver = engine_rs::state::Nullable::Null;
            for pl in s.cityPlans.iter().flatten().filter(|pl| pl.decidedM.0 == s.month.0) {
                let Some(kids) = &pl.assemble else { continue };
                let c = pl.contract.as_ref().unwrap_or_else(|| panic!("month {}: {} and {} lots beside it are held on no contract", s.month.0, pl.bbl, kids.len()));
                let lots = c.lots.as_deref().unwrap_or(&[]);
                assert_eq!(lots.iter().map(|l| &l.bbl).collect::<Vec<_>>(), kids.iter().collect::<Vec<_>>());
                assert!(c.deposit.0 > 0.0 && lots.iter().all(|l| l.price.0 <= 100.0 || l.deposit.0 > 0.0), "{c:?}");
                sites += 1;
            }
            Ok(())
        }).unwrap();
    }
    println!("{sites} combined sites signed");
    assert!(sites >= 1, "no combined site signed: the test has nothing to hold");
}
