//! A firm buying a building borrows at least the smallest loan the desks write you (MIN_ACQ_LOAN) or pays cash, and the
//! equity it counts on and holds back is the cheque it writes (month/closing.rs, month/room.rs).
#![cfg(feature = "typed-state")]

use engine_rs::month::{buying, firmend::StreetMemo, lots, maturities::Town, offtape, room, tables as T, with_held};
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
fn cash_price(price: f64) -> f64 { price + (price * T::BUY_CLOSING).round() }

#[cfg_attr(test, test)]
fn a_firm_closes_without_a_loan_too_small_to_write() {
    let p = town();
    with_held(|s| {
        // private owners' buildings that sell for a million or five
        let taken = |s: &GameState, b: &str| s.rivals.iter().any(|r| r.bbls.iter().any(|x| x == b)) || s.holdings.get(b).is_some() || s.listings.iter().any(|l| l.bbl == b)
            || s.cityLoans.as_ref().is_some_and(|l| l.get(b).is_some());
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
                        assert_eq!(paid, cash_price(*price), "{name} paid cash for {}", rec.bbl);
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
        assert!(half <= cash_price(price) - T::MIN_ACQ_LOAN, "no desk lends on {bbl}, so the small loan is untested: a firm borrowing half holds {half}");
        assert_eq!(held(&mut s.clone(), 0.02), cash_price(price), "the cheque a firm that borrows 2% holds for its offer of {price} on {bbl}");
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    a_firm_closes_without_a_loan_too_small_to_write();
    a_firm_holds_the_whole_price_of_a_bid_it_will_pay_in_cash();
}
