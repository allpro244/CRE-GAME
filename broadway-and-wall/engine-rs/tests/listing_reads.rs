//! Compare complete wire states in fresh native processes. Each process owns
//! one immutable thread budget and starts with cold engine caches.
//! cargo test --profile typed --features typed-state --test listing_reads
#![cfg(all(feature = "typed-state", not(target_arch = "wasm32")))]

use std::io::{Read, Write};
use std::process::Command;

fn gz(bytes: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(bytes)
        .read_to_string(&mut s)
        .unwrap();
    s
}

fn play() {
    let parcels = gz(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&parcels).parse::<usize>().unwrap() > 0);
    let adj = gz(include_bytes!("../regress/town0.adjacency.json.gz"));
    assert!(!engine_rs::adjacency_load(&adj).starts_with("error"));
    let mut state = gz(include_bytes!(
        "../regress/conserve-550991-m120.state.json.gz"
    ));
    for _ in 0..2 {
        assert_eq!(engine_rs::state_hold(&state), "");
        let run = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        let report: serde_json::Value = serde_json::from_str(&run).unwrap();
        assert_eq!(report.get("at"), Some(&serde_json::Value::Null));
        state = engine_rs::state_held();
        assert!(state.starts_with('{'));
        // NUL cannot occur literally inside JSON. Exclude test harness output.
        let mut out = std::io::stdout().lock();
        out.write_all(&[0]).unwrap();
        out.write_all(state.as_bytes()).unwrap();
        out.write_all(&[0]).unwrap();
    }
}

fn replay(lanes: usize) -> Vec<Vec<u8>> {
    let result = Command::new(std::env::current_exe().unwrap())
        .args(["--exact", "listing_months", "--nocapture"])
        .env("BW_LISTING_THREADS", lanes.to_string())
        .env("BW_LISTING_TEST_CHILD", "1")
        .output()
        .unwrap();
    assert!(
        result.status.success(),
        "{}",
        String::from_utf8_lossy(&result.stderr)
    );
    let parts: Vec<_> = result.stdout.split(|&b| b == 0).collect();
    assert_eq!(parts.len(), 5);
    vec![parts[1].to_vec(), parts[3].to_vec()]
}

#[cfg_attr(test, test)]
fn listing_months() {
    if std::env::var_os("BW_LISTING_TEST_CHILD").is_some() {
        return play();
    }
    let serial = replay(1);
    for lanes in [2, 4, 8] {
        for (i, (a, b)) in serial.iter().zip(replay(lanes)).enumerate() {
            assert!(*a == b, "month {} differs at cap {lanes}", 121 + i);
        }
    }
}

#[cfg(not(test))]
fn main() {
    listing_months();
}
