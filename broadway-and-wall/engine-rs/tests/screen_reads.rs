//! Figures a screen prints beside a button must be what pressing it does: played on a saved month.
#![cfg(feature = "typed-state")]

use serde_json::{json, Value};
use std::io::Read;

fn inflate(bytes: &[u8]) -> String {
    let mut text = String::new();
    flate2::read::GzDecoder::new(bytes).read_to_string(&mut text).unwrap();
    text
}

fn hold() -> Value {
    assert!(!engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).starts_with("error"));
    let state = inflate(include_bytes!("../regress/conserve-550991-m012.state.json.gz"));
    assert_eq!(engine_rs::state_hold(&state), "");
    serde_json::from_str(&state).unwrap()
}

fn read(name: &str, args: Value) -> Value {
    let out = engine_rs::iface_call(name, &args.to_string(), true);
    assert!(!out.starts_with("error"), "{name}: {out}");
    serde_json::from_str(out.split_once('\u{1}').unwrap().1).unwrap()
}

/// A building's page asks who may take its empty space, and their shopping marks a trade it has not met yet. The mark is a
/// month's to make: made by a screen, it stayed in the game the page's engine held.
#[cfg_attr(test, test)]
fn looking_at_a_building_changes_nothing() {
    let mut game = hold();
    game["econ"]["revAnchor"].as_object_mut().unwrap().remove("prod");
    for (_, h) in game["holdings"].as_object_mut().unwrap() { h["tenants"] = json!([]); }   // (space to let is what is asked about)
    assert_eq!(engine_rs::state_hold(&game.to_string()), "");
    let was = engine_rs::state_held();
    let mut told = 0;
    for (b, _) in game["holdings"].as_object().unwrap() {
        for u in ["office", "retail", "industrial"] { if !read("leaseOutlook", json!([b, u])).is_null() { told += 1; } }
    }
    assert!(told > 0, "no space to let has an outlook");
    assert!(engine_rs::state_held() == was, "the game changed as it was looked at");
}

#[cfg_attr(test, test)]
fn screens_print_what_the_buttons_do() {
    let before = hold();
    let owned: Vec<String> = before["holdings"].as_object().unwrap().keys().cloned().collect();
    assert_eq!(owned.len(), 3);
    let near = |a: f64, b: f64, what: &str| assert!((a - b).abs() <= 1.0, "{what}: {a} against {b}");

    for b in &owned {
        // what a sale leaves in cash is the price's parts less the deposits and bills it settles
        let p = read("saleProceedsToSeller", json!([b, 3_000_000.0]));
        let cash = read("sellerCashAtClose", json!([b, 3_000_000.0])).as_f64().unwrap();
        let part = |k: &str| p[k].as_f64().unwrap();
        // the tax is put off when the sale closes into an exchange, else it is paid here
        let left = part("toSeller") - part("investors") - part("deposits") - part("bills");
        assert!((cash - left).abs() <= 1.0 || (cash - left + part("tax")).abs() <= 1.0, "the sale: {cash} against {left}, tax {}", part("tax"));
        let held: f64 = before["holdings"][b]["tenants"].as_array().unwrap().iter().filter_map(|t| t["deposit"].as_f64()).sum();
        near(part("deposits"), held, "the deposits");
    }

    // the steps under a building's value add up to today's value, what recent buyers paid included
    let mut today = before.clone();
    for b in &owned {
        let h = today["holdings"][b].as_object_mut().unwrap();
        h.remove("yrApprY");   // January's appraisal, and the price paid before the first one, stand in for it otherwise
        h.insert("costBasis".into(), json!(0));
    }
    assert_eq!(engine_rs::state_hold(&today.to_string()), "");
    let mut explained = 0;
    for b in &owned {
        let bridge = read("valueBridge", json!([b]));
        let Some(steps) = bridge["steps"].as_array() else { continue };
        near(steps.iter().map(|s| s["v"].as_f64().unwrap()).sum(), bridge["total"].as_f64().unwrap(), "the steps");
        near(bridge["mark"].as_f64().unwrap(), read("ownedHoldingValue", json!([b])).as_f64().unwrap(), "the value they explain");
        explained += 1;
    }
    assert!(explained > 0);

    // emptying a building takes the total its button prints
    let b = owned.iter().find(|b| before["holdings"][*b]["tenants"].as_array().unwrap().iter().any(|t| t["deposit"].as_f64().unwrap_or(0.0) > 0.0)).unwrap();
    let mut rich = before.clone();
    rich["cash"] = json!(5e7);
    assert_eq!(engine_rs::state_hold(&rich.to_string()), "");
    let quote = read("buyoutQuote", json!([b]));
    let out = engine_rs::iface_call("buyOutTenants", &json!([b]).to_string(), false);
    let (answer, after) = (out.split('\u{1}').next().unwrap(), out.rsplit('\u{1}').next().unwrap());
    assert!(!answer.contains("\"err\""), "{answer}");
    let after: Value = serde_json::from_str(after).unwrap();
    near(5e7 - after["cash"].as_f64().unwrap(), quote["total"].as_f64().unwrap(), "the buyout");
    assert!(after["holdings"][b]["tenants"].as_array().unwrap().is_empty());
}

