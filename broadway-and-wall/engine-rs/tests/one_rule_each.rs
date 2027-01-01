//! What a competitor's lot owes when its building starts, and an older save's building whose land is sold.
#![cfg(feature = "typed-state")]

use engine_rs::month::{apprmonth, breakplans, credit, devplan, groundbreak, lots, rivaldebt, streetmonth, with_held};
use engine_rs::state::types::{CityLoan, GameState, HoldingGroundRentOut};
use engine_rs::state::JsNum;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn town(f: impl FnOnce(&mut GameState)) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| { f(s); Ok(()) }).unwrap();
}

/// A building starts on a lot with a loan: the new loan repays the lot's, and what the firm owes when all is drawn is no
/// more than on the same lot with nothing owed on it. What it owed on the lot it has to put in itself.
#[cfg_attr(test, test)]
fn a_mortgaged_lot_is_not_the_builders_own_money() {
    town(|s| lots::with_parcels(|p| {
        let any = s.cityLoans.as_ref().unwrap().0[0].1.clone();
        let mut read = 0;
        for i in 0..s.rivals.len() {
            if s.rivals[i].failedM.is_some() || read == 3 { continue; }
            let id = s.rivals[i].id.clone();
            for b in s.rivals[i].bbls.iter().map(|b| b.to_string()).collect::<Vec<_>>() {
                let Some(rec) = lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), &b) else { continue };
                if rec.bldgArea.0 > 0.0 || !(rec.lotArea.0 > 2500.0) || s.cityJobs.iter().flatten().any(|j| j.bbl == b) { continue; }
                let land = 400_000.0;
                let start = |owed: f64| -> Option<(GameState, f64, f64, f64)> {
                    let mut t = s.clone();
                    t.rivals[i].cash = JsNum(1e9);
                    let loans = t.cityLoans.as_mut().unwrap();
                    loans.remove(&b);
                    if owed > 0.0 { loans.set(&b, CityLoan { bbl: b.clone(), obligorId: id.clone(), balance: JsNum(owed), product: None, ..any.clone() }); }
                    rivaldebt::sync_debt(&mut t, i);
                    let ground = breakplans::CityGround { quiet: true, spec: Some(0.5), ltc: None, firm_id: Some(&id), land_basis: Some(land), product: None };
                    if !breakplans::break_city_ground(&mut t, p, None, &b, &rec, "multifamily", 3.0, 0.6, &ground) { return None; }
                    let (debt, left, most, cost) = { let j = t.cityJobs.as_ref().unwrap().iter().find(|j| j.bbl == b).unwrap();
                        (j.debt.unwrap().0, j.equityLeft.unwrap().0, j.commitment.unwrap().0, j.cost.unwrap().0) };
                    let on_lot = t.cityLoans.as_ref().unwrap().get(&b).map_or(0.0, |x| x.balance.0);
                    (most > 0.0).then_some((t, debt + on_lot, left, on_lot + (cost - land - left)  + debt))
                };
                let Some((_, d0, left0, all0)) = start(0.0) else { continue };
                let (t, d1, left1, all1) = start(240_000.0).expect("the same job on a mortgaged lot");
                assert!(t.cityLoans.as_ref().unwrap().get(&b).is_none(), "{b}: the lot's old loan is still there beside the building's");
                assert_eq!((d0, d1), (0.0, 240_000.0), "{b}: what is owed the day it starts");
                assert!((left1 - left0 - 240_000.0).abs() <= 1.0, "{b}: ${left0:.0} of its own money to come with the lot paid for, ${left1:.0} with $240,000 owed on it");
                assert!((all1 - all0).abs() <= 1.0, "{b}: it will owe ${all0:.0} on the building with the lot paid for, ${all1:.0} with a loan on the lot");
                read += 1;
                break;
            }
        }
        assert!(read > 0, "no lot read");
    }));
}

/// A firm that builds on land it already had pays off the lot's mortgage in cash as its construction loan closes, as you do.
#[cfg_attr(test, test)]
fn a_firm_building_on_its_own_land_pays_off_the_lot() {
    town(|s| lots::with_parcels(|p| {
        let any = s.cityLoans.as_ref().unwrap().0[0].1.clone();
        let mut read = 0;
        for i in 0..s.rivals.len() {
            if s.rivals[i].failedM.is_some() || read == 3 { continue; }
            let id = s.rivals[i].id.clone();
            for b in s.rivals[i].bbls.iter().map(|b| b.to_string()).collect::<Vec<_>>() {
                let Some(rec) = lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), &b) else { continue };
                if rec.bldgArea.0 > 0.0 || !(rec.lotArea.0 > 2500.0) || s.cityJobs.iter().flatten().any(|j| j.bbl == b) { continue; }
                let Some(u) = devplan::underwrite_development(s, p, &b, "multifamily", 3.0, 0.6, None, 0.0, None, 0.5, None, None).filter(|u| u.plan.commitment > 0.0) else { continue };
                let start = |owed: f64| {
                    let mut t = s.clone();
                    t.rivals[i].cash = JsNum(1e9);
                    let loans = t.cityLoans.as_mut().unwrap();
                    loans.remove(&b);
                    if owed > 0.0 { loans.set(&b, CityLoan { bbl: b.clone(), obligorId: id.clone(), balance: JsNum(owed), product: None, ..any.clone() }); }
                    rivaldebt::sync_debt(&mut t, i);
                    groundbreak::break_ground(&mut t, p, i, &b, &rec, "multifamily", &u.plan, false, false, None);
                    (t.cityLoans.as_ref().unwrap().get(&b).map_or(0.0, |x| x.balance.0), t.rivals[i].debt.0, t.rivals[i].cash.0)
                };
                let ((_, debt0, cash0), (on_lot, debt1, cash1)) = (start(0.0), start(240_000.0));
                assert_eq!(on_lot, 0.0, "{b}: the lot's mortgage is still there beside the construction loan");
                assert!((debt1 - debt0).abs() <= 1.0 && (cash0 - cash1 - 240_000.0).abs() <= 1.0, "{b}: owes ${:.0} more and has ${:.0} less than on a lot paid for", debt1 - debt0, cash0 - cash1);
                read += 1;
                break;
            }
        }
        assert!(read > 0, "no lot read");
    }));
}

/// A building whose land an older version sold, still at January's value of both, is appraised as it stands on leased land
/// the first month it is played, and only once.
#[cfg_attr(test, test)]
fn an_old_saves_building_is_worth_less_without_its_land() {
    town(|s| lots::with_parcels(|p| {
        let mut read = 0;
        for b in s.holdings.0.iter().map(|(b, _)| b.to_string()).collect::<Vec<_>>() {
            let Some(rec) = lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), &b).filter(|r| r.bldgArea.0 > 0.0) else { continue };
            let mut t = s.clone();
            let m = t.month.0;
            let whole = { let h = t.holdings.get(&b).unwrap().clone(); credit::live_holding_value(&mut t, &mut streetmonth::DeskViews::new(p), &rec, &h) };
            {
                let h = t.holdings.get_mut(&b).unwrap();
                if h.groundRentOut.is_some() { continue; }
                (h.yrApprV, h.yrApprY, h.yrApprM) = (Some(JsNum(whole)), Some(JsNum((m / 12.0).floor())), None);
                h.groundRentOut = Some(HoldingGroundRentOut { holder: "x".into(), rentYr: JsNum(0.02 * whole), stepPct: JsNum(0.02), startM: JsNum(m), endM: JsNum(m + 1188.0),
                    lastStepM: JsNum(m), price: JsNum(0.4 * whole), resetEveryM: None, lastResetM: None });
            }
            let carried = |t: &mut GameState| { let h = t.holdings.get(&b).unwrap().clone(); credit::owned_holding_value_from_rec(t, &mut streetmonth::DeskViews::new(p), &rec, &h) };
            assert_eq!(carried(&mut t), whole);
            apprmonth::stamp_bases(&mut t, p);
            let h = t.holdings.get(&b).unwrap().clone();
            let worth = credit::live_holding_value(&mut t, &mut streetmonth::DeskViews::new(p), &rec, &h);
            assert!(worth < whole && (carried(&mut t) - worth).abs() <= 1.0, "{b}: carried at ${:.0} after its land was sold, worth ${worth:.0} without it (${whole:.0} with it)", carried(&mut t));
            // a mark that says when it was struck is left alone
            t.holdings.get_mut(&b).unwrap().yrApprV = Some(JsNum(123.0));
            apprmonth::stamp_bases(&mut t, p);
            assert_eq!(carried(&mut t), 123.0);
            read += 1;
        }
        assert!(read > 0, "no building read");
    }));
}

#[cfg(not(test))]
fn main() {}
