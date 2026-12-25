//! A landlord weighs a sitting tenant's offer against what the next tenant would pay (month/tenantmkt.rs next_tenant), not against its own ask:
//! office tenants do not leave the city at their lease's end for want of a landlord that would take the going rent.
#![cfg(feature = "typed-state")]

use engine_rs::month::with_held;
use engine_rs::state::types::EconStreetFailedItemWhy;
use std::collections::HashMap;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}

#[cfg_attr(test, test)]
fn few_office_tenants_leave_the_city() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
    let (mut ended, mut left) = (0.0, 0.0);
    for _ in 0..60 {
        let was: HashMap<u64, f64> = with_held(|s| {
            let m = s.month.0 + 1.0;
            let looking: Vec<u64> = s.econ.seekers.iter().flatten().map(|k| k.fid.0 as u64).collect();
            Ok(s.econ.streetRolls.as_ref().unwrap().0.iter().flat_map(|(_, r)| r.t.iter()).filter(|t| t.r#use.is_none_or(|u| u.as_str() == "office") && t.endM.0 <= m)
                .filter_map(|t| Some((t.fid?.0 as u64, t.sf.0))).filter(|x| !looking.contains(&x.0)).collect())
        }).unwrap();
        let run = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(!run.starts_with("error"), "{}", &run[..run.len().min(300)]);
        ended += was.values().sum::<f64>();
        with_held(|s| {
            for f in s.econ.streetFailed.iter().flatten().filter(|f| f.m.0 == s.month.0 && f.why == Some(EconStreetFailedItemWhy::Left) && f.to.is_none()) {
                left += f.fid.and_then(|x| was.get(&(x.0 as u64))).copied().unwrap_or(0.0);
            }
            Ok(())
        }).unwrap();
    }
    println!("{ended:.0} sf of office leases ended, {left:.0} sf left the city ({:.1}%)", 100.0 * left / ended);
    assert!(left < 0.05 * ended, "{:.1}% of the office space whose lease ended went with a tenant that left the city", 100.0 * left / ended);
}

#[cfg(not(test))]
fn main() { few_office_tenants_leave_the_city(); }
