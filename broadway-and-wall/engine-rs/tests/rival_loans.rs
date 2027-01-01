//! What a competitor and a private owner owe and earn (month/rivaldebt.rs, month/dealview.rs): a finished building's new
//! loan takes in the mortgage already on the lot, and flats count at the rent on their tenants' leases.
#![cfg(feature = "typed-state")]

use engine_rs::month::{dealview, lots, rent, rivaldebt, tables as T, with_held};
use engine_rs::state::types::GameState;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn town(f: impl FnOnce(&mut GameState)) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| { f(s); Ok(()) }).unwrap();
}

/// A firm that owes on the lot and on the building it put there owes both the day it opens, whether a lender writes the
/// new loan or the construction lender's runs on.
#[cfg_attr(test, test)]
fn a_new_building_does_not_wipe_out_the_loan_on_its_lot() {
    town(|s| {
        let (bbl, id, land) = s.cityLoans.as_ref().unwrap().0.iter()
            .find(|(_, x)| x.balance.0 > 50_000.0 && s.rivals.iter().any(|r| r.id == x.obligorId && r.failedM.is_none())).map(|(k, x)| (k.clone(), x.obligorId.clone(), x.balance.0)).unwrap();
        let i = s.rivals.iter().position(|r| r.id == id).unwrap();
        let owed = |s: &GameState| s.cityLoans.as_ref().unwrap().get(&bbl).unwrap().balance.0;
        for (value, noi, what) in [(20.0 * land, 2.0 * land, "a lender's new loan"), (land, 1.0, "the construction lender's own")] {
            let mut t = s.clone();
            let mut job = s.cityJobs.as_ref().unwrap()[0].clone();
            (job.lender, job.share, job.openSpread) = (Some(T::CONSTRUCTION_LENDER.into()), None, None);
            rivaldebt::takeout_row(&mut t, i, &bbl, land, &job, value, noi, rivaldebt::Ask { klass: Some("office"), ..Default::default() });
            let wrote = t.cityLoans.as_ref().unwrap().get(&bbl).unwrap().product.is_some();
            assert_eq!(wrote, value > 2.0 * land, "{what}: not the case meant");
            assert!((owed(&t) - 2.0 * land).abs() <= 1.0, "{what}: ${land:.0} was owed on the lot and ${land:.0} on the building, and ${:.0} is owed now", owed(&t));
        }
    });
}

/// Income a private owner counts for a building of flats moves with what its tenants pay, less the manager's fee.
#[cfg_attr(test, test)]
fn private_flats_earn_what_their_tenants_pay() {
    town(|s| lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        let own = |s: &GameState, b: &str| s.holdings.get(b).is_some() || s.rivals.iter().any(|r| r.bbls.iter().any(|x| x == b));
        let flats: Vec<String> = s.econ.flatRolls.as_ref().unwrap().keys().map(String::from).filter(|b| !own(s, b)).collect();
        let mut read = 0;
        for b in flats {
            let Some(rec) = lots::resolve_rec(p, s, &mut snap, &b) else { continue };
            let sf = lots::use_rentable_sf(&rec, "multifamily");
            let Some(l) = s.econ.flatRolls.as_ref().unwrap().get(&b).unwrap().l.clone().filter(|l| !l.is_empty()) else { continue };
            if !(sf > 0.0) { continue; }
            let was = dealview::owners_noi_after_tax_yr(s, &rec, "standard", 1e6);
            let mut t = s.clone();
            let paid: f64 = l.iter().map(|x| x.sf.0 * x.rent.0).sum::<f64>() / l.iter().map(|x| x.sf.0).sum::<f64>();
            for x in t.econ.flatRolls.as_mut().unwrap().get_mut(&b).unwrap().l.as_mut().unwrap() { x.rent.0 *= 1.1; }
            let want = sf * rent::use_occupancy(&rec, &s.econ, "multifamily", false) * paid * 0.1 * (1.0 - T::MGMT_FEE);
            let got = dealview::owners_noi_after_tax_yr(&t, &rec, "standard", 1e6) - was;
            assert!((got - want).abs() <= 0.001 * want + 1.0, "{b}: its tenants pay 10% more and the owner counts ${got:.0} more, not ${want:.0}");
            read += 1;
            if read == 40 { break; }
        }
        assert!(read >= 10, "{read} private buildings of flats read");
    }));
}

#[cfg(not(test))]
fn main() {}
