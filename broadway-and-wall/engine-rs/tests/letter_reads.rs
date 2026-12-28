//! What a tenant's letter says it costs must be what signing it takes: sign real letters and compare the cash.
#![cfg(feature = "typed-state")]

use engine_rs::month::{lots, signing, with_held};
use engine_rs::state::{types::*, JsMap, JsNum};
use serde_json::json;
use std::io::Read;

fn inflate(bytes: &[u8]) -> String {
    let mut text = String::new();
    flate2::read::GzDecoder::new(bytes).read_to_string(&mut text).unwrap();
    text
}

#[cfg_attr(test, test)]
fn a_letters_bill_is_what_signing_takes() {
    let parcels: JsMap<ParcelRecord> =
        serde_json::from_str(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).unwrap();
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m012.state.json.gz"))), "");
    with_held(|held| {
        let bbl = "1001590005".to_string(); // a mortgaged shop building
        // an emptied floor, one sitting tenant, and cash that covers everything or nothing
        for (cash, broker, reserve) in [(5e6, false, 0.0), (5e6, true, 0.0), (5e6, false, 9_000.0), (1_000.0, false, 0.0)] {
            for (kind, wall) in [("new", 0.0), ("new", 8_817.0), ("renewal", 0.0), ("expansion", 0.0)] {
                let mut s = held.clone();
                s.cash = JsNum(cash);
                let mut snap = lots::TownSnap::new(&s, &parcels);
                let rec = lots::resolve_rec(&parcels, &s, &mut snap, &bbl).unwrap();
                let use_ = engine_rs::month::leasedesk::leasable_uses(&rec)[0].clone();
                let month = s.month.0;
                {
                    let h = s.holdings.get_mut(&bbl).unwrap();
                    h.broker = Some(broker);
                    h.tenants = vec![serde_json::from_value(json!({
                        "name": "Hale & Tern", "sector": "tech", "credit": 1, "sf": 1000, "rentPsf": 30, "net": true,
                        "startM": 0, "endM": month + 6.0, "deposit": 1500, "use": use_
                    })).unwrap()];
                    if let Some(l) = h.loan.val_mut() { l.leaseUpRoom = (reserve > 0.0).then_some(JsNum(reserve)); }
                }
                let reserve = signing::lease_up_room(s.holdings.get(&bbl));
                let mut l: LOI = serde_json::from_value(json!({
                    "id": 1, "arrivedM": month, "bbl": bbl, "kind": kind, "use": use_, "name": "Acme Desk Co",
                    "sector": "tech", "credit": 1, "sf": if kind == "renewal" { 1000 } else { 3000 }, "rentPsf": 33, "termM": 60, "tiPsf": 4, "freeM": 2,
                    "bumpPct": 2.5, "net": true, "expiresM": month + 3.0, "demiseCost": wall,
                    "tenantIdx": if kind == "new" { None } else { Some(0) }
                })).unwrap();
                let bill = signing::signing_bill(&s, &l);
                let fee = signing::exclusive_fee_rate(s.holdings.get(&bbl), Some(&l));
                let owed = s.leasingPayables.as_ref().map_or(0.0, |v| v.iter().map(|p| p.amount.0).sum());
                signing::sign_loi(&mut s, &rec, &bbl, &mut l, fee).unwrap();
                let owed_after: f64 = s.leasingPayables.as_ref().map_or(0.0, |v| v.iter().map(|p| p.amount.0).sum());
                let what = format!("{kind}, cash {cash}, broker {broker}, reserve {reserve}: {bill:?}");
                assert_eq!(cash - s.cash.0, bill.now, "{what}");
                assert_eq!(owed_after - owed, bill.later, "{what}");
                assert_eq!(bill.now, bill.fit_out + bill.wall + bill.commission - bill.later - bill.deposit - bill.others, "{what}");
                assert!(bill.commission > 0.0 && (cash < 5e6) == (bill.later > 0.0), "{what}");
            }
        }
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() { a_letters_bill_is_what_signing_takes(); }
