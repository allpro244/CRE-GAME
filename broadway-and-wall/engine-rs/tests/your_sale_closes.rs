//! A firm that names its best number for your listed building can close at that number. Asking more neither raises it nor
//! puts the firm out of the room, and what you paid does not move it (month/sales.rs number_on_yours).
#![cfg(feature = "typed-state")]

use engine_rs::actions::sell;
use engine_rs::month::{bidround, closing, lots, maturities::Town, sales, with_held};
use engine_rs::state::types::*;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}

#[cfg_attr(test, test)]
fn a_firms_best_number_for_your_building_closes() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    let (mut able, mut compared, mut cheap, mut taken) = (0, 0, 0, 0);
    let (mut missing, mut refused, mut lifted, mut swayed) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
    for save in [&include_bytes!("../regress/conserve-550991-m012.state.json.gz")[..], &include_bytes!("../regress/conserve-550991-m060.state.json.gz")[..],
        &include_bytes!("../regress/conserve-550991-m120.state.json.gz")[..], &include_bytes!("../regress/conserve-550991-m239.state.json.gz")[..]] {
        assert_eq!(engine_rs::state_hold(&inflate(save)), "");
        with_held(|s| {
            let was = s.clone();
            for bbl in was.holdings.keys().map(String::from) {
                let rec = lots::with_parcels(|p| { let mut sn = lots::TownSnap::new(&was, p); lots::resolve_rec(p, &was, &mut sn, &bbl) }).unwrap();
                if rec.class == AssetClass::Land { continue; }
                // the building listed quietly at `x` times its appraisal a month ago
                let list = |s: &mut GameState, x: f64| {
                    *s = was.clone();
                    let value = lots::with_parcels(|p| closing::AcqLoan::new(s, p, &rec, f64::MAX).uw);
                    sell::run("listForSale", s, &[serde_json::json!(bbl), serde_json::json!((value * x).round()), serde_json::json!("quiet")]);
                    s.month.0 += 1.0;
                };
                // whatever you ask, every firm that bids and has the money and the people is in the room
                let (mut fair, mut dear): (Vec<sales::StreetBid>, Vec<(f64, sales::StreetBid)>) = (Vec::new(), Vec::new());
                for x in [1.25, 2.0, 5.0, 1.0] {
                    list(s, x);
                    let h = s.holdings.get(&bbl).unwrap().clone();
                    let li = bidround::RoundListing { bbl: bbl.clone(), ask: h.sale.as_ref().unwrap().ask.0, cond: Some(h.condition.as_str()), cond_idx: h.condIdx.map(|v| v.0), tape: true, ..Default::default() };
                    let (bids, room) = lots::with_parcels(|p| {
                        let mut looks: bidround::Looks = s.rivals.iter().map(|r| r.looks.clone()).collect();
                        let bids = Town::new(s, p).read(s, |lp, recs, lot_for| bidround::bid_round(s, lp, recs, &rec, &li, lot_for(&rec).as_ref(), Some(&mut looks)).0);
                        let bids: Vec<usize> = bids.into_iter().filter(|b| closing::rival_can_close(s, p, b.r, &rec, b.bid, true)).map(|b| b.r).collect();
                        (bids, sales::room_for_your_sale(s, p, &rec, &bbl, true).unwrap())
                    });
                    able += bids.len();
                    missing.extend(bids.iter().filter(|r| !room.iter().any(|b| b.ri == **r)).map(|r| format!("{bbl} at {x}x: {}", s.rivals[*r].name)));
                    if x > 1.0 { dear.extend(room.into_iter().map(|b| (x, b))); } else { fair = room; }
                }
                // and nobody's number is higher because you asked for more than it is worth
                for (x, b) in &dear {
                    let Some(f) = fair.iter().find(|f| f.ri == b.ri) else { continue };
                    compared += 1;
                    if b.walk > f.walk { lifted.push(format!("{bbl} month {}: {} at {} on a fair ask, {} on {x} times it", s.month.0, s.rivals[b.ri].name, f.walk, b.walk)); }
                }
                let listed = s.clone();
                // nor lower because you bought it this year for less than half of what it fetches (same tax roll)
                let h = s.holdings.get_mut(&bbl).unwrap();
                h.assessed.get_or_insert(h.costBasis);
                (h.costBasis.0, h.yrApprY, h.yrApprV) = (h.sale.as_ref().unwrap().ask.0 * 0.4, None, None);
                for b in lots::with_parcels(|p| sales::room_for_your_sale(s, p, &rec, &bbl, true)).unwrap() {
                    let Some(f) = fair.iter().find(|f| f.ri == b.ri) else { continue };
                    cheap += 1;
                    if b.walk != f.walk { swayed.push(format!("{bbl} month {}: {} at {}, {} if you paid 40% of it", s.month.0, s.rivals[b.ri].name, f.walk, b.walk)); }
                }
                // its best number, once on your desk, can be taken the same month
                for b in &fair {
                    *s = listed.clone();
                    let name = s.rivals[b.ri].name.clone();
                    s.holdings.get_mut(&bbl).unwrap().sale.as_mut().unwrap().offer = Some(serde_json::from_value(serde_json::json!({
                        "price": b.walk, "expiresM": s.month.0 + 2.0, "from": name, "firmId": s.rivals[b.ri].id })).unwrap());
                    sell::run("acceptSaleOffer", s, &[serde_json::json!(bbl)]).unwrap();
                    if s.holdings.get(&bbl).is_none() { taken += 1; } else { refused.push(format!("{bbl} month {}: {name} at {}", s.month.0, b.walk)); }
                }
            }
            *s = was;
            Ok(())
        })
        .unwrap();
    }
    assert!(able >= 60 && compared >= 40 && cheap >= 20 && taken + refused.len() >= 20,
        "{able} bids from firms with the money, {compared} numbers on two asks, {cheap} on two costs and {} offers taken up: too few to test anything", taken + refused.len());
    assert!(missing.is_empty() && refused.is_empty() && lifted.is_empty() && swayed.is_empty(),
        "{} of {able} firms with the money were left out of the room: {missing:#?}; {} of {} best numbers could not close: {refused:#?}; {} of {compared} numbers your ask raised: {lifted:#?}; {} of {cheap} numbers your cost moved: {swayed:#?}", missing.len(), refused.len(), taken + refused.len(), lifted.len(), swayed.len());
}

#[cfg(not(test))]
fn main() {
    a_firms_best_number_for_your_building_closes();
}
