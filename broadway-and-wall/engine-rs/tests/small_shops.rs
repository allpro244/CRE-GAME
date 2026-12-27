//! A shop smaller than a cut suite is rented by a business that small
//! (month/streetmonth.rs, the firms that form; month/trades.rs Sizes).
#![cfg(feature = "typed-state")]

use engine_rs::month::{lots, tables as T, with_held};
use engine_rs::state::types::TenantUse;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
/// Of the shops whose whole space is under the feet a suite is cut to: all, those let, and those let to a firm that wanted less than a cut suite when it signed.
fn small() -> [f64; 3] {
    with_held(|s| lots::with_parcels(|p| {
        let s = &*s;
        let mut snap = lots::TownSnap::new(s, p);
        let mut n = [0.0; 3];
        for (b, r) in s.econ.streetRolls.as_ref().unwrap().0.iter() {
            let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
            let sf = lots::use_rentable_sf(&rec, "retail");
            if !(sf > 0.0 && sf < T::COMMERCIAL_SUITE_MIN) { continue; }
            n[0] += 1.0;
            let Some(t) = r.t.iter().find(|t| t.r#use == Some(TenantUse::Retail)) else { continue };
            n[1] += 1.0;
            if t.hcRef.is_some_and(|x| x.0 < T::COMMERCIAL_SUITE_MIN) { n[2] += 1.0; }
        }
        Ok(n)
    })).unwrap()
}

#[cfg_attr(test, test)]
fn small_shops_are_let_to_small_firms() {
    let (mut opened, mut later) = ([0.0; 3], [0.0; 3]);
    for seed in 4242..4245 {
        assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
        assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
        let made = engine_rs::creation_json("newGame", &format!(r#"[{seed},5000000,{{}},{{"citySize":"town"}},true]"#), "null");
        let st: String = serde_json::from_str(made.split_once('\u{1}').expect(&made).1).unwrap();
        let st = engine_rs::creation_json("firstListings", "[]", &st);
        assert_eq!(engine_rs::state_hold(st.split_once('\u{1}').unwrap().0), "");
        for (i, x) in small().into_iter().enumerate() { opened[i] += x; }
        for _ in 0..36 { let run = engine_rs::month_run_held(r#"{"prologue":true}"#, 0); assert!(!run.starts_with("error"), "{}", &run[..run.len().min(300)]); }
        for (i, x) in small().into_iter().enumerate() { later[i] += x; }
    }
    println!("shops under a cut suite, three towns: at the opening {opened:?}, three years on {later:?} (all, let, let to a firm that small)");
    let [all, let_, fits] = later;
    assert!(all >= 100.0, "too few to judge: {all}");
    // (a larger firm may still take one with half the feet it looks for: 69 of 172 are let to a small one, and 18 of 167 were when every firm
    // was founded at 2,000 feet or more)
    assert!(fits >= let_ / 4.0, "of {let_} small shops let, {fits} are let to a business that small");
}

#[cfg(not(test))]
fn main() { small_shops_are_let_to_small_firms(); }
