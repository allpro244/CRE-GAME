//! THE RENT A BUILDING OF FLATS COLLECTS IS ITS TENANTS' (FINDINGS_NUMBER_MISMATCHES.md, 1): a listing, the books of the
//! firm that owns it, what a deed conveys and the owner a month after buying it all read the leases the town keeps, not the
//! rent an empty flat would fetch. And the town's average pay has one answer (finding 4).
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::{appraise, holding, listings, lots, with_held};
use engine_rs::state::types::{AssetClass, GameState};
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn town() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn read(name: &str, args: Value) -> Value {
    let out = actions::call_held(name, &args.to_string(), true).unwrap();
    serde_json::from_str(out.split('\u{1}').nth(1).unwrap()).unwrap()
}
/// What the households in the building pay, $/sf a year.
fn paid(s: &GameState, bbl: &str) -> Option<f64> {
    let l = s.econ.flatRolls.as_ref()?.get(bbl)?.l.as_ref()?;
    let sf: f64 = l.iter().map(|x| x.sf.0).sum();
    (sf > 0.0).then(|| l.iter().map(|x| x.sf.0 * x.rent.0).sum::<f64>() / sf)
}

#[cfg_attr(test, test)]
fn a_listing_shows_what_the_tenants_pay() {
    town();
    let (mut seen, mut off_market) = (0, 0);
    lots::with_parcels(|p| look(|s| {
        for k in 0..s.listings.len() {
            let mut li = s.listings[k].clone();
            let Some(rec) = lots::resolve_rec_only(p, s, &li.bbl) else { continue };
            let Some(real) = paid(s, &li.bbl).filter(|_| rec.class == AssetClass::Multifamily) else { continue };
            (li.roll, li.occ, li.resRentPsf) = (None, None, None);
            listings::stamp_li(s, &rec, &mut li, None);
            let shown = li.resRentPsf.unwrap().0;
            assert!((shown / real - 1.0).abs() < 1e-3, "{}: shown at ${shown:.2} a foot in place, and its tenants pay ${real:.2}", rec.address);
            let v = appraise::conveyed_vessel(s, &rec, false, None);
            assert_eq!(v.res_rent_psf, Some(shown), "{}: the deed conveys another rent than the listing shows", rec.address);
            if (holding::flats_mark_psf(&rec, &s.econ, &v) / real - 1.0).abs() > 0.03 { off_market += 1; }
            seen += 1;
        }
    }));
    assert!(seen >= 10 && off_market * 2 > seen, "{seen} buildings of flats, {off_market} of them away from the market: nothing to tell apart");
}

#[cfg_attr(test, test)]
fn the_income_bought_is_the_income_collected() {
    town();
    let bbls: Vec<String> = lots::with_parcels(|p| look(|s| {
        s.cash = JsNum(1e9);
        let mut out = Vec::new();
        for k in 0..s.listings.len() {
            let mut li = s.listings[k].clone();
            let Some(rec) = lots::resolve_rec_only(p, s, &li.bbl) else { continue };
            // (a small building's rent turns on one flat)
            if rec.class != AssetClass::Multifamily || rec.bldgArea.0 < 15_000.0 || paid(s, &li.bbl).is_none() || li.distress == Some(true) { continue; }
            (li.roll, li.occ, li.resRentPsf) = (None, None, None);
            listings::stamp_li(s, &rec, &mut li, None);
            s.listings[k] = li;
            out.push(rec.bbl.clone());
        }
        out
    }));
    assert!(bbls.len() >= 5);
    let shown: Vec<f64> = bbls.iter().map(|b| look(|s| s.listings.iter().find(|l| l.bbl == *b).unwrap().resRentPsf.unwrap().0)).collect();
    for b in &bbls {
        let ask = look(|s| s.listings.iter().find(|l| l.bbl == *b).unwrap().ask.0);
        let out = actions::act_held("executePurchase", &json!([b, ask, "cash", false, 1]).to_string()).unwrap();
        assert!(!out.starts_with("{\"err"), "{b}: {}", out.split('\u{1}').next().unwrap());
    }
    let run: Value = serde_json::from_str(&engine_rs::month_run_held(r#"{"prologue":true}"#, 0)).unwrap();
    assert!(run["at"].is_null());
    for (b, was) in bbls.iter().zip(shown) {
        let now = look(|s| s.holdings.get(b).unwrap().resRentPsf.unwrap().0);
        assert!((now / was - 1.0).abs() < 0.06, "{b}: bought on ${was:.2} a foot, and it collects ${now:.2} the month after");
    }
}

#[cfg_attr(test, test)]
fn the_town_has_one_average_pay() {
    town();
    let economy = read("payInDollars", json!([]))["avgSalary"].as_f64().unwrap();
    let prices = look(|s| s.econ.natCpi.or(s.econ.cpi).map_or(1.0, |v| v.0));
    let table = read("cityRankings", json!(["Test Town"]));
    let row = table["rows"].as_array().unwrap().iter().find(|r| r["you"] == json!(true)).unwrap()["pay"].as_f64().unwrap();
    assert!((row * prices / economy - 1.0).abs() < 1e-9, "Rankings has ${row:.0} in 2000 dollars, and Economy ${economy:.0} at prices {prices:.2} times 2000's");
}

#[cfg(not(test))]
fn main() {
    a_listing_shows_what_the_tenants_pay();
    the_income_bought_is_the_income_collected();
    the_town_has_one_average_pay();
}
