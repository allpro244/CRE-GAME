//! Who takes the good offices (month/streetmonth.rs `address`): a trade that earns more a foot takes better buildings and pays for them, in a new
//! town's first rent rolls already. Funds, law and publishing spend the most a foot on their buildings; insurers and computer services least.
#![cfg(feature = "typed-state")]

use engine_rs::month::{tables as T, with_held};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}

#[cfg_attr(test, test)]
fn the_trades_that_earn_most_a_foot_take_the_best_offices() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    let (mut rent, mut feet) = ([0.0; 2], [0.0; 2]);
    // (one town has few of each, and six openings had too few insurers to tell: 24 of them)
    for seed in 4242..4266 {
        let made = engine_rs::creation_json("newGame", &format!(r#"[{seed},5000000,{{}},{{"citySize":"town"}},true]"#), "null");
        let st: String = serde_json::from_str(made.split_once('\u{1}').expect(&made).1).unwrap();
        let st = engine_rs::creation_json("firstListings", "[]", &st);
        assert!(!st.starts_with("error"), "{}", &st[..st.len().min(300)]);
        assert_eq!(engine_rs::state_hold(st.split_once('\u{1}').unwrap().0), "");
        with_held(|s| {
            let firms: Vec<_> = s.econ.streetRolls.iter().flat_map(|r| r.0.iter()).flat_map(|(_, r)| r.t.iter())
                .filter(|t| t.r#use.map_or("office", |u| u.as_str()) == "office" && t.rentPsf.0 > 0.0).collect();
            let sf: f64 = firms.iter().map(|t| t.sf.0).sum();
            let mean = firms.iter().map(|t| t.sf.0 * t.rentPsf.0).sum::<f64>() / sf;
            for t in &firms {
                let Some(i) = t.ind else { continue };
                let g = match T::INDUSTRY_IDS[i.0 as usize] { "securities" | "legal" | "publishing" => 0, "insurance" | "compdesign" => 1, _ => continue };
                rent[g] += t.sf.0 * t.rentPsf.0 / mean; feet[g] += t.sf.0;
            }
            Ok(())
        })
        .unwrap();
    }
    let (high, low) = (rent[0] / feet[0], rent[1] / feet[1]);
    println!("funds, law, publishing {high:.3} of the town's average rent; insurers, computer services {low:.3}");
    assert!(high > 1.03 && low < 1.0, "{high} and {low}");
}
