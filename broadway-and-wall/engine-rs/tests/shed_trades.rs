//! A new shed firm opens in a trade that is short of firms (month/streetmonth.rs): only a firm moving in from the region
//! is in whatever trade the region has. Two years of a five-year-old town, played as the desktop plays them.
#![cfg(feature = "typed-state")]

use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}

#[cfg_attr(test, test)]
fn new_shed_firms_open_where_they_are_wanted() {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
    let (mut short, mut full, mut firms) = (0.0, 0.0, 0);
    for _ in 0..24 {
        let run = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(!run.starts_with("error"), "{}", &run[..run.len().min(300)]);
        engine_rs::month::with_held(|s| {
            let m = s.month.0;
            let fill = s.econ.islandFill.as_ref().expect("no reading of the trades");
            for sk in s.econ.seekers.iter().flatten() {
                let Some(t) = sk.t.as_ref() else { continue };
                if sk.r#use.as_str() != "industrial" || sk.why.as_str() != "new" || m - sk.since.0 > 0.5 { continue; }
                let Some(i) = t.ind else { continue };
                firms += 1;
                if fill[i.0 as usize].0 < 1.0 { short += sk.want.0 } else { full += sk.want.0 }
            }
            Ok(())
        })
        .unwrap();
    }
    println!("{firms} new shed firms: {short:.0} sf in trades that are short, {full:.0} sf in trades already full");
    assert!(firms >= 10, "{firms} new shed firms in two years: too few to test anything");
    // no shed of this town is off its map, so next to nobody moves in; the old draw put about half the feet in full trades
    assert!(full < 0.1 * (short + full), "{firms} new shed firms wanted {full:.0} sf in trades already full and {short:.0} sf in trades that are short");
}

#[cfg(not(test))]
fn main() {
    new_shed_firms_open_where_they_are_wanted();
}
