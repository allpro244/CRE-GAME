//! A firm signs for the length that costs it least (month/leasereads.rs `chosen_term_m`): longer where its trade's staff stay put,
//! shorter where its trade grows or shrinks fast here, and a little shorter where money is dear (a move saved years from now is worth less today). A save from before has no slow mean of jobs, and gets one.
#![cfg(feature = "typed-state")]

use engine_rs::month::{leasereads as lr, tables as T, with_held};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}

#[cfg_attr(test, test)]
fn each_trade_has_its_own_length() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
    with_held(|s| {
        let e = &mut s.econ;
        let ind = |id: &str| Some(T::INDUSTRY_IDS.iter().position(|x| *x == id).unwrap() as f64);
        e.indSlow = None;
        for credit in [0.0, 1.0, 2.0] {
            let usual = lr::chosen_term_m(e, credit, None, None);
            let (lo, hi) = lr::term_band_m(credit);
            assert!((usual - (lo + hi) / 2.0).abs() < 0.1, "an ordinary firm signs for {usual} months, not the middle of {lo} to {hi}");
            let (law, tech) = (lr::chosen_term_m(e, credit, ind("legal"), None), lr::chosen_term_m(e, credit, ind("compdesign"), None));
            assert!(law > usual && usual > tech, "law {law}, ordinary {usual}, computer services {tech}");
            let (cheap, dear) = (lr::chosen_term_m(e, credit, None, Some(0.04)), lr::chosen_term_m(e, credit, None, Some(0.14)));
            assert!(dear < cheap && dear > cheap * 0.9, "money at 14% signs for {dear} months, at 4% for {cheap}");
        }
        lr::note_trade_jobs(e);
        let steady = lr::chosen_term_m(e, 1.0, ind("legal"), None);
        let i = ind("legal").unwrap() as usize;
        for by in [1.3, 0.7] {
            let mut moved = e.clone();
            moved.indSlow.as_mut().unwrap()[i].0 /= by;
            let term = lr::chosen_term_m(&moved, 1.0, ind("legal"), None);
            assert!(term < steady, "jobs at {by} of a year ago: {term} months against {steady}");
        }
        Ok(())
    })
    .unwrap();
}
