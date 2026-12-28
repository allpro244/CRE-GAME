//! What signing a letter asks of the player: only its own part where the fund or a partner pays the rest, and the space that is
//! left at the cost of that, as the card says it (month/signing.rs `signing_need`, `withdraw_dead_letters`).
#![cfg(feature = "typed-state")]

use engine_rs::month::{holding, leasereads as lr, lots, respond, signing, with_held};
use engine_rs::state::types::*;
use engine_rs::state::{JsMap, JsNum};
use std::io::Read;

type P = JsMap<ParcelRecord>;
fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
/// A town three months on, with one office or shop building in five the player's.
fn mine(run: impl FnOnce(&mut GameState, &P, Vec<String>)) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
    for _ in 0..3 { let run = engine_rs::month_run_held(r#"{"prologue":true}"#, 0); assert!(!run.starts_with("error"), "{}", &run[..run.len().min(300)]); }
    with_held(|s| lots::with_parcels(|p| {
        let m = s.month;
        s.cash = JsNum(1e9);
        s.lois.clear();
        let all: Vec<String> = s.econ.streetRolls.as_ref().unwrap().0.iter().filter(|(b, r)| r.t.len() > 2 && s.holdings.get(b).is_none()
            && r.t.iter().all(|t| matches!(t.r#use.map(|u| u.as_str()), Some("office") | Some("retail")))).map(|(b, _)| b.clone()).collect();
        let bbls: Vec<String> = all.into_iter().step_by(5).collect();
        for b in &bbls {
            let rec = rec_of(s, p, b);
            let roll = s.econ.streetRolls.as_mut().unwrap().remove(b).unwrap();
            for r in s.rivals.iter_mut() { r.bbls.retain(|x| x != b); }
            s.listings.retain(|l| l.bbl != *b);
            let grade = holding::initial_condition(&rec);
            let idx = holding::cond_idx_for_grade(s, &rec, Some(grade));
            let mut h: Holding = serde_json::from_value(serde_json::json!({ "bbl": b, "boughtM": m, "costBasis": 1e6, "loan": null, "condition": grade,
                "condIdx": idx, "tenants": [], "service": 0, "svcIdx": 0.55, "stance": 0, "plan": 1, "cfHistory": [] })).unwrap();
            h.tenants = roll.t;
            s.holdings.set(b, h);
        }
        run(s, p, bbls);
        Ok(())
    })).unwrap();
}
fn rec_of(s: &GameState, p: &P, b: &str) -> ParcelRecord { lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), b).unwrap() }
fn answer(s: &mut GameState, p: &P, id: f64, a: respond::Action, c: Option<respond::Counter>) -> Result<String, String> {
    let mut sn = lots::TownSnap::new(s, p);
    respond::respond_loi(s, p, &mut sn, id, a, c)
}

/// A letter for 3,000 sf at the going rent of a building with room for it.
fn letter(s: &GameState, rec: &ParcelRecord, id: f64, name: &str, tour: f64) -> LOI {
    let use_ = engine_rs::month::leasedesk::leasable_uses(rec)[0].clone();
    let rent = respond::market_rent(rec, &s.econ, s.holdings.get(&rec.bbl).unwrap(), Some(&use_)).round();
    serde_json::from_value(serde_json::json!({ "id": id, "arrivedM": s.month, "bbl": rec.bbl, "kind": "new", "use": use_, "name": name, "sector": "tech", "credit": 1,
        "sf": 3000, "rentPsf": rent, "termM": 60, "tiPsf": 0, "freeM": 0, "bumpPct": 2.5, "net": false, "expiresM": s.month.0 + 3.0, "tourId": tour })).unwrap()
}

fn put(s: &mut GameState, l: &LOI) { s.lois = vec![l.clone()]; }

#[cfg_attr(test, test)]
fn each_owner_finds_its_own_part() {
    mine(|s, p, bbls| {
        let m = s.month.0;
        s.fund = Some(serde_json::from_value(serde_json::json!({ "raisedM": m - 12.0, "size": 10_000_000, "called": 5_000_000, "cash": 2_000_000, "uncalled": 0, "gpCommit": 300_000, "ffCommit": 0,
            "distributed": 0, "promotePaid": 0, "prefAccrued": 0, "investEndM": m + 40.0, "lifeEndM": m + 100.0, "pref": 0.08, "promote": 0.20 })).unwrap());
        let mut judged = 0;
        for (n, b) in bbls.iter().enumerate() {
            let fund = n % 2 == 0;
            let h = s.holdings.get_mut(b).unwrap();
            h.tenants.truncate(1);
            if fund { h.fundShare = Some(JsNum(0.55)); } else { h.jv = Some(serde_json::from_value(serde_json::json!({ "partner": "A trust", "share": 0.55, "sinceM": 0, "price": 1e5 })).unwrap()); }
            let rec = rec_of(s, p, b);
            let mut l = letter(s, &rec, 9e5 + n as f64, "Acme Desk Co", 7e5 + n as f64);
            (l.tiPsf, l.demiseCost) = (JsNum(12.0), Some(JsNum(4_321.0)));
            let k = l.r#use.unwrap();
            if lr::use_vacant_sf(&rec, s.holdings.get(b).unwrap(), k.as_str(), Some(m)) < 3_000.0 { continue; }
            put(s, &l);
            // the bill is $40,321 less the deposit; 45% of it, and a third more for luck
            s.cash = JsNum(25_000.0);
            let (bill, line, purse) = (signing::signing_bill(s, &l), s.loc.balance.0, s.fund.as_ref().unwrap().val().unwrap().cash.0);
            assert!(bill.need < 25_000.0 && bill.need + bill.others > 25_000.0, "{bill:?}");
            assert_eq!(bill.fund_part > 0.0, fund, "{bill:?}");
            if let Err(e) = answer(s, p, l.id.0, respond::Action::Accept, None) { panic!("you have your part: {e}"); }
            assert_eq!(s.loc.balance.0, line, "it drew on the line for the other owner's part");
            assert_eq!(25_000.0 - s.cash.0, bill.now, "{bill:?}");
            if fund { assert_eq!(purse - s.fund.as_ref().unwrap().val().unwrap().cash.0, bill.fund_part, "{bill:?}"); }
            judged += 1;
        }
        println!("{judged} judged");
        assert!(judged >= 4, "too few to judge");
    });
}

#[cfg_attr(test, test)]
fn a_letter_is_for_the_space_that_is_left() {
    mine(|s, p, bbls| {
        let m = s.month.0;
        let mut judged = 0;
        for (n, b) in bbls.iter().enumerate() {
            s.holdings.get_mut(b).unwrap().tenants.truncate(1);
            let rec = rec_of(s, p, b);
            let id = 9e5 + n as f64 * 10.0;
            let first = letter(s, &rec, id, "First In", 7e5 + n as f64 * 10.0);
            let mut second = letter(s, &rec, id + 1.0, "Second In", 7e5 + n as f64 * 10.0 + 1.0);
            let k = first.r#use.unwrap();
            let free = lr::use_vacant_sf(&rec, s.holdings.get(b).unwrap(), k.as_str(), Some(m)).round();
            if free < 6_000.0 { continue; }
            (second.sf, second.tiPsf, second.demiseCost) = (JsNum(free), JsNum(9.0), Some(JsNum(5_000.0)));
            s.lois = vec![first, second];
            answer(s, p, id, respond::Action::Accept, None).unwrap();
            let l = s.lois.iter().find(|l| l.id.0 == id + 1.0).expect("there is a suite left for it").clone();
            assert!((l.sf.0 - (free - 3_000.0)).abs() < 1.0, "the letter is for space that has gone");
            assert!(s.news.iter().any(|x| x.text.contains("LOI cut to") && x.text.contains("Second In")), "and nobody said so");
            let (bill, cash) = (signing::signing_bill(s, &l), s.cash.0);
            answer(s, p, l.id.0, respond::Action::Accept, None).unwrap();
            assert_eq!(s.holdings.get(b).unwrap().tenants.iter().find(|t| t.name == "Second In").unwrap().sf, l.sf);
            assert_eq!(cash - s.cash.0, bill.now, "{bill:?}");
            judged += 1;
        }
        println!("{judged} judged");
        assert!(judged >= 4, "too few to judge");
    });
}

#[cfg(not(test))]
fn main() { each_owner_finds_its_own_part(); a_letter_is_for_the_space_that_is_left(); }
