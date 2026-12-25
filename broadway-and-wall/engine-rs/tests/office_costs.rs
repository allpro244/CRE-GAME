//! What an office costs to run is BOMA's figure, the same wherever it is read (month/tables.rs OPEX_CONTROLLABLE).
#![cfg(feature = "typed-state")]

use engine_rs::month::tables as T;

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
