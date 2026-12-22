//! A tenant in the player's building decides on its renewal as the town's other firms do (month/streetmonth.rs
//! renewal_for_player): it stays when staying is its best deal and pays, or when it has nowhere else to go, and a tenant
//! that goes says truly why. The landlord's read of its odds (leasedesk.rs renewal_intent) forecasts that comparison.
#![cfg(feature = "typed-state")]

use engine_rs::month::{holding, leasedesk, leasingmonth, lots, streetmonth, with_held};
use engine_rs::state::types::*;
use engine_rs::state::{JsMap, JsNum};
use std::collections::HashSet;
use std::io::Read;

type P = JsMap<ParcelRecord>;
const NEEDS_ROOM: (&str, &str) = ("they need more room than the building has, and ", " has it");
const RENT: &str = "the rent is more than the space is worth to them";
const BETTER: &str = " offered them a better deal";

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn rec_of(s: &GameState, p: &P, bbl: &str) -> Option<ParcelRecord> { let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, bbl) }

/// One in every `every` of the town's office and shop rolls.
fn picked(s: &GameState, p: &P, every: usize) -> Vec<String> {
    let rolls = s.econ.streetRolls.as_ref().unwrap();
    rolls.0.iter().filter(|(b, r)| !r.t.is_empty() && r.t.iter().all(|t| matches!(t.r#use.map(|u| u.as_str()), Some("office") | Some("retail")))
        && !s.holdings.get(b).is_some() && rec_of(s, p, b).is_some()).map(|(b, _)| b.clone()).step_by(every).collect()
}
/// Those buildings in the player's hands, tenants and all, every lease six months from its end.
fn hand_over(s: &mut GameState, p: &P, bbls: &[String], service: f64, svc_idx: f64) {
    let m = s.month.0;
    s.cash = JsNum(1e9);
    for b in bbls {
        let rec = rec_of(s, p, b).unwrap();
        let mut roll = s.econ.streetRolls.as_mut().unwrap().remove(b).unwrap();
        for r in s.rivals.iter_mut() { r.bbls.retain(|x| x != b); }
        s.listings.retain(|l| l.bbl != *b);
        for t in roll.t.iter_mut() { t.endM = JsNum(m + 6.0); if t.startM.0 > m - 12.0 { t.startM = JsNum(m - 12.0); } }
        let grade = holding::initial_condition(&rec);
        let idx = holding::cond_idx_for_grade(s, &rec, Some(grade));
        let h: Holding = serde_json::from_value(serde_json::json!({ "bbl": b, "boughtM": m, "costBasis": 1e6, "loan": null, "condition": grade,
            "condIdx": idx, "tenants": [], "service": service, "svcIdx": svc_idx, "stance": 0, "plan": 1, "cfHistory": [] })).unwrap();
        s.holdings.set(b, h);
        s.holdings.get_mut(b).unwrap().tenants = roll.t;
    }
}
/// Every tenant's answer this month: (building, its place, why it goes, or None where it wrote a renewal letter).
fn answers(s: &mut GameState, p: &P, bbls: &[String]) -> Vec<(String, usize, Option<String>)> {
    let mut sn = lots::TownSnap::new(s, p);
    leasingmonth::tick_leasing(s, p, &mut sn);
    let mut out = Vec::new();
    for b in bbls {
        for (i, t) in s.holdings.get(b).unwrap().tenants.iter().enumerate() {
            let wrote = s.lois.iter().any(|l| l.bbl == *b && l.kind == LOIKind::Renewal && l.tenantIdx.map(|x| x.0) == Some(i as f64));
            assert!(wrote != t.nonRenewM.is_some(), "{} at {b} neither renews nor says it is leaving, or does both", t.name);
            out.push((b.clone(), i, t.nonRenewM.map(|_| t.nonRenewWhy.clone().unwrap_or_default())));
        }
    }
    out
}

/// The landlord's read of each tenant's odds, in the order `answers` gives them.
fn reads(s: &mut GameState, p: &P, bbls: &[String]) -> Vec<f64> {
    let mut dv = streetmonth::DeskViews::new(p);
    let mut out = Vec::new();
    for b in bbls {
        let (rec, h) = (rec_of(s, p, b).unwrap(), s.holdings.get(b).unwrap().clone());
        for i in 0..h.tenants.len() { out.push(leasedesk::renewal_intent(s, &mut dv, &rec, &h, i).p); }
    }
    out
}

/// One saved town: how many of its leavers named a better building, and how many a building with the room they need.
fn town(state: &[u8]) -> (usize, usize) {
    assert_eq!(engine_rs::state_hold(&inflate(state)), "");
    with_held(|s| lots::with_parcels(|p| {
        let was = s.clone();
        let m = was.month.0;
        let bbls = picked(&was, p, 6);
        let mine: HashSet<String> = bbls.iter().cloned().collect();
        let streets: HashSet<String> = was.econ.streetRolls.as_ref().unwrap().keys().filter_map(|b| rec_of(&was, p, b)).map(|r| r.address).collect();

        // with nothing else to let in town, only the rent can send a tenant away
        hand_over(s, p, &bbls, 0.0, 0.55);
        for (_, r) in s.econ.streetRolls.as_mut().unwrap().0.iter_mut() {
            r.ready = Some([BuiltClass::Office, BuiltClass::Retail].map(|u| StreetRollReadyItem { r#use: u, sf: JsNum(1e9), readyM: JsNum(m + 24.0) }).to_vec());
        }
        let alone = answers(s, p, &bbls);
        let nowhere: Vec<&String> = alone.iter().filter_map(|x| x.2.as_ref()).filter(|w| *w != RENT).collect();
        assert!(nowhere.is_empty(), "there is nothing else to let in town, and {} of {} tenants leave, the first because \"{}\"", nowhere.len(), alone.len(), nowhere[0]);

        // where each firm is once its lease with the landlord it has is over: its last month in the building, the search
        // it may make from there, and the answer that ends it (a firm that fails in those months answers nobody)
        *s = was.clone();
        let mut fids: Vec<(String, f64)> = Vec::new();
        for (b, r) in s.econ.streetRolls.as_mut().unwrap().0.iter_mut() {
            if !mine.contains(b) { continue; }
            for t in r.t.iter_mut() { t.endM = JsNum(m); if t.startM.0 > m - 12.0 { t.startM = JsNum(m - 12.0); } fids.push((b.clone(), t.fid.unwrap().0)); }
        }
        s.econ.seekers.as_mut().unwrap().retain(|k| !fids.iter().any(|f| f.1 == k.fid.0));
        for i in 0..=6 { s.month = JsNum(m + i as f64); streetmonth::tick_street_rolls(s, p); }
        let failed: HashSet<u64> = s.econ.streetFailed.iter().flatten().filter(|f| f.why == Some(EconStreetFailedItemWhy::Dark)).filter_map(|f| f.fid).map(|f| f.0.to_bits()).collect();
        let rolls = s.econ.streetRolls.as_ref().unwrap();
        let stays_there: HashSet<u64> = fids.iter().filter(|(b, f)| rolls.get(b).is_some_and(|r| r.t.iter().any(|t| t.fid.is_some_and(|x| x.0 == *f)))).map(|f| f.1.to_bits()).collect();

        // and with the player, at the market's rent
        *s = was.clone();
        hand_over(s, p, &bbls, 0.0, 0.55);
        let firm_of = |s: &GameState, b: &str, i: usize| s.holdings.get(b).unwrap().tenants[i].fid.unwrap().0.to_bits();
        let ps = reads(s, p, &bbls);
        let got = answers(s, p, &bbls);
        let n = got.len();
        let stayed = got.iter().filter(|x| x.2.is_none()).count();
        let (mut better, mut room) = (0, 0);
        for (b, i, w) in &got {
            let Some(w) = w else { continue };
            let known = |at: Option<&str>| at.is_some_and(|at| streets.contains(at));
            if known(w.strip_suffix(BETTER)) { better += 1; }
            else if known(w.strip_prefix(NEEDS_ROOM.0).and_then(|x| x.strip_suffix(NEEDS_ROOM.1))) { room += 1; }
            else { assert!(w == RENT, "tenant {i} at {b} goes because \"{w}\""); }
        }
        // which suites its broker shows a firm is chance, so the two are judged by how many stay and not one by one
        let both: Vec<(bool, bool)> = got.iter().map(|(b, i, w)| (firm_of(s, b, *i), w.is_none())).filter(|x| !failed.contains(&x.0)).map(|(f, w)| (w, stays_there.contains(&f))).collect();
        let (here, there) = (both.iter().filter(|x| x.0).count(), both.iter().filter(|x| x.1).count());
        assert!(both.len() >= 120 && there + 10 <= both.len(), "too few to judge: {there} of {} stay on the street", both.len());
        assert!((here as f64 - there as f64).abs() <= 0.1 * both.len() as f64, "of {} tenants {here} stay with the player and {there} with a landlord on the street", both.len());
        // the read the desk shows forecasts those answers
        let read = ps.iter().sum::<f64>() / ps.len() as f64;
        let share = stayed as f64 / n as f64;
        assert!((read - share).abs() < 0.08, "the desk's read says {read:.2} renew and {share:.2} did");

        // better service makes the space worth more to the firm in it, and nobody likes it less for it
        let mut by_service = Vec::new();
        for (svc, idx) in [(-1.0, 0.22), (0.0, 0.55), (1.0, 0.90)] {
            *s = was.clone();
            hand_over(s, p, &bbls, svc, idx);
            by_service.push(reads(s, p, &bbls));
        }
        for w in by_service.windows(2) {
            assert!(w[0].iter().zip(&w[1]).all(|(a, b)| b >= a), "a tenant is likelier to go for better service");
            assert!(w[0].iter().zip(&w[1]).any(|(a, b)| b > a), "service is worth nothing to anyone");
        }
        println!("month {m}: of {} tenants {here} stay with the player and {there} on the street; {stayed} of {n} stayed, read {read:.3}; {better} go to a better building, {room} for room; read by service {:?}",
            both.len(), by_service.iter().map(|v| v.iter().sum::<f64>() / n as f64).collect::<Vec<_>>());
        Ok((better, room))
    }))
    .unwrap()
}

#[cfg_attr(test, test)]
fn a_players_tenant_renews_where_staying_is_best() {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    let a = town(include_bytes!("../regress/conserve-550991-m012.state.json.gz"));
    let b = town(include_bytes!("../regress/conserve-550991-m120.state.json.gz"));
    assert!(a.0 + b.0 >= 3 && a.1 + b.1 >= 10, "too few leave to judge why: {} for a better building, {} for room", a.0 + b.0, a.1 + b.1);
}

#[cfg(not(test))]
fn main() {
    a_players_tenant_renews_where_staying_is_best();
}
