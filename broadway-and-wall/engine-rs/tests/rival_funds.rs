//! A competitor's fund lives by the rules yours does: what it may owe on its line (month/fundlimits.rs), its investors'
//! yearly look at what it has put to work, and the end of an empty one they vote off (month/payout.rs, month/stress.rs).
#![cfg(feature = "typed-state")]

use engine_rs::month::{fundlimits, workout, with_held};
use engine_rs::state::{types::*, JsNum};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn town() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
}
fn read<T>(f: impl FnOnce(&mut GameState) -> T) -> T {
    let mut out = None;
    with_held(|s| { out = Some(f(s)); Ok(()) }).unwrap();
    out.unwrap()
}
fn play() { let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0); assert!(r.starts_with("{\"at\":null"), "{}", &r[..r.len().min(200)]); }

/// A fund's line stops at 15% of what its investors committed, however much its buildings would carry.
#[cfg_attr(test, test)]
fn a_fund_owes_no_more_on_its_line_than_yours_may() {
    town();
    read(|s| {
        let i = (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none() && s.rivals[i].fundTerms.is_none()).max_by(|&a, &b| {
            let room = |i: usize| { let r = &s.rivals[i]; workout::line_room(s, r, r.aum.map_or(0.0, |v| v.0), r.markNoi.map_or(0.0, |v| v.0), 0.0) };
            room(a).total_cmp(&room(b))
        }).unwrap();
        let room = |s: &GameState| { let r = &s.rivals[i]; workout::line_room(s, r, r.aum.map_or(0.0, |v| v.0), r.markNoi.map_or(0.0, |v| v.0), 0.0) };
        let free = room(s);
        assert!(free > 100_000.0, "no firm here can draw on its line");
        // the same firm as a fund of five times that room: 15% of it is less
        let owes = s.rivals[i].lineBal.map_or(0.0, |v| v.0);
        s.rivals[i].fundSize = Some(JsNum((free + owes) * 5.0));
        s.rivals[i].fundTerms = Some(JsNum(1.0));
        assert!((room(s) - (0.15 * 5.0 * (free + owes) - owes)).abs() <= 1.0, "{free:.0} before, {:.0} as a fund", room(s));
        assert_eq!(room(s), fundlimits::firm_line_room(&s.rivals[i]));
    });
}

/// An empty fund whose investors end its investment period winds up that month, as yours settles on the spot.
#[cfg_attr(test, test)]
fn an_empty_fund_voted_off_ends_that_month() {
    town();
    let id = read(|s| {
        let i = (0..s.rivals.len()).find(|&i| s.rivals[i].failedM.is_none() && s.rivals[i].fundDeployed.is_some() && s.rivals[i].bbls.is_empty() && s.rivals[i].debt.0 <= 0.0);
        let i = i.unwrap_or_else(|| {
            // none empty today: a new one, on the terms a first fund has
            let r = serde_json::from_value(serde_json::json!({ "id": format!("r{}", s.rivals.len()), "name": "Test Fund One", "capital": "value_add_fund", "cash": 3e6, "debt": 0, "bbls": [], "targetLtv": 0.6,
                "bornM": s.month.0, "uncalled": 2e6, "fundSize": 5e6, "fundDeployed": 0, "fundTerms": 1 })).unwrap();
            s.rivals.push(r);
            s.rivals.len() - 1
        });
        let m = s.month.0;
        let r = &mut s.rivals[i];
        (r.fundM, r.fundDeployed, r.stressMs, r.fundRaise) = (Some(JsNum(m + 1.0 - 24.0)), Some(JsNum(0.0)), None, None);
        r.fundEndM = None;
        r.id.clone()
    });
    play();
    read(|s| {
        let r = s.rivals.iter().find(|r| r.id == id).unwrap();
        assert!(r.fundEndM.is_some(), "its investors did not end the period of a fund two years old with nothing bought");
        assert_eq!(r.endReason, Some(RivalEndReason::WoundUp), "voted off in month {:?} and still open", r.fundEndM);
    });
}

#[cfg(not(test))]
fn main() {}
