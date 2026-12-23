//! A NEW TOWN OPENS IN BALANCE: land at what builders and land funds bid for it, City Hall at the property tax its own budget
//! asks for, no more floor going up than the town's crews build. After that property closes the budget each July.
#![cfg(feature = "typed-state")]

use engine_rs::land as kernel;
use engine_rs::month::{citygov, citygrowth, land, lots, tables as T};
use engine_rs::state::{types::*, JsNum, Nullable};
use std::io::Read;
use std::sync::OnceLock;

fn gz(name: &str) -> String {
    let p = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("regress").join(name);
    let mut s = String::new();
    flate2::read::GzDecoder::new(std::fs::File::open(p).unwrap()).read_to_string(&mut s).unwrap();
    s
}
fn lots_in() {
    engine_rs::state::load_parcels(&gz("town0.parcels-6a0d2a4c.json.gz")).unwrap();
    engine_rs::state::load_adjacency(&gz("town0.adjacency.json.gz")).unwrap();
}
/// A new game on the test town, dealt once for all the tests here.
fn new_town() -> GameState {
    static TOWN: OnceLock<String> = OnceLock::new();
    lots_in();
    let text = TOWN.get_or_init(|| {
        let mut s = engine_rs::creation::new_game(12007.0, 2_500_000.0, None, None, true).unwrap();
        engine_rs::creation::first_listings(&mut s).unwrap();
        serde_json::to_string(&s).unwrap()
    });
    serde_json::from_str(text).unwrap()
}
/// What the year ahead costs City Hall more than it brings in, over the roll: the points its property tax is short.
fn short_of_budget(g: &CityGov, m: f64) -> f64 {
    let due: f64 = g.bonds.iter().filter(|b| b.kind.as_str() != "note" && b.matM.0 > m && b.matM.0 <= m + 12.0).map(|b| b.face.0).sum();
    (g.op12.0 + due - g.rev12.0) / g.assessed.0
}

#[test]
fn a_lot_opens_at_what_is_bid_for_it() {
    let mut s = new_town();
    let read = |s: &GameState| lots::with_parcels(|p| {
        let m = land::market_of(&s.econ).unwrap();
        let cx = kernel::Ctx::new(&m);
        let mut v: Vec<(f64, f64, f64)> = p.0.iter().filter_map(|(b, _)| lots::resolve_rec_only(p, s, b)).filter(|r| r.lotArea.0 > 0.0).map(|mut r| {
            r.landKept = None;
            let w = kernel::land_read_whole(&land::rec_of(&r, &s.econ).unwrap(), &cx);
            assert!(w.psf > 0.0, "{} opens at ${}", r.bbl, w.psf);
            (if (6_000.0..=20_000.0).contains(&r.lotArea.0) { r.demandScore.0 } else { 0.0 }, w.psf, w.income)
        }).collect();
        v.sort_by(|a, b| b.0.total_cmp(&a.0));
        v
    });
    let was = read(&s);
    let best = (was[..10].iter().map(|x| (x.1 / x.2).ln()).sum::<f64>() / 10.0).exp();
    println!("the ten best lots open at x{best:.3} of what a builder would pay");
    // the map's own number for a lot, twice as high: no lot's price hears of it
    s.econ.landIdx = JsNum(s.econ.landIdx.0 * 2.0);
    for (a, b) in was.iter().zip(read(&s)) { assert!((a.1 / b.1 - 1.0).abs() < 1e-9, "a lot at ${:.0} went to ${:.0} on the map's number alone", a.1, b.1); }
    // what the day's bidders wrote does move it
    assert!(s.econ.landComps.as_ref().is_some_and(|c| c.0.iter().any(|(_, x)| x.w.0 > 0.0)), "the opening's bids are not in the evidence");
}

#[test]
fn city_hall_opens_at_the_tax_its_budget_needs() {
    let s = new_town();
    let g = s.econ.gov.as_ref().expect("City Hall is open on the first day");
    let (rate, short) = (g.policy.propRate.0, short_of_budget(g, s.month.0));
    println!("City Hall opens at {:.3}%, {:+.4} points from what its budget needs, wages taxed at {}", rate * 100.0, short * 100.0, g.policy.wageRate.0);
    assert!((short * 100.0).abs() < 0.05, "the rate is {:.3} points short", short * 100.0);
    assert_eq!(g.policy.wageRate.0, 0.0);
    let island = s.econ.eco.as_ref().and_then(|e| e.island.as_ref()).expect("the town's own people are counted");
    assert!(island.jobs.0 > 0.0, "City Hall set its taxes against the whole region's jobs");
    assert!((s.econ.taxMult.unwrap().0 * T::TAX_RATE - rate).abs() < 1e-9, "buildings are priced at another rate");
}

#[test]
fn property_closes_the_budget_whoever_the_mayor_is() {
    lots_in();
    let saved = gz("conserve-550991-m060.state.json.gz");
    for who in ["growth", "populist", "austerity"] {
        let mut s: GameState = serde_json::from_str(&saved).unwrap();
        let from = s.month.0;
        let g = s.econ.gov.as_mut().unwrap();
        g.mayor.platform = Platform::from_js(who).unwrap();
        g.mayor.nextElectionM = JsNum(1e9);
        let wage = g.policy.wageRate.0;
        // the town stands still for ten years, so the budget is all that moves
        s.comps = None;
        for i in 1..=120 {
            s.month = JsNum(from + i as f64);
            citygov::tick_city_gov(&mut s);
            let g = s.econ.gov.as_ref().unwrap();
            assert!(g.policy.wageRate.0 <= wage, "{who}: a new tax on wages in month {i}");
        }
        let g = s.econ.gov.as_ref().unwrap();
        let (short, cash) = (short_of_budget(g, s.month.0), g.cash.0 / g.op12.0 * 12.0);
        println!("{who}: property {:.2}%, {:+.3} points short, wages {:.2}% (were {:.2}%), services {:.2}, {cash:.1} months in cash", g.policy.propRate.0 * 100.0, short * 100.0, g.policy.wageRate.0 * 100.0, wage * 100.0, g.policy.service.0);
        assert!((short * 100.0).abs() < 0.05, "{who}: {:.3} points short", short * 100.0);
        assert!((1.0..=4.0).contains(&cash), "{who}: {cash:.1} months in cash");
        assert!(matches!(g.control, Nullable::Null), "{who}: a control board");
    }
}

#[test]
fn the_opening_builds_what_its_crews_can() {
    let s = new_town();
    let n = lots::with_parcels(|p| p.len());
    // the floor the town's crews have in hand, by use: its ordinary building in a year over the time a building takes
    let crews = citygrowth::crew_capacity(n, &s.econ).round() * citygrowth::TYPICAL_SF;
    let w = |k: &str| { let b = T::get(T::BUILD_MONTHS, k).unwrap(); s.econ.stock.get(k).unwrap().0 * T::get(T::COMPLETION_SHARE, k).unwrap() * (b[0] + b[1]) / 2.0 };
    let uses = ["office", "retail", "multifamily", "industrial"];
    let all: f64 = uses.iter().map(|k| w(k)).sum();
    let (mut up, mut largest) = ([0.0; 4], [0.0; 4]);
    for j in s.cityJobs.iter().flatten() {
        let i = uses.iter().position(|k| *k == engine_rs::month::devmonth::dominant_of(&engine_rs::month::groundbreak::dev_mix(&j.r#use))).unwrap();
        up[i] += j.sf.0;
        largest[i] = f64::max(largest[i], j.sf.0);
    }
    for (i, k) in uses.iter().enumerate() {
        let share = crews * w(k) / all;
        println!("{k}: {:.0} sf going up, its crews' share {share:.0}", up[i]);
        // whole buildings cannot match a share to the foot: within half of one (creation/pipeline_open.rs Want::place)
        assert!(up[i] <= share + largest[i] / 2.0, "{k}: {:.0} sf going up in a town whose crews hold {share:.0}", up[i]);
    }
    assert!(up.iter().sum::<f64>() > 0.0, "nothing is going up");
}

#[test]
fn leases_do_not_all_come_up_at_once() {
    let s = new_town();
    let m = s.month.0;
    for k in ["office", "retail", "industrial"] {
        let firms: Vec<&Tenant> = s.econ.streetRolls.as_ref().unwrap().0.iter().flat_map(|(_, r)| r.t.iter()).filter(|t| t.r#use.map_or("office", |u| u.as_str()) == k).collect();
        let all: f64 = firms.iter().map(|t| t.sf.0).sum();
        let year = |y: f64| firms.iter().filter(|t| t.endM.0 > m + 12.0 * y && t.endM.0 <= m + 12.0 * (y + 1.0)).map(|t| t.sf.0).sum::<f64>() / all;
        let by: Vec<f64> = (0..10).map(|y| year(y as f64)).collect();
        println!("{k}: share of the let floor whose lease ends in years 1 to 10: {}", by.iter().map(|x| format!("{:.0}%", x * 100.0)).collect::<Vec<_>>().join(" "));
        // leases run 5 to 10 years, so an even town sees 10 to 20% of its floor come up in a year
        assert!(by.iter().all(|x| *x < 0.30), "{k}: {:.0}% of the let floor comes up in one year", by.iter().fold(0.0f64, |a, x| a.max(*x)) * 100.0);
    }
}
