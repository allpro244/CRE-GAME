//! A builder's money stands behind one site at a time (month/room.rs sites_equity): the equity the lots it already holds
//! still need is not there for another. Each lot used to be read alone, so a firm with the money for one building could
//! buy ten sites.
#![cfg(feature = "typed-state")]

use engine_rs::month::lots;
use engine_rs::month::maturities::Town;
use engine_rs::month::{bidround, firmplans, room, with_held};
use engine_rs::state::types::*;
use engine_rs::state::JsNum;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}

#[cfg_attr(test, test)]
fn the_same_money_does_not_stand_behind_two_sites() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| lots::with_parcels(|p| {
        let free: Vec<ParcelRecord> = p.0.iter().filter(|(b, _)| s.holdings.get(b).is_none() && s.developments.get(b).is_none() && !s.rivals.iter().any(|r| r.bbls.contains(b))
                && !s.listings.iter().any(|l| l.bbl == *b) && !s.cityJobs.iter().flatten().any(|j| j.bbl == *b) && !s.cityPlans.iter().flatten().any(|j| j.bbl == *b))
            .filter_map(|(b, _)| lots::resolve_rec_only(p, s, b)).filter(|r| r.class == AssetClass::Land && r.lotArea.0 > 0.0).collect();
        // a firm's plan to build on a lot, and the equity the scheme takes past the price
        let build = |s: &GameState, i: usize, rec: &ParcelRecord| Town::new(s, p).read(s, |lp, recs, lot_for| {
            let r = &s.rivals[i];
            firmplans::firm_limit(s, lp, recs, r, rec, None, &firmplans::PlanOpts::default(), lot_for(rec).as_ref())
                .and_then(|l| l.plan.inputs.build).map(|b| room::build_equity_of(s, r, b))
        });
        let builds = |s: &GameState, i: usize, rec: &ParcelRecord| {
            let li = bidround::RoundListing { bbl: rec.bbl.clone(), ask: 100_000.0, floor: Some(1.0), ..Default::default() };
            Town::new(s, p).read(s, |lp, recs, lot_for| bidround::land_bid_round(s, lp, recs, rec, &li, lot_for(rec).as_ref(), None).0).iter().any(|b| b.r == i)
        };
        let mut read = 0;
        for i in 0..s.rivals.len() {
            if s.rivals[i].failedM.is_some() || s.rivals[i].fundTerms.is_some() { continue; }
            let mut rich = s.clone();
            rich.rivals[i].cash = JsNum(1e9);
            // three lots it would build on, the last of them for sale
            let sites: Vec<(&ParcelRecord, f64)> = free.iter().filter_map(|r| Some((r, build(&rich, i, r)?))).filter(|x| x.1 > 0.0).take(3).collect();
            let [a, b, c] = sites[..] else { continue };
            // the money to build on that one and to pay for it, twice over, and nothing for the others
            let spare = Town::new(&rich, p).read(&rich, |lp, recs, _| {
                let r = &rich.rivals[i];
                rich.rivals[i].cash.0 - (room::equity_room(&rich, lp, recs, r, None) - room::deal_callable(&rich, r))
            });
            let mut one = s.clone();
            one.rivals[i].cash = JsNum(spare + c.1 + 0.5 * (a.1 + b.1));
            if !builds(&one, i, c.0) { continue; }
            for x in [a, b] { one.rivals[i].bbls.push(x.0.bbl.clone()); }
            assert!(!builds(&one, i, c.0), "{} has the money for one building, holds {} and {} to build on, and bids for {} to build on too",
                s.rivals[i].name, a.0.address, b.0.address, c.0.address);
            read += 1;
        }
        println!("{read} builders read");
        assert!(read >= 3, "only {read} builders read");
        Ok(())
    })).unwrap();
}

#[cfg(not(test))]
fn main() {
    the_same_money_does_not_stand_behind_two_sites();
}
