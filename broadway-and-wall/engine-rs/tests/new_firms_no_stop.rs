//! Every firm there is room for arrives in the month, however many that is (month/streetmonth.rs). A five-year-old town is
//! told that many firms have closed lately, so their places are open: a big town's opening is this large by itself.
#![cfg(feature = "typed-state")]

use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}

#[cfg_attr(test, test)]
fn a_big_months_firms_all_arrive() {
    use engine_rs::state::JsNum;
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
    engine_rs::month::with_held(|s| {
        let ex = s.econ.exitAvg.as_mut().expect("no record of the firms that closed");
        for k in ["office", "retail", "industrial"] { ex.set(k, JsNum(3e6)); }
        Ok(())
    })
    .unwrap();
    let run = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
    assert!(!run.starts_with("error"), "{}", &run[..run.len().min(300)]);
    let mut most = 0;
    engine_rs::month::with_held(|s| {
        let m = s.month.0;
        for k in ["office", "retail", "industrial"] {
            let n = s.econ.seekers.iter().flatten().filter(|x| x.r#use.as_str() == k && x.why.as_str() == "new" && m - x.since.0 <= 1.0).count();
            println!("{k}: {n} new firms looking");
            most = most.max(n);
        }
        Ok(())
    })
    .unwrap();
    assert!(most > 100, "no use had more than {most} new firms in a month with room for hundreds");
}

#[cfg(not(test))]
fn main() {
    a_big_months_firms_all_arrive();
}
