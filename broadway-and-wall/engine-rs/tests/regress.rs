//! RUST'S OWN REGRESSION GAMES (TS_RETIRE_PLAN.md step 4): each saved state in regress/ is played one month, as the
//! desktop app plays it (parcels_load, adjacency_load, state_hold, month_run_held with the Month click's prologue,
//! state_held), and the text it ends on must be the one recorded in regress/expected.json, byte for byte. No
//! TypeScript is involved. A difference is a bug until a change is named that was meant to move the months: then record
//! them again with that name (tools/regress-record.mjs).
//!
//!   cargo test --release --features typed-state --test regress
#![cfg(feature = "typed-state")]

use std::io::Read;
use std::path::PathBuf;

fn dir() -> PathBuf { PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("regress") }

fn gz(name: &str) -> String {
    let f = std::fs::File::open(dir().join(name)).unwrap_or_else(|e| panic!("regress/{name}: {e}"));
    let mut s = String::new();
    flate2::read::GzDecoder::new(f).read_to_string(&mut s).unwrap_or_else(|e| panic!("regress/{name}: {e}"));
    s
}

/// FNV-1a 64 of the text's bytes (tools/regress-record.mjs computes the same).
fn fnv(text: &str) -> String {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in text.bytes() { h ^= b as u64; h = h.wrapping_mul(0x100000001b3); }
    format!("{h:016x}")
}

fn ok(r: String, what: &str) -> String {
    assert!(!r.starts_with("error"), "{what}: {}", &r[..r.len().min(300)]);
    r
}

#[cfg_attr(test, test)]
fn saved_months_play_the_same() {
    let expected: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(dir().join("expected.json")).unwrap()).unwrap();
    let games = expected.as_object().unwrap();
    assert!(!games.is_empty(), "regress/expected.json lists no games");
    let mut bad = Vec::new();
    for (name, want) in games {
        ok(engine_rs::parcels_load(&gz(want["parcels"].as_str().unwrap())), "parcels_load");
        ok(engine_rs::adjacency_load(&gz(want["adjacency"].as_str().unwrap())), "adjacency_load");
        let held = engine_rs::state_hold(&gz(&format!("{name}.state.json.gz")));
        assert!(held.is_empty(), "{name}: state_hold: {held}");
        let run: serde_json::Value = serde_json::from_str(&ok(engine_rs::month_run_held(r#"{"prologue":true}"#, 0), "month_run_held")).unwrap();
        assert!(run["at"].is_null(), "{name}: the runner stops at entry {}", run["at"]);
        let out = ok(engine_rs::state_held(), "state_held");
        let got = fnv(&out);
        if let Some(dir) = std::env::var_os("BW_REPLAY_DIR") {
            assert!(name.chars().all(|c| c.is_ascii_alphanumeric() || "-_".contains(c)));
            std::fs::write(PathBuf::from(dir).join(format!("{name}.json")), out.as_bytes()).unwrap();
        }
        let o: serde_json::Value = serde_json::from_str(&out).unwrap();
        let line = format!("{name}: month {} cash {} fnv {got}", o["month"], o["cash"]);
        if got != want["fnv"].as_str().unwrap() {
            bad.push(format!("{line}, recorded month {} cash {} fnv {}", want["month"], want["cash"], want["fnv"]));
        } else {
            println!("{line}");
        }
    }
    assert!(bad.is_empty(), "a saved month plays differently:\n  {}", bad.join("\n  "));
}


// A low-memory runner can link this same test to the already compiled
// panic=abort desktop library, without a second unwind build of the engine.
#[cfg(not(test))]
fn main() { saved_months_play_the_same(); }
