//! The going rent is read off every lease signed, renewals too (month/econ.rs filtered_read_out).
#![cfg(feature = "typed-state")]

use engine_rs::month::{econ, with_held};
use engine_rs::state::types::Econ;
use std::io::Read;

/// The rent after `months` in which 4 new shops sign at `new` and 8 shops renew at `ren(month)`, in shares of a going rent that opened at 40.
fn read(e: &Econ, months: usize, new: f64, ren: impl Fn(usize) -> f64) -> f64 {
    let mut e = e.clone();
    for (k, v) in [("rentIdx", 40.0), ("effRentIdx", 40.0)] {
        let m = if k == "rentIdx" { &mut e.rentIdx } else { e.effRentIdx.as_mut().unwrap() };
        m.get_mut("retail").unwrap().0 = v;
    }
    (e.rentFilt, e.comps) = (None, Some(Default::default()));
    let start = e.m.unwrap().0;
    for i in 0..months {
        let m = start + i as f64;
        // (each deal a little off the others, up and down alike)
        let one = |at: f64, j: usize, renewal: bool| {
            let x = 40.0 * at * [0.9f64, 1.0 / 0.9, 0.95, 1.0 / 0.95][j % 4];
            let mut c = serde_json::json!({ "m": m, "f": x, "e": x, "b": 5, "nb": x, "sf": 3000, "lb": 5 });
            if renewal { c["r"] = 1.into(); }
            serde_json::from_value(c).unwrap()
        };
        let list = (0..4).map(|j| one(new, j, false)).chain((0..8).map(|j| one(ren(i), j, true)));
        let comps = e.comps.as_mut().unwrap();
        if comps.get("retail").is_none() { comps.set("retail", Vec::new()); }
        comps.get_mut("retail").unwrap().extend(list);
        let (face, eff, ..) = econ::filtered_read_out(&mut e, "retail", m).expect("leases were signed");
        e.rentIdx.get_mut("retail").unwrap().0 = face;
        e.effRentIdx.as_mut().unwrap().get_mut("retail").unwrap().0 = eff;
    }
    e.effRentIdx.unwrap().get("retail").unwrap().0 / 40.0
}

#[cfg_attr(test, test)]
fn renewals_are_read_and_their_usual_gap_is_not() {
    let mut save = String::new();
    flate2::read::GzDecoder::new(&include_bytes!("../regress/conserve-550991-m060.state.json.gz")[..]).read_to_string(&mut save).unwrap();
    assert_eq!(engine_rs::state_hold(&save), "");
    let e = with_held(|s| Ok(s.econ.clone())).unwrap();
    // renewals always a quarter over new leases: that is how renewals are struck, and the rent stands where new leases sign
    let usual = read(&e, 120, 1.0, |_| 1.25);
    assert!((usual - 1.0).abs() < 0.02, "new leases sign at the going rent and it reads {usual:.3} of it");
    // then renewals climb a tenth over their usual gap: some of that is the rent
    let up = read(&e, 126, 1.0, |i| if i < 120 { 1.25 } else { 1.375 });
    assert!(up > usual * 1.005 && up < usual * 1.10, "renewals struck a tenth higher move the rent from {usual:.3} to {up:.3}");
    // and it does not run away: once the new leases have gone on signing where they did, the rent is back with them
    let after = read(&e, 240, 1.0, |i| if i < 120 { 1.25 } else { 1.375 });
    assert!((after - 1.0).abs() < 0.02, "ten years on, new leases sign at the going rent and it reads {after:.3} of it");
    println!("usual {usual:.3}, renewals up {up:.3}, ten years on {after:.3}");
}

#[cfg(not(test))]
fn main() { renewals_are_read_and_their_usual_gap_is_not(); }
