//! What an office costs to run is BOMA's figure, the same wherever it is read, and it takes the share of income it takes
//! in life (month/tables.rs OPEX_CONTROLLABLE).
#![cfg(feature = "typed-state")]

use engine_rs::month::{flats, land, lots, tables as T, value, with_held};
use engine_rs::state::types::AssetClass;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}

#[test]
fn an_office_costs_what_boma_found() {
    let of = |t: &[(&str, f64)]| t.iter().find(|x| x.0 == "office").unwrap().1;
    // $13.34 a foot in 2014, less the property tax ($4.22) and the administration the manager's fee stands for ($1.43)
    let boma = (13.34 - 4.89 * 4.01 / 4.65 - 1.43) * 313.7 / 236.7;
    let ours = of(T::OPEX_CONTROLLABLE) + of(T::OPEX_FIXED);
    assert!((ours - boma).abs() < 0.05, "{ours} against {boma}");
    // the land's price and the building's read the same costs
    assert_eq!((engine_rs::land::value::OPEX_CONTROLLABLE[0], engine_rs::land::value::OPEX_FIXED[0]), (of(T::OPEX_CONTROLLABLE), of(T::OPEX_FIXED)));
}

#[test]
fn a_towns_offices_pay_about_what_real_ones_do_to_run() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    let share = with_held(|s| {
        let s = &*s;
        let mk = land::market_of(&s.econ).expect("a land market");
        let lp = value::LandPx::new(&s.econ, Some(&mk));
        lots::with_parcels(|p| {
            let (mut income, mut costs) = (0.0, 0.0);
            for b in p.keys() {
                let Some(rec) = lots::resolve_rec_only(p, s, b).filter(|r| r.class == AssetClass::Office && r.bldgArea.0 > 0.0) else { continue };
                let grade = flats::grade_of(s, &rec);
                let l = value::noi_lines(&rec, &s.econ, grade, false, None);
                income += l.egi;
                costs += l.opex + l.mgmt + value::asset_value(&lp, &rec, &s.econ, grade, None) * value::tax_rate(&s.econ);
            }
            Ok(costs / income)
        })
    }).unwrap();
    // BOMA: 44%. A saved town was dealt before the costs were right, so its rents are low for them
    assert!((0.40..0.62).contains(&share), "{share}");
}
