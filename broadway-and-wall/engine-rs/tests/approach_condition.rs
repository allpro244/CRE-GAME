//! A firm's building offered to the player off the market is offered in the condition its owner's record gives: the one a
//! listing would state and the sale conveys (month/leasingmonth.rs stamp_approach, buying.rs conveyed_cond_idx).
#![cfg(feature = "typed-state")]

use engine_rs::actions::offmarket;
use engine_rs::month::{lots, mark, stamps, with_held};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}

#[cfg_attr(test, test)]
fn an_approached_firm_states_its_own_record() {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| {
        let was = s.clone();
        // firms' buildings whose own record differs from the street's by more than a tenth
        let mut apart: Vec<(String, f64)> = Vec::new();
        for r in was.rivals.iter().filter(|r| r.failedM.is_none()) {
            for bbl in &r.bbls {
                if was.listings.iter().any(|l| l.bbl == *bbl) { continue; }
                let Some(rec) = lots::with_parcels(|p| { let mut sn = lots::TownSnap::new(&was, p); lots::resolve_rec(p, &was, &mut sn, bbl) }) else { continue };
                if !(rec.bldgArea.0 > 0.0) { continue; }
                let own = mark::deed_cond_idx(&was, r, &rec);
                if (own - stamps::street_cond_idx_at(&was, &rec)).abs() > 0.1 { apart.push((bbl.clone(), own)); }
            }
        }
        let mut asked = 0;
        for (bbl, own) in apart.iter().take(25) {
            *s = was.clone();
            offmarket::run("approachOwner", s, &[serde_json::json!(bbl)]).unwrap();
            let Some(said) = s.approaches.get(bbl).filter(|a| !a.refused).and_then(|a| a.condIdx) else { continue };
            assert!((said.0 - own).abs() < 1e-9, "{bbl}: its owner's record says {own:.3} and the approach states {:.3}", said.0);
            asked += 1;
        }
        assert!(asked >= 5, "{} buildings to ask about, {asked} answered: too few to test anything", apart.len());
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    an_approached_firm_states_its_own_record();
}
