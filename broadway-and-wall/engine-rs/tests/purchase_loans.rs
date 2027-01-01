//! A firm buying a building borrows at least the smallest loan the desks write you (MIN_ACQ_LOAN) or pays cash, and the
//! equity it counts on and holds back is the cheque it writes (month/closing.rs, month/room.rs).
#![cfg(feature = "typed-state")]

use engine_rs::month::{bidround, buying, closing, closingcost, firmend::StreetMemo, firmplans, lots, maturities::Town, offtape, room, tables as T, with_held};
use engine_rs::state::{JsMap, JsNum, types::{AssetClass, GameState, ParcelRecord}};
use std::io::Read;

fn inflate(bytes: &[u8]) -> String {
    let mut text = String::new();
    flate2::read::GzDecoder::new(bytes).read_to_string(&mut text).unwrap();
    text
}
/// The town of ten years on, its parcels loaded for the reads that ask for them.
fn town() -> JsMap<ParcelRecord> {
    let text = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    engine_rs::parcels_load(&text);
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    serde_json::from_str(&text).unwrap()
}
/// A solvent firm with cash for anything here that aims to borrow `ltv` of a price.
fn buyer(s: &mut GameState, ltv: f64) -> usize {
    let i = s.rivals.iter().position(|r| r.failedM.is_none() && r.stressMs.is_none() && r.homeBy.is_none() && r.sellByM.is_none() && r.mind.is_some() && r.bbls.len() > 3).expect("a living firm");
    let r = &mut s.rivals[i];
    r.cash = JsNum(1e9);
    let m = r.mind.as_mut().unwrap();
    (m.ltvTarget, m.ltvMax) = (JsNum(ltv), JsNum(0.8));
    i
}
/// A deed a firm or you hold, or one on the market.
fn taken(s: &GameState, b: &str) -> bool {
    s.rivals.iter().any(|r| r.bbls.iter().any(|x| x == b)) || s.holdings.get(b).is_some() || s.listings.iter().any(|l| l.bbl == b)
        || s.cityLoans.as_ref().is_some_and(|l| l.get(b).is_some())
}
fn cash_price(s: &GameState, price: f64) -> f64 { price + closingcost::paid(s, price) }

#[cfg_attr(test, test)]
fn a_firm_closes_without_a_loan_too_small_to_write() {
    let p = town();
    with_held(|s| {
        // private owners' buildings that sell for a million or five
        let deeds: Vec<(ParcelRecord, f64)> = p.0.iter().filter(|(b, _)| !taken(s, b)).filter_map(|(b, _)| lots::resolve_rec_only(&p, s, b))
            .filter(|r| r.class != AssetClass::Land && r.bldgArea.0 > 0.0)
            .filter_map(|r| { let v = s.streetDeedValue.as_ref()?.get(&r.bbl)?.0; (1e6..5e6).contains(&v).then(|| (r, (v / 1000.0).round() * 1000.0)) }).take(12).collect();
        assert_eq!(deeds.len(), 12, "too few private buildings to buy");
        let (mut small, mut whole) = (Vec::new(), 0);
        for (rec, price) in &deeds {
            for ltv in [0.02, 0.5] {
                let mut s = s.clone();
                let i = buyer(&mut s, ltv);
                let (id, name, was) = (s.rivals[i].id.clone(), s.rivals[i].name.clone(), s.rivals[i].cash.0);
                let counted = offtape::equity_need(&s, rec, &rec.bbl, &s.rivals[i], *price);
                if buying::rival_buys(&mut s, &p, rec, *price, Some(i), None, true, None, true, &mut StreetMemo::new()) != Some(i) { continue; }
                let row = s.cityLoans.as_ref().unwrap().get(&rec.bbl).filter(|x| x.obligorId == id).map(|x| x.balance.0);
                match row {
                    Some(loan) if loan < T::MIN_ACQ_LOAN => small.push(format!("{name} borrowed {loan} to pay {price} for {}", rec.bbl)),
                    Some(_) => { assert_eq!(ltv, 0.5, "{name} aims to borrow 2% and borrowed more"); whole += 1; }
                    None => {
                        let paid = was - s.rivals[i].cash.0;
                        assert_eq!(paid, cash_price(&s, *price), "{name} paid cash for {}", rec.bbl);
                        assert!((counted - paid).abs() <= 1.0, "{name} counted on {counted:.0} for {} and paid {paid}", rec.bbl);
                    }
                }
            }
        }
        assert!(small.is_empty(), "{} purchases on a loan under the {} the desks write you: {}", small.len(), T::MIN_ACQ_LOAN, small.join("; "));
        assert!(whole >= 6, "only {whole} of 12 purchases at half the price took a loan: ordinary lending is untested");
        Ok(())
    })
    .unwrap();
}

#[cfg_attr(test, test)]
fn a_firm_holds_the_whole_price_of_a_bid_it_will_pay_in_cash() {
    let p = town();
    with_held(|s| {
        let bbl = s.holdings.0.iter().next().expect("a deed of yours").0.to_string();
        let price = 2_000_000.0;
        let held = |s: &mut GameState, ltv: f64| {
            let i = buyer(s, ltv);
            let town = Town::new(s, &p);
            let before = town.read(s, |_, recs, _| room::contracted_equity(s, recs, &s.rivals[i], None));
            let sale = serde_json::json!({ "ask": price, "listedM": s.month, "offer": { "price": price, "expiresM": s.month.0 + 1.0, "from": s.rivals[i].name, "firmId": s.rivals[i].id } });
            s.holdings.get_mut(&bbl).unwrap().sale = Some(serde_json::from_value(sale).unwrap());
            let after = town.read(s, |_, recs, _| room::contracted_equity(s, recs, &s.rivals[i], None));
            after - before
        };
        let half = held(&mut s.clone(), 0.5);
        assert!(half <= cash_price(s, price) - T::MIN_ACQ_LOAN, "no desk lends on {bbl}, so the small loan is untested: a firm borrowing half holds {half}");
        assert_eq!(held(&mut s.clone(), 0.02), cash_price(s, price), "the cheque a firm that borrows 2% holds for its offer of {price} on {bbl}");
        Ok(())
    })
    .unwrap();
}

#[cfg_attr(test, test)]
fn a_firm_bids_on_a_small_lot_with_the_cash_it_will_pay() {
    let p = town();
    with_held(|s| {
        // a firm with this in hand can pay 78,000 in cash; counting on a land desk's advance it would bid 127,000
        const HAND: f64 = 80_000.0;
        // a firm's money for a lot, past its reserve and the equity of the scheme it would build there and of its other sites
        let hand = |s: &GameState, i: usize, rec: &ParcelRecord| Town::new(s, &p).read(s, |lp, recs, lot_for| {
            let r = &s.rivals[i];
            let plan = firmplans::firm_limit(s, lp, recs, r, rec, None, &firmplans::PlanOpts::default(), lot_for(rec).as_ref());
            room::equity_room(s, lp, recs, r, Some(&rec.bbl))
                - room::build_keep(s, lp, recs, r, plan.and_then(|l| l.plan.inputs.build).unwrap_or(0.0), &rec.bbl)
        });
        let bids = |s: &GameState, rec: &ParcelRecord| {
            let li = bidround::RoundListing { bbl: rec.bbl.clone(), ask: 100_000.0, floor: Some(1.0), ..Default::default() };
            Town::new(s, &p).read(s, |lp, recs, lot_for| bidround::land_bid_round(s, lp, recs, rec, &li, lot_for(rec).as_ref(), None).0)
        };
        // (the first 30 lots that draw a bid)
        let lots: Vec<ParcelRecord> = p.0.iter().filter(|(b, _)| !taken(s, b)).filter_map(|(b, _)| lots::resolve_rec_only(&p, s, b))
            .filter(|r| r.class == AssetClass::Land && r.lotArea.0 > 0.0 && !bids(s, r).is_empty()).take(30).collect();
        let (mut read, mut over) = (0, Vec::new());
        for rec in &lots {
            for i in bids(s, rec).iter().map(|b| b.r).take(3) {
                let mut s = s.clone();
                s.rivals[i].cash = JsNum(s.rivals[i].cash.0 + HAND - hand(&s, i, rec));
                let has = hand(&s, i, rec);
                let Some(bid) = bids(&s, rec).into_iter().find(|b| b.r == i) else { continue };
                read += 1;
                if (closingcost::all_in(&s, bid.afford) - has).abs() > 1.0 { over.push(format!("{} has {has:.0} for {} and bids as if it could pay {:.0}", s.rivals[i].name, rec.bbl, bid.afford)); }
                let price = (bid.afford / 1000.0).round() * 1000.0;
                assert_eq!(closing::AcqLoan::new(&mut s, &p, rec, price).of(&s, &s.rivals[i]), 0.0, "the closing on {} at {price}", rec.bbl);
            }
        }
        assert!(read >= 10, "only {read} bids on small lots: the land round is untested");
        assert!(over.is_empty(), "{} of {read} bids on small lots count on a loan the closing will not write: {}", over.len(), over.join("; "));
        Ok(())
    })
    .unwrap();
}

/// What its investors have promised a firm buys it a lot as it buys it a building: a bid on a lot left it out until
/// 2026-12-26, where its own last price for the same lot counted it (firmdeals.rs walk_on_cheque).
#[cfg_attr(test, test)]
fn a_firm_bids_on_a_lot_with_the_money_it_can_call() {
    let p = town();
    with_held(|s| {
        let lots: Vec<ParcelRecord> = p.0.iter().filter(|(b, _)| !taken(s, b)).filter_map(|(b, _)| lots::resolve_rec_only(&p, s, b))
            .filter(|r| r.class == AssetClass::Land && r.lotArea.0 > 0.0).take(120).collect();
        let afford = |s: &GameState, rec: &ParcelRecord, i: usize| {
            let li = bidround::RoundListing { bbl: rec.bbl.clone(), ask: 100_000.0, floor: Some(1.0), ..Default::default() };
            Town::new(s, &p).read(s, |lp, recs, lot_for| bidround::land_bid_round(s, lp, recs, rec, &li, lot_for(rec).as_ref(), None).0).into_iter().find(|b| b.r == i).map(|b| b.afford)
        };
        let (mut read, mut left_out) = (0, Vec::new());
        for rec in &lots {
            for i in 0..s.rivals.len() {
                let mut called = s.clone();
                called.rivals[i].uncalled = Some(JsNum(called.rivals[i].uncalled.map_or(0.0, |v| v.0) + 20e6));
                if engine_rs::month::fundlimits::firm_size(&called.rivals[i]).is_some() || !(room::deal_callable(&called, &called.rivals[i]) > room::deal_callable(s, &s.rivals[i])) { continue; }
                let (Some(was), Some(now)) = (afford(s, rec, i), afford(&called, rec, i)) else { continue };
                read += 1;
                if !(now > was + 10e6) { left_out.push(format!("{} could pay {was:.0} for {} and {now:.0} with $20M more to call", s.rivals[i].name, rec.bbl)); }
            }
            if read >= 6 { break; }
        }
        println!("{read} bids read");
        assert!(read >= 3, "only {read} firms bid on a lot with money to call");
        assert!(left_out.is_empty(), "{left_out:#?}");
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    a_firm_closes_without_a_loan_too_small_to_write();
    a_firm_holds_the_whole_price_of_a_bid_it_will_pay_in_cash();
    a_firm_bids_on_a_small_lot_with_the_cash_it_will_pay();
    a_firm_bids_on_a_lot_with_the_money_it_can_call();
}

/// A lender that writes nothing names its own reason: the money it has left, not the building's income.
#[cfg_attr(test, test)]
fn a_lender_out_of_capital_says_so() {
    use engine_rs::month::{buy, playerquote as pq, quote as qt};
    let p = town();
    with_held(|s| {
        // your net worth out of the way: it is its own reason
        s.cash = JsNum(1e9);
        let deed = |s: &mut GameState, id: &str| {
            let pr = qt::product_by_id(id).unwrap();
            p.0.iter().filter(|(b, _)| !taken(s, b)).filter_map(|(b, _)| lots::resolve_rec_only(&p, s, b)).filter(|r| r.class == AssetClass::Office && r.bldgArea.0 > 0.0)
                .take(200).collect::<Vec<_>>().into_iter().find_map(|r| {
                    let v = s.streetDeedValue.as_ref()?.get(&r.bbl)?.0;
                    (v >= 1e6 && buy::buy_quote(s, &p, &r.bbl, v, pr.id, 1.0).principal > 0.0).then_some((r, v))
                })
        };
        let id = ["harbor", "alden"].into_iter().find(|id| qt::product_by_id(id).is_some_and(|x| pq::product_open(s, &x))).expect("an open bank");
        let (rec, price) = deed(s, id).expect("a building this bank lends on");
        let lender = qt::product_by_id(id).unwrap().lender;
        let mut say = |change: &dyn Fn(&mut GameState), price: f64| { let mut x = s.clone(); change(&mut x); let q = buy::buy_quote(&mut x, &p, &rec.bbl, price, id, 1.0); (q.principal, q.bind) };
        assert_eq!(say(&|x| for l in x.lenders.as_mut().unwrap() { if l.name == lender { l.capital = JsNum(0.0); } }, price), (0.0, "capital"));
        assert_eq!(say(&|_| {}, 20_000.0), (0.0, "minloan"), "a price too small for the least it lends");
        assert_eq!(say(&|x| x.cash = JsNum(-1e10), price), (0.0, "guarantor"), "a firm worth nothing signs no guarantee");
        Ok(())
    })
    .unwrap();
}
