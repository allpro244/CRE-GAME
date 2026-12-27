//! What a competitor owes the investors in its deals, and what its record counts, by the rules yours go by (month/dealcash.rs,
//! room.rs still_held, investors.rs firm_fund_network, firmplans.rs comps_cap_fresh).
#![cfg(feature = "typed-state")]

use engine_rs::month::{cityjobs, dealcash, investors, lots, maturities::Town, room, seller, transfer, with_held};
use engine_rs::state::types::*;
use engine_rs::state::{JsMap, JsNum};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn on_town<T>(f: impl FnOnce(&mut GameState) -> T) -> T {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    let mut out = None;
    with_held(|s| { out = Some(f(s)); Ok(()) }).unwrap();
    out.unwrap()
}
/// A firm and a let building of its own, half of it put up by partners five years ago, with no loan on it.
fn deal(s: &mut GameState) -> (usize, String) {
    let (i, b) = lots::with_parcels(|p| (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none()).find_map(|i| {
        s.rivals[i].bbls.iter().find(|b| lots::resolve_rec_only(p, s, b).is_some_and(|x| x.bldgArea.0 > 5_000.0) && !s.cityJobs.iter().flatten().any(|j| j.bbl == **b)).map(|b| (i, b.clone()))
    }).unwrap());
    if let Some(l) = s.cityLoans.as_mut() { l.remove(&b); }
    let m = s.month.0;
    let jv: RivalJvsEntry = serde_json::from_value(serde_json::json!({ "lp": 500_000, "gp": 500_000, "m": m - 60.0, "mw": m - 60.0, "committed": 500_000, "src": { "ff": 500_000 } })).unwrap();
    let r = &mut s.rivals[i];
    r.jvs = Some(JsMap::new()); r.jvs.as_mut().unwrap().set(&b, jv);
    r.deliveredM.get_or_insert_with(JsMap::new).set(&b, JsNum(m - 24.0));
    (i, b)
}

/// The firm's own credit line is its own debt: it was paid out of the sale before its partners were.
#[cfg_attr(test, test)]
fn a_firms_line_does_not_come_ahead_of_its_partners() {
    let sold = |line: f64| on_town(|s| {
        let (i, b) = deal(s);
        s.rivals[i].lineBal = Some(JsNum(line));
        lots::with_parcels(|p| {
            let town = Town::new(s, p);
            let rec = lots::resolve_rec_only(p, s, &b);
            transfer::firm_sells(s, &town, i, &b, 3e6, false, rec.as_ref(), &mut engine_rs::month::firmend::StreetMemo::new());
        });
        let d = s.rivals[i].realised.as_ref().unwrap().last().unwrap().clone();
        assert_eq!(d.lp, Some(true));
        (d.mult.unwrap().0, s.rivals[i].lineBal.map_or(0.0, |v| v.0))
    });
    let ((none, _), (owing, left)) = (sold(0.0), sold(5e6));
    assert!(none > 1.5, "half of a $3M sale on $500K is over 1.5 times it: {none}");
    assert_eq!(none, owing, "a firm that owes its bank pays its partners the same");
    assert!(left < 5e6, "and its line has the firm's own part");
}

/// Rent and money borrowed on the building go to both sides as they come, and a sale owes that much less.
#[cfg_attr(test, test)]
fn a_refinancing_is_shared() {
    on_town(|s| {
        let (i, b) = deal(s);
        while s.month.0 % 3.0 != 2.0 { s.month = JsNum(s.month.0 + 1.0); }
        let m = s.month.0;
        s.rivals[i].deedCf.get_or_insert_with(JsMap::new).set(&b, serde_json::from_value(serde_json::json!({ "cf": [m - 60.0, -500_000, m, 400_000], "pooled": 1 })).unwrap());
        let (cash, owed) = (s.rivals[i].cash.0, dealcash::owed(s.rivals[i].jvs.as_ref().unwrap().get(&b).unwrap(), m));
        dealcash::settle(s, i);
        let jv = s.rivals[i].jvs.as_ref().unwrap().get(&b).unwrap().clone();
        assert_eq!(dealcash::paid(&jv), 200_000.0, "half of what it made");
        assert_eq!(s.rivals[i].cash.0, cash - 200_000.0);
        assert!((dealcash::owed(&jv, m) - (owed - 400_000.0)).abs() <= 1.0);
        dealcash::settle(s, i);
        assert_eq!(dealcash::paid(s.rivals[i].jvs.as_ref().unwrap().get(&b).unwrap()), 200_000.0, "once a quarter");
        let later = seller::jv_lp_take(Some(&jv), 1e6, m);
        let mut fresh = jv.clone(); fresh.paid = None;
        assert!(later < seller::jv_lp_take(Some(&fresh), 1e6, m) + 1.0);
    });
}

/// The construction lender advances what is left of the letting budget on opening day, and it is owed on the building. The
/// letting bills come out of it before the partners are asked, and what is left of it is the deal's.
#[cfg_attr(test, test)]
fn a_letting_loan_pays_the_letting_bills() {
    on_town(|s| {
        let (i, b) = deal(s);
        while s.month.0 % 3.0 != 0.0 { s.month = JsNum(s.month.0 + 1.0); }
        let m = s.month.0;
        let id = s.rivals[i].id.clone();
        { let jv = s.rivals[i].jvs.as_mut().unwrap().get_mut(&b).unwrap(); (jv.committed, jv.g) = (Some(JsNum(900_000.0)), Some(JsNum(0.5))); }
        s.rivals[i].deedCf.get_or_insert_with(JsMap::new).set(&b, serde_json::from_value(serde_json::json!({ "cf": [m - 60.0, -500_000], "pooled": 1 })).unwrap());
        // the day it opens, with $100K to let it and room for all of it in the loan
        s.cityJobs.get_or_insert_with(Vec::new).push(serde_json::from_value(serde_json::json!({ "bbl": b, "use": "retail", "sf": 10_000, "floors": 1,
            "startM": m - 12.0, "deliverM": m, "firmId": id, "debt": 500_000, "commitment": 900_000, "letting": 100_000 })).unwrap());
        let cash = s.rivals[i].cash.0;
        let ji = s.cityJobs.as_ref().unwrap().len() - 1;
        cityjobs::release_letting(s, i, ji);
        assert_eq!(s.rivals[i].cash.0, cash + 100_000.0);
        s.cityJobs.as_mut().unwrap().pop();
        s.rivals[i].deliveredM.as_mut().unwrap().set(&b, JsNum(m));
        let half = dealcash::of_sale(s, &s.rivals[i], &b, 1e6, 0.0, 0.0);
        // a quarter's bills, inside the advance and then past it
        let mut quarter = |s: &mut GameState, net: f64| {
            s.month = JsNum(s.month.0 + if s.month.0 == m { 2.0 } else { 3.0 });
            let at = s.month;
            s.rivals[i].deedCf.as_mut().unwrap().get_mut(&b).unwrap().cf.extend([at, JsNum(net)]);
            dealcash::settle(s, i);
            let jv = s.rivals[i].jvs.as_ref().unwrap().get(&b).unwrap().clone();
            (jv.lp.0, dealcash::paid(&jv))
        };
        assert_eq!(half, 550_000.0, "half of the price and of the advance, which the building owes");
        assert_eq!(quarter(s, -60_000.0), (500_000.0, 0.0), "the partners paid bills the loan had covered");
        assert_eq!(quarter(s, -70_000.0), (515_000.0, 0.0), "and only half of what is past it");
        assert_eq!(quarter(s, 20_000.0), (515_000.0, 10_000.0), "nothing of it is left to share");
    });
}

/// A new firm that raises deal by deal may ask the people who know it for its next fund, as you may; one with a bad name may
/// not, nor a pension account or a pooled fund, whose money is its clients'.
#[cfg_attr(test, test)]
fn a_firm_with_no_record_has_its_own_circle() {
    on_town(|s| {
        let (i, _) = deal(s);
        let id = s.rivals[i].id.clone();
        s.rivals[i].jvs = None;
        let kind = |s: &mut GameState, k: &str| { let r = &mut s.rivals[i]; r.mind.as_mut().unwrap().capital = CapitalSource::from_js(k).unwrap(); };
        kind(s, "syndicator");
        s.rivals[i].ffNet = Some(RivalFfNet { cap: JsNum(900_000.0), fund: None });
        let name = |s: &mut GameState, b: &str| s.reputation.as_mut().unwrap().street.as_mut().unwrap().set(&id, Band::from_js(b).unwrap());
        name(s, "Unknown");
        assert_eq!(investors::firm_fund_network(s, &s.rivals[i]), 900_000.0);
        investors::commit_network(&mut s.rivals[i], 600_000.0, 1_200_000.0);
        assert_eq!(investors::firm_fund_network(s, &s.rivals[i]), 300_000.0, "what is in the fund is not there twice");
        s.rivals[i].distributed = Some(JsNum(s.rivals[i].distributed.map_or(0.0, |v| v.0) + 400_000.0));
        assert_eq!(investors::firm_fund_network(s, &s.rivals[i]), 500_000.0, "and half of what the firm pays out comes back to it");
        kind(s, "cross_border");
        assert_eq!(investors::firm_fund_network(s, &s.rivals[i]), 0.0);
        kind(s, "syndicator");
        name(s, "Toxic");
        assert_eq!(investors::firm_fund_network(s, &s.rivals[i]), 0.0);
    });
}

/// A firm that has done well and kept its buildings is known for it.
#[cfg_attr(test, test)]
fn a_firm_is_known_for_what_it_keeps() {
    on_town(|s| {
        let (i, _) = deal(s);
        s.reputation = None;
        let r = &mut s.rivals[i];
        r.bornM = JsNum(12.0); r.realised = None; r.heritage = None; r.stressMs = None; r.deedCf = None;
        r.eqHist = Some(vec![(JsNum(2.0), JsNum(1e6))]);
        r.record.as_mut().unwrap().idx = JsNum(1.0);
        assert_eq!(room::rival_band(s, &s.rivals[i]), "Unknown");
        s.rivals[i].record.as_mut().unwrap().idx = JsNum(30.0);
        assert_ne!(room::rival_band(s, &s.rivals[i]), "Unknown", "30 times its money, all of it still in its buildings");
    });
}

/// A firm hears of the sales where it runs buildings, not its broker's alone.
#[cfg_attr(test, test)]
fn a_firm_knows_the_districts_it_works_in() {
    on_town(|s| {
        let (i, _) = deal(s);
        let (id, m) = (s.rivals[i].id.clone(), s.month.0);
        let bbls: Vec<String> = lots::with_parcels(|p| p.0.iter().filter(|(_, x)| x.district == p.0[0].1.district).take(30).map(|(b, _)| b.to_string()).collect());
        let district = lots::with_parcels(|p| p.0[0].1.district.to_string());
        s.capTape = Some(bbls.iter().map(|b| serde_json::from_value(serde_json::json!({ "m": m, "bbl": b, "k": "retail", "kind": "t", "c": 7.0, "w": 1.0, "x": [0.5, 0.5, 0.5] })).unwrap()).collect());
        let heard = |s: &GameState| engine_rs::month::firmplans::comps_cap_read(s, &id, None, "retail").map_or(0.0, |x| x.0);
        s.rivals[i].run = None;
        let away = heard(s);
        let mut run = engine_rs::month::manage::Run::new();
        engine_rs::month::manage::note(&mut run, &district, 10_000.0, 1_000.0);
        s.rivals[i].run = Some(run);
        assert!((heard(s) - 30.0).abs() < 1e-6 && away < 30.0, "{away} sales heard of from away, {} from the district", heard(s));
    });
}
