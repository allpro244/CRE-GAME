//! A SHOP'S QUOTED RENT CLIMBS WITH ITS PLACE AS FAR AS LEASES DO. The best corners were quoted at a "market rent" nobody signed at, and one
//! asked for it stood four years without a letter (owner, 2026-12-31). month/bands.rs `read_climb` reads the climb off new leases.
#![cfg(feature = "typed-state")]

use engine_rs::land::{lot::LotReads, market::{Rents, RETAIL}, value};
use engine_rs::month::{bands, rent, subject, tenantmkt, with_held};
use engine_rs::state::types::GameState;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn town(state: &[u8]) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(state)), "");
}

/// Leases that sign for the square root of a place's worth, whatever is quoted: the read comes to one half and stays, the quote with it.
#[test]
fn the_quote_learns_the_climb_that_leases_sign_for() {
    town(include_bytes!("../regress/conserve-550991-m120.state.json.gz"));
    look(|s| {
        let e = &mut s.econ;
        let idx = e.effRentIdx.as_ref().unwrap().get("retail").unwrap().0;
        e.rentClimb = None;
        e.comps.as_mut().unwrap().set("retail", Vec::new());
        // (twelve leases a month, their places from a third to three times the average, each a little off the line)
        let places: Vec<f64> = (0..12).map(|i| -1.1 + 0.2 * i as f64).collect();
        for m in 0..36 {
            for (i, g) in places.iter().enumerate() {
                let climb = e.rentClimb.as_ref().and_then(|c| c.get("retail")).map_or(1.0, |c| value::climb_mult(c.by.0, c.at.0, g.exp()));
                let (signs, quoted) = (idx * (0.5 * g + if (i + m) % 2 == 0 { 0.1 } else { -0.1 }).exp(), idx * g.exp() * climb);
                tenantmkt::record_lease(e, "retail", 200.0 + m as f64, signs, signs, quoted, 2000.0, 5.0, 1.0, false, Some(5.0), Some(*g));
            }
            bands::read_climb(e, "retail", 200.0 + m as f64);
        }
        let c = e.rentClimb.as_ref().unwrap().get("retail").unwrap().clone();
        assert!((c.by.0 - 0.5).abs() < 0.05, "leases climb by half the step, read as {:.3}", c.by.0);
        // twice the place, 1.4 times the rent
        let twice = 2.0 * value::climb_mult(c.by.0, c.at.0, 2.0) / value::climb_mult(c.by.0, c.at.0, 1.0);
        assert!((twice - 2f64.sqrt()).abs() < 0.06, "{twice:.3}");
        // it turns about every lease read, not the first month's
        assert!((c.at.0 - places.iter().sum::<f64>() / 12.0).abs() < 1e-3 && c.n.0 == 36.0 * 12.0, "{:?}", c);
        // offices have no budgets of their own, and no climb is read for them
        bands::read_climb(e, "office", 236.0);
        assert!(e.rentClimb.as_ref().unwrap().get("office").is_none());
    });
}

/// One quantity, one answer: a new shop's rent on a lot (the land's pro forma) climbs as a standing one's there does.
#[test]
fn a_scheme_and_a_standing_shop_climb_alike() {
    town(include_bytes!("../regress/conserve-550991-m120.state.json.gz"));
    engine_rs::month::lots::with_parcels(|p| { look(|s| {
        let mut seen = 0;
        for (_, rec) in p.0.iter().filter(|(_, r)| r.class.as_str() == "retail" && r.product.is_none() && r.bldgArea.0 > 0.0).take(60) {
            let b = value::Built { class: RETAIL, mix: value::Mix { k: [RETAIL, 0, 0, 0], v: [1.0, 0.0, 0.0, 0.0], n: 1 }, bldg_area: rec.bldgArea.0, floors: rec.floors.0, build_spec: 0.5, product: None,
                retail_draw: rec.retailDraw.map(|d| d.0), demand: rec.demandScore.0, year_built: rec.yearBuilt.0, lot_front: rec.lotFront.map_or(0.0, |x| x.0), lot_depth: rec.lotDepth.map_or(0.0, |x| x.0), net: 0.8 };
            let mut read = |climb: bool| {
                s.econ.rentClimb = climb.then(|| { let mut m = engine_rs::state::JsMap::new(); m.set("retail", serde_json::from_value(serde_json::json!({ "by": 0.5, "at": -0.1, "n": 40, "P": 0.01 })).unwrap()); m });
                let mk = engine_rs::month::land::market_of(&s.econ).unwrap();
                let leg = LotReads::new(&mk, b.loc(), [0.0; 4], 0.5).leg_rent(&b, &Rents::of(&mk), RETAIL);
                (rent::market_leg_rent(rec, &s.econ, "retail", Some(0.7)), leg)
            };
            let (flat, full) = (read(false), read(true));
            let (standing, scheme) = (full.0 / flat.0, full.1 / flat.1);
            assert!((standing / scheme - 1.0).abs() < 1e-9, "{}: standing x{standing:.4}, scheme x{scheme:.4}", rec.address);
            seen += 1;
        }
        assert!(seen > 20, "only {seen} shops");
    }) });
}

/// A building's own leases were read against the full step in a save from before. When the climb takes the shortfall off its quote, its own read
/// gives that part back: the appraised rent stays by what its leases signed for, and is not cut twice.
#[test]
fn an_old_read_does_not_take_the_climb_off_twice() {
    town(include_bytes!("../regress/conserve-550991-m120.state.json.gz"));
    engine_rs::month::lots::with_parcels(|p| { look(|s| {
        s.econ.m = Some(engine_rs::state::JsNum(120.0));
        s.econ.rentClimb = None;
        let worth = |s: &GameState, r: &engine_rs::state::types::ParcelRecord| rent::market_leg_rent(r, &s.econ, "retail", Some(0.7));
        let shop = p.0.iter().map(|x| &x.1).filter(|r| r.class.as_str() == "retail" && r.product.is_none() && r.bldgArea.0 > 0.0)
            .max_by(|a, b| worth(s, a).total_cmp(&worth(s, b))).unwrap().clone();
        let quote = |s: &GameState| rent::use_rent_psf_yr(&shop, &s.econ, "standard", "retail", Some(0.7));
        let appraised = |s: &GameState| rent::appr_rent_psf_yr(&shop, &s.econ, "standard", "retail", Some(0.7));
        let full = quote(s);
        let signed = 0.6 * full;
        for _ in 0..12 { subject::note_subject_rent(&mut s.econ, &shop, "retail", 120.0, signed, full); }
        let before = appraised(s);
        assert!((before / signed - 1.0).abs() < 0.06, "read at {before:.2} against {signed:.2} signed");
        let mut m = engine_rs::state::JsMap::new();
        m.set("retail", serde_json::from_value(serde_json::json!({ "by": 0.5, "at": -0.1, "n": 40, "P": 0.01 })).unwrap());
        s.econ.rentClimb = Some(m);
        let after = appraised(s);
        assert!(quote(s) < 0.75 * full, "the best shop's quote falls: {:.2} from {full:.2}", quote(s));
        assert!((after / before - 1.0).abs() < 0.06, "appraised at {after:.2}, {before:.2} before the climb");
        // and a lease signed after it is read against the quote of its day
        let now = quote(s);
        subject::note_subject_rent(&mut s.econ, &shop, "retail", 120.0, signed, now);
        assert!((appraised(s) / signed - 1.0).abs() < 0.06, "{:.2} against {signed:.2}", appraised(s));
    }) });
}
