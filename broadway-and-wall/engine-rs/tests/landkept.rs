//! A LOT'S PRICE FOLLOWS THE EVIDENCE OVER A YEAR (apprmonth.rs tick_land_kept): a jump in yields does not jump the price of
//! land, it does reach it, and a lot that changes its size is priced afresh.
#![cfg(feature = "typed-state")]

use engine_rs::month::{self, apprmonth, land, lots, value};
use engine_rs::state::{types::GameState, JsNum};
use std::io::Read;

fn gz(name: &str) -> String {
    let p = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("regress").join(name);
    let mut s = String::new();
    flate2::read::GzDecoder::new(std::fs::File::open(p).unwrap()).read_to_string(&mut s).unwrap();
    s
}
fn town(s: &GameState) -> f64 {
    lots::with_parcels(|p| {
        let mk = land::market_of(&s.econ).unwrap();
        let lp = value::LandPx::new(&s.econ, Some(&mk));
        p.0.iter().filter_map(|(b, _)| lots::resolve_rec_only(p, s, b)).filter(|r| r.lotArea.0 > 0.0).map(|r| { let v = lp.value(&r); assert!(v > 0.0, "{} is worth {v}", r.bbl); v }).sum()
    })
}

#[test]
fn a_jump_in_yields_reaches_the_price_of_land_over_a_year() {
    engine_rs::state::load_parcels(&gz("town0.parcels-6a0d2a4c.json.gz")).unwrap();
    engine_rs::state::load_adjacency(&gz("town0.adjacency.json.gz")).unwrap();
    month::hold_json(&gz("conserve-550991-m060.state.json.gz")).unwrap();
    month::with_held(|s| {
        lots::with_parcels(|p| apprmonth::tick_land_kept(s, p));
        let was = town(s);
        for k in ["office", "retail", "multifamily", "industrial"] { let c = s.econ.capRate.get(k).unwrap().0; s.econ.capRate.set(k, JsNum(c * 1.33)); }
        assert!((town(s) / was - 1.0).abs() < 1e-9, "the price moved before any month");
        let mut at = vec![1.0];
        for _ in 0..24 { lots::with_parcels(|p| apprmonth::tick_land_kept(s, p)); at.push(town(s) / was); }
        println!("yields up a third: land at {:.3} after a month, {:.3} after a year, {:.3} after two", at[1], at[12], at[24]);
        assert!(at[1] < 1.0 && at[1] > 0.93, "the first month took it to {:.3}", at[1]);
        // half of the change in a year, a quarter more in the next
        let (one, two) = (1.0 - at[12], 1.0 - at[24]);
        assert!((two / one - 1.5).abs() < 0.02, "a year took {one:.3}, two took {two:.3}");
        // a lot cut to half its size is a new lot
        lots::with_parcels(|p| {
            let mk = land::market_of(&s.econ).unwrap();
            let lp = value::LandPx::new(&s.econ, Some(&mk));
            let mut r = p.0.iter().filter_map(|(b, _)| lots::resolve_rec_only(p, s, b)).find(|r| r.landKept.is_some() && r.lotArea.0 > 5000.0).unwrap();
            r.lotArea = JsNum(r.lotArea.0 / 2.0);
            let half = lp.psf(&r);
            r.landKept = None;
            assert_eq!(half, lp.psf(&r));
        });
        Ok(())
    }).unwrap();
}

/// A bad lot is still worth what the cheapest places pay for a house lot.
#[test]
fn no_lot_is_worth_less_than_a_house_lot() {
    engine_rs::state::load_parcels(&gz("town0.parcels-6a0d2a4c.json.gz")).unwrap();
    engine_rs::state::load_adjacency(&gz("town0.adjacency.json.gz")).unwrap();
    month::hold_json(&gz("conserve-550991-m060.state.json.gz")).unwrap();
    let mut s: GameState = month::with_held(|s| Ok(s.clone())).unwrap();
    // nothing pays to build: rents at a tenth
    for k in ["office", "retail", "multifamily", "industrial"] {
        for m in [Some(&mut s.econ.rentIdx), s.econ.effRentIdx.as_mut()].into_iter().flatten() { let v = m.get(k).unwrap().0; m.set(k, JsNum(v * 0.1)); }
    }
    s.landKept = None;
    let cpi = s.econ.cpi.map_or(1.0, |v| v.0);
    lots::with_parcels(|p| {
        let mk = land::market_of(&s.econ).unwrap();
        let lp = value::LandPx::new(&s.econ, Some(&mk));
        let mut least = f64::INFINITY;
        for (b, _) in p.0.iter() {
            let Some(r) = lots::resolve_rec_only(p, &s, b) else { continue };
            if r.lotArea.0 >= 1_000.0 { least = least.min(lp.value(&r) / cpi); }
        }
        println!("with rents at a tenth the cheapest lot is worth {least:.0} opening dollars");
        assert!(least > 3_000.0, "{least:.0}");
    });
}

/// Lots joined are worth that day what they were, and then move to what they are worth as one site, never under what they
/// are worth apart: a third lot joined later comes in the same way.
#[test]
fn a_joined_site_starts_from_its_lots() {
    engine_rs::state::load_parcels(&gz("town0.parcels-6a0d2a4c.json.gz")).unwrap();
    engine_rs::state::load_adjacency(&gz("town0.adjacency.json.gz")).unwrap();
    month::hold_json(&gz("conserve-550991-m060.state.json.gz")).unwrap();
    month::with_held(|s| {
        s.merged = None;
        lots::with_parcels(|p| apprmonth::tick_land_kept(s, p));
        let price = |s: &GameState, b: &str, fresh: bool| lots::with_parcels(|p| {
            let mk = land::market_of(&s.econ).unwrap();
            let lp = value::LandPx::new(&s.econ, Some(&mk));
            let mut r = lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), b).unwrap();
            if fresh { r.landKept = None; }
            (lp.value(&r), r)
        });
        // sets of three lots on one block, the first ten blocks that have them
        let mut sets: Vec<Vec<String>> = Vec::new();
        lots::with_parcels(|p| for (b, r) in p.0.iter() {
            if sets.len() == 10 && sets[9].len() == 3 { break; }
            if s.landKept.as_ref().unwrap().get(b).is_none() { continue; }
            match sets.last_mut() {
                Some(l) if l.len() < 3 && p.get(&l[0]).unwrap().block == r.block => l.push(b.clone()),
                Some(l) if l.len() < 3 => *l = vec![b.clone()],
                _ => sets.push(vec![b.clone()]),
            }
        });
        let (mut up, mut held) = (0, 0);
        for set in &sets {
            let apart: Vec<(f64, f64)> = set.iter().map(|b| (price(s, b, false).0, price(s, b, true).0)).collect();
            let recs: Vec<_> = set.iter().map(|b| price(s, b, false).1).collect();
            let kept = s.landKept.clone();
            let near = |a: f64, b: f64| (a / b - 1.0).abs() < 1e-6;
            let mut m = engine_rs::state::JsMap::new();
            m.set(&set[1], set[0].clone());
            s.merged = Some(m);
            let (two, r) = price(s, &set[0], false);
            assert!(near(two, apart[0].0 + apart[1].0), "{set:?}: two lots at {} and {} joined at {two}", apart[0].0, apart[1].0);
            assert!(r.demandScore.0 <= recs[0].demandScore.0.max(recs[1].demandScore.0) + 1e-9, "{set:?}: joining raised demand to {}", r.demandScore.0);
            assert!(r.lotFront.unwrap().0 <= recs[0].lotFront.unwrap().0 + recs[1].lotFront.unwrap().0 + 1e-6, "{set:?}: more street than its lots had");
            assert!((r.lotFront.unwrap().0 * r.lotDepth.unwrap().0 / r.lotArea.0 - 1.0).abs() < 0.2, "{set:?}: a shape its ground does not fill");
            lots::with_parcels(|p| apprmonth::tick_land_kept(s, p));
            let (site, third) = (price(s, &set[0], false).0, price(s, &set[2], false).0);
            s.merged.as_mut().unwrap().set(&set[2], set[0].clone());
            assert!(near(price(s, &set[0], false).0, site + third), "{set:?}: a third lot joined to the two");
            // the market held still: ten years on it is at what the site is worth, or at its lots'
            for _ in 0..120 { lots::with_parcels(|p| apprmonth::tick_land_kept(s, p)); }
            let (end, whole, parts) = (price(s, &set[0], false).0, price(s, &set[0], true).0, apart.iter().map(|x| x.1).sum::<f64>());
            assert!((end / whole.max(parts) - 1.0).abs() < 0.02, "{set:?}: ended at {end}, one site {whole}, apart {parts}");
            if whole > parts { up += 1 } else { held += 1 }
            s.merged = None;
            s.landKept = kept;
        }
        println!("{} sites: {up} worth more as one, {held} held at what their lots are worth", sets.len());
        assert!(sets.len() == 10 && up > 0 && held > 0);
        Ok(())
    }).unwrap();
}
