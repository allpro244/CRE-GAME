//! The black swans are off (blackswans.rs BLACK_SWANS_OFF): one a save was carrying ends in a month, prices are let
//! down slowly, and no new one starts.
#![cfg(feature = "typed-state")]

use serde_json::Value;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn held() -> Value { serde_json::from_str(&engine_rs::state_held()).unwrap() }
fn month() {
    let run: Value = serde_json::from_str(&engine_rs::month_run_held(r#"{"prologue":true}"#, 0)).unwrap();
    assert!(run["at"].is_null(), "the runner stops at entry {}", run["at"]);
}
fn swan_cards(s: &Value) -> usize { s["alerts"].as_array().map_or(0, |l| l.iter().filter(|a| a["kind"] == "swan").count()) }

#[cfg_attr(test, test)]
fn no_swan_runs_or_starts() {
    assert!(!engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).starts_with("error"));
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    // an employer about to come, set by hand: this town's costs win none when one is forced
    let mut s: Value = serde_json::from_str(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))).unwrap();
    s["econ"]["anchors"] = serde_json::json!([{ "id": 1, "name": "Corvane Systems", "sector": "tech", "pole": 0, "state": "coming", "m0": 110, "gain": 0.02,
        "jump": 0.05, "leftM": 36, "pullM": 0.0005, "costAt": 0, "breakM": 130 }]);
    assert_eq!(engine_rs::state_hold(&s.to_string()), "");
    for k in ["forceSwanEmbargo", "forceSwanArrivals", "forceSwanWave", "forceSwanPanic", "forceSwanNation"] {
        let r = engine_rs::state_step_held(k);
        assert!(!r.starts_with("error"), "{k}: {r}");
    }
    let s = held();
    for k in ["arrivals", "capWave", "panic", "anchors", "natSwans", "natSw"] { assert!(!s["econ"][k].is_null(), "{k} was not forced: the test reads nothing"); }
    assert!(swan_cards(&s) > 0);
    let landed = s["econ"]["blackSwans"].as_array().unwrap().iter().filter(|w| w["kind"] != "fiscal").count();

    for i in 1..=48 {
        month();
        let s = held();
        let e = &s["econ"];
        for k in ["arrivals", "bsArrivals", "embargo", "panic", "campus", "anchors", "natSwans", "natSw", "swanSec", "swanSpace"] { assert!(e[k].is_null(), "month {i}: {k} is {}", e[k]); }
        assert!(s["economy"]["swanInd"].is_null(), "month {i}: a trade still carries a swan's level");
        assert_eq!(swan_cards(&s), 0, "month {i}: a swan card is up");
        // the money that came stays as firms, and its hold on prices only ever shrinks
        assert!(e["capWave"].is_null() || e["capWave"]["phase"] == "fade", "month {i}: {}", e["capWave"]);
        assert!(s["rivals"].as_array().unwrap().iter().all(|r| r["homeBy"].is_null()), "month {i}: a fund was called home");
        let now = e["blackSwans"].as_array().map_or(0, |l| l.iter().filter(|w| w["kind"] != "fiscal").count());
        assert!(now <= landed, "month {i}: a swan started");
    }
    let e = &held()["econ"];
    assert!(e["capWave"].is_null() && e["capitalWave"].as_f64().unwrap_or(0.0) == 0.0, "the wave has not faded: {} {}", e["capWave"], e["capitalWave"]);
}

#[cfg(not(test))]
fn main() {
    no_swan_runs_or_starts();
}
