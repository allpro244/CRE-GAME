//! The month's state as the page takes it (state/mod.rs text_with_cuts): its big fields marked off, and the rest of its
//! text the same, byte for byte, as `state_held` writes it (letters outside ASCII as \uXXXX). On every saved game in
//! regress/.
//!
//!   cargo test --release --features typed-state --test state_text
#![cfg(feature = "typed-state")]

use std::io::Read;

#[cfg_attr(test, test)]
fn a_marked_off_state_is_the_same_text() {
    let dir = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("regress");
    let mut games = 0;
    for f in std::fs::read_dir(&dir).unwrap().map(|f| f.unwrap().path()) {
        let name = f.file_name().unwrap().to_string_lossy().into_owned();
        if !name.ends_with(".state.json.gz") { continue; }
        games += 1;
        let mut text = String::new();
        flate2::read::GzDecoder::new(std::fs::File::open(&f).unwrap()).read_to_string(&mut text).unwrap();
        assert_eq!(engine_rs::state_hold(&text), "", "{name}");
        let whole = engine_rs::state_held();
        let mut plain = String::with_capacity(whole.len());
        for c in whole.chars() {
            if c.is_ascii() { plain.push(c); } else { for u in c.encode_utf16(&mut [0; 2]) { plain += &format!("\\u{u:04x}"); } }
        }
        let marked = engine_rs::month::held_with_cuts().unwrap();
        let (head, body) = marked.split_once('\u{1}').unwrap();
        assert!(body == plain, "{name}: the marked-off text is not the state's");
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
        let given = ["households.a", "economy", "econ.streetRolls", "econ.flatRolls"].into_iter()
            .filter(|p| !p.split('.').fold(&state, |v, k| &v[k]).is_null());
        for p in given { assert!(seen.iter().any(|x| x == p), "{name}: {p} is not marked off ({seen:?})"); }
    }
    assert!(games > 0, "no saved games in regress/");
}
