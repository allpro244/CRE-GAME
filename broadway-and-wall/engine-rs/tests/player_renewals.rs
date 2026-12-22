//! A tenant in the player's building decides on its renewal as the town's other firms do (month/streetmonth.rs
//! renewal_for_player): it stays when staying is its best deal and pays, and a tenant that goes says truly why. The
//! landlord's read of its odds (leasedesk.rs renewal_intent) forecasts that same comparison.
#![cfg(feature = "typed-state")]

use engine_rs::month::{holding, leasedesk, leasingmonth, lots, streetmonth, with_held};
use engine_rs::state::types::*;
use engine_rs::state::{JsMap, JsNum};
use std::collections::HashSet;
use std::io::Read;

type P = JsMap<ParcelRecord>;
const OUTGROWN: &str = "they have outgrown the space and there is nothing to give them";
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

#[cfg_attr(test, test)]
fn a_players_tenant_renews_where_staying_is_best() {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| lots::with_parcels(|p| {
        let was = s.clone();
        let m = was.month.0;
        let bbls = picked(&was, p, 12);
        let mine: HashSet<String> = bbls.iter().cloned().collect();
        let streets: HashSet<String> = was.econ.streetRolls.as_ref().unwrap().keys().filter_map(|b| rec_of(&was, p, b)).map(|r| r.address).collect();

        // what each firm does at its lease's end with the landlord it has
        let mut fids: Vec<f64> = Vec::new();
        for (b, r) in s.econ.streetRolls.as_mut().unwrap().0.iter_mut() {
            if !mine.contains(b) { continue; }
            for t in r.t.iter_mut() { t.endM = JsNum(m); if t.startM.0 > m - 12.0 { t.startM = JsNum(m - 12.0); } fids.push(t.fid.unwrap().0); }
        }
        s.econ.seekers.as_mut().unwrap().retain(|k| !fids.contains(&k.fid.0));
        streetmonth::tick_street_rolls(s, p);
        let goes: HashSet<u64> = s.econ.seekers.as_ref().unwrap().iter().map(|k| k.fid.0.to_bits()).collect();
        let on: HashSet<u64> = s.econ.streetRolls.as_ref().unwrap().0.iter().flat_map(|(_, r)| r.t.iter()).filter_map(|t| t.fid).map(|f| f.0.to_bits()).collect();
        let stays_there: HashSet<u64> = fids.iter().map(|f| f.to_bits()).filter(|f| on.contains(f) && !goes.contains(f)).collect();

        // and with the player, at the market's rent
        *s = was.clone();
        hand_over(s, p, &bbls, 0.0, 0.55);
        let firm_of = |s: &GameState, b: &str, i: usize| s.holdings.get(b).unwrap().tenants[i].fid.unwrap().0.to_bits();
        let ps = reads(s, p, &bbls);
        let got = answers(s, p, &bbls);
        let n = got.len();
        let stayed = got.iter().filter(|x| x.2.is_none()).count();
        assert!(n == fids.len() && stays_there.len() >= 20 && n - stays_there.len() >= 20, "too few to judge: {} of {n} would stay on the street", stays_there.len());
        let alike = got.iter().filter(|(b, i, w)| w.is_none() == stays_there.contains(&firm_of(s, b, *i))).count();
        assert!(alike as f64 >= 0.85 * n as f64, "only {alike} of {n} tenants answer the player as they answer a landlord on the street ({stayed} stay, {} there)", stays_there.len());
        for (b, i, w) in &got {
            let Some(w) = w else { continue };
            let known = w == OUTGROWN || w == RENT || w.strip_suffix(BETTER).is_some_and(|at| streets.contains(at));
            assert!(known, "tenant {i} at {b} goes because \"{w}\"");
        }
        // the read the desk shows forecasts those answers
        let read = ps.iter().sum::<f64>() / n as f64;
        let share = stayed as f64 / n as f64;
        assert!((read - share).abs() < 0.08, "the desk's read says {read:.2} renew and {share:.2} did");

        // with every other landlord asking the earth, only the rent and the room can send a tenant away
        *s = was.clone();
        hand_over(s, p, &bbls, 0.0, 0.55);
        for (_, r) in s.econ.streetRolls.as_mut().unwrap().0.iter_mut() {
            if let Some(a) = r.ask.as_mut() { for (_, l) in a.0.iter_mut() { l.a = JsNum(1e5); } }
        }
        for (b, i, w) in answers(s, p, &bbls) {
            if let Some(w) = w { assert!(w == OUTGROWN || w == RENT, "nobody else has space it can pay for, and tenant {i} at {b} goes because \"{w}\""); }
        }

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
        println!("{alike} of {n} answer as they do on the street; {stayed} stayed, read {read:.3}; read by service {:?}", by_service.iter().map(|v| v.iter().sum::<f64>() / n as f64).collect::<Vec<_>>());
        Ok(())
    }))
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    a_players_tenant_renews_where_staying_is_best();
}
