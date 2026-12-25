//! The month's state as the page takes it (state/mod.rs text_with_cuts): its big fields marked off, and the rest of its
//! text the same, byte for byte, as `state_held` writes it (letters outside ASCII as \uXXXX). On every saved game in
//! regress/. And a month played ahead (month/runner.rs `Ctx.guess`): the month itself, or nothing where it was dropped.
//!
//!   cargo test --release --features typed-state --test state_text
#![cfg(feature = "typed-state")]

use std::io::Read;

/// The states that wait are one list for every thread: the tests that lend take turns.
fn one_lender() -> std::sync::MutexGuard<'static, ()> {
    static ONE: std::sync::Mutex<()> = std::sync::Mutex::new(());
    ONE.lock().unwrap_or_else(|e| e.into_inner())
}
fn gz(name: &str) -> String {
    let f = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("regress").join(name);
    let mut text = String::new();
    flate2::read::GzDecoder::new(std::fs::File::open(&f).unwrap()).read_to_string(&mut text).unwrap();
    text
}

/// A month played ahead is the month, whatever its number and however few cores it is given. Dropped, it leaves nothing
/// held, and what waits for the other thread as it was. States wait until they are taken, another comes in their
/// place, or a new month ahead takes every place, and never more than a Year click's months.
#[cfg_attr(test, test)]
fn a_month_ahead_is_the_month_or_nothing() {
    let _one = one_lender();
    use engine_rs::month as m;
    let run = |how: &str| engine_rs::month_run_held(how, 0);
    assert!(!engine_rs::parcels_load(&gz("town0.parcels-6a0d2a4c.json.gz")).starts_with("error"));
    assert!(!engine_rs::adjacency_load(&gz("town0.adjacency.json.gz")).starts_with("error"));
    let start = || assert_eq!(engine_rs::state_hold(&gz("conserve-550991-m060.state.json.gz")), "");
    start();
    m::lend("start").unwrap();
    let r = run(r#"{"prologue":true}"#);
    assert!(r.starts_with(r#"{"at":null,"cut":"#), "{r}");
    let month = engine_rs::state_held();
    for how in [r#"{"prologue":true,"guess":7}"#, r#"{"prologue":true,"guess":7,"lanes":1}"#, r#"{"prologue":true,"guess":7,"lanes":3}"#] {
        start();
        // the page asks what would stop a turn from here before it has the month played: that reads, and moves nothing
        assert!(engine_rs::iface_call("stopRuleData", "[null]", true).contains("swansBefore"));
        let r = run(how);
        assert!(r.starts_with(r#"{"at":null"#) && r.contains(r#","over":false,"#), "{r}");
        assert!(engine_rs::state_held() == month, "{how}: another month");
    }
    m::lend_beside("next", "").unwrap();
    m::runner::drop_guesses(7);
    let r = run(r#"{"guess":7}"#);
    assert!(r.starts_with("error: dropped"), "{r}");
    assert!(m::held_json().is_err(), "a dropped month is held");
    m::take_passed("next").unwrap();
    assert!(engine_rs::state_held() == month, "the state that waited moved");
    assert!(m::take_passed("next").is_err(), "a state is taken once");
    assert!(run(r#"{"guess":8}"#).starts_with(r#"{"at":null"#), "a later month is not dropped");
    let waits = |keys: &[&str]| keys.iter().filter(|k| m::passed_with_cuts(k).is_ok()).count();
    m::lend_beside("second", "").unwrap();
    m::lend_beside("third", "none such").unwrap();
    assert_eq!(waits(&["start", "second", "third"]), 3);
    m::lend_beside("further", "third").unwrap();
    assert_eq!((waits(&["start", "second", "further"]), waits(&["third"])), (3, 0));
    for i in 0..12 { m::lend_beside(&format!("more {i}"), "").unwrap(); }
    assert_eq!((waits(&["second", "further", "more 0", "more 10"]), waits(&["start"])), (4, 0));
    m::lend("another").unwrap();
    assert_eq!(waits(&["second", "further", "more 0", "more 10"]), 0);
    // another thread writes it out while this one plays on: the text of the state that was left
    let said = m::held_with_cuts().unwrap();
    let text = std::thread::spawn(|| m::passed_with_cuts("another"));
    assert!(run("{}").starts_with(r#"{"at":null"#));
    assert!(text.join().unwrap().unwrap() == said, "another thread wrote another text");
    assert!(m::passed_with_cuts("none such").is_err());
    assert!(m::take_passed("another").is_ok() && m::held_with_cuts().unwrap() == said);
}

/// The page asks the month ahead what its screens ask of the one on screen, while that month waits for its click.
#[cfg_attr(test, test)]
fn a_state_that_waits_answers_as_when_it_is_held() {
    let _one = one_lender();
    use engine_rs::month as m;
    assert!(!engine_rs::parcels_load(&gz("town0.parcels-6a0d2a4c.json.gz")).starts_with("error"));
    assert!(!engine_rs::adjacency_load(&gz("town0.adjacency.json.gz")).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&gz("conserve-550991-m060.state.json.gz")), "");
    let s: serde_json::Value = serde_json::from_str(&engine_rs::state_held()).unwrap();
    let mut asks: Vec<(&str, String)> = vec![("netWorth", "[]".into()), ("no such read", "[]".into()), ("firmOverheadMonthly", "[]".into())];
    for l in s["listings"].as_array().unwrap().iter().take(20) {
        asks.push(("resolveRec", serde_json::json!([l["bbl"]]).to_string()));
        asks.push(("inPlace", serde_json::json!([l["bbl"], l["ask"]]).to_string()));
    }
    let own: Vec<String> = asks.iter().map(|(n, a)| engine_rs::iface_call(n, a, true)).collect();
    assert!(own.iter().filter(|a| a.starts_with("error")).count() == 1, "{own:?}");
    m::lend("waits").unwrap();
    let calls = serde_json::to_string(&asks).unwrap();
    std::thread::spawn(move || {
        assert!(!engine_rs::parcels_load(&gz("town0.parcels-6a0d2a4c.json.gz")).starts_with("error"));
        assert!(!engine_rs::adjacency_load(&gz("town0.adjacency.json.gz")).starts_with("error"));
        assert!(engine_rs::iface_many(&calls, "none such").starts_with("error: "));
        for _ in 0..2 { assert!(engine_rs::iface_many(&calls, "waits").split('\u{2}').eq(own.iter().map(String::as_str))); }
        assert!(engine_rs::state_held().starts_with("error: "), "this thread holds it still");
    }).join().unwrap();
    assert_eq!(m::take_passed("waits"), Ok(()));
}

#[cfg_attr(test, test)]
fn a_marked_off_state_is_the_same_text() {
    let dir = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("regress");
    let (mut games, mut shorter) = (0, 0);
    for f in std::fs::read_dir(&dir).unwrap().map(|f| f.unwrap().path()) {
        let name = f.file_name().unwrap().to_string_lossy().into_owned();
        if !name.ends_with(".state.json.gz") { continue; }
        games += 1;
        assert_eq!(engine_rs::state_hold(&gz(&name)), "", "{name}");
        let whole = engine_rs::state_held();
        let mut plain = String::with_capacity(whole.len());
        for c in whole.chars() {
            if c.is_ascii() { plain.push(c); } else { for u in c.encode_utf16(&mut [0; 2]) { plain += &format!("\\u{u:04x}"); } }
        }
        let marked = engine_rs::month::held_with_cuts().unwrap();
        let (head, body) = marked.split_once('\u{1}').unwrap();
        // but for the empty end of a column, which is left out and said: read back, it is the state to the byte
        let short = body.contains("\"room\":");
        shorter += short as usize;
        assert!(if short { body.len() < plain.len() } else { body == plain }, "{name}: the marked-off text is not the state's");
        assert_eq!(engine_rs::state_hold(body), "");
        assert!(engine_rs::state_held() == whole, "{name}: the marked-off text is another state");
        let state: serde_json::Value = serde_json::from_str(body).unwrap();
        let head: serde_json::Value = serde_json::from_str(head).unwrap();
        let cuts = head["cuts"].as_array().unwrap();
        let (mut last, mut seen) = (0, Vec::new());
        for c in cuts {
            let c = c.as_array().unwrap();
            let (path, at) = c.split_at(c.len() - 2);
            let (from, to) = (at[0].as_u64().unwrap() as usize, at[1].as_u64().unwrap() as usize);
            assert!(last <= from && from < to, "{name}: {c:?}");
            last = to;
            let field = path.iter().fold(&state, |v, k| &v[k.as_str().unwrap()]);
            assert!(!field.is_null() && serde_json::from_str::<serde_json::Value>(&body[from..to]).unwrap() == *field, "{name}: {path:?}");
            seen.push(path.iter().map(|k| k.as_str().unwrap()).collect::<Vec<_>>().join("."));
        }
        // where each field stands: all of them, in order, one after another
        let (mut at, fields) = (1, head["fields"].as_array().unwrap());
        assert_eq!(fields.len(), state.as_object().unwrap().len());
        for f in fields {
            let (k, from, to) = (f[0].as_str().unwrap(), f[1].as_u64().unwrap() as usize, f[2].as_u64().unwrap() as usize);
            assert_eq!(from, at, "{name}: {k}");
            assert!(serde_json::from_str::<serde_json::Value>(&format!("{{{}}}", &body[from..to])).unwrap() == serde_json::json!({ k: state[k] }), "{name}: {k} does not stand there");
            at = to + 1;
        }
        assert_eq!(at, body.len());
        let given = ["households.a", "economy", "econ.streetRolls", "econ.flatRolls"].into_iter()
            .filter(|p| !p.split('.').fold(&state, |v, k| &v[k]).is_null());
        for p in given { assert!(seen.iter().any(|x| x == p), "{name}: {p} is not marked off ({seen:?})"); }
    }
    assert!(games > 0 && shorter > 0, "no saved games in regress/, or none with room in its register");
}
