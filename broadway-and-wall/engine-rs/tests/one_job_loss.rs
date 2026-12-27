//! A worker loses a job once. The national rate at which jobs end into unemployment (month/households.rs SEP_RATE)
//! already counts layoffs and closings, so in each trade the month's losses are the larger of that rate and what its
//! firms cut, never the two added together.
#![cfg(feature = "typed-state")]

use engine_rs::month::with_held;
use engine_rs::state::types::GameState;
use std::collections::HashMap;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
/// Each employer's trade and heads.
fn heads(s: &GameState) -> HashMap<i64, (usize, f64)> {
    let e = s.economy.as_ref().unwrap();
    let n = e.L.slot.n.0 as usize;
    (0..n).map(|k| (e.f.id.get(k) as i64, (e.f.ind.get(k) as usize, e.f.hc.get(k)))).collect()
}

#[cfg_attr(test, test)]
fn a_job_ends_once() {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m012.state.json.gz"))), "");
    let read = || with_held(|s| {
        let h = s.households.as_ref().unwrap();
        let tight = match (h.theta, h.thetaRef) { (Some(t), Some(r)) if t.0 > 0.0 && r.0 > 0.0 => (t.0 / r.0).powf(-0.3), _ => 1.0 };
        Ok((heads(s), 0.0132 * tight, h.flow.layoffs.map_or(0.0, |v| v.0)))
    }).unwrap();
    let (mut lost, mut most) = (0.0, 0.0);
    for _ in 0..24 {
        let (was, rate, _) = read();
        let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(!r.starts_with("error"), "{r}");
        let (now, _, out) = read();
        // by trade: its heads, and what its firms cut or closed, less what others in it added
        let (mut all, mut cut) = (HashMap::new(), HashMap::new());
        for (id, (ind, h)) in &was {
            *all.entry(*ind).or_insert(0.0) += h;
            *cut.entry(*ind).or_insert(0.0) += h - now.get(id).map_or(0.0, |x| x.1);
        }
        most += all.iter().map(|(ind, h)| f64::max(rate * h, cut[ind])).sum::<f64>();
        lost += out;
    }
    println!("{lost:.0} jobs ended into unemployment, at most {most:.0} by the national rate or the firms' cuts");
    assert!(lost > 0.5 * most, "hardly anyone lost a job");
    assert!(lost < 1.05 * most, "{lost:.0} jobs lost, where the larger of the national rate and the cuts is {most:.0}");
}

#[cfg(not(test))]
fn main() {
    a_job_ends_once();
}
