//! A CONVERSION WORKS INSIDE A BUILDING THAT STANDS: delivered, it has the design it had before, and it says what stood
//! there (BuiltOverride.shell) for the city to go on drawing, whoever converts it. Looks only: no figure reads them.
//!
//!   cargo test --release --features typed-state --test converted_look
#![cfg(feature = "typed-state")]

use engine_rs::actions::dev;
use engine_rs::month::{deliveries, devplan, groundbreak, lots, takeover, with_held};
use engine_rs::state::types::{GameState, Holding};
use engine_rs::state::{JsNum, Nullable};
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn hold(state: &[u8]) {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(state)), "");
}

/// 103 Salt Ln: two floors of shops from 1931, the player's.
const LOT: &str = "1001590005";

/// The same shops as the player might have built them: in a design that is offered for shops alone, on most of the lot.
fn designed() -> Value {
    json!({ "class": "retail", "design": { "facade": "flex", "kit": "mason1:saw:1:2:3:", "trim": 2.0 }, "mix": { "retail": 1.0 },
        "bldgArea": 6494.0, "floors": 2.0, "yearBuilt": 1998.0, "cov": 0.83 })
}
/// The save, with `built` on the lot (null: the town's own building).
fn ready(built: &Value) {
    hold(include_bytes!("../regress/conserve-550991-m012.state.json.gz"));
    with_held(|s| {
        if !built.is_null() { s.built.set(LOT, serde_json::from_value(built.clone()).unwrap()); }
        Ok(())
    })
    .unwrap();
}
/// What the lot's entry holds, as the page reads it.
fn entry(s: &GameState) -> Value { serde_json::to_value(s.built.get(LOT)).unwrap() }
/// The player's conversion of it to flats: the purse full, the building empty and its loan paid off.
fn convert() {
    with_held(|s| {
        s.cash = JsNum(5e7);
        let h = s.holdings.get_mut(LOT).unwrap();
        h.loan = Nullable::Null;
        h.tenants.clear();
        h.occ = None;
        let r = dev::run("startAdaptiveReuse", s, &[json!(LOT), json!("multifamily")]).unwrap();
        assert!(r.err.is_none(), "{:?}", r.err);
        Ok(())
    })
    .unwrap();
}
/// Months, until the player's job on the lot is done.
fn delivered() -> Value {
    for _ in 0..48 {
        let run: Value = serde_json::from_str(&engine_rs::month_run_held(r#"{"prologue":true}"#, 0)).unwrap();
        assert!(run["at"].is_null(), "the month stops at entry {}", run["at"]);
        if let Some(b) = with_held(|s| Ok(s.developments.get(LOT).is_none().then(|| entry(s)))).unwrap() {
            assert_eq!(b["class"], "multifamily", "the lot after the works: {b}");
            return b;
        }
    }
    panic!("the conversion was not delivered in four years");
}

#[cfg_attr(test, test)]
fn a_converted_building_keeps_its_design() {
    ready(&designed());
    convert();
    with_held(|s| {
        let job = serde_json::to_value(s.developments.get(LOT)).unwrap();
        assert_eq!(job["design"], designed()["design"], "the job lost the design of the building it is in");
        Ok(())
    })
    .unwrap();
    let after = delivered();
    assert_eq!(after["design"], designed()["design"], "the converted building lost its design");
    assert_eq!(after["shell"], designed(), "the city cannot tell what stood there");
    // and once more, let as offices in the meantime: it is still the building that was built
    with_held(|s| {
        let mut b = s.built.get(LOT).unwrap().clone();
        b.class = serde_json::from_value(json!("office")).unwrap();
        b.mix = Some(serde_json::from_value(json!({ "office": 1 })).unwrap());
        s.built.set(LOT, b);
        Ok(())
    })
    .unwrap();
    convert();
    let again = delivered();
    assert_eq!((&again["design"], &again["shell"]), (&designed()["design"], &designed()), "a second conversion lost the look");
}

/// A building of the town's own has no entry until it is converted: the shell is there and null, and the city draws its own.
#[cfg_attr(test, test)]
fn a_building_of_the_town_stands_as_it_did() {
    ready(&Value::Null);
    convert();
    let after = delivered();
    assert_eq!(after.get("shell"), Some(&Value::Null), "the city would draw a new building: {after}");
    assert!(after.get("design").is_none(), "nobody designed it");
}

/// The same game with the design and without it comes to the same months, but for the looks themselves.
#[cfg_attr(test, test)]
fn no_figure_reads_the_look() {
    fn no_looks(v: &mut Value) {
        match v {
            Value::Object(m) => { m.remove("design"); m.remove("shell"); m.values_mut().for_each(no_looks); }
            Value::Array(a) => a.iter_mut().for_each(no_looks),
            _ => {}
        }
    }
    let play = |built: &Value| {
        ready(built);
        convert();
        delivered();
        let mut s: Value = serde_json::from_str(&engine_rs::state_held()).unwrap();
        no_looks(&mut s);
        s
    };
    let mut plain = designed();
    plain.as_object_mut().unwrap().remove("design");
    let (with, without) = (play(&designed()), play(&plain));
    let apart: Vec<&String> = with.as_object().unwrap().iter().filter(|(k, v)| without.get(*k) != Some(*v)).map(|(k, _)| k).collect();
    assert!(apart.is_empty(), "the design moved {apart:?}");
}

/// The first firm's conversion of the lot, which is no longer the player's (whose deed comes back).
fn a_firm_converts(s: &mut GameState) -> Holding {
    let deed = s.holdings.get(LOT).unwrap().clone();
    s.holdings.remove(LOT);
    lots::with_parcels(|p| {
        let rec = lots::resolve_rec_only(p, s, LOT).unwrap();
        let plan = devplan::plan_reuse_at(s, p, LOT, 5e5, "multifamily", None, None).unwrap();
        groundbreak::break_ground(s, p, 0, LOT, &rec, "multifamily", &plan, true, true, None);
    });
    assert_eq!(entry(s)["bldgArea"], 0.0, "the shell counts as standing while the works last");
    deed
}

#[cfg_attr(test, test)]
fn another_firms_conversion_keeps_them_too() {
    for built in [designed(), Value::Null] {
        ready(&built);
        with_held(|s| {
            a_firm_converts(s);
            let ends = s.cityJobs.iter().flatten().find(|j| j.bbl == LOT).unwrap().deliverM;
            s.month = ends;
            lots::with_parcels(|p| deliveries::tick_deliveries(s, p));
            let after = entry(s);
            assert_eq!(after["class"], "multifamily", "not delivered: {after}");
            assert_eq!(after.get("design"), built.get("design"), "the firm's flats lost the design");
            assert_eq!(after.get("shell"), Some(&built), "the city cannot tell what stood there");
            Ok(())
        })
        .unwrap();
    }
}

/// A firm's conversion that stopped half way, bought and finished by the player.
#[cfg_attr(test, test)]
fn a_stalled_conversion_the_player_finishes_keeps_them() {
    ready(&designed());
    with_held(|s| {
        let deed = a_firm_converts(s);
        let j = s.cityJobs.as_mut().unwrap().iter_mut().find(|j| j.bbl == LOT).unwrap();
        j.orphaned = Some(true);
        let half = serde_json::from_value(json!({ "use": j.r#use, "sf": j.sf, "floors": j.floors, "progress": 0.5, "costToComplete": 400_000 })).unwrap();
        s.holdings.set(LOT, deed);
        lots::with_parcels(|p| takeover::takeover_development(s, p, LOT, &half));
        Ok(())
    })
    .unwrap();
    let after = delivered();
    assert_eq!((&after["design"], &after["shell"]), (&designed()["design"], &designed()), "the finished conversion lost the look");
}

#[cfg(not(test))]
fn main() {
    a_converted_building_keeps_its_design();
    a_building_of_the_town_stands_as_it_did();
    no_figure_reads_the_look();
    another_firms_conversion_keeps_them_too();
    a_stalled_conversion_the_player_finishes_keeps_them();
}
