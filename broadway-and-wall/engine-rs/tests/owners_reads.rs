//! What a private owner holds out for and what it reads its building at (month/holderfloor.rs, month/seller.rs): the work
//! it would really do and no more, and its site at what a builder would pay, as the appraisal has it.
#![cfg(feature = "typed-state")]

use engine_rs::month::{holderfloor as hf, land, lots, owners, seller, value, with_held};
use engine_rs::state::types::{AssetClass, SellerKind};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}

#[test]
fn an_owner_counts_the_work_it_does_and_its_site_as_appraised() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
    with_held(|s| {
        let s = &*s;
        let mk = land::market_of(&s.econ);
        let lp = value::LandPx::new(&s.econ, mk.as_ref());
        lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let (mut idle, mut would_pay, mut sites) = (0, 0, 0);
            for (b, _) in &p.0 {
                if s.holdings.get(b).is_some() || s.rivals.iter().any(|r| r.bbls.iter().any(|x| x == b)) { continue; }
                let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
                if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { continue; }
                let Some(h) = owners::holder_of(s, p, &mut snap, b).filter(|h| h.kind != SellerKind::Lender) else { continue };
                let Some((view, read)) = hf::holder_view(s, &lp, &rec, b, Some(&h.id)) else { continue };
                // an owner that does no work on the building is worth no more keeping it for the work it leaves undone
                if !hf::does_works(s, &h, view.cond) {
                    let mut bare = view.clone();
                    bare.plant = None;
                    let (k, as_it_is) = (hf::holder_keep(s, &h, &rec, &view, Some(b), None).k, hf::holder_keep(s, &h, &rec, &bare, Some(b), None).k);
                    assert_eq!(k, as_it_is, "{b}: {} holds out for work it does not do", h.name);
                    idle += 1;
                    if !view.works(&s.econ).0.is_empty() { would_pay += 1; }
                }
                // the site under it, cleared, is worth no more than the lot's price or the builder's
                let mut lot = rec.clone();
                (lot.bldgArea.0, lot.class) = (0.0, AssetClass::Land);
                let site = value::land_appraisal_floor(&lp, &rec, &s.econ, 0.0, view.clearing);
                assert!(site <= lp.value(&rec).min(lp.builder(&lot)).max(0.0) + 1.0, "{b}");
                let standing = read.min(1.0);
                assert_eq!(seller::seller_read(s, &lp, &rec, &view, standing), if view.ground.pv > 0.0 { standing } else { site.max(standing) }, "{b}");
                if site > 0.0 && site < value::wreck_cost(rec.bldgArea.0, s.econ.costIdx.0).max(0.0) + lp.value(&rec) * 0.8 { sites += 1; }
            }
            // (it is a test of something: owners with work that would pay, and sites a builder pays less for than the lot's price)
            assert!(idle >= 50 && would_pay >= 20 && sites >= 5, "{idle} owners that do no work, {would_pay} with work that would pay, {sites} sites under the lot's price");
        });
        Ok(())
    }).unwrap();
}

/// A lot the private owner s64 had for sale went to s67 with no sale (invariants, seed 4000, month 93): its building had been torn down,
/// and the register picked an owner afresh by the lot's class and size. Its loan was paid off and its owner paid the appraisal.
#[test]
fn a_building_torn_down_stays_its_owners() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
    with_held(|s| {
        lots::with_parcels(|p| {
            // every private owner's building with a loan on it, torn down at once
            let mut snap = lots::TownSnap::new(s, p);
            let held: Vec<(String, String)> = s.streetDeedHolder.iter().flat_map(|h| &h.0).filter(|(b, _)| {
                !owners::firm_owned(s, b) && s.registerBuys.as_ref().is_none_or(|r| r.get(b).is_none()) && s.streetLoans.as_ref().is_some_and(|l| l.get(b).is_some())
                    && lots::resolve_rec(p, s, &mut snap, b).is_some_and(|r| r.bldgArea.0 > 0.0)
            }).cloned().collect();
            assert!(held.len() >= 50, "{} owners with a loan", held.len());
            for (b, _) in &held { s.built.set(b, serde_json::from_value(serde_json::json!({ "class": "land", "bldgArea": 0, "floors": 0, "yearBuilt": 0 })).unwrap()); }
            let owes = |s: &engine_rs::state::types::GameState, b: &str| s.streetLoans.as_ref().unwrap().get(b).map(|x| (x.holderId.clone(), x.balance.0));
            let owed: Vec<_> = held.iter().map(|(b, _)| owes(s, b)).collect();
            engine_rs::month::streetloans::read_holders(s, p);
            for ((b, id), was) in held.iter().zip(&owed) {
                assert_eq!(s.streetDeedHolder.as_ref().unwrap().get(b), Some(id), "{b} changed hands with no sale");
                assert_eq!(&owes(s, b), was, "{b}: its loan was paid off with no sale");
            }
            // (it is a test of something: sold to the market as they stand, most go to somebody else)
            for (b, _) in &held { s.registerBuys.as_mut().unwrap().set(b, serde_json::from_value(serde_json::json!({ "px": 100_000, "from": "player" })).unwrap()); }
            let mut snap = lots::TownSnap::new(s, p);
            let sold = held.iter().filter(|(b, id)| owners::holder_of(s, p, &mut snap, b).is_some_and(|h| h.id != *id)).count();
            assert!(sold * 2 > held.len(), "{sold} of {} went to a buyer", held.len());
        });
        Ok(())
    }).unwrap();
}
