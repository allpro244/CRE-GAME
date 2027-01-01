//! What moves a block's demand (month/demand.rs): the people who pass it on foot, counted off the leases by one rule
//! whoever owns the building. An owner who had towers on every block round one of theirs saw it hold at 60 with 90s next
//! door: what they built had met a ceiling, and the rest of the gap was a draw of which trades each block held.
#![cfg(feature = "typed-state")]

use engine_rs::month::{demand, lots, with_held};
use engine_rs::state::types::*;
use engine_rs::state::{JsMap, JsNum};
use serde_json::json;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
/// A town ten years on, and its table.
fn town<T>(f: impl FnOnce(&GameState, &JsMap<ParcelRecord>) -> T) -> T {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    let mut f = Some(f);
    let mut out = None;
    with_held(|s| { out = Some(lots::with_parcels(|p| (f.take().unwrap())(s, p))); Ok(()) }).unwrap();
    out.unwrap()
}
/// Ten years of the blocks' own months, with the rest of the town held still.
fn ten_years(s: &GameState, p: &JsMap<ParcelRecord>) -> GameState {
    let mut g = s.clone();
    for _ in 0..120 { g.month = JsNum(g.month.0 + 1.0); demand::tick_demand(&mut g, p); }
    g
}
fn score(s: &GameState, p: &JsMap<ParcelRecord>, block: usize) -> f64 {
    let m = demand::demand_model(p);
    lots::live_demand(s, m.blocks[block].base_d, &m.blocks[block].id)
}
fn tenant(use_: &str, sf: f64) -> serde_json::Value {
    json!({ "name": "Meridian Law", "sector": "law", "sf": sf, "rentPsf": 60, "startM": 60, "endM": 400, "use": use_, "credit": 0.7, "net": false })
}
/// An office tower of `far` times its lot, on the lot, let to `let_` of what can be let.
fn tower(s: &mut GameState, r: &ParcelRecord, far: f64, let_: f64) -> f64 {
    let area = far * r.lotArea.0;
    s.holdings.remove(&r.bbl);
    s.cityJobs.iter_mut().for_each(|j| j.retain(|j| j.bbl != r.bbl));
    s.built.set(&r.bbl, serde_json::from_value(json!({ "class": "office", "bldgArea": area, "floors": far.round() * 2.0, "yearBuilt": 2005, "mix": { "office": 1.0 } })).unwrap());
    let mut up = r.clone();
    (up.class, up.mix) = (AssetClass::Office, None);
    up.bldgArea = JsNum(area); up.floors = JsNum(far.round() * 2.0);
    let rsf = lots::use_rentable_sf(&up, "office") * let_;
    let roll = if rsf > 0.0 { vec![tenant("office", rsf)] } else { vec![] };
    let rolls = s.econ.streetRolls.get_or_insert_with(JsMap::new);
    match rolls.get(&r.bbl).cloned() {
        Some(mut x) => { x.t = serde_json::from_value(json!(roll)).unwrap(); rolls.set(&r.bbl, x); }
        None => rolls.set(&r.bbl, serde_json::from_value(json!({ "t": roll })).unwrap()),
    }
    rsf
}
/// A middling block, and the blocks that touch it (within 160 m).
fn middling(s: &GameState, p: &JsMap<ParcelRecord>) -> (usize, Vec<usize>) {
    let m = demand::demand_model(p);
    let mut by: Vec<usize> = (0..m.blocks.len()).collect();
    by.sort_by(|&a, &b| score(s, p, a).total_cmp(&score(s, p, b)));
    let i = by[by.len() * 6 / 10];
    let b = &m.blocks[i];
    let ring: Vec<usize> = (0..m.blocks.len()).filter(|&o| o != i && ((m.blocks[o].cx - b.cx).powi(2) + (m.blocks[o].cy - b.cy).powi(2)).sqrt() < 160.0).collect();
    assert!(ring.len() >= 3, "only {} blocks touch it", ring.len());
    (i, ring)
}
fn ringed(s: &GameState, p: &JsMap<ParcelRecord>, ring: &[usize], far: f64, let_: f64) -> GameState {
    let m = demand::demand_model(p);
    let mut g = s.clone();
    for &o in ring { for l in &m.blocks[o].bbls { let r = p.get(l).unwrap(); if r.class != AssetClass::House { tower(&mut g, r, far, let_); } } }
    g
}

#[cfg_attr(test, test)]
fn towers_round_a_block_lift_it_and_more_lift_it_more() {
    town(|s, p| {
        let (i, ring) = middling(s, p);
        let still = score(&ten_years(s, p), p, i);
        let read = |far: f64, let_: f64| score(&ten_years(&ringed(s, p, &ring, far, let_), p), p, i);
        let (ten, twenty, forty, empty) = (read(10.0, 0.95), read(20.0, 0.95), read(40.0, 0.95), read(20.0, 0.0));
        println!("left alone {still:.1}; towers of 10, 20 and 40 times their lots round it {ten:.1}, {twenty:.1}, {forty:.1}; 20 times and empty {empty:.1}");
        assert!(ten > still + 3.0, "let towers on every side took a block from {still:.1} to {ten:.1}");
        assert!(twenty > ten + 1.0 && forty > twenty + 1.0, "past some size more building adds nothing: {ten:.1}, {twenty:.1}, {forty:.1}");
        assert!(empty < still, "towers nobody has leased lifted the block from {still:.1} to {empty:.1}");
    });
}

#[cfg_attr(test, test)]
fn a_building_counts_the_same_whoever_owns_it() {
    town(|s, p| {
        let (i, ring) = middling(s, p);
        let m = demand::demand_model(p);
        let r = ring.iter().flat_map(|&o| &m.blocks[o].bbls).map(|l| p.get(l).unwrap()).filter(|r| r.class != AssetClass::House).max_by(|a, b| a.lotArea.0.total_cmp(&b.lotArea.0)).unwrap();
        let mut street = s.clone();
        let rsf = tower(&mut street, r, 20.0, 0.9);
        let mut yours = street.clone();
        yours.econ.streetRolls.as_mut().unwrap().remove(&r.bbl);
        yours.holdings.set(&r.bbl, serde_json::from_value(json!({ "bbl": r.bbl, "boughtM": 60, "costBasis": 1, "assessed": 1, "loan": null, "condition": "good", "tenants": [tenant("office", rsf)], "cfHistory": [] })).unwrap());
        let (a, b, none) = (demand::push_table(&street, p).0[i], demand::push_table(&yours, p).0[i], demand::push_table(s, p).0[i]);
        assert!(a[0] > none[0] + 0.1, "the tower moved nothing: {} to {}", none[0], a[0]);
        assert_eq!(a, b, "the same tower, same leases: on the street, and yours");
        // pulled down, it brings nobody
        let mut gone = street.clone();
        gone.built.set(&r.bbl, serde_json::from_value(json!({ "class": "land", "bldgArea": 0, "floors": 0, "yearBuilt": 0 })).unwrap());
        let mut bare = p.clone();
        let mut l = r.clone(); l.class = AssetClass::Land; l.bldgArea = JsNum(0.0); l.mix = None;
        bare.set(&r.bbl, l);
        let mut never = s.clone();
        never.built.remove(&r.bbl);
        assert_eq!(demand::push_table(&gone, p).0[i], demand::push_table(&never, &bare).0[i], "a cleared lot still counts what stood on it");
    });
}

#[cfg_attr(test, test)]
fn the_panels_account_adds_up() {
    town(|s, p| {
        let s = &ten_years(&ringed(s, p, &middling(s, p).1, 20.0, 0.95), p);
        let m = demand::demand_model(p);
        let (mut moved, mut said) = (0, 0);
        for b in &m.blocks {
            let r = p.get(&b.bbls[0]).unwrap();
            let q = demand::block_report(s, p, &b.id, &r.bbl).unwrap();
            let f = |v: &serde_json::Value| v.as_f64().unwrap();
            let live = lots::live_demand(s, r.demandScore.0, &b.id);
            assert!((f(&q["now"]) - live).abs() < 0.06, "lot {}: the panel says {} and the map {live:.2}", r.bbl, q["now"]);
            let parts: f64 = q["why"].as_object().unwrap().values().map(f).sum();
            let to = f(&q["to"]) - f(&q["open"]);
            assert!((parts - to).abs() < 0.5, "lot {}: the parts make {parts:.1} and it is to move {to:.1}", r.bbl);
            // ten years of standing still and it is there
            assert!((f(&q["to"]) - live).abs() < 0.6, "lot {}: heading to {} and at {live:.2}", r.bbl, q["to"]);
            if to.abs() > 2.0 { moved += 1; }
            if f(&q["why"]["offices"]).abs() + f(&q["why"]["homes"]).abs() + f(&q["why"]["shops"]).abs() > 2.0 { said += 1; }
        }
        println!("{} blocks, {moved} to move by 2 points or more, {said} by what stands round them", m.blocks.len());
        assert!(moved > 5 && said > 5, "nothing moved, so nothing was tested: {moved}, {said}");
    });
}

/// A new game, dealt as the game deals it, has moved nobody but where a public work or a big employer is already talked of
/// (what the panels showed on the opening screen of a new game, once).
#[cfg_attr(test, test)]
fn a_new_game_has_moved_nothing() {
    town(|_, _| ());
    let mut s = engine_rs::creation::new_game(12007.0, 2_500_000.0, None, None, true).unwrap();
    engine_rs::creation::first_listings(&mut s).unwrap();
    assert!(s.blockOpen.is_some(), "nobody counted the streets on opening day");
    (s.lines, s.poles) = (None, None);
    lots::with_parcels(|p| for b in &demand::demand_model(p).blocks {
        let top = b.bbls.iter().max_by(|x, y| p.get(x).unwrap().demandScore.0.total_cmp(&p.get(y).unwrap().demandScore.0)).unwrap();
        let q = demand::block_report(&s, p, &b.id, top).unwrap();
        let f = |k: &str| q[k].as_f64().unwrap();
        // (a tenth of a point is where the last digit falls)
        assert!((f("open") - f("to")).abs() < 0.11 && (f("now") - f("to")).abs() < 0.11, "block {} is to move on the opening screen, {} to {}: {}", b.id, q["now"], q["to"], q["why"]);
    });
}

/// A game saved under the old limits walks to the new scores from the one it shows. `blockE` could hold 34 points where the
/// limit let 21 of them show, and the other 13 would have come out in one month.
#[cfg_attr(test, test)]
fn an_old_save_walks_from_the_score_it_shows() {
    town(|s, p| {
        let mut s = s.clone();
        (s.blockOpen, s.blockSaid) = (None, None);
        let id = demand::demand_model(p).blocks[0].id.clone();
        s.blockA.get_or_insert_with(JsMap::new).set(&id, JsNum(15.0));
        s.blockE.get_or_insert_with(JsMap::new).set(&id, JsNum(34.0));
        s.blockD.set(&id, JsNum(36.0));
        let (by, centre) = demand::push_table(&s, p);
        let to = by[0].iter().sum::<f64>() - centre;
        demand::tick_demand(&mut s, p);
        let got = s.blockD.get(&id).unwrap().0;
        assert!((got - (36.0 + (to - 21.0) * 0.07)).abs() < 0.1, "a block at 36 with {to:.1} to go to went to {got}");
    });
}

/// A lot at the top of the scale moves by little, and the way it was pushed.
#[cfg_attr(test, test)]
fn the_top_of_the_scale_has_no_step() {
    town(|s, p| {
        let mut s = s.clone();
        let id = demand::demand_model(p).blocks[0].id.clone();
        s.blockA = None;
        let mut at = |d: f64| { s.blockD.set(&id, JsNum(d)); lots::live_demand(&s, 100.0, &id) };
        assert_eq!(at(0.0), 100.0);
        assert!(at(1.0) == 100.0 && at(-1.0) < 100.0 && at(-1.0) > 99.9 && at(-20.0) < at(-1.0), "{} {} {}", at(1.0), at(-1.0), at(-20.0));
    });
}

/// The news tells each ten points once, however often the score crosses the line.
#[cfg_attr(test, test)]
fn the_news_tells_each_ten_points_once() {
    town(|s, p| {
        let mut s = s.clone();
        let b = &demand::demand_model(p).blocks[middling(&s, p).0];
        let (id, bbl) = (b.id.clone(), b.bbls[0].clone());
        s.holdings.set(&bbl, serde_json::from_value(json!({ "bbl": bbl, "boughtM": 60, "costBasis": 1, "assessed": 1, "loan": null, "condition": "good", "tenants": [], "cfHistory": [] })).unwrap());
        let anchor = s.blockA.as_ref().and_then(|a| a.get(&id)).map_or(0.0, |x| x.0);
        let mut told = Vec::new();
        s.blockSaid = None;
        for d in [0.0, 25.0, 0.0, 25.0, 0.0, -25.0, 25.0] {
            s.blockD.set(&id, JsNum(anchor + d));
            s.news.clear();
            demand::tick_demand(&mut s, p);
            told.push(s.news.iter().filter(|n| n.text.starts_with("Demand ")).map(|n| n.text.split(" points").next().unwrap().to_string()).collect::<Vec<_>>().join("; "));
        }
        assert!(told[0].is_empty(), "the month it became yours is no news: {told:?}");
        assert!(told[1].starts_with("Demand up") && told[2].is_empty() && told[3].is_empty() && told[4].is_empty(), "{told:?}");
        assert!(told[5].starts_with("Demand down") && told[6].starts_with("Demand up"), "{told:?}");
        // sold, and bought again once the block has moved: no news either
        let h = s.holdings.remove(&bbl).unwrap();
        s.blockD.set(&id, JsNum(anchor));
        demand::tick_demand(&mut s, p);
        s.holdings.set(&bbl, h);
        s.blockD.set(&id, JsNum(anchor - 40.0));
        s.news.clear();
        demand::tick_demand(&mut s, p);
        assert!(!s.news.iter().any(|n| n.text.starts_with("Demand ")), "bought again, and told of a move from before");
    });
}

#[cfg(not(test))]
fn main() {
    an_old_save_walks_from_the_score_it_shows();
    the_top_of_the_scale_has_no_step();
    the_news_tells_each_ten_points_once();
    a_new_game_has_moved_nothing();
    towers_round_a_block_lift_it_and_more_lift_it_more();
    a_building_counts_the_same_whoever_owns_it();
    the_panels_account_adds_up();
}
