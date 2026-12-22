//! A firm's building offered to the player off the market is stated in the condition its owner's record gives, the one its
//! price is struck on (month/leasingmonth.rs stamp_approach, buying.rs conveyed_cond_idx), and the month's check that takes
//! the price back reads the same one (month/monthclose.rs expire_approaches).
#![cfg(feature = "typed-state")]

use engine_rs::actions::offmarket;
use engine_rs::month::{lots, mark, monthclose, stamps, with_held};
use engine_rs::state::types::GameState;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}

fn on_the_save(f: impl FnOnce(&mut GameState)) {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| { f(s); Ok(()) }).unwrap();
}
/// Firms' buildings off the market whose own record differs from the street's by more than a tenth: the lot, the
/// firm's index and the street's.
fn apart(s: &GameState) -> Vec<(String, f64, f64)> {
    let mut out = Vec::new();
    for r in s.rivals.iter().filter(|r| r.failedM.is_none()) {
        for bbl in &r.bbls {
            if s.listings.iter().any(|l| l.bbl == *bbl) { continue; }
            let Some(rec) = lots::with_parcels(|p| { let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, bbl) }) else { continue };
            if !(rec.bldgArea.0 > 0.0) { continue; }
            let (own, street) = (mark::deed_cond_idx(s, r, &rec), stamps::street_cond_idx_at(s, &rec));
            if (own - street).abs() > 0.1 { out.push((bbl.clone(), own, street)); }
        }
    }
    out
}

#[cfg_attr(test, test)]
fn an_approached_firm_states_its_own_record() {
    on_the_save(|s| {
        let was = s.clone();
        let (apart, mut asked) = (apart(s), 0);
        for (bbl, own, _) in apart.iter().take(25) {
            *s = was.clone();
            offmarket::run("approachOwner", s, &[serde_json::json!(bbl)]).unwrap();
            let Some(said) = s.approaches.get(bbl).filter(|a| !a.refused).and_then(|a| a.condIdx) else { continue };
            assert!((said.0 - own).abs() < 1e-9, "{bbl}: its owner's record says {own:.3} and the approach states {:.3}", said.0);
            asked += 1;
        }
        assert!(asked >= 5, "{} buildings to ask about, {asked} answered: too few to test anything", apart.len());
    });
}

/// The month's check runs the moment the firm names its price, with nothing moved: the price stands.
#[cfg_attr(test, test)]
fn a_price_is_not_withdrawn_because_the_street_reads_a_better_building() {
    on_the_save(|s| {
        let was = s.clone();
        let (mut asked, mut gone) = (0, Vec::new());
        for (bbl, own, street) in apart(s).iter().filter(|(_, own, street)| own < street) {
            *s = was.clone();
            offmarket::run("approachOwner", s, &[serde_json::json!(bbl)]).unwrap();
            let Some(ask) = s.approaches.get(bbl).filter(|a| !a.refused).and_then(|a| a.ask) else { continue };
            asked += 1;
            lots::with_parcels(|p| monthclose::expire_approaches(s, p));
            if s.approaches.get(bbl).is_none() { gone.push(format!("{bbl} at {:.0} (its record {own:.3}, the street's {street:.3})", ask.0)); }
        }
        assert!(asked >= 5, "{asked} firms named a price on a building the street reads as better: too few to test anything");
        assert!(gone.is_empty(), "{} of {asked} prices withdrawn as a moved market in the month they were named: {}", gone.len(), gone.join("; "));
    });
}

#[cfg(not(test))]
fn main() {
    an_approached_firm_states_its_own_record();
    a_price_is_not_withdrawn_because_the_street_reads_a_better_building();
}
