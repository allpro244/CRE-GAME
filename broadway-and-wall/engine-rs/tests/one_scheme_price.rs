//! A firm signs for a site only where it would start building on the same numbers (month/breakplans.rs would_build). The two
//! were different tests, so a firm signed for sites its own start would have turned down the same day.
#![cfg(feature = "typed-state")]

use engine_rs::month::{breakplans, land, landclose, lots, with_held};
use engine_rs::state::JsNum;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}

#[cfg_attr(test, test)]
fn a_firm_signs_only_for_what_it_would_start() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    let (mut signed, mut refused) = (0, Vec::new());
    // the town as it is, and where rents are thought to be rising fast, so that waiting is worth a lot
    for rising in [false, true] {
        for save in [&include_bytes!("../regress/conserve-550991-m012.state.json.gz")[..], include_bytes!("../regress/conserve-550991-m060.state.json.gz"), include_bytes!("../regress/conserve-550991-m120.state.json.gz")] {
            assert_eq!(engine_rs::state_hold(&inflate(save)), "");
            for turn in 0..36 {
                // the firms' reviews alone, a month apart, on the same market
                with_held(|s| {
                    s.month = JsNum(s.month.0 + if turn > 0 { 1.0 } else { 0.0 });
                    if rising { let g = s.econ.growthExp.as_mut().expect("the town's growth"); for k in ["office", "retail", "multifamily", "industrial"] { g.set(k, JsNum(0.06)); } }
                    Ok(())
                }).unwrap();
                // (a site signed for before this review is not its doing)
                let before: Vec<String> = with_held(|s| Ok(s.cityPlans.iter().flatten().map(|pl| pl.bbl.clone()).collect())).unwrap();
                engine_rs::month::step_held("firmDevReviews").unwrap();
                with_held(|s| {
                    let (now, mut s) = (s.month.0, s.clone());
                    let mk = land::market_of(&s.econ).unwrap();
                    // (a site it puts together from several lots has no contract to read its price from)
                    let new: Vec<_> = s.cityPlans.iter().flatten().filter(|pl| pl.decidedM.0 == now && !before.contains(&pl.bbl) && pl.assemble.is_none() && pl.contract.is_some()).cloned().collect();
                    lots::with_parcels(|p| for mut pl in new {
                        let Some(fi) = s.rivals.iter().position(|r| pl.firmId.as_deref() == Some(r.id.as_str())) else { continue };
                        // (signed on the wait from the day it will own the site, the end of the contract's window)
                        pl.breakM = JsNum(pl.breakM.0 - (landclose::closes_m(&pl) - now));
                        let Some(x) = breakplans::site_read(&mut s, p, &mk, &pl, fi, None, None) else { continue };
                        signed += 1;
                        if !x.builds() { refused.push(format!("{} at {}: built on {:.0}, left alone {:.0}, the ground {:.0}", s.rivals[fi].name, x.rec.address, x.build, x.hold, x.land)); }
                    });
                    Ok(())
                }).unwrap();
            }
        }
    }
    println!("{signed} sites signed for, {} its own start would turn down that day", refused.len());
    assert!(signed >= 10, "only {signed} sites signed for");
    assert!(refused.is_empty(), "{} of {signed} signings are for sites the firm would not start on:\n{}", refused.len(), refused.join("\n"));
}

#[cfg(not(test))]
fn main() {
    a_firm_signs_only_for_what_it_would_start();
}
