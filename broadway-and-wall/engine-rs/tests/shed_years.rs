//! Sheds' good and bad years last as offices' do (month/tenant.rs FIRM_Z_RHO). Why: FINDINGS_SHOCKS.md, "Tenants in bad years".
#![cfg(feature = "typed-state")]

use engine_rs::month::with_held;
use engine_rs::state::types::{GameState, Tenant};
use std::collections::HashMap;
use std::io::Read;

fn town() {
    let inflate = |data: &[u8]| { let mut s = String::new(); flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap(); s };
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn month() {
    let run: serde_json::Value = serde_json::from_str(&engine_rs::month_run_held(r#"{"prologue":true}"#, 0)).unwrap();
    assert!(run["at"].is_null());
}
fn use_of(t: &Tenant) -> &'static str { t.r#use.map_or("office", |u| u.as_str()) }
type Rolls = HashMap<(String, u64), Tenant>;
fn rolls(s: &GameState) -> Rolls {
    s.econ.streetRolls.as_ref().unwrap().0.iter().flat_map(|(b, r)| r.t.iter().filter_map(move |t| Some(((b.clone(), t.fid?.0 as u64), t.clone())))).collect()
}

/// Of US workplaces with 20 to 99 people that stay open, sheds cut 8.2% of their jobs in a year (Census Bureau, Business Dynamics Statistics 2023, 2000 to
/// 2019: https://www2.census.gov/programs-surveys/bds/tables/time-series/2023/bds2023_sec_iez.csv, sectors 31 to 33, 42 and 48 to 49). They cut 6.3%
/// here: a bad year was over too soon, and staff followed 70% of it.
#[test]
fn sheds_cut_jobs_as_in_life() {
    town();
    let (mut cut, mut all) = (0.0, 0.0);
    for _ in 0..8 {
        let was = look(|s| rolls(s));
        for _ in 0..12 { month(); }
        let now = look(|s| rolls(s));
        for (k, a) in was.iter().filter(|x| use_of(x.1) == "industrial") {
            let Some(b) = now.get(k) else { continue };
            let (x, y) = (engine_rs::month::tenantmkt::tenant_heads(a), engine_rs::month::tenantmkt::tenant_heads(b));
            if !(20.0..100.0).contains(&x) { continue; }
            cut += (x - y).max(0.0); all += (x + y) / 2.0;
        }
    }
    let yr = 100.0 * cut / all;
    println!("sheds of 20 to 99 people that stay cut {yr:.1}% of their jobs in a year");
    assert!((7.0..=11.5).contains(&yr), "{yr:.1}% a year");
}
