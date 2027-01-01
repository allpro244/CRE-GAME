//! Tenants in trouble in the player's buildings: what a new shop signs for, who asks for a lower rent and what it asks for, what
//! auto-lease does with a request, "Hire for all" brokers, and a covenant read off the books once a year (FINDINGS_MANY_PLAYERS.md,
//! NEWSHOPS, RELIEF, OPPOSITE, BROKER-UNDONE and CREDIT-A).
#![cfg(feature = "typed-state")]

use engine_rs::month::{autolease, holding, leasereads, lots, tenant, with_held};
use engine_rs::state::types::*;
use engine_rs::state::{JsMap, JsNum, Nullable};
use std::collections::HashSet;
use std::io::Read;

type P = JsMap<ParcelRecord>;
fn gz(name: &str) -> String {
    let mut s = String::new();
    let f = std::fs::File::open(format!("{}/regress/{name}", env!("CARGO_MANIFEST_DIR"))).unwrap();
    flate2::read::GzDecoder::new(f).read_to_string(&mut s).unwrap();
    s
}
fn rec_of(s: &GameState, p: &P, b: &str) -> Option<ParcelRecord> { let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, b) }
fn act<R>(f: impl FnOnce(&mut GameState, &P) -> R) -> R { with_held(|s| Ok(lots::with_parcels(|p| f(s, p)))).unwrap() }
fn call(name: &str, args: serde_json::Value) -> serde_json::Value {
    let out = engine_rs::iface_call(name, &args.to_string(), true);
    serde_json::from_str(out.split_once('\u{1}').unwrap_or_else(|| panic!("{name}: {out}")).1).unwrap()
}
fn month() {
    let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
    assert!(!r.starts_with("error"), "{}", &r[..r.len().min(300)]);
    act(|s, _| { s.gameOver = Nullable::Null; s.cash = JsNum(1e9); });
}
/// The town's saved opening with every fourth let building of it the player's
fn town() -> Vec<String> {
    engine_rs::parcels_load(&gz("town0.parcels-6a0d2a4c.json.gz"));
    engine_rs::adjacency_load(&gz("town0.adjacency.json.gz"));
    assert_eq!(engine_rs::state_hold(&gz("conserve-550991-m000.state.json.gz")), "");
    act(|s, p| {
        let m = s.month.0;
        s.cash = JsNum(1e9);
        let mine: Vec<String> = s.econ.streetRolls.as_ref().unwrap().0.iter().filter(|(b, r)| !r.t.is_empty() && s.holdings.get(b).is_none() && rec_of(s, p, b).is_some())
            .map(|(b, _)| b.clone()).step_by(4).collect();
        for b in &mine {
            let rec = rec_of(s, p, b).unwrap();
            let roll = s.econ.streetRolls.as_mut().unwrap().remove(b).unwrap();
            for r in s.rivals.iter_mut() { r.bbls.retain(|x| x != b); }
            s.listings.retain(|l| l.bbl != *b);
            let grade = holding::initial_condition(&rec);
            let idx = holding::cond_idx_for_grade(s, &rec, Some(grade));
            s.holdings.set(b, serde_json::from_value(serde_json::json!({ "bbl": b, "boughtM": m, "costBasis": 1e6, "loan": null, "condition": grade,
                "condIdx": idx, "tenants": [], "service": 0, "svcIdx": 0.55, "stance": 0, "plan": 1, "cfHistory": [] })).unwrap());
            s.holdings.get_mut(b).unwrap().tenants = roll.t;
        }
        mine
    })
}

#[test]
fn new_shops_and_requests_follow_the_tenants_books() {
    let mine = town();
    let (mut seen, mut shops, mut over) = (HashSet::new(), 0, Vec::new());
    let mut rated = Vec::new();
    let (mut requests, mut deep) = (0, 0);
    // (a player's tenants mostly stay, so new shops come slowly: two and a half years held 20 of them, too few to tell)
    for _ in 0..36 {
        month();
        // the page's read of each
        for id in act(|s, _| s.asks.iter().flatten().map(|a| a.id.0).collect::<Vec<_>>()) {
            let read = call("askRead", serde_json::json!([id]));
            // (one whose money is gone lasts no month on either answer)
            assert!(read["legal"].as_f64().is_some_and(|x| x > 0.0) && read["credit"].is_number()
                && (read["lastsYesM"].is_null() || read["lastsYesM"].as_f64() > read["lastsM"].as_f64() || read["lastsM"] == 0.0), "{read}");
        }
        act(|s, p| {
            let m = s.month.0;
            for b in &mine { for t in &s.holdings.get(b).unwrap().tenants {
                if t.startM.0 < 1.0 || !seen.insert((b.clone(), t.name.clone(), t.startM.0 as i64)) || t.r#use.map(|u| u.as_str()) != Some("retail") { continue; }
                shops += 1;
                let left = tenant::left_for_rent(&s.econ, t);
                if t.rentPsf.0 * t.sf.0 > 1.5 * left { over.push(format!("{} pays {:.0} a year with {left:.0} left for rent", t.name, t.rentPsf.0 * t.sf.0)); }
            } }
            for a in s.asks.clone().unwrap_or_default() {
                if a.arrivedM.0 != m || a.kind.is_some() { continue; }
                requests += 1;
                let t = s.holdings.get(&a.bbl).unwrap().tenants.iter().find(|t| t.name == a.name && t.startM.0 == a.tenantStartM.0).unwrap();
                assert!(t.freeUntilM.is_none_or(|f| f.0 <= m), "{} asks for a lower rent while it pays none", a.name);
                let saves = (a.currentPsf.0 - a.askPsf.0) * a.sf.0;
                assert!(saves * (t.endM.0 - m) / 12.0 > autolease::amend_legal(&s.econ, a.askPsf.0 * a.sf.0), "{} asks for less than a lawyer costs", a.name);
                let bill = tenant::rent_bill(t, m);
                let (no, yes) = (tenant::lasts_m(&s.econ, t, bill), tenant::lasts_m(&s.econ, t, bill - saves));
                // (its books move with its rent on the lease's anniversary, after it asks)
                assert!(no < 14.0 && yes > 2.0 * no, "{} asks with money for {no:.0} months, {yes:.0} at the rent it asks", a.name);
                // it asks for what its landlord would gain by giving, and the page says the same to both
                let (t, rec) = (t.clone(), rec_of(s, p, &a.bbl).unwrap());
                let r = autolease::relief_read(s, &rec, &a.bbl, &t, a.askPsf.0, t.endM.0 - m + a.addM.0);
                assert!(r.yes + 0.5 >= r.no, "{} asks for a rent worth {:.2} a foot to a landlord with {:.2} the other way", a.name, r.yes, r.no);
                if a.askPsf.0 < 0.4 * a.currentPsf.0 { deep += 1; }
            }
            // everything is let, and every request refused
            s.asks = None;
            for b in &mine { s.holdings.get_mut(b).unwrap().autoLease = Some(true); }
            let mut sn = lots::TownSnap::new(s, p);
            autolease::auto_lease_desk(s, p, &mut sn);
            for b in &mine { s.holdings.get_mut(b).unwrap().autoLease = None; }
            // a street tenant's covenant is no better than its books on its lease's anniversary
            for (b, r) in s.econ.streetRolls.as_ref().unwrap().0.iter() { for t in &r.t {
                let age = m - t.rentM.unwrap_or(t.startM).0;
                if !(age > 0.0 && age % 12.0 == 0.0) { continue; }
                let g = t.fin.as_ref().map_or(2.0, leasereads::fin_grade);
                if t.credit.0 > g { rated.push(format!("{} at {b} is rated {} a year on, and its books say {g}", t.name, t.credit.0)); }
            } }
        });
    }
    assert!(shops > 20 && requests > 5, "{shops} new shops, {requests} requests: too few to tell");
    assert!(deep * 5 <= requests, "{deep} of {requests} requests are for over 60% off");
    assert!(over.is_empty() && rated.is_empty(), "{} of {shops} new shops signed for over one and a half times what they have for rent: {:?}. {} covenants stale: {:?}",
        over.len(), over.first(), rated.len(), rated.first());
}

fn request(s: &mut GameState, b: &str, i: usize, id: f64, psf: f64) {
    let (m, t) = (s.month, s.holdings.get(b).unwrap().tenants[i].clone());
    s.asks.get_or_insert_with(Vec::new).push(TenantAsk { id: JsNum(id), bbl: b.into(), name: t.name, tenantStartM: t.startM, sf: t.sf, currentPsf: t.rentPsf,
        askPsf: JsNum(psf), addM: JsNum(24.0), arrivedM: m, expiresM: JsNum(m.0 + 3.0), kind: None, giveSf: None });
}

#[test]
fn requests_and_brokers_are_answered_as_the_policy_says() {
    let mine = town();
    // auto-lease answers a small tenant's request and counts it; one with over half the building comes to you
    let (big, small) = act(|s, p| {
        let half = |b: &str, t: &Tenant| t.sf.0 > autolease::commercial_sf(&rec_of(s, p, b).unwrap()) / 2.0;
        let at = |want: bool| mine.iter().find_map(|b| s.holdings.get(b).unwrap().tenants.iter().position(|t| half(b, t) == want && t.sf.0 < 9_000.0).map(|i| (b.clone(), i))).unwrap();
        (at(true), at(false))
    });
    act(|s, p| {
        for (b, _) in [&big, &small] { s.holdings.get_mut(b).unwrap().autoLease = Some(true); }
        // (three years left: one with no request open could be asked to extend)
        s.holdings.get_mut(&big.0).unwrap().tenants[big.1].endM = JsNum(s.month.0 + 36.0);
        request(s, &big.0, big.1, 901.0, 0.01);
        request(s, &small.0, small.1, 902.0, 0.01);
        let mut sn = lots::TownSnap::new(s, p);
        autolease::auto_lease_desk(s, p, &mut sn);
        autolease::auto_lease_desk(s, p, &mut sn);
        let open: Vec<f64> = s.asks.iter().flatten().map(|a| a.id.0).collect();
        assert_eq!(open, [901.0], "the request of the tenant with most of the building waits for you, and no other");
        let log: Vec<&str> = s.autoLeaseLog.iter().flatten().map(|e| e.v.as_str()).collect();
        assert_eq!(log, ["referred", "refused"], "each once, however often the desk is worked");
        // your own size limit holds for a request as it does for a letter
        s.autoCaps = Some(serde_json::from_value(serde_json::json!({ "maxSf": 100 })).unwrap());
        request(s, &small.0, small.1, 903.0, 0.01);
        autolease::auto_lease_desk(s, p, &mut sn);
        assert!(s.asks.iter().flatten().any(|a| a.id.0 == 903.0), "a request over your size limit waits for you");
    });
    // the tenant that asked cannot be extended until it is answered
    let r = engine_rs::iface_call("blendExtend", &serde_json::json!([big.0, big.1]).to_string(), false);
    assert!(r.contains("has asked for a rent cut. Answer that first"), "{}", &r[..r.len().min(200)]);
    // the lawyer's bill fits the lease
    act(|s, _| {
        let w = s.econ.wageIdx.unwrap().0;
        assert_eq!(autolease::amend_legal(&s.econ, 20_000.0), (950.0 * w).round());
        assert_eq!(autolease::amend_legal(&s.econ, 2_000_000.0), 20_000.0);
    });
    // "Hire for all" stands: space that falls empty later is worked too
    act(|s, _| { s.brokerAll = Some(true); for b in &mine { s.holdings.get_mut(b).unwrap().broker = None; } s.holdings.get_mut(&big.0).unwrap().broker = Some(false); });
    month();
    act(|s, p| for b in &mine {
        let (h, rec) = (s.holdings.get(b).unwrap(), rec_of(s, p, b).unwrap());
        let idle = leasereads::vacant_sf(&rec, h) > 500.0 && h.groundLeased != Some(true) && s.developments.get(b).is_none() && lots::is_commercial(&rec);
        if *b == big.0 { assert_eq!(h.broker, Some(false), "dropped here alone, it stays dropped"); } else if idle { assert_eq!(h.broker, Some(true), "{b} has space to let and no broker"); }
    });
}

#[test]
fn open_items_say_when_creditors_have_nothing_to_take() {
    town();
    let line = || call("attentionItems", serde_json::json!([])).as_array().unwrap().iter().find(|a| a["key"].as_str().unwrap().starts_with("cash")).unwrap()["label"].as_str().unwrap().to_string();
    act(|s, _| { s.cash = JsNum(-1e4); s.insolventMs = JsNum(4.0); s.exits.clear(); });
    assert!(line().contains("within 2 months, or creditors take your buildings"), "{}", line());
    act(|s, _| { s.insolventMs = JsNum(6.0); s.underwaterMs = Some(JsNum(6.0)); });
    assert!(line().contains("no building your creditors would gain by taking. The game ends in 18 months"), "{}", line());
}
