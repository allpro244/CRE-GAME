//! What the Build desk and the pages beside it say to build: the wait for the city is in the plan, the building named best is
//! the one that pays an owner best today, and a conversion can be studied before the building is cleared for it.
#![cfg(feature = "typed-state")]

use engine_rs::actions::{dev, valuereads};
use engine_rs::month::{lots, with_held};
use engine_rs::state::types::GameState;
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn town() { town_at(include_bytes!("../regress/conserve-550991-m120.state.json.gz")) }
fn town_at(state: &[u8]) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(state)), "");
    look(|s| s.cash = JsNum(1e8));
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn ask(name: &str, args: Value) -> Value {
    look(|s| dev::run(name, s, args.as_array().unwrap()).or_else(|| valuereads::run(name, s, args.as_array().unwrap())).unwrap().ret.unwrap_or(Value::Null))
}
fn bare_lots() -> Vec<String> {
    lots::with_parcels(|p| p.0.iter().filter(|(_, r)| !(r.bldgArea.0 > 0.0) && r.lotArea.0 > 4000.0).map(|(b, _)| b.clone()).collect())
}

/// A lot bought today is carried through the city's 19 months and the building's, not the building's alone.
#[cfg_attr(test, test)]
fn the_land_is_carried_while_the_city_answers() {
    town();
    let mut seen = 0;
    for b in bare_lots() {
        let plan = |custom: Value| ask("planDevelopment", json!([b, "multifamily", 3, 0.6, "gmp", null, custom, "Construction desk", 0.5, 1_000_000.0]));
        let (now, later) = (plan(json!({})), plan(json!({ "leadM": 19 })));
        let Some(carry) = now["landCarry"].as_f64() else { continue };
        let (months, waited) = (now["months"].as_f64().unwrap(), later["landCarry"].as_f64().unwrap());
        // the same yearly rate, for 19 months more
        let want = ((1.0 + carry / 1e6).powf((months + 19.0) / months) - 1.0) * 1e6;
        assert!((waited - want).abs() < 5.0, "{b}: {months} months cost {carry}, with 19 more {waited}, not {want}");
        assert_eq!(now["hardCost"], later["hardCost"]);
        seen += 1;
        if seen == 20 { break; }
    }
    assert!(seen > 0, "no lot to plan on");
}

/// `best` is the use whose bid for the land is highest before the discount for the lots built ahead of it; the price keeps its own.
#[cfg_attr(test, test)]
fn the_best_building_waits_behind_nobody() {
    let (mut lots, mut other) = (0, 0);
    for state in [&include_bytes!("../regress/conserve-550991-m239.state.json.gz")[..], &include_bytes!("../regress/conserve-550991-m120.state.json.gz")[..]] {
        town_at(state);
        // a long line of lots for flats ahead of every one of these: the price of the land falls, what pays best here does not
        for line in [false, true] {
            if line { look(|s| {
                let q = s.econ.landQueue.as_mut().unwrap().get_mut("multifamily").unwrap();
                for a in q.ahead.iter_mut() { a.0 += 20.0 * q.absYr.0; }
            }); }
            for b in bare_lots() {
                let read = ask("landRead", json!([b]));
                let Some(all) = read["scheme"]["all"].as_array() else { continue };
                let bid = |x: &Value| x["psf"].as_f64().unwrap() / x["scheme"]["work"]["queue"].as_f64().unwrap_or(f64::NAN);
                let top = all.iter().filter(|x| bid(x) > 0.0).max_by(|x, y| bid(x).total_cmp(&bid(y))).unwrap();
                assert_eq!(read["best"]["use"], top["use"], "{b}");
                assert_eq!(read["best"]["floors"], top["scheme"]["floors"], "{b}");
                lots += 1;
                if read["best"]["use"] != read["scheme"]["use"] { other += 1; }
            }
        }
    }
    println!("{lots} lots, {other} priced on another use");
    assert!(other > 0, "the line of lots turned no price: nothing was tested");
}

/// A loan and tenants stop a conversion from starting, not from being worked out.
#[cfg_attr(test, test)]
fn a_let_building_has_a_conversion_study() {
    town_at(include_bytes!("../regress/conserve-550991-m012.state.json.gz"));
    let held: Vec<String> = look(|s| s.holdings.0.iter().map(|(b, _)| b.clone()).collect());
    let mut seen = 0;
    for b in held {
        let el = ask("adaptiveReuseEligibility", json!([b]));
        let whys: Vec<&str> = el["whys"].as_array().unwrap().iter().map(|w| w["key"].as_str().unwrap()).collect();
        let plan = ask("planAdaptiveReuse", json!([b, "multifamily"]));
        if whys.contains(&"never") { assert!(plan.is_null(), "{b}: a study of what can never be"); continue; }
        if whys.is_empty() { continue; }
        assert!(plan["costTotal"].as_f64().unwrap() > 0.0, "{b}: no study, only {whys:?}");
        seen += 1;
    }
    println!("{seen} studied");
    assert!(seen > 0, "nothing of the player's is let or in debt");
}

/// A building lets whole spaces: one space is let when it is let, not three times later, and the rent lost while it stands
/// empty is the same as it was.
#[cfg_attr(test, test)]
fn a_shop_of_one_space_lets_once() {
    use engine_rs::month::devplan::let_by;
    let near = |a: f64, b: f64| assert!((a - b).abs() < 1e-3, "{a}, not {b}");
    let one = let_by(1.0);
    near(one.mean, 1.0);
    near(one.lo, (4.0f64 / 3.0).ln());
    near(one.hi, 4.0f64.ln());
    near(let_by(2.0).mean, 1.5);
    assert!((let_by(400.0).mean - 3.0).abs() < 0.05 && let_by(0.2) == one && let_by(5000.0).mean == 3.0);
    for n in 1..400 { let x = let_by(n as f64); assert!(x.lo < x.mean && x.mean < x.hi, "{x:?}"); }

    town();
    let mut small = 0;
    for b in bare_lots() {
        let mut plan = ask("planDevelopment", json!([b, "retail", 1, 0.6, "gmp", null, {}, "Construction desk", 0.5]));
        let (Some(tau), Some(mean)) = (plan["leaseUpTauM"].as_f64(), plan["letBy"]["mean"].as_f64()) else { continue };
        if mean >= 2.5 { continue; }
        let lost = |plan: &Value, m: f64| look(|s| engine_rs::actions::study::run("yourProForma", s, &[plan.clone(), json!({ "rent": { "retail": 20.0 }, "leaseUpM": m, "cap": 6.0 })])).unwrap().ret.unwrap()["forgone"].as_f64().unwrap();
        let now = lost(&plan, tau * mean);
        plan.as_object_mut().unwrap().remove("letBy");
        assert!((now - lost(&plan, tau * 3.0)).abs() < 1.0, "{b}: the rent lost moved");
        small += 1;
    }
    assert!(small > 0, "no small shop to plan");
}
