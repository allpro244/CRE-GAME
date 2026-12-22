//! A sale is recorded at the condition the building was sold in: the appraisal on the comp and the condition on the
//! cap print are the seller's own record of the deed, for a firm's building, a private owner's, and a building sold on
//! the steps by the firm that bought its loan.
#![cfg(feature = "typed-state")]

use engine_rs::jsnum::round;
use engine_rs::month::{buying, firmend::StreetMemo, holding, land, lots, playernotes, value, with_held};
use engine_rs::state::{firm_of, types::{GameState, GameStateRivalNotesItem, ParcelRecord}, JsNum};
use std::io::Read;

fn inflate(bytes: &[u8]) -> String {
    let mut text = String::new();
    flate2::read::GzDecoder::new(bytes).read_to_string(&mut text).unwrap();
    text
}

/// The model's value of the building at a grade, or at a condition index where one is given.
fn value_at(s: &GameState, rec: &ParcelRecord, grade: &str, q: Option<f64>) -> f64 {
    let m = land::market_of(&s.econ);
    let lp = value::LandPx::new(&s.econ, m.as_ref());
    round(value::asset_value(&lp, rec, &s.econ, grade, q))
}

/// How a building changes hands: to a firm with the cash, off the market; or on the steps, to the best bid in the room
/// over six tenths of its value, which is what the firm that bought its loan is owed.
#[derive(Clone, Copy, PartialEq)]
enum Way { OffMarket, OnTheSteps }

/// Sells `bbl`, and checks the comp and the cap print the sale leaves.
/// Returns whether its age alone would have put another value on it (by a twentieth), whether it left a cap print, and
/// what was recorded wrong.
fn sale_is_at_the_condition_sold(was: &GameState, bbl: &str, way: Way) -> Option<(bool, bool, Option<String>)> {
    lots::with_parcels(|p| {
        let rec = lots::resolve_rec_only(p, was, bbl)?;
        if rec.class.as_str() == "land" || !(rec.bldgArea.0 > 0.0) { return None; }
        let seller = firm_of(&was.rivals, bbl);
        let q = buying::conveyed_cond_idx(was, &rec);
        let mut s = was.clone();
        let to = (0..s.rivals.len()).find(|&i| s.rivals[i].failedM.is_none() && Some(i) != seller)?;
        let worth = value_at(&s, &rec, "standard", Some(q));
        let by_age = value_at(&s, &rec, holding::initial_condition(&rec), None);
        match way {
            Way::OffMarket => {
                s.rivals[to].cash = JsNum(1e10);
                s.rivals[to].stressMs = None;
                buying::rival_buys(&mut s, p, &rec, worth, Some(to), None, true, None, true, &mut StreetMemo::new())?;
            }
            Way::OnTheSteps => {
                let (firm_id, firm) = (s.rivals[to].id.clone(), s.rivals[to].name.clone());
                s.rivalNotes = Some(vec![GameStateRivalNotesItem { bbl: bbl.to_string(), firmId: firm_id, firm, takeM: s.month, face: JsNum(round(worth * 0.6)) }]);
                playernotes::take_rival_notes(&mut s, p);
                // nobody in the room bid over the loan: the deed went to the lender, which is no sale
                if s.compsTotal.unwrap().0 == was.compsTotal.unwrap().0 { return None; }
            }
        }
        let comp = s.comps.as_ref().unwrap().last().unwrap().clone();
        assert_eq!(comp.bbl, bbl);
        let mv = comp.mv.unwrap().0;
        let mut wrong = None;
        if (mv / worth - 1.0).abs() > 1e-3 { wrong = Some(format!("{bbl}, sold at condition {q:.3} and worth {worth} there, is recorded beside an appraisal of {mv}")); }
        let print = s.capTape.as_ref().unwrap().last().filter(|x| x.bbl == bbl && x.m.0 == s.month.0);
        if let Some(print) = print {
            if (print.x.1 .0 - q).abs() > 1e-9 { wrong = Some(format!("{bbl}, sold at condition {q:.3}, is on the cap tape at {:.3}", print.x.1 .0)); }
        }
        Some(((by_age / worth - 1.0).abs() > 0.05, print.is_some(), wrong))
    })
}

#[cfg_attr(test, test)]
fn a_sale_is_recorded_at_the_condition_it_was_sold_in() {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    let adj = inflate(include_bytes!("../regress/town0.adjacency.json.gz"));
    assert!(!engine_rs::adjacency_load(&adj).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| {
        let was = s.clone();
        let quiet = |b: &str| !was.listings.iter().any(|l| l.bbl == b) && was.approaches.get(b).is_none() && was.holdings.get(b).is_none()
            && !was.cityJobs.iter().flatten().any(|j| j.bbl == b);
        // firms' buildings with a condition on record, then private owners'
        let firms: Vec<String> = was.rivals.iter().filter(|r| r.failedM.is_none())
            .flat_map(|r| r.bbls.iter().filter(|b| r.cond.as_ref().is_some_and(|c| c.get(b).is_some())).cloned()).filter(|b| quiet(b)).collect();
        let street: Vec<String> = was.deedCond.as_ref().unwrap().keys().filter(|b| firm_of(&was.rivals, b).is_none() && quiet(b)).map(String::from).collect();
        let mut faults = Vec::new();
        for (who, deeds, way) in [("firm", &firms, Way::OffMarket), ("private", &street, Way::OffMarket), ("foreclosure", &firms, Way::OnTheSteps)] {
            let sold: Vec<(bool, bool, Option<String>)> = deeds.iter().filter_map(|b| sale_is_at_the_condition_sold(&was, b, way)).take(12).collect();
            let (moved, printed) = (sold.iter().filter(|x| x.0).count(), sold.iter().filter(|x| x.1).count());
            assert!(moved >= 3 && printed >= 3, "{} {who} sales, {moved} worth something else at their age's grade, {printed} on the cap tape: too few to test anything", sold.len());
            let wrong: Vec<&String> = sold.iter().filter_map(|x| x.2.as_ref()).collect();
            if let Some(first) = wrong.first() { faults.push(format!("{} of {} {who} sales: {first}", wrong.len(), sold.len())); }
        }
        assert!(faults.is_empty(), "recorded at another condition:\n  {}", faults.join("\n  "));
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    a_sale_is_recorded_at_the_condition_it_was_sold_in();
}
