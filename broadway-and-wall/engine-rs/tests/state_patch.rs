//! ONLY WHAT CHANGED CROSSES (src/state/patch.rs), ON SAVED GAMES: a state moved on by its changed fields must be, byte
//! for byte, the state that crossing whole gives; an action answered with the fields it changed must leave what the
//! whole answer leaves; and a state lent from one engine thread to another must arrive as it was.
//!
//!   cargo test --release --features typed-state --test state_patch
#![cfg(feature = "typed-state")]

use engine_rs::{month::{self, with_held}, state::{patch, types::GameState, JsNum}};
use std::io::Read;

fn gz(name: &str) -> String {
    let f = std::fs::File::open(std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("regress").join(name)).unwrap();
    let mut s = String::new();
    flate2::read::GzDecoder::new(f).read_to_string(&mut s).unwrap();
    s
}
const SAVES: [&str; 5] = ["m000", "m012", "m060", "m120", "m239"];
fn save(m: &str) -> String { gz(&format!("conserve-550991-{m}.state.json.gz")) }
fn town() {
    assert!(!engine_rs::parcels_load(&gz("town0.parcels-6a0d2a4c.json.gz")).starts_with("error"));
    assert!(!engine_rs::adjacency_load(&gz("town0.adjacency.json.gz")).starts_with("error"));
}
fn hold(text: &str) { assert_eq!(engine_rs::state_hold(text), ""); }
/// The engine keeps one lent state: the tests that lend take turns.
fn one_lender() -> std::sync::MutexGuard<'static, ()> {
    static ONE: std::sync::Mutex<()> = std::sync::Mutex::new(());
    ONE.lock().unwrap_or_else(|e| e.into_inner())
}
fn copy() -> GameState { with_held(|s| Ok(s.clone())).unwrap() }
/// A patch names the fields that differ and no other: each value it sets is the new one, and all it leaves out is as it was.
fn only_what_changed(p: &str, was: &str, now: &str) {
    let [p, was, now]: [serde_json::Value; 3] = [p, was, now].map(|t| serde_json::from_str(t).unwrap());
    let same = |p: &serde_json::Value, was: &serde_json::Value, now: &serde_json::Value, apart: &str| {
        assert_eq!(p["keys"].as_array().unwrap().len(), now.as_object().unwrap().len());
        for (k, v) in now.as_object().unwrap() {
            if k == apart { continue; }
            assert_eq!(p["set"].get(k), (was.get(k) != Some(v)).then_some(v), "{k}");
        }
    };
    same(&p, &was, &now, "econ");
    if was["econ"] == now["econ"] { assert!(p.get("in").is_none()) } else { same(&p["in"]["econ"], &was["econ"], &now["econ"], "") }
}

#[cfg_attr(test, test)]
fn a_patch_is_the_whole_state() {
    town();
    let all: Vec<(String, String, GameState)> = SAVES.iter().map(|m| { let t = save(m); hold(&t); (t, engine_rs::state_held(), copy()) }).collect();
    let (mut moved, mut inside) = (std::collections::BTreeSet::new(), std::collections::BTreeSet::new());
    for (i, (from, was, a)) in all.iter().enumerate() {
        for (j, (_, want, b)) in all.iter().enumerate() {
            hold(from);
            let Some(p) = patch::between(a, b).unwrap() else { assert_eq!(i, j); continue };
            assert_ne!(i, j);
            only_what_changed(&p, was, want);
            assert_eq!(engine_rs::state_patch(&p), "", "{} to {}", SAVES[i], SAVES[j]);
            assert!(engine_rs::state_held() == *want, "{} to {}: not the state itself", SAVES[i], SAVES[j]);
            let p: serde_json::Value = serde_json::from_str(&p).unwrap();
            assert!(p["set"].get("econ").is_none(), "the economy crossed whole");
            for k in p["set"].as_object().unwrap().keys() { moved.insert(k.clone()); }
            for k in p["in"]["econ"]["set"].as_object().unwrap().keys() { inside.insert(k.clone()); }
        }
    }
    println!("{} fields carried by a patch, and {} of the economy's", moved.len(), inside.len());
    assert!(inside.len() > 100, "the saves' economies differ in only {} fields", inside.len());
    assert!(moved.len() > 100, "the saves differ in only {} fields", moved.len());
}

/// The page keeps its answers when only a star or the buy box changed (src/iface/runtime.ts MARKS), all but the reads
/// that look at those two fields. A new file that reads one of them must have its reads named there first.
#[cfg_attr(test, test)]
fn the_players_marks_are_read_where_the_page_knows() {
    fn walk(d: &std::path::Path, out: &mut Vec<std::path::PathBuf>) {
        for e in std::fs::read_dir(d).unwrap() {
            let p = e.unwrap().path();
            if p.is_dir() { walk(&p, out) } else if p.extension().is_some_and(|x| x == "rs") { out.push(p) }
        }
    }
    let src = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let mut files = Vec::new();
    walk(&src, &mut files);
    let reads = |field: &str| -> Vec<String> {
        let mut v: Vec<String> = files.iter().filter(|f| {
            let t = std::fs::read_to_string(f).unwrap();
            t.match_indices(field).any(|(i, _)| !t[i + field.len()..].starts_with(|c: char| c.is_alphanumeric() || c == '_'))
        }).map(|f| f.strip_prefix(&src).unwrap().to_string_lossy().replace('\\', "/")).collect();
        v.sort();
        v
    };
    // (month/lenders.rs: a lender's own total of the loans it watches)
    assert_eq!(reads(".watch"), ["attention.rs", "month/lenders.rs"]);
    assert_eq!(reads(".buyBox"), ["actions/buybox.rs", "attention.rs"]);
}

#[cfg_attr(test, test)]
fn a_bad_patch_is_refused() {
    let text = save("m012");
    // (one is refused with its first field already in: nothing is held after any of them, not even a part of one)
    for p in ["", "{}", r#"{"keys":[],"set":{}}"#, r#"{"keys":["v"],"set":{"noSuchField":1}}"#, r#"{"keys":["v"],"set":{"cash":1,"month":"x"}}"#,
        r#"{"keys":["v"],"set":{},"in":{"rivals":{"keys":[],"set":{}}}}"#, r#"{"keys":["v"],"set":{},"in":{"econ":{"keys":[],"set":{}}}}"#,
        r#"{"keys":["v"],"set":{},"in":{"econ":{"keys":["landIdx"],"set":{"noSuchField":1}}}}"#] {
        hold(&text);
        assert!(engine_rs::state_patch(p).starts_with("error: patch: "), "{p} was taken");
        assert!(engine_rs::state_held().starts_with("error: "), "{p} left a state held");
    }
    // a null where a whole state may not have one, and where it may (no fund: null)
    let all = |k: &str| {
        hold(&save("m060"));
        let s: serde_json::Value = serde_json::from_str(&engine_rs::state_held()).unwrap();
        let mut keys: Vec<&str> = s.as_object().unwrap().keys().map(String::as_str).filter(|x| *x != k).collect();
        keys.push(k);
        engine_rs::state_patch(&serde_json::json!({ "keys": keys, "set": { k: null } }).to_string())
    };
    for k in ["prevGav", "fundSplit", "watch"] { assert!(all(k).starts_with("error: "), "{k}: null was taken"); }
    assert_eq!(all("fund"), "");
}

#[cfg_attr(test, test)]
fn an_action_answered_by_its_changes() {
    town();
    let mut changed = 0;
    for m in ["m012", "m060", "m120"] {
        let text = save(m);
        let s: serde_json::Value = serde_json::from_str(&text).unwrap();
        let mut asks: Vec<(&str, String)> = Vec::new();
        for l in s["listings"].as_array().unwrap().iter().take(4) {
            let (b, ask) = (l["bbl"].as_str().unwrap(), l["ask"].as_f64().unwrap());
            asks.push(("buyListing", serde_json::json!([b, "cash", 0, ask * 1.5]).to_string()));
            asks.push(("buyListing", serde_json::json!([b, "harbor", 0.5, ask]).to_string()));
            asks.push(("buyListing", serde_json::json!([b, "cash", 0, 1]).to_string()));
        }
        for b in s["holdings"].as_object().unwrap().keys() {
            asks.push(("listForSale", serde_json::json!([b, 1e6, "market"]).to_string()));
            asks.push(("setOps", serde_json::json!([b, "lean"]).to_string()));
        }
        for (name, args) in asks {
            hold(&text);
            let whole = engine_rs::iface_call(name, &args, false);
            let after = engine_rs::state_held();
            hold(&text);
            let start = engine_rs::state_held();
            let part = engine_rs::iface_act(name, &args);
            assert!(engine_rs::state_held() == after, "{m} {name} {args}: another state");
            if whole.starts_with("error") { assert_eq!(whole, part); continue; }
            let (w, p): (Vec<&str>, Vec<&str>) = (whole.split('\u{1}').collect(), part.split('\u{1}').collect());
            assert_eq!(w[..2], p[..2], "{m} {name} {args}");
            assert_eq!(w[2].is_empty(), p[2].is_empty());
            if p[2].is_empty() { assert!(after == start); continue; }
            changed += 1;
            only_what_changed(p[2], &start, &after);
            hold(&text);
            assert_eq!(engine_rs::state_patch(p[2]), "");
            assert!(engine_rs::state_held() == after, "{m} {name} {args}: the patch gives another state");
        }
    }
    assert!(changed >= 5, "only {changed} actions changed anything");
}

/// Two states are compared as Rust holds them, and Rust and JSON do not agree on every number: a NaN is not equal to
/// itself and crosses as null, and a 0 equals a -0, which crosses as 0.
#[cfg_attr(test, test)]
fn numbers_that_cross_alike_are_no_change() {
    hold(&save("m012"));
    let (mut a, mut b) = (copy(), copy());
    (a.cash.0, b.cash.0) = (f64::NAN, f64::INFINITY);
    (a.econ.landIdx.0, b.econ.landIdx.0) = (f64::NAN, f64::NAN);
    (a.prevGav, b.prevGav) = (Some(JsNum(0.0)), Some(JsNum(-0.0)));
    assert_eq!(patch::between(&a, &b), Ok(None));
    b.prevGav = Some(JsNum(1.0));
    let p: serde_json::Value = serde_json::from_str(&patch::between(&a, &b).unwrap().unwrap()).unwrap();
    assert_eq!(p["set"], serde_json::json!({ "prevGav": 1.0 }));
    assert!(p.get("in").is_none());
}

#[cfg_attr(test, test)]
fn a_state_lent_arrives_as_it_was() {
    let _one = one_lender();
    hold(&save("m060"));
    let want = engine_rs::state_held();
    assert_eq!(month::lend("7"), Ok(()));
    let got = std::thread::spawn(|| {
        assert!(month::take_passed("6").is_err());
        assert_eq!(month::take_passed("7"), Ok(()));
        assert!(month::take_passed("7").is_err(), "taken twice");
        engine_rs::state_held()
    }).join().unwrap();
    assert!(got == want);
    assert!(engine_rs::state_held() == want, "the lender keeps its own");
}

/// The month ahead starts from a state lent by the other lane, and the lane that lent it plays on from its own: both
/// must play the month that the state's text plays, after an action and after a month.
#[cfg_attr(test, test)]
fn a_month_from_a_lent_state() {
    let _one = one_lender();
    let play = || { let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0); assert!(r.contains("\"at\":null"), "{r}"); engine_rs::state_held() };
    town();
    for m in ["m060", "m120"] {
        hold(&save(m));
        for round in 0..2 {
            let text = if round == 0 { engine_rs::state_held() } else { play() };
            assert_eq!(month::lend(&round.to_string()), Ok(()));
            let lent = std::thread::spawn(move || { town(); assert_eq!(month::take_passed(&round.to_string()), Ok(())); play() });
            let sent = std::thread::spawn(move || { town(); hold(&text); play() });
            let (lent, sent) = (lent.join().unwrap(), sent.join().unwrap());
            assert!(lent == sent, "{m}: the month from a lent state is another month");
            assert!(play() == sent, "{m}: the lender plays another month");
        }
    }
}

/// The reads on a shared copy (actions/mod.rs on_copy) say what each says on a copy of its own, in any order.
#[cfg_attr(test, test)]
fn reads_on_one_copy() {
    town();
    let text = save("m060");
    let s: serde_json::Value = serde_json::from_str(&text).unwrap();
    let mut asks = vec![("firmOverheadMonthly", "[]".to_string()), ("returnsToDate", "[]".to_string())];
    for l in s["listings"].as_array().unwrap().iter().take(12) {
        for product in ["cash", "harbor"] { asks.push(("buyQuote", serde_json::json!([l["bbl"], product, 0.6]).to_string())); }
    }
    let own: Vec<String> = asks.iter().map(|(n, a)| { hold(&text); engine_rs::iface_call(n, a, true) }).collect();
    assert!(own.iter().filter(|a| !a.starts_with("error")).count() > 12, "{}", own[0]);
    hold(&text);
    let start = engine_rs::state_held();
    for _ in 0..2 {
        for ((n, a), want) in asks.iter().zip(&own).rev() { assert_eq!(&engine_rs::iface_call(n, a, true), want, "{n} {a}"); }
    }
    assert!(engine_rs::state_held() == start, "a read moved the state");
}

/// The page asks for the town's table after a month that cut lots, and after opening a save that holds cut lots, with no
/// state in the call (nativeMonth.ts adoptCuts).
#[cfg_attr(test, test)]
fn the_page_gets_the_town_with_its_cut_lots() {
    town();
    let said = engine_rs::creation_json("parcelsDump", "[]", "null");
    let table: String = serde_json::from_str(said.strip_prefix("null\u{1}").unwrap_or_else(|| panic!("{said}"))).unwrap();
    assert!(table.len() > 1000 && serde_json::from_str::<serde_json::Value>(&table).unwrap().is_object());
}
