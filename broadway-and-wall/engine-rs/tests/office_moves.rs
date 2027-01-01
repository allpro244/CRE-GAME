//! What an office move costs a firm over staying (month/tenantmkt.rs move_cost_psf_yr): its removal, and the years of its old fit-out it throws
//! away. So a firm with a worn office moves for less than one that has just fitted out, and some do go to a better building in town.
#![cfg(feature = "typed-state")]

use engine_rs::month::{tenantmkt, with_held};
use engine_rs::state::JsNum;
use std::collections::{HashMap, HashSet};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}

#[cfg_attr(test, test)]
fn office_tenants_move_across_town() {
    let hold = |saved: &[u8]| assert_eq!(engine_rs::state_hold(&inflate(saved)), "");
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    hold(include_bytes!("../regress/conserve-550991-m060.state.json.gz"));
    let firms = |s: &engine_rs::state::types::GameState, k: &str| -> HashMap<u64, (String, f64, f64)> {
        s.econ.streetRolls.as_ref().unwrap().0.iter().flat_map(|(b, r)| r.t.iter().filter(|t| t.r#use.map_or("office", |u| u.as_str()) == k)
            .filter_map(move |t| Some((t.fid?.0 as u64, (b.to_string(), t.sf.0, t.endM.0))))).collect()
    };
    with_held(|s| {
        let m = s.econ.m.unwrap().0;
        let t = s.econ.streetRolls.as_ref().unwrap().0.iter().flat_map(|(_, r)| r.t.iter()).find(|t| t.fin.is_some() && t.r#use.is_some_and(|u| u.as_str() == "office")).unwrap().clone();
        let cost = |k: &str, yrs: f64| { let mut t = t.clone(); t.fitM = Some(JsNum(m - 12.0 * yrs)); tenantmkt::move_cost_psf_yr(&s.econ, k, 60.0, Some(&t), t.sf.0) };
        assert!(cost("office", 9.0) < 0.6 * cost("office", 1.0), "a worn office costs {:.2} to leave and a new one {:.2}", cost("office", 9.0), cost("office", 1.0));
        // a shop's store wears out as an office's does, and the trade it leaves behind is the same whenever it goes
        let shop = |yrs: f64| cost("retail", yrs);
        let (new, mid, worn, next) = (shop(1.0), shop(5.0), shop(9.0), shop(11.0));
        assert!(worn < mid && mid < new && (new - next).abs() < 1e-9, "a shop costs {new:.2} to leave a year after it is fitted out, {mid:.2} after five, {worn:.2} after nine");
        Ok(())
    }).unwrap();
    // five years of the town from each of four points in its life: of the space whose lease ends, what goes to another
    // building here. (One of them is 20 to 30 firms on the move, and a big one among them is a point of it.)
    let (mut ended, mut moved) = ([0.0; 2], [0.0; 2]);
    for saved in [&include_bytes!("../regress/conserve-550991-m012.state.json.gz")[..], &include_bytes!("../regress/conserve-550991-m060.state.json.gz")[..],
        &include_bytes!("../regress/conserve-550991-m120.state.json.gz")[..], &include_bytes!("../regress/conserve-550991-m239.state.json.gz")[..]] {
    hold(saved);
    let mut out: [HashMap<u64, (String, f64)>; 2] = [HashMap::new(), HashMap::new()];
    for _ in 0..60 {
        let was = with_held(|s| Ok(["office", "retail"].map(|k| firms(s, k)))).unwrap();
        let run = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(!run.starts_with("error"), "{}", &run[..run.len().min(300)]);
        with_held(|s| {
            let m = s.month.0;
            for (i, k) in ["office", "retail"].iter().enumerate() {
                let (now, out) = (firms(s, k), &mut out[i]);
                let mut seen = HashSet::new();
                for (f, (b, sf, end)) in &was[i] { if *end <= m && !out.contains_key(f) { ended[i] += sf; out.insert(*f, (b.clone(), *sf)); } }
                for (f, (b, sf)) in out.iter() { if now.get(f).is_some_and(|n| n.0 != *b) { moved[i] += sf; seen.insert(*f); } }
                // (it has moved, or it has renewed: its next lease end is another one)
                out.retain(|f, (b, _)| !seen.contains(f) && now.get(f).is_some_and(|n| n.0 == *b && n.2 <= m + 6.0));
            }
            Ok(())
        }).unwrap();
    }
    }
    // SHOPS MOSTLY STAY (Kimco keeps about nine in ten): their landlords meet an offer they would rather meet than lose the tenant, and a shop weighs
    // two places in dollars. By the foot, half the room looked twice as good, and a cheap move emptied the shops.
    println!("{:.0} sf of shop leases ended, {:.1}% moved across town", ended[1], 100.0 * moved[1] / ended[1]);
    assert!(moved[1] > 0.0 && moved[1] < 0.2 * ended[1], "{:.1}% of the shop space whose lease ended moved across town", 100.0 * moved[1] / ended[1]);
    let (ended, moved) = (ended[0], moved[0]);
    println!("{ended:.0} sf of office leases ended, {moved:.0} sf moved across town ({:.1}%)", 100.0 * moved / ended);
    // (9.1% here; 2.4% when the whole bill fell on the first lease and staying was free)
    assert!(moved > 0.05 * ended, "{:.1}% of the office space whose lease ended moved across town", 100.0 * moved / ended);
}

#[cfg(not(test))]
fn main() { office_tenants_move_across_town(); }
