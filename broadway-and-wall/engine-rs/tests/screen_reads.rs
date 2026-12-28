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

/// The asking rent's dial says who would sign at the rent on it: the same answer as once that rent is set.
#[cfg_attr(test, test)]
fn the_outlook_at_a_draft_rent_is_the_one_after_setting_it() {
    let mut game = hold();
    for (_, h) in game["holdings"].as_object_mut().unwrap() { h["tenants"] = json!([]); }
    assert_eq!(engine_rs::state_hold(&game.to_string()), "");
    let (mut told, mut moved) = (0, 0);
    let owned: Vec<String> = game["holdings"].as_object().unwrap().keys().cloned().collect();
    for b in &owned {
        for u in ["office", "retail", "industrial"] {
            assert_eq!(engine_rs::state_hold(&game.to_string()), "");
            let was = read("leaseOutlook", json!([b, u]));
            if was.is_null() { continue; }
            let set = engine_rs::iface_call("setStance", &json!([b, -10]).to_string(), false);
            let after: Value = serde_json::from_str(set.rsplit('\u{1}').next().unwrap()).unwrap();
            assert_eq!(engine_rs::state_hold(&after.to_string()), "");
            let real = read("leaseOutlook", json!([b, u]));
            assert_eq!(engine_rs::state_hold(&game.to_string()), "");
            let draft = read("leaseOutlook", json!({ "over": { "holdings": { b.as_str(): after["holdings"][b] } }, "args": [b, u, null, b] }));
            assert_eq!(draft, real, "{b} {u}");
            told += 1;
            if real["would"] != was["would"] { moved += 1; }
        }
    }
    assert!(told > 0 && moved > 0, "{told} spaces read, {moved} moved by the rent");
}

/// A renewal letter names what the tenant's leaving will cost; the month it leaves, that is what is paid.
#[cfg_attr(test, test)]
fn a_tenants_leaving_costs_what_its_letter_said() {
    let mut game = hold();
    let m = game["month"].as_f64().unwrap();
    let mut said = Vec::new();
    for (b, h) in game["holdings"].as_object_mut().unwrap() {
        let Some(ts) = h["tenants"].as_array_mut().filter(|t| !t.is_empty()) else { continue };
        ts[0]["endM"] = json!(m + 1.0);
        ts[0]["nonRenewM"] = json!(m);
        said.push(b.clone());
    }
    game["cash"] = json!(5e7);
    game["lois"] = json!([]);
    assert_eq!(engine_rs::state_hold(&game.to_string()), "");
    let quotes: Vec<f64> = said.iter().map(|b| read("moveOutCost", json!([b, 0])).as_f64().unwrap()).collect();
    assert!(quotes.iter().any(|q| *q > 1_000.0), "{quotes:?}");
    let run = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
    assert!(!run.starts_with("error"), "{}", &run[..run.len().min(300)]);
    let after: Value = serde_json::from_str(&engine_rs::state_held()).unwrap();
    let paid: Vec<f64> = after["news"].as_array().unwrap().iter().filter_map(|n| {
        let t = n["text"].as_str()?.strip_prefix("Lease expiry")?;
        t.split('$').nth(1)?.split("K make-ready").next()?.parse().ok()
    }).collect();
    assert_eq!(paid.len(), said.len());
    let (q, p) = (quotes.iter().sum::<f64>() / 1000.0, paid.iter().sum::<f64>());
    assert!((q - p).abs() <= 0.5 * paid.len() as f64 + 0.02 * q, "said ${q}K, paid ${p}K");

    // a partner in the building pays its share of it
    game["holdings"][&said[0]]["jv"] = json!({ "partner": "A trust", "share": 0.6, "sinceM": 0, "price": 1e5 });
    assert_eq!(engine_rs::state_hold(&game.to_string()), "");
    let yours = read("moveOutCost", json!([said[0], 0])).as_f64().unwrap();
    assert!((yours - 0.4 * quotes[0]).abs() <= 1.0, "{yours} of {}", quotes[0]);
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

