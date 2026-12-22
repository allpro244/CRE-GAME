//! What a trade sells, carried to today's prices, is what it sells today (month/economy.rs economy_to_engine, read by
//! month/tenant.rs trade_prod): the count that takes prices out is the one that puts them back.
#![cfg(feature = "typed-state")]

use engine_rs::month::tenant;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}

#[cfg_attr(test, test)]
fn sales_a_head_are_todays() {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m239.state.json.gz"))), "");
    // each firm's sales a head against the day its books opened: none steps in the months after the count changed
    let books = |s: &engine_rs::state::GameState| -> std::collections::HashMap<u64, f64> {
        s.econ.streetRolls.as_ref().unwrap().0.iter().flat_map(|(_, r)| r.t.iter())
            .filter_map(|t| Some((t.fid?.0.to_bits(), tenant::trade_prod(&s.econ, t.sector.as_str()) / t.fin.as_ref()?.prod0.0))).collect()
    };
    let mut before = engine_rs::month::with_held(|s| Ok(books(s))).unwrap();
    for _ in 0..2 {
        let run = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(!run.starts_with("error"), "{}", &run[..run.len().min(300)]);
        let after = engine_rs::month::with_held(|s| Ok(books(s))).unwrap();
        let steps: Vec<f64> = before.iter().filter_map(|(f, x)| Some((after.get(f)? / x - 1.0).abs())).collect();
        assert!(steps.len() > 100, "only {} firms with books in both months", steps.len());
        let worst = steps.iter().fold(0.0f64, |a, x| a.max(*x));
        println!("{} firms' sales a head against their own opening move at most {:.1}% in the month", steps.len(), 100.0 * worst);
        assert!(worst < 0.05, "a firm's sales a head went {:.0}% in a month", 100.0 * worst);
        before = after;
    }
    // each trade's sales, carried to today's prices as its readers carry them, against its industries' own dollars today
    engine_rs::month::with_held(|s| {
        let (e, eco) = (s.economy.as_ref().unwrap(), s.econ.eco.as_ref().unwrap().trade.as_ref().unwrap());
        let (x, x0) = (&e.last.val().unwrap().x, e.x0.as_ref().unwrap());
        let carry = s.econ.cpi.unwrap().0 / s.econ.revAnchor.as_ref().unwrap().cpi.0;
        for (sec, t) in eco.0.iter() {
            let (mut w, mut sold) = (0.0, 0.0);
            for (i, m) in e.sigW.iter().enumerate() {
                let k = m.get(sec).map_or(0.0, |v| v.0);
                if k > 0.0 && x0[i].0 > 0.0 && e.emp0.as_ref().unwrap()[i].0 > 0.0 { w += k; sold += k * x[i].0 / x0[i].0; }
            }
            assert!(w > 0.0, "{sec}: no industry behind the trade");
            let (books, own) = (carry * t.sales.0, sold / w);
            println!("{sec}: {own:.3} times its opening dollars, {books:.3} in the firms' books");
            assert!((books / own - 1.0).abs() < 1e-6, "{sec} sells {own:.3} times its opening dollars and the firms' books say {books:.3}");
        }
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    sales_a_head_are_todays();
}
