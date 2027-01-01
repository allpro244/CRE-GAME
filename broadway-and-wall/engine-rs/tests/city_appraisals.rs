//! THE CITY'S APPRAISALS ARE JANUARY'S (month/cityappr.rs; owner, 2026-12-28: "Apprasials for the city are supposed to
//! happen once a year, for example looking at vacant land it changes every month"). Every lot and building nothing was
//! done to reads the same dollar for eleven months, and January strikes them all again.
#![cfg(feature = "typed-state")]
use engine_rs::month::{cityappr, lots};
use engine_rs::state::types::GameState;
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::collections::BTreeMap;

fn inflate(b: &[u8]) -> String {
    use std::io::Read;
    let mut s = String::new();
    flate2::read::GzDecoder::new(b).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { engine_rs::month::with_held(|s| Ok(f(s))).unwrap() }
fn ask(name: &str, args: Value) -> Value {
    let r = engine_rs::iface_call(name, &args.to_string(), true);
    assert!(!r.starts_with("error"), "{name}: {r}");
    serde_json::from_str(r.rsplit('\u{1}').next().unwrap()).unwrap_or(Value::Null)
}
fn month() { let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0); assert!(!r.starts_with("error"), "{r}"); }
/// The town at its twelfth month, a January, saved before these figures were kept.
fn town() {
    assert!(!engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).starts_with("error"));
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m012.state.json.gz"))), "");
}
/// A lot's price a foot, times its feet, is the middle of its appraised range, on every page.
#[cfg_attr(test, test)]
fn a_lots_price_a_foot_is_its_appraisal() {
    town();
    let lots: Vec<(String, f64)> = look(|s| lots::with_parcels(|p| { let mut snap = lots::TownSnap::new(s, p); p.0.iter().filter_map(|(b, _)| lots::resolve_rec(p, s, &mut snap, b))
        .filter(|r| r.bldgArea.0 == 0.0 && r.lotArea.0 > 0.0 && s.holdings.get(&r.bbl).is_none() && !s.cityJobs.iter().flatten().any(|j| j.bbl == r.bbl)).map(|r| (r.bbl.clone(), r.lotArea.0)).collect() }));
    assert!(lots.len() > 50, "{}", lots.len());
    let mut priced = 0;
    // (and the one the map's Value view colours it by)
    let on_map = ask("lensValues", json!(["value"]));
    for (b, feet) in lots {
        let a = ask("cityAppraisal", json!([b]));
        let mid = ask("appraise", json!([b, a["v"]]))["mid"].as_f64().unwrap();
        assert_eq!(on_map[&b].as_f64().unwrap().round(), mid.round(), "{b} on the map");
        assert!((a["land"].as_f64().unwrap() * feet - mid).abs() < 2.0 + mid * 1e-5, "{b}: {a} on {feet} sf, {mid}");
        // and the building it was priced on, struck the same day, is the one landRead has (landRead: today, which is that day)
        let now = ask("landRead", json!([b]));
        if now["scheme"].is_null() { continue; }
        assert_eq!(a["use"], now["scheme"]["use"], "{b}");
        let far = now["scheme"]["usable"].as_f64().unwrap();
        assert!((a["usable"].as_f64().unwrap() / far - 1.0).abs() < 1e-3, "{b}: {a}, {far}");
        priced += 1;
    }
    assert!(priced > 20, "{priced} priced on a building");
}
/// Each property's figure as a page asks for it, by what it is: its value and its land a foot. The player's own are left out.
fn shown() -> BTreeMap<String, (u64, u64, f64, u64)> {
    let keys: Vec<(String, f64)> = look(|s| lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        p.0.iter().filter(|(b, _)| s.holdings.get(b).is_none()).filter_map(|(b, _)| Some((b.clone(), cityappr::of(s, p, &lots::resolve_rec(p, s, &mut snap, b)?).k.0))).collect()
    }));
    keys.into_iter().map(|(b, k)| {
        let a = ask("cityAppraisal", json!([b]));
        let n = |x: &str| a[x].as_f64().unwrap_or_else(|| panic!("{b} {x}: {a}"));
        (b.clone(), (n("v").to_bits(), n("land").to_bits(), n("m"), k.to_bits()))
    }).collect()
}

#[cfg_attr(test, test)]
fn a_figure_stands_until_january() {
    town();
    let start = shown();
    let (mut same, mut changed) = (0, 0);
    for _ in 0..11 {
        month();
        let m = look(|s| s.month.0);
        for (b, now) in shown() {
            let Some(was) = start.get(&b) else { continue };
            if now.3 == was.3 { assert_eq!(now, *was, "{b} in month {m}: nothing was done to it"); same += 1; }
            else { assert!(now.2 > was.2 && now.2 <= m, "{b}: appraised again the month it changed, not {}", now.2); changed += 1; }
        }
        // what a lender or a bidder reads is the day's market, and it moves
        if m == 23.0 {
            let moved = start.iter().take(400).filter(|(b, w)| ask("marketAppraisal", json!([b])).as_f64().unwrap() != f64::from_bits(w.0)).count();
            assert!(moved > 200, "today's market moved {moved} of 400");
        }
    }
    assert!(same > 5_000 && changed > 0, "{same} the same, {changed} changed");
    month();
    let jan = shown();
    assert!(jan.values().all(|a| a.2 == 24.0), "January appraises every property");
    let moved = jan.iter().filter(|(b, a)| start.get(*b).is_some_and(|w| w.3 == a.3 && w.0 != a.0)).count();
    assert!(moved * 10 > jan.len() * 8, "{moved} of {} moved in January", jan.len());
}

#[cfg_attr(test, test)]
fn what_is_done_to_a_property_is_appraised_that_day_and_once() {
    town();
    month();
    // a building torn down, by nobody in particular
    let b = look(|s| lots::with_parcels(|p| p.0.iter().find(|(b, r)| r.bldgArea.0 > 5_000.0 && s.built.get(b).is_none() && s.holdings.get(b).is_none()).unwrap().0.clone()));
    let was = ask("cityAppraisal", json!([b]));
    look(|s| {
        let mut x: engine_rs::state::types::BuiltOverride = serde_json::from_value(json!({ "class": "land", "bldgArea": 0, "floors": 0, "yearBuilt": 0 })).unwrap();
        x.bldgArea = JsNum(0.0);
        s.built.set(&b, x);
        engine_rs::month::heldviews::new_hold();
    });
    let that_day = ask("cityAppraisal", json!([b]));
    assert_ne!(was["v"], that_day["v"]);
    assert_eq!(that_day["m"], json!(13.0));
    for _ in 0..3 { month(); assert_eq!(ask("cityAppraisal", json!([b])), that_day); }
}

#[cfg_attr(test, test)]
fn a_landmark_is_appraised_that_day() {
    town();
    month();
    // a deed of yours, appraised in January, made a landmark in the year: its value on your books stands, the city's is struck
    let (own, was) = look(|s| lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        let b = s.holdings.0.iter().find(|(b, h)| h.yrApprY.is_some_and(|y| y.0 == 1.0) && h.yrApprM.is_none() && h.boughtM.0 < 12.0 && p.get(b).is_some()).expect("a deed of yours").0.clone();
        let a = cityappr::of(s, p, &lots::resolve_rec(p, s, &mut snap, &b).unwrap());
        let (shown, books) = (engine_rs::month::screens::appraise(&b, a.v.0).1, s.holdings.get(&b).unwrap().yrApprV.unwrap().0);
        assert!((shown - books).abs() <= 1.0, "January's figure is your books': {shown} and {books}");
        (b, a)
    }));
    let land = look(|s| lots::with_parcels(|p| p.0.iter().find(|(b, r)| r.bldgArea.0 == 0.0 && r.lotArea.0 > 3_000.0 && s.built.get(b).is_none() && s.holdings.get(b).is_none()).unwrap().0.clone()));
    let bare = ask("cityAppraisal", json!([land]));
    look(|s| {
        s.landmarks.get_or_insert_with(Default::default).set(&own, JsNum(13.0));
        engine_rs::month::heldviews::new_hold();
    });
    let now = look(|s| lots::with_parcels(|p| cityappr::of(s, p, &lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), &own).unwrap())));
    assert_eq!(now.m.0, 13.0);
    assert_ne!(now.k, was.k);
    assert_eq!(ask("cityAppraisal", json!([land])), bare, "the lot down the street is untouched");
}

/// A bare lot's property tax is on January's appraisal: the same all year, whatever its land does.
#[cfg_attr(test, test)]
fn a_lots_tax_is_the_same_all_year() {
    town();
    month();
    let bare = look(|s| lots::with_parcels(|p| { let mut snap = lots::TownSnap::new(s, p); p.0.iter().filter_map(|(b, _)| lots::resolve_rec(p, s, &mut snap, b))
        .filter(|r| r.bldgArea.0 == 0.0 && r.lotArea.0 > 0.0 && s.holdings.get(&r.bbl).is_none()).map(|r| (r.bbl.clone(), r.lotArea.0)).take(240).collect::<Vec<_>>() }));
    let rate = |b: &str, feet: f64| {
        let carry = ask("lotStatementYr", json!([b])).get("carry").unwrap().as_f64().unwrap();
        // less the insurance, a thousandth of the day's price
        let now = ask("landPsfNow", json!([b])).as_f64().unwrap() * feet;
        (carry - now * 0.001, now)
    };
    let was: Vec<_> = bare.iter().map(|(b, f)| (rate(b, *f), ask("cityAppraisal", json!([b])))).collect();
    let mult = look(|s| engine_rs::month::value::tax_rate(&s.econ));
    for ((b, f), ((tax, _), a)) in bare.iter().zip(&was) { assert!((tax - a["land"].as_f64().unwrap() * f * mult).abs() < 1.0, "{b}: {tax}, {a}"); }
    for _ in 0..6 { month(); }
    let later = look(|s| engine_rs::month::value::tax_rate(&s.econ));
    let (mut same, mut moved) = (0, 0);
    for ((b, f), ((tax, land), a)) in bare.iter().zip(&was) {
        if ask("cityAppraisal", json!([b])) != *a || ask("lotStatementYr", json!([b])).is_null() { continue; }
        let (t, l) = rate(b, *f);
        assert!((t / later - tax / mult).abs() < 1.0 + tax / mult * 1e-9, "{b}: taxed on {} then, {} now", tax / mult, t / later);
        same += 1;
        if (l / land - 1.0).abs() > 0.01 { moved += 1; }
    }
    assert!(same > 30 && moved > 10, "{same} taxed the same, {moved} of them on land that moved");
}
