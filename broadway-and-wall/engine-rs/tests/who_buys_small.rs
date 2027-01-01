//! Who buys the small buildings, and what they cost a firm that has many (month/staff.rs, closingcost.rs).
//! Five firms held most of a town: the two hundredth building cost its owner no more to buy or to look after than the second.
#![cfg(feature = "typed-state")]

use engine_rs::month::{closingcost, dealview, firmbills, firmplans, lots, maturities::Town, mind, monthclose, staff, tables as T, tape, with_held};
use engine_rs::state::types::*;
use engine_rs::state::{JsMap, JsNum};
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
fn read<T>(f: impl FnOnce(&mut GameState) -> T) -> T {
    let mut out = None;
    with_held(|s| { out = Some(f(s)); Ok(()) }).unwrap();
    out.unwrap()
}

/// The same building is worth less to a firm that has to pay somebody to look after it, and the smaller it is the more so.
#[cfg_attr(test, test)]
fn a_small_building_costs_a_big_firm_more_of_its_worth() {
    town();
    let (small, large) = read(|s| {
        let i = (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none()).max_by_key(|&i| s.rivals[i].bbls.len()).unwrap();
        let mut few = s.rivals[i].clone();
        (few.bldgs, few.deals) = (Some(JsNum(2.0)), Some(Vec::new()));
        let mut many = few.clone();
        many.bldgs = Some(JsNum(200.0));
        let (mut small, mut large) = (Vec::new(), Vec::new());
        lots::with_parcels(|p| Town::new(s, p).read(s, |lp, recs, lot_for| {
            for (b, _) in p.0.iter() {
                let Some(rec) = recs(b).filter(|r| r.bldgArea.0 > 0.0 && r.class != AssetClass::Land && s.holdings.get(&r.bbl).is_none() && !few.bbls.contains(&r.bbl)) else { continue };
                let into = if rec.bldgArea.0 < 8_000.0 { &mut small } else if rec.bldgArea.0 > 60_000.0 { &mut large } else { continue };
                if into.len() >= 40 { continue; }
                let v = tape::market_appraisal_as(s, lp, &rec, b, None);
                let Some(view) = dealview::deal_view(s, lp, &rec, b, v, None, None, false, false, false, false) else { continue };
                let at = |r: &Rival| firmplans::firm_limit(s, lp, recs, r, &rec, Some(&view), &Default::default(), lot_for(&rec).as_ref()).map(|l| l.max);
                let (Some(a), Some(n)) = (at(&few), at(&many)) else { continue };
                if a > 0.0 { into.push(1.0 - n / a); }
            }
        }));
        let mean = |v: &[f64]| { assert!(v.len() >= 5, "only {} to read", v.len()); v.iter().sum::<f64>() / v.len() as f64 };
        (mean(&small), mean(&large))
    });
    println!("{:.1}% less for a small building, {:.1}% for a large one", 100.0 * small, 100.0 * large);
    assert!(small > 0.02 && small > 3.0 * large, "{:.1}% less for a small building, {:.1}% for a large one", 100.0 * small, 100.0 * large);
}

/// An institution pays less for a building that is not Class A than it would for the same one if it were; other money, the
/// same (firmplans.rs off_grade). A point under the line costs next to nothing: at a step there it bought a building a point
/// over as Class A for good, and sold it a year later.
#[cfg_attr(test, test)]
fn an_institution_asks_more_of_an_ordinary_building() {
    let more = |short: f64| firmplans::off_grade("core_open_end", None, "office", short);
    assert!(more(0.0) == 0.0 && more(1.0) < 0.002 && more(5.0) < more(15.0) && more(15.0) < more(70.0) && more(70.0) <= 0.04, "{} {} {}", more(1.0), more(15.0), more(70.0));
    town();
    read(|s| {
        let firm = |s: &GameState, institution: bool| {
            let i = (0..s.rivals.len()).find(|&i| s.rivals[i].failedM.is_none() && match mind::mind_of(s, &s.rivals[i]).capital {
                CapitalSource::PensionSma | CapitalSource::CoreOpenEnd | CapitalSource::ReitListed => institution,
                CapitalSource::Syndicator | CapitalSource::PrivateOperator | CapitalSource::ValueAddFund => !institution,
                _ => false,
            });
            s.rivals[i.unwrap()].clone()
        };
        for (r, institution) in [(firm(s, true), true), (firm(s, false), false)] {
            let mut ratio = Vec::new();
            lots::with_parcels(|p| Town::new(s, p).read(s, |lp, recs, lot_for| {
                for (b, _) in p.0.iter() {
                    if ratio.len() >= 40 { break; }
                    let Some(rec) = recs(b).filter(|x| x.bldgArea.0 > 0.0 && x.class != AssetClass::Land && s.holdings.get(&x.bbl).is_none() && !r.bbls.contains(&x.bbl)) else { continue };
                    let v = tape::market_appraisal_as(s, lp, &rec, b, None);
                    let Some(view) = dealview::deal_view(s, lp, &rec, b, v, None, None, false, false, false, false).filter(|v| v.short_a > 0.0) else { continue };
                    let better = dealview::DealView { short_a: 0.0, ..view.clone() };
                    let at = |v: &dealview::DealView| firmplans::firm_limit(s, lp, recs, &r, &rec, Some(v), &Default::default(), lot_for(&rec).as_ref()).map(|l| l.max);
                    if let (Some(a), Some(n)) = (at(&better), at(&view)) { ratio.push(n / a); }
                }
            }));
            assert!(ratio.len() >= 10, "only {} buildings to read", ratio.len());
            let mean = ratio.iter().sum::<f64>() / ratio.len() as f64;
            println!("{}: {mean:.2} of what it would pay for Class A", r.name);
            assert!(if institution { mean < 0.95 } else { ratio.iter().all(|x| *x == 1.0) }, "{} pays {mean:.3} of its Class A price", r.name);
        }
    });
}

/// Your firm and a competitor pay the same people for the same buildings and closings, and close on the same terms.
#[cfg_attr(test, test)]
fn you_pay_what_they_pay() {
    town();
    read(|s| {
        // (a firm with no investors who want an outside appraisal of every building)
        let i = (0..s.rivals.len()).find(|&i| s.rivals[i].failedM.is_none() && matches!(mind::mind_of(s, &s.rivals[i]).capital, CapitalSource::ReitListed | CapitalSource::Syndicator)).unwrap();
        s.rivals[i].deals = Some(Vec::new());
        let office = |s: &mut GameState, n: f64| { s.rivals[i].bldgs = Some(JsNum(n)); firmbills::office_cost_monthly(s, &s.rivals[i], 50e6) };
        let theirs = 12.0 * (office(s, 46.0) - office(s, 16.0));
        let yours = staff::payroll_yr(s, 46.0, 0.0) - staff::payroll_yr(s, 16.0, 0.0);
        assert!((theirs - yours).abs() <= 12.0, "{theirs} a year for 30 more buildings, yours {yours}");
        assert!(yours > 0.0 && staff::payroll_yr(s, T::ASSETS_PER_AM, T::CLOSES_PER_PRO) == 0.0, "the first few are the owner's own work");
        // yours is charged with the month
        let (people, all) = lots::with_parcels(|p| (monthclose::your_payroll_yr(s, p), monthclose::firm_overhead_monthly(s, p)));
        assert!(all * 12.0 >= people, "{people} a year of staff in {all} a month of overhead");
        // a closing's reports and lawyer are one bill: a share of a small price, next to nothing of a large one
        let share = |px: f64| closingcost::cost(s, px) / px;
        assert!(share(1e6) > 2.0 * share(1e7) && share(1e8) < 0.01, "{} {} {}", share(1e6), share(1e7), share(1e8));
    });
}
