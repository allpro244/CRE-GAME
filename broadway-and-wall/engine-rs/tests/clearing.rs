//! The city's two clearing valves (month/citygrowth.rs) take down empty, unmortgaged buildings only, and the holder is
//! billed for the wrecker.
#![cfg(feature = "typed-state")]

use engine_rs::month::{citygrowth, lots, owners, with_held};
use engine_rs::state::{JsMap, JsNum, types::{GameState, ParcelRecord}};
use std::io::Read;

fn inflate(bytes: &[u8]) -> String {
    let mut text = String::new();
    flate2::read::GzDecoder::new(bytes).read_to_string(&mut text).unwrap();
    text
}

fn is_down(s: &GameState, bbl: &str) -> bool { s.built.get(bbl).is_some_and(|b| b.class.as_str() == "land") }

#[cfg_attr(test, test)]
fn only_empty_buildings_are_cleared_and_the_holder_pays() {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    let mut parcels: JsMap<ParcelRecord> = serde_json::from_str(&table).unwrap();
    // small buildings on big lots: a town where the dirt is worth more than what stands on it
    for (_, r) in parcels.0.iter_mut() { r.lotArea = JsNum(r.lotArea.0 * 20.0); }
    let keys: Vec<String> = parcels.keys().map(String::from).collect();
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| {
        // landlords who gave in two years ago and floor to spare: the valves' own reasons to look
        for k in ["office", "retail", "multifamily", "industrial"] {
            s.econ.pkgDeepM.get_or_insert_with(JsMap::new).set(k, JsNum(24.0));
            let half = s.econ.stock.get(k).map_or(0.0, |v| v.0) * 0.5;
            s.econ.occupied.set(k, JsNum(half));
        }
        // every other building on the street stands empty
        let empty: Vec<String> = keys.iter().step_by(2).cloned().collect();
        for b in &empty {
            if let Some(r) = s.econ.streetRolls.as_mut().unwrap().get_mut(b) { r.t.clear(); }
            if let Some(r) = s.econ.flatRolls.as_mut().unwrap().get_mut(b) { r.occ = JsNum(0.0); }
        }
        let was = s.clone();
        // some of the let ones came back to the street this month: their rolls are not read yet
        for b in keys.iter().skip(1).step_by(4) {
            s.econ.streetRolls.as_mut().unwrap().remove(b);
            s.econ.flatRolls.as_mut().unwrap().remove(b);
        }
        for _ in 0..60 {
            s.month = JsNum(s.month.0 + 1.0);
            citygrowth::tick_industrial_exit(s, &parcels, &keys);
            citygrowth::tick_surplus_exit(s, &parcels, &keys);
        }
        let down: Vec<&String> = keys.iter().filter(|b| is_down(s, b) && !is_down(&was, b)).collect();
        assert!(down.len() >= 5, "{} cleared: too few to test anything", down.len());
        let (mut lived_in, mut mortgaged, mut unbilled) = (Vec::new(), Vec::new(), Vec::new());
        for bbl in &down {
            let leases = was.econ.streetRolls.as_ref().unwrap().get(bbl).map_or(0, |r| r.t.len());
            let homes = was.econ.flatRolls.as_ref().unwrap().get(bbl).map_or(0.0, |r| r.occ.0);
            if leases > 0 || homes > 0.0 { lived_in.push(bbl.as_str()); }
            if was.streetLoans.as_ref().is_some_and(|l| l.get(bbl).is_some()) { mortgaged.push(bbl.as_str()); }
            let rec = lots::resolve_rec_only(&parcels, &was, bbl).unwrap();
            let id = owners::holder_of_rec(&was, &parcels, bbl, &rec).unwrap().id;
            let owes = |x: &GameState| x.holderLife.as_ref().and_then(|l| l.get(&id)).and_then(|l| l.needs.as_ref())
                .map_or(0.0, |n| n.iter().filter(|n| n.to == "the wrecker").fold(0.0, |a, n| a + n.usd.0));
            if !(owes(s) >= owes(&was) + 60_000.0) { unbilled.push(bbl.as_str()); }
        }
        assert!(lived_in.is_empty() && mortgaged.is_empty() && unbilled.is_empty(), "of {} cleared, {} had tenants in them, {} had a mortgage on them and {} billed nobody for the wrecker\n{lived_in:?} {mortgaged:?} {unbilled:?}",
            down.len(), lived_in.len(), mortgaged.len(), unbilled.len());
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    only_empty_buildings_are_cleared_and_the_holder_pays();
}
