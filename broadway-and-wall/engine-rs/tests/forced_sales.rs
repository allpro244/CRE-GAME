//! Who is asked when a building must be sold (month/privatebuyers.rs forced_bids): the private owners near it as well as the
//! firms, at a foreclosure auction, and by a broker who says what a building would fetch.
#![cfg(feature = "typed-state")]

use engine_rs::month::{appraise, bidround, closingcost, dealview, firmplans, land, lots, playernotes, privatebuyers as pb, room, value, with_held};
use engine_rs::state::types::*;
use engine_rs::state::{JsMap, JsNum};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
/// A town ten years in, every private owner in it with `usd` put by.
fn town(usd: f64) -> GameState {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    let mut s = with_held(|s| Ok(s.clone())).unwrap();
    let ids: std::collections::BTreeSet<String> = s.streetDeedHolder.as_ref().unwrap().0.iter().map(|(_, id)| id.clone()).collect();
    let saved = s.holderSaved.insert(JsMap::new());
    for id in ids { saved.set(&id, GameStateHolderSavedEntry { usd: JsNum(usd), near: None }); }
    s
}
/// The owners with a building in `rec`'s district, and what each would pay for it and has to pay it with. `open`: sold on the
/// steps, with no look inside.
fn neighbors(s: &GameState, p: &JsMap<ParcelRecord>, rec: &ParcelRecord, at: f64, open: bool) -> Vec<(String, f64, f64)> {
    let m = land::market_kept(&s.econ);
    let lp = value::LandPx::new(&s.econ, m.as_deref());
    let Some(view) = dealview::deal_view(s, &lp, rec, &rec.bbl, at, None, None, open, false, false, false) else { return Vec::new() };
    let near: std::collections::BTreeSet<&String> = s.streetDeedHolder.as_ref().unwrap().0.iter().filter(|(b, _)| p.get(b).is_some_and(|r| r.district == rec.district)).map(|(_, id)| id).collect();
    near.into_iter().filter_map(|id| pb::number(s, p, id, rec, &view, at).map(|n| (id.clone(), n.0, pb::saved(s, id)))).collect()
}

/// A firm's loan that another firm bought goes to auction: a neighbor who would pay more than is owed, and has it, takes the
/// building with a cheque. Only firms were asked, and the loan's owner had the building for what it was owed.
#[test]
fn a_neighbor_bids_at_a_foreclosure_auction() {
    let town = town(1_500_000.0);
    lots::with_parcels(|p| {
        let (mut sold, mut firms, mut none) = (0, 0, 0);
        let loans: Vec<(String, f64)> = town.cityLoans.as_ref().unwrap().0.iter().map(|x| (x.0.clone(), x.1.balance.0)).collect();
        for (bbl, owed) in loans {
            if sold >= 12 { break; }
            let Some(from) = town.rivals.iter().position(|r| r.bbls.contains(&bbl)) else { continue };
            let Some(rec) = lots::resolve_rec_only(p, &town, &bbl).filter(|r| r.class != AssetClass::Land && r.bldgArea.0 > 0.0) else { continue };
            let to = (0..town.rivals.len()).find(|&i| i != from && town.rivals[i].failedM.is_none()).unwrap();
            // (a loan paid well down)
            let face = (0.6_f64 * owed).round();
            let mut s = town.clone();
            s.rivalNotes = Some(vec![serde_json::from_value(serde_json::json!({ "bbl": bbl, "firmId": s.rivals[to].id, "firm": s.rivals[to].name, "takeM": s.month.0, "face": face })).unwrap()]);
            let would = neighbors(&s, p, &rec, face, true).into_iter().filter(|n| n.1 > 1.05 * face && n.2 > closingcost::all_in(&s, 1.05 * face)).count();
            playernotes::take_rival_notes(&mut s, p);
            let cash = |t: &GameState, i: usize| t.rivals[i].cash.0;
            if let Some(w) = s.rivals.iter().position(|r| r.bbls.contains(&bbl)) {
                if w == to { none += 1; assert_eq!(would, 0, "{}: no bid, and {would} owners near it would pay 5% over the {face} owed", rec.address); } else { firms += 1; assert!(s.rivals[w].cash.0 >= 0.0); }
                continue;
            }
            let who = s.streetDeedHolder.as_ref().unwrap().get(&bbl).expect("a deed on nobody's list").clone();
            let price = s.streetDeedValue.as_ref().unwrap().get(&bbl).unwrap().0;
            assert!(price > face, "{} went for {price} with {face} owed", rec.address);
            assert_eq!(pb::saved(&town, &who) - pb::saved(&s, &who), price + closingcost::paid(&town, price), "{who} paid something else");
            assert_eq!(cash(&s, to) - cash(&town, to), face, "the loan is repaid");
            assert_eq!(cash(&s, from) - cash(&town, from), price - face, "what is over it is the old owner's");
            assert!(s.streetLoans.as_ref().unwrap().get(&bbl).is_none() && s.cityLoans.as_ref().unwrap().get(&bbl).is_none(), "a cheque, and no loan");
            sold += 1;
        }
        println!("{sold} auctions won by a neighbor, {firms} by a firm, {none} with no bid");
        assert!(sold >= 3, "{sold} won by a neighbor");
    });
}

/// What a broker says a building that must be sold would fetch is the best that anyone near it would pay and can, an owner too.
#[test]
fn a_broker_asks_the_neighbors() {
    let (rich, mut poor) = (town(3_000_000.0), town(3_000_000.0));
    poor.holderSaved = None;
    lots::with_parcels(|p| {
        let heard = |s: &GameState, rec: &ParcelRecord| {
            let mk = land::market_of(&s.econ).unwrap();
            let snap = std::cell::RefCell::new(lots::TownSnap::new(s, p));
            let lp = value::LandPx::new(&s.econ, Some(&mk));
            let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
            let mark = appraise::conveyed_value(s, &lp, rec, true, None);
            let _books = room::room_memo_scope();
            (mark, bidround::forced_sale_ask(s, &lp, &recs, rec, &rec.bbl, mark, firmplans::lot_of(s, rec, &mk).as_ref()))
        };
        let (mut more, mut seen) = (0, 0);
        for l in rich.listings.iter().filter(|l| l.ask.0 < 3e6).take(30) {
            let Some(rec) = lots::resolve_rec_only(p, &rich, &l.bbl).filter(|r| r.class != AssetClass::Land && r.bldgArea.0 > 0.0) else { continue };
            let ((mark, with), (_, without)) = (heard(&rich, &rec), heard(&poor, &rec));
            assert!(with >= without, "{}: {with} with the owners asked, {without} with only the firms", rec.address);
            if with > without {
                more += 1;
                assert!(neighbors(&rich, p, &rec, mark, false).iter().any(|n| n.1 >= with), "{}: nobody near it would pay {with}", rec.address);
                // and one of them pays it, where the lender asks that and takes no less
                let m = land::market_kept(&rich.econ);
                let view = dealview::deal_view(&rich, &value::LandPx::new(&rich.econ, m.as_deref()), &rec, &rec.bbl, with, None, None, false, false, false, false).unwrap();
                let paid = pb::Buyers::of(&rich, p, None).offers(&rich, &rec, &view, with, None, None, 0, with).iter().map(|o| o.price).fold(0.0, f64::max);
                assert_eq!(paid, with, "{}: asked {with}, and the best of its neighbors says {paid}", rec.address);
            }
            seen += 1;
        }
        println!("{more} of {seen} would fetch more from a neighbor");
        assert!(more >= 3, "{more} of {seen}");
    });
}
