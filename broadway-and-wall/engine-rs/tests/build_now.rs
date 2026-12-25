//! A firm that would build on a lot prices it as a builder who starts now (month/firmplans.rs build_plan). The land market
//! marks an ordinary lot down for the lots that would be built on before it, and the firm used to take that markdown on the
//! lot it was about to build on itself.
#![cfg(feature = "typed-state")]

use engine_rs::month::citygrowth::dev_scheme;
use engine_rs::month::firmplans::{lot_of, plan_values, PlanOpts};
use engine_rs::month::{land, lots, with_held};
use engine_rs::state::types::AssetClass;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}

#[cfg_attr(test, test)]
fn a_firm_that_builds_prices_the_lot_as_if_it_starts_now() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| lots::with_parcels(|p| {
        let s = &*s;
        let mk = land::market_of(&s.econ).unwrap();
        let (mut read, mut queued) = (0, 0);
        let empty: Vec<_> = p.0.iter().filter_map(|(b, _)| lots::resolve_rec_only(p, s, b)).filter(|r| r.class == AssetClass::Land && r.lotArea.0 > 0.0).collect();
        for r in s.rivals.iter().filter(|r| r.failedM.is_none()) {
            for rec in &empty {
                let Some(own) = dev_scheme(s, r, rec, &mk, None) else { continue };
                // (the plan is for the lot's best use on the market; the firm's own best may be another)
                if own.winner.map(land::class_of) != Some(own.on.use_) { continue; }
                let lot = lot_of(s, rec, &mk);
                let owner = PlanOpts { owner: true, ..Default::default() };
                let Some(plan) = plan_values(s, r, rec, None, &owner, false, lot.as_ref()).into_iter().find(|x| x.plan == "redevelop") else { continue };
                read += 1;
                if own.on.site < own.on.start * 0.99 { queued += 1; }
                assert!((plan.value / own.on.start - 1.0).abs() < 1e-6, "{} would build on {} now, where it is worth {:.0} to it, and prices it at {:.0}", r.name, rec.address, own.on.start, plan.value);
            }
        }
        println!("{read} plans read, {queued} on lots the market marks down for a wait");
        assert!(queued >= 20, "only {queued} plans on lots the market marks down");
        Ok(())
    })).unwrap();
}

#[cfg(not(test))]
fn main() {
    a_firm_that_builds_prices_the_lot_as_if_it_starts_now();
}
