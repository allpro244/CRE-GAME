//! The most a firm bids is a price it can close at, its loan's fee paid (month/bidround.rs, month/closing.rs).
#![cfg(feature = "typed-state")]

use engine_rs::month::bidround::{bid_round, land_bid_round, RoundListing};
use engine_rs::month::{buying, closing, dealview, firmdeals, firmend, lots, maturities::Town, negotiation::tick_up, room, with_held};
use engine_rs::state::types::{AssetClass, GameState, ParcelRecord};
use engine_rs::state::JsMap;
use std::io::Read;

fn inflate(bytes: &[u8]) -> String {
    let mut text = String::new();
    flate2::read::GzDecoder::new(bytes).read_to_string(&mut text).unwrap();
    text
}

/// The bids on the tape that the firm's own purse holds down, each closed at the most the firm said it could pay.
#[derive(Default)]
struct AtThePurse {
    tried: usize,
    /// ...and the closing refused it
    refused: Vec<String>,
    /// ...and the test of who can close said a price the closing then refused
    misjudged: Vec<String>,
}

fn at_the_purse(land: bool) -> AtThePurse {
    let parcels: JsMap<ParcelRecord> = serde_json::from_str(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).unwrap();
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| {
        s.monthReserve = None;
        let mut out = AtThePurse::default();
        for l in s.listings.clone() {
            let Some(rec) = lots::resolve_rec_only(&parcels, s, &l.bbl) else { continue };
            if l.halfBuilt.is_some() || land != (rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0)) { continue; }
            let li = RoundListing { bbl: l.bbl.clone(), ask: l.ask.0, floor: Some(0.0), cond: l.cond.map(|c| c.as_str()), cond_idx: l.condIdx.map(|v| v.0), ..Default::default() };
            let (bids, terms) = Town::new(s, &parcels).read(s, |lp, recs, lot_for| {
                let lot = lot_for(&rec);
                if land {
                    let desk = dealview::street_refi_proceeds(s, li.ask, 0.0, 0.95, None, None).principal;
                    (land_bid_round(s, lp, recs, &rec, &li, lot.as_ref(), None).0, Some((desk / li.ask, f64::INFINITY)))
                } else {
                    let (bids, _, view) = bid_round(s, lp, recs, &rec, &li, lot.as_ref(), None);
                    (bids, view.map(|v| (v.debt_a, v.debt_cap)))
                }
            });
            let Some((share, cap)) = terms else { continue };
            for b in bids.iter().filter(|b| b.afford < b.max) {
                let price = firmdeals::firm_w(b.max, Some(b.afford));
                // the desk may lend less on the deed at the closing than the bid read at the ask: not what is tested here
                let counted = (share.min(room::deal_ltv_cap(s, &s.rivals[b.r])) * price).min(cap);
                let mut t = s.clone();
                let lent = closing::AcqLoan::new(&mut t, &parcels, &rec, price).of(&t, &t.rivals[b.r]);
                if !(counted > 0.0) || lent < counted { continue; }
                out.tried += 1;
                let closes = |t: &mut GameState, price: f64| buying::rival_buys(t, &parcels, &rec, price, Some(b.r), None, false, None, true, &mut firmend::StreetMemo::new()).is_some();
                let who = format!("{} on {} at {price} with {lent:.0} lent", s.rivals[b.r].name, l.bbl);
                // at the most it bids, and one tick over it, where its money runs out
                for at in [price, tick_up(price + 1.0)] {
                    let mut t = s.clone();
                    let said = closing::rival_can_close(&mut t, &parcels, b.r, &rec, at, true);
                    let paid = closes(&mut t, at);
                    if at == price && !paid { out.refused.push(who.clone()); }
                    if said && !paid { out.misjudged.push(format!("{who}, asked at {at}")); }
                }
            }
        }
        Ok(out)
    }).unwrap()
}

fn check(land: bool, least: usize) {
    let AtThePurse { tried, refused, misjudged } = at_the_purse(land);
    assert!(tried >= least, "only {tried} bids at the firm's purse");
    assert!(refused.is_empty() && misjudged.is_empty(), "of {tried} firms, {} could not pay the most they bid ({:?}...), and {} were judged able to close at a price they could not pay ({:?}...)",
        refused.len(), refused.first(), misjudged.len(), misjudged.first());
}

#[cfg_attr(test, test)]
fn a_firm_can_close_on_a_building_at_the_most_it_bids() { check(false, 100); }

#[cfg_attr(test, test)]
fn a_firm_can_close_on_a_lot_at_the_most_it_bids() { check(true, 1); }

#[cfg(not(test))]
fn main() {
    a_firm_can_close_on_a_building_at_the_most_it_bids();
    a_firm_can_close_on_a_lot_at_the_most_it_bids();
}
