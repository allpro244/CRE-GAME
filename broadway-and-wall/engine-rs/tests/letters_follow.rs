//! A letter stays its own tenant's while others leave the building (month/signing.rs `letters_follow`), and a tenant that has the
//! player's counter gives its answer, whatever is done with the other letters for the space (month/respond.rs).
#![cfg(feature = "typed-state")]

use engine_rs::month::{holding, leasereads as lr, leasingmonth, lots, respond, signing, with_held};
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
fn month(s: &mut GameState, p: &P) {
    s.month = JsNum(s.month.0 + 1.0);
    let mut sn = lots::TownSnap::new(s, p);
    leasingmonth::tick_leasing(s, p, &mut sn);
}
fn answer(s: &mut GameState, p: &P, id: f64, a: respond::Action, c: Option<respond::Counter>) -> Result<String, String> {
    let mut sn = lots::TownSnap::new(s, p);
    respond::respond_loi(s, p, &mut sn, id, a, c)
}

#[cfg_attr(test, test)]
fn a_renewal_letter_stays_with_its_tenant() {
    mine(|s, p, bbls| {
        let m = s.month.0;
        // the last tenant of each decides this month; the first one's lease ends the month after
        for b in &bbls {
            let ts = &mut s.holdings.get_mut(b).unwrap().tenants;
            let n = ts.len() - 1;
            for t in ts.iter_mut() { t.endM = JsNum(m + 60.0); }
            ts[n].endM = JsNum(m + 7.0);
            ts[0].endM = JsNum(m + 2.0);
        }
        month(s, p);
        let wrote: Vec<LOI> = s.lois.iter().filter(|l| l.kind == LOIKind::Renewal).cloned().collect();
        month(s, p);
        let (mut signed, mut moved) = (0, 0);
        for l in &wrote {
            let ts = &s.holdings.get(&l.bbl).unwrap().tenants;
            let at: Vec<&LOI> = s.lois.iter().filter(|x| x.bbl == l.bbl && x.kind == LOIKind::Renewal && x.name == l.name).collect();
            let Some(own) = ts.iter().position(|t| t.name == l.name) else { assert!(at.is_empty(), "{} has gone and its letter is still open", l.name); continue };
            assert_eq!(at.len(), 1, "{} has {} renewal letters", l.name, at.len());
            assert_eq!(at[0].tenantIdx.unwrap().0, own as f64, "{}'s letter names another tenant", l.name);
            if l.tenantIdx != at[0].tenantIdx { moved += 1; }
            let was = ts.clone();
            if let Err(e) = answer(s, p, l.id.0, respond::Action::Accept, None) { panic!("{} cannot sign: {e}", l.name); }
            let now = &s.holdings.get(&l.bbl).unwrap().tenants;
            assert_eq!(now.len(), was.len(), "{}'s renewal added a lease", l.name);
            for (i, (a, b)) in was.iter().zip(now).enumerate() { assert_eq!(a.endM != b.endM, i == own, "{}'s renewal and {}'s lease", l.name, a.name); }
            signed += 1;
        }
        println!("{} letters, {moved} whose tenant moved up the roll, {signed} signed", wrote.len());
        assert!(moved >= 3, "too few to judge");

        // an older save's letters, left behind by their tenants and doubled, are put right as it opens
        let (b, t) = { let h = s.holdings.0.iter().find(|(_, h)| h.tenants.len() > 1 && h.tenants[0].name != h.tenants[1].name).unwrap(); (h.0.clone(), h.1.tenants[0].clone()) };
        let mut l = wrote[0].clone();
        (l.bbl, l.name, l.id, l.tenantIdx) = (b.clone(), t.name.clone(), JsNum(9e5), Some(JsNum(1.0)));
        let mut twin = l.clone();
        (twin.id, twin.tenantIdx) = (JsNum(9e5 + 1.0), Some(JsNum(0.0)));
        let mut gone = l.clone();
        (gone.id, gone.name) = (JsNum(9e5 + 2.0), "Nobody Here".into());
        s.lois = vec![l, twin, gone];
        signing::mend_letters(s);
        assert_eq!(s.lois.iter().map(|l| (l.id.0, l.tenantIdx.unwrap().0)).collect::<Vec<_>>(), vec![(9e5 + 1.0, 0.0)]);
    });
}

/// A letter for 3,000 sf at the going rent of a building with room for it.
fn letter(s: &GameState, rec: &ParcelRecord, id: f64, name: &str, tour: f64) -> LOI {
    let use_ = engine_rs::month::leasedesk::leasable_uses(rec)[0].clone();
    let rent = respond::market_rent(rec, &s.econ, s.holdings.get(&rec.bbl).unwrap(), Some(&use_)).round();
    serde_json::from_value(serde_json::json!({ "id": id, "arrivedM": s.month, "bbl": rec.bbl, "kind": "new", "use": use_, "name": name, "sector": "tech", "credit": 1,
        "sf": 3000, "rentPsf": rent, "termM": 60, "tiPsf": 0, "freeM": 0, "bumpPct": 2.5, "net": false, "expiresM": s.month.0 + 3.0, "tourId": tour })).unwrap()
}

#[cfg_attr(test, test)]
fn a_tenant_with_your_counter_answers_it() {
    mine(|s, p, bbls| {
        let mut judged = 0;
        for (n, b) in bbls.iter().enumerate() {
            s.holdings.get_mut(b).unwrap().tenants.truncate(1);
            let rec = rec_of(s, p, b);
            let (id, tour) = (9e5 + n as f64 * 10.0, 7e5 + n as f64);
            let (name, other) = (format!("First Bidder {n}"), format!("Second Bidder {n}"));
            // the first has somewhere else to look and time to; both want the same space
            let mut first = letter(s, &rec, id, &name, tour);
            (first.altBbl, first.patienceM) = (bbls.iter().find(|x| *x != b).cloned(), Some(JsNum(9.0)));
            let second = letter(s, &rec, id + 1.0, &other, tour);
            let rent = first.rentPsf.0;
            s.lois.extend([first, second]);
            answer(s, p, id, respond::Action::Counter, Some(respond::Counter { rent_psf: Some(rent * 1.03), ..Default::default() })).unwrap();
            let due = s.lois.iter().find(|l| l.id.0 == id).and_then(|l| l.awaitM).expect("it tours before it answers").0;
            answer(s, p, id + 1.0, respond::Action::Counter, Some(respond::Counter { rent_psf: Some(rent * 9.0), best_final: true, ..Default::default() })).unwrap();
            let l = s.lois.iter().find(|l| l.id.0 == id).unwrap();
            assert!(l.expiresM.0 > due, "{name}'s card says answer by {} and reply in {due}", l.expiresM.0 - 1.0);
            judged += 1;
        }
        for _ in 0..3 { month(s, p); }
        for n in 0..judged {
            let name = format!("First Bidder {n}");
            assert!(s.news.iter().any(|x| x.text.contains(&format!("{name} ")) && !x.text.contains("has your counter")), "{name} has your counter and is gone without a word");
        }
        println!("{judged} judged");
        assert!(judged >= 3, "too few to judge");
    });
}

/// A renewal's terms start the day the lease before it ends, and its rent goes up on its own anniversaries.
#[cfg_attr(test, test)]
fn a_renewal_starts_when_the_old_lease_ends() {
    mine(|s, p, bbls| {
        let m = s.month.0;
        let mut ids = Vec::new();
        for (n, b) in bbls.iter().enumerate() {
            let rec = rec_of(s, p, b);
            // (apartments pay into the same line)
            if lots::use_rentable_sf(&rec, "multifamily") > 0.0 { continue; }
            let t = {
                let h = s.holdings.get_mut(b).unwrap();
                h.tenants.truncate(1);
                let t = &mut h.tenants[0];
                // it came 41 months ago, so its old lease has a raise in 7, and it ends in 4
                (t.startM, t.endM, t.freeUntilM, t.nonRenewM, t.leavingFor, t.recovery, t.net) = (JsNum(m - 41.0), JsNum(m + 4.0), None, None, None, Some(TenantRecovery::Nnn), true);
                t.clone()
            };
            let mut l = letter(s, &rec, 9e5 + n as f64, &t.name, 0.0);
            // half the room for some, at a lower rent
            (l.kind, l.r#use, l.tenantIdx, l.tourId, l.freeM) = (LOIKind::Renewal, t.r#use, Some(JsNum(0.0)), None, JsNum(2.0));
            let vac = lr::use_vacant_sf(&rec, s.holdings.get(b).unwrap(), t.r#use.unwrap().as_str(), Some(m));
            // (and more of it for others)
            let more = if n % 3 == 1 && vac > 5_000.0 { 1_000.3 } else { 0.0 };
            (l.sf, l.rentPsf) = (JsNum(if n % 3 == 0 && t.sf.0 > 6_000.0 { (t.sf.0 / 2.0).round() } else { t.sf.0 + more }), JsNum((t.rentPsf.0 * 0.8).round()));
            s.lois.push(l.clone());
            answer(s, p, l.id.0, respond::Action::Accept, None).unwrap();
            let h = s.holdings.get(b).unwrap();
            assert_eq!(h.tenants[0].endM.0, m + 4.0 + 60.0 + 2.0, "the term runs from the old lease's end");
            assert_eq!(lr::use_vacant_sf(&rec, h, t.r#use.unwrap().as_str(), Some(m)).round(), (vac - more).round(), "the space it gives back is still its own, and more is held for it");
            assert_eq!((h.tenants[0].rentPsf, h.tenants[0].sf), (t.rentPsf, t.sf), "it pays the old lease");
            assert_eq!(holding::signed_roll(&h.tenants, m).unwrap()[0].sf, l.sf, "and has signed the new one");
            ids.push((b.clone(), rec, t, l));
        }
        let base = |s: &GameState, rec: &ParcelRecord, b: &str| holding::operating_statement(rec, &s.econ, &holding::HoldView::of(s.holdings.get(b).unwrap()), s.month.0).base_rent;
        let mut judged = 0;
        for i in 0..=18 {
            if i > 0 { month(s, p); }
            for (b, rec, t, l) in &ids {
                // (one that failed, or whose raise is a month out, is not what is asked)
                let Some(now) = s.holdings.get(b).unwrap().tenants.first().filter(|x| x.name == t.name) else { continue };
                if i == 5 { assert_eq!(now.sf, l.sf, "{} has another suite than it signed for", t.name); }
                let raised = ((l.rentPsf.0 * 1.025) * 100.0).round() / 100.0;
                let want = match i { 0..=3 => t.rentPsf.0 * t.sf.0, 4..=5 => 0.0, 6..=15 => l.rentPsf.0 * now.sf.0, _ => raised * now.sf.0 };
                let got = base(s, rec, b);
                assert!((got - want).abs() <= want * 0.001 + 0.01, "{} in month {i}: pays {got}, was to pay {want}", t.name);
                judged += 1;
            }
        }
        println!("{judged} months of rent");
        assert!(judged > 100, "too few to judge");
    });
}

#[cfg(not(test))]
fn main() { a_renewal_starts_when_the_old_lease_ends(); a_renewal_letter_stays_with_its_tenant(); a_tenant_with_your_counter_answers_it(); }
