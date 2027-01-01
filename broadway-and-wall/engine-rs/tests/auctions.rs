//! A building auctioned on a loan another firm bought (month/playernotes.rs take_rival_notes): the winner pays what it bid and
//! the closing costs any buyer pays, the loan is repaid, and what is over it is the old owner's.
#![cfg(feature = "typed-state")]

use engine_rs::month::{closingcost, lots, playernotes, with_held};
use engine_rs::state::types::*;
use engine_rs::state::JsNum;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}

#[test]
fn the_winner_of_an_auction_pays_its_closing_costs() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    let mut town = with_held(|s| Ok(s.clone())).unwrap();
    // (the steps take a cheque: every firm has one to write)
    for r in town.rivals.iter_mut() { r.cash = JsNum(r.cash.0.max(0.0) + 20_000_000.0); }
    lots::with_parcels(|p| {
        let (mut sold, mut none) = (0, 0);
        let loans: Vec<(String, f64)> = town.cityLoans.as_ref().unwrap().0.iter().map(|x| (x.0.clone(), x.1.balance.0)).collect();
        for (bbl, owed) in loans {
            if sold >= 8 { break; }
            let Some(from) = town.rivals.iter().position(|r| r.bbls.contains(&bbl)) else { continue };
            if lots::resolve_rec_only(p, &town, &bbl).is_none_or(|r| r.class == AssetClass::Land || !(r.bldgArea.0 > 0.0)) { continue; }
            let to = (0..town.rivals.len()).find(|&i| i != from && town.rivals[i].failedM.is_none()).unwrap();
            // (a loan paid well down)
            let face = (0.5_f64 * owed).round();
            let mut s = town.clone();
            s.rivalNotes = Some(vec![serde_json::from_value(serde_json::json!({ "bbl": bbl, "firmId": s.rivals[to].id, "firm": s.rivals[to].name, "takeM": s.month.0, "face": face })).unwrap()]);
            playernotes::take_rival_notes(&mut s, p);
            let paid = |i: usize| town.rivals[i].cash.0 - s.rivals[i].cash.0;
            let w = s.rivals.iter().position(|r| r.bbls.contains(&bbl)).expect("a deed in nobody's book");
            if w == to { none += 1; continue; }
            sold += 1;
            assert_eq!(-paid(to), face, "the loan is repaid");
            let price = face - paid(from);
            assert!(price > face, "{bbl} went for {price} with {face} owed");
            assert_eq!(paid(w), price + closingcost::paid(&town, price), "the winner paid something else for {bbl} at {price}");
        }
        println!("{sold} auctions won by another firm, {none} by the loan's owner");
        assert!(sold >= 3, "{sold} won by another firm");
    });
}
