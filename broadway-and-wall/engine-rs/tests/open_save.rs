//! A save opened (`state_open`) and a new game dealt (`state_deal`) leave the lane holding the very state the page is
//! told of: a month played on it is the month played on that text sent back, which is what the page used to do.
//!
//!   cargo test --profile typed --features typed-state --test open_save
#![cfg(feature = "typed-state")]

use std::io::Read;

fn gz(name: &str) -> String {
    let f = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("regress").join(name);
    let mut text = String::new();
    flate2::read::GzDecoder::new(std::fs::File::open(&f).unwrap()).read_to_string(&mut text).unwrap();
    text
}
fn town() {
    assert!(!engine_rs::parcels_load(&gz("town0.parcels-6a0d2a4c.json.gz")).starts_with("error"));
    assert!(!engine_rs::adjacency_load(&gz("town0.adjacency.json.gz")).starts_with("error"));
}
fn month() -> String {
    let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
    assert!(r.starts_with(r#"{"at":null"#), "{r}");
    engine_rs::state_held()
}
/// What the lane holds, which is what the page was `told` of it (its columns without their empty ends: state/mod.rs
/// text_with_cuts), read back.
fn held(told: &str) -> String {
    let text = engine_rs::state_held();
    assert_eq!(engine_rs::state_hold(body(told)), "");
    assert!(engine_rs::state_held() == text, "the page is told of another state than the one held");
    text
}
fn body(told: &str) -> &str { told.split_once('\u{1}').unwrap_or_else(|| panic!("no state: {}", &told[..told.len().min(200)])).1 }

#[test]
fn a_save_opened_is_the_save_read_and_sent_back() {
    for save in ["conserve-550991-m012.state.json.gz", "conserve-550991-m120.state.json.gz"] {
        // the game on screen, and its town, are there when a save is opened over them
        town();
        assert_eq!(engine_rs::state_hold(&gz("conserve-550991-m000.state.json.gz")), "");
        assert_eq!(engine_rs::state_hold(&gz(save)), "");
        let read = engine_rs::iface_call("prepareSaveForResume", "[]", true);
        let said = read.split_once('\u{1}').unwrap().1;
        if said.starts_with(r#"{"ok":false"#) {   // (these saves name no town: the page's do)
            let named = gz(save).replacen('{', r#"{"citySeed":7,"cityIsland":"somewhere","#, 1);
            opened_is_read(&named);
            let before = engine_rs::state_held();
            assert_eq!(engine_rs::state_open(&gz(save)), "refused: save has no city seed");
            assert!(engine_rs::state_held() == before, "a save refused moved the game");
        } else { opened_is_read(&gz(save)); }
    }
}
fn opened_is_read(save: &str) {
    assert_eq!(engine_rs::state_hold(save), "");
    let read = engine_rs::iface_call("prepareSaveForResume", "[]", true);
    let state = read.split_once('\u{1}').unwrap().1.strip_prefix(r#"{"ok":true,"state":"#).expect("a save that opens").strip_suffix('}').unwrap().to_string();
    let told = engine_rs::state_open(save);
    let opened = held(&told);
    engine_rs::state_open(save);
    // the town comes after it: what is held stays, and is as if it had come after the town
    town();
    let kept = month();
    town();
    assert_eq!(engine_rs::state_hold(&state), "");
    assert!(opened == engine_rs::state_held(), "another state");
    assert!(kept == month(), "another month");
}

#[test]
fn a_game_dealt_is_the_one_dealt_by_steps() {
    town();
    let terms = "[12007,2500000,null,null]";
    let told = engine_rs::state_deal(terms);
    let opened = held(&told);
    engine_rs::state_deal(terms);
    let kept = month();
    let made = engine_rs::creation_json("newGame", "[12007,2500000,null,null,true]", "null");
    let made: String = serde_json::from_str(made.split_once('\u{1}').unwrap().1).unwrap();
    let dealt = engine_rs::creation_json("firstListings", "[]", &made);
    let dealt = dealt.split_once('\u{1}').unwrap().0;
    assert_eq!(engine_rs::state_hold(dealt), "");
    assert!(opened == engine_rs::state_held(), "another game");
    assert!(kept == month(), "another first month");
}

#[test]
fn lots_are_cut_again_on_the_held_state() {
    town();
    let save = gz("conserve-550991-m120.state.json.gz");
    let by_text = engine_rs::creation_json("restoreCuts", "[]", &save);
    let lots = engine_rs::creation_json("parcelsDump", "[]", "null");
    town();
    assert_eq!(engine_rs::state_hold(&save), "");
    let held = engine_rs::state_held();
    let on_held = engine_rs::creation_json("restoreCuts", "[]", "held");
    assert_eq!(on_held.split_once('\u{1}').unwrap().1, by_text.split_once('\u{1}').unwrap().1);
    assert!(engine_rs::creation_json("parcelsDump", "[]", "null") == lots, "other lots");
    assert!(engine_rs::state_held() == held, "the state moved");
}
