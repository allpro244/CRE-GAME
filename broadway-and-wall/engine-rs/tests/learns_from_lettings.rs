//! What a firm learns from its misses bears on space it has yet to let, by the money in each letting (month/forecasts.rs
//! `note_let`). A lease already signed pays what it says, however far the firm's other buildings fell short, and one small
//! shop that stood dark for years does not stand for all it lets.
#![cfg(feature = "typed-state")]

use engine_rs::month::firmplans::own_read;
use engine_rs::month::forecasts::{note_let, tick_let_edges, Let};
use engine_rs::month::lots::{self, TownSnap};
use engine_rs::month::{appraise, dealview, land, mark, value, with_held};
use engine_rs::state::types::{AssetClass, GameState, ParcelRecord, Rival};
use engine_rs::state::{JsMap, JsNum};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn load_town() {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
}
fn state() -> String { inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz")) }

/// What firm `r` reads each of the town's firm-owned buildings at, with whether it has space to let.
fn reads(s: &GameState, p: &JsMap<ParcelRecord>, r: &Rival) -> Vec<(String, bool, f64)> {
    let mk = land::market_of(&s.econ);
    let lp = value::LandPx::new(&s.econ, mk.as_ref());
    let mut snap = TownSnap::new(s, p);
    let mut out = Vec::new();
    for o in s.rivals.iter().filter(|o| o.failedM.is_none()) {
        for bbl in o.bbls.iter() {
            let Some(rec) = lots::resolve_rec(p, s, &mut snap, bbl).filter(|x| x.class != AssetClass::Land && x.bldgArea.0 > 0.0) else { continue };
            let (grade, q) = (mark::asset_grade(s, o, &rec), Some(mark::deed_cond_idx(s, o, &rec)));
            let v = appraise::conveyed_value(s, &lp, &rec, false, Some(grade));
            let vessel = appraise::conveyed_vessel(s, &rec, false, Some(grade));
            let Some(view) = dealview::deal_view_own(s, &lp, &rec, bbl, v, Some(grade), q, false, false, appraise::owner_disclosure(&rec, &vessel, q), true, false) else { continue };
            out.push((rec.address.to_string(), view.vac_gap.is_some_and(|g| g > 0.0), own_read(s, r, &rec, Some(&view))));
        }
    }
    out
}
fn firm(s: &GameState) -> usize { s.rivals.iter().position(|r| r.failedM.is_none() && r.mind.is_some()).unwrap() }

/// A save from before kept a firm's first years by class, and every price it put on a building of the class was cut by them.
#[cfg_attr(test, test)]
fn poor_first_years_do_not_cut_signed_leases() {
    load_town();
    let read = |bad: bool| {
        let mut g: serde_json::Value = serde_json::from_str(&state()).unwrap();
        for r in g["rivals"].as_array_mut().unwrap() {
            r.as_object_mut().unwrap().remove("lb");
            // (four buildings of a class that each earned a little under 40% of what was expected, by logarithm)
            if bad { r["lb"] = serde_json::json!({ "e": { "retail": [-4.0, 4.04, 4, 120], "office": [-4.0, 4.04, 4, 120], "industrial": [-4.0, 4.04, 4, 120], "multifamily": [-4.0, 4.04, 4, 120] } }); }
        }
        assert_eq!(engine_rs::state_hold(&g.to_string()), "");
        let mut out = Vec::new();
        with_held(|s| { let s = &*s; lots::with_parcels(|p| out = reads(s, p, &s.rivals[firm(s)])); Ok(()) }).unwrap();
        out
    };
    let (well, badly) = (read(false), read(true));
    assert!(well.len() >= 20, "{}", well.len());
    for (a, b) in well.iter().zip(&badly) { assert_eq!(a.2, b.2, "{}: read at {} by the firm whose other buildings earned little, and at {} by one whose did not", a.0, b.2, a.2); }
}

#[cfg_attr(test, test)]
fn slow_lettings_bear_on_empty_space_alone() {
    load_town();
    assert_eq!(engine_rs::state_hold(&state()), "");
    with_held(|s| {
        let s = &*s;
        lots::with_parcels(|p| {
            let quick = &s.rivals[firm(s)];
            let mut slow = quick.clone();
            let e = &mut slow.mind.as_mut().unwrap().edge;
            (e.leaseMonths, e.leaseRent) = (JsNum(e.leaseMonths.0 * 3.0), JsNum(e.leaseRent.0));
            let (mut full, mut lower) = (0, 0);
            for (a, b) in reads(s, p, quick).iter().zip(reads(s, p, &slow)) {
                if a.1 { if b.2 < a.2 { lower += 1; } } else { full += 1; assert_eq!(a.2, b.2, "{}: let, and read lower by a firm slow to let", a.0); }
            }
            println!("{full} let and unmoved, {lower} with space to let and lower");
            assert!(full >= 10 && lower >= 2, "{full} {lower}");
        });
        Ok(())
    })
    .unwrap();
}

#[cfg_attr(test, test)]
fn one_dark_shop_does_not_stand_for_all() {
    load_town();
    assert_eq!(engine_rs::state_hold(&state()), "");
    with_held(|s| {
        while s.month.0 % 3.0 != 0.0 { s.month.0 += 1.0; }
        let live: Vec<usize> = (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none() && s.rivals[i].mind.is_some()).collect();
        assert!(live.len() >= 6);
        // (the same firm by firm: one half lets a little faster than the other, each by its own scatter; `odd` is a shop of
        // $20,000 a year dark ten times the market's wait, or a building of $2M)
        let mut edge = |odd: Option<f64>| {
            for r in s.rivals.iter_mut() { r.letRec = None; }
            for (j, &i) in live.iter().enumerate() {
                for x in [0.9, 1.0, 1.1, 1.0] { note_let(s, i, Let::Time, x * if j % 2 == 0 { 0.8 } else { 1.2 }, 500_000.0); }
            }
            if let Some(money) = odd { note_let(s, live[0], Let::Time, 10.0, money); }
            tick_let_edges(s);
            s.rivals[live[0]].mind.as_ref().unwrap().edge.leaseMonths.0
        };
        let (none, shop, tower) = (edge(None), edge(Some(20_000.0)), edge(Some(2_000_000.0)));
        println!("its months to let, of the market's: {none}, with a dark shop {shop}, with a dark tower {tower}");
        assert!((shop - none).abs() < 0.12, "a small dark shop moves it from {none} to {shop}");
        assert!((tower - none).abs() > 2.0 * (shop - none).abs(), "a dark tower moves it from {none} to {tower}, and a shop to {shop}");
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    poor_first_years_do_not_cut_signed_leases();
    slow_lettings_bear_on_empty_space_alone();
    one_dark_shop_does_not_stand_for_all();
}
