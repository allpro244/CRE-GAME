//! A firm whose best and final a seller takes closes on it. The closing used to strike the firm's limit again on the deal
//! at its own price, a hair under the one struck at the ask, and the firm refused the number it had just signed
//! (month/reviewtape.rs close_on_tape).
#![cfg(feature = "typed-state")]

use engine_rs::month::{closing, lots, maturities::Town, negotiation, reviewtape, room, seller, tables, tapetalk as tt, with_held};
use engine_rs::state::{types::*, JsMap};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}

/// The closing's other tests: a place in the firm's team, and the cheque, the lender's fee in it.
fn could_pay(s: &mut GameState, p: &JsMap<ParcelRecord>, i: usize, rec: &ParcelRecord, price: f64) -> bool {
    if room::deal_room(s, &s.rivals[i], Some(&rec.bbl), None) <= 0.0 { return false; }
    let debt = closing::AcqLoan::new(s, p, rec, price).of(s, &s.rivals[i]);
    let fee = closing::closing_fee(s, i, rec, price, debt);
    let (town, r) = (Town::new(s, p), &s.rivals[i]);
    let held = town.read(s, |_, recs, _| room::contracted_equity(s, recs, r, Some(&rec.bbl)));
    let fin = closing::closing_finance(s, &town, r, price, debt, held, fee);
    r.cash.0 - held + fin.call + fin.draw >= fin.need
}

#[cfg_attr(test, test)]
fn a_final_bid_the_seller_takes_closes() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    let (mut sold, mut refused) = (0, Vec::new());
    for save in [&include_bytes!("../regress/conserve-550991-m012.state.json.gz")[..], &include_bytes!("../regress/conserve-550991-m060.state.json.gz")[..],
        &include_bytes!("../regress/conserve-550991-m120.state.json.gz")[..]] {
        assert_eq!(engine_rs::state_hold(&inflate(save)), "");
        with_held(|s| {
            // six months of the tape alone; a listing at its end leaves it, as in the month
            for _ in 0..6 {
                s.month.0 += 1.0;
                let t = s.month.0;
                s.listings.retain(|l| l.expiresM.0 > t);
                let last: Vec<Listing> = s.listings.iter().filter(|l| l.expiresM.0 - 1.0 <= t).cloned().collect();
                lots::with_parcels(|p| reviewtape::review_tape(s, p));
                // the final bids still out that were worth the seller's floor to it: (deed, firm, bid, floor, whether it could pay)
                let mut out: Vec<(String, usize, f64, f64, bool)> = Vec::new();
                for l in &last {
                    let rec = lots::with_parcels(|p| { let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, &l.bbl) }).unwrap();
                    if rec.class == AssetClass::Land { continue; }
                    if !s.listings.iter().any(|x| x.bbl == l.bbl) {
                        if s.comps.iter().flatten().any(|c| c.bbl == l.bbl && c.m.0 == t && c.price.0 < l.ask.0) { sold += 1; }
                        continue;
                    }
                    let floor = tt::listing_reserve(l);
                    for id in tt::firm_talks_on(s, &l.bbl) {
                        let n = tt::neg(s, &id).unwrap().clone();
                        let (bid, i) = (tt::standing(&n, tt::by_buyer()).unwrap().price.0, tt::rival_ix(s, tt::party_id(&n.buyer).unwrap()).unwrap());
                        let worth = negotiation::bid_ev(bid, seller::p_fail(s, &tt::party_key_of(&n.buyer)), (bid * tables::PSA_DEPOSIT_PCT).round(), floor);
                        if bid < floor || worth < floor { continue; }
                        out.push((l.bbl.clone(), i, bid, floor, lots::with_parcels(|p| could_pay(s, p, i, &rec, bid))));
                    }
                }
                // from a firm that has bought nothing this month and could pay any of the final bids it has out
                for (bbl, i, bid, floor, _) in &out {
                    if s.rivals[*i].buysM.as_ref().is_some_and(|b| b.m.0 == t) || out.iter().any(|x| x.1 == *i && !x.4) { continue; }
                    refused.push(format!("{bbl} month {t}: {} bid {bid} on a floor of {floor}", s.rivals[*i].name));
                }
            }
            Ok(())
        })
        .unwrap();
    }
    assert!(sold + refused.len() >= 10, "{sold} buildings sold under the ask in their last month and {} bids refused: too few to test anything", refused.len());
    assert!(refused.is_empty(), "{} final bids over the seller's floor, from firms with the money and the people, did not close ({sold} did): {refused:#?}", refused.len());
}

#[cfg(not(test))]
fn main() {
    a_final_bid_the_seller_takes_closes();
}
