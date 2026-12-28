//! The companies that sign for a building still going up are the town's own (month/devlease.rs): one on the looking list
//! whose need fits writes the letter, it stays where it is until the building opens and comes with its people and books,
//! and the deal ends where the company or the job does.
#![cfg(feature = "typed-state")]

use engine_rs::month::{devlease, devmonth, lots, respond, streetmonth, with_held};
use engine_rs::state::types::*;
use engine_rs::state::{JsMap, JsNum};
use std::collections::HashMap;
use std::io::Read;

type P = JsMap<ParcelRecord>;
const LATE: f64 = 6.0;

fn gz(name: &str) -> String {
    let p = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("regress").join(name);
    let mut s = String::new();
    flate2::read::GzDecoder::new(std::fs::File::open(p).unwrap()).read_to_string(&mut s).unwrap();
    s
}
fn month() { let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0); assert!(!r.starts_with("error"), "{}", &r[..r.len().min(300)]); }
/// A saved town, its companies' books open.
fn town() {
    engine_rs::state::load_parcels(&gz("town0.parcels-6a0d2a4c.json.gz")).unwrap();
    engine_rs::state::load_adjacency(&gz("town0.adjacency.json.gz")).unwrap();
    assert_eq!(engine_rs::state_hold(&gz("conserve-550991-m060.state.json.gz")), "");
    for _ in 0..3 { month(); }
}
/// The player's own shop building going up on an empty lot, half built, with interest enough built up for a letter.
fn job(s: &mut GameState, p: &P) -> String {
    let m = s.month.0;
    let lot = p.0.iter().filter(|(b, r)| r.class.as_str() == "land" && r.lotArea.0 > 8_000.0 && s.holdings.get(b).is_none() && !s.cityJobs.iter().flatten().any(|j| j.bbl == *b)
        && s.econ.streetRolls.as_ref().unwrap().get(b).is_none() && !s.rivals.iter().any(|r| r.bbls.iter().any(|x| x == b))).max_by(|a, b| a.1.demandScore.0.total_cmp(&b.1.demandScore.0)).unwrap().0.clone();
    s.cash = JsNum(1e9);
    s.holdings.set(&lot, serde_json::from_value(serde_json::json!({ "bbl": lot, "boughtM": m - 12.0, "costBasis": 1e6, "loan": null, "condition": "good", "tenants": [], "cfHistory": [] })).unwrap());
    s.developments.set(&lot, serde_json::from_value(serde_json::json!({ "bbl": lot, "use": "retail", "mix": { "retail": 1 }, "sf": 60000, "floors": 3,
        "costTotal": 2e7, "hardCost": 1.6e7, "contract": "gmp", "contingency": 0, "contingencyUsed": 0, "commitment": 0, "drawn": 0, "loanBalance": 0,
        "interestReserve": 0, "reserveUsed": 0, "equityBudget": 2e7, "equitySpent": 2e7, "ratePct": 6, "startM": m - LATE, "deliverM": m + LATE, "baseMonths": 12, "events": 0,
        "preletAcc": 40000 })).unwrap());
    lot
}
/// The town in the first month from now that `ready` is happy with the player's job in it: the job, and what `ready` found.
fn when<T>(ready: impl Fn(&mut GameState, &P, &str) -> Option<T>) -> (String, T) {
    town();
    for _ in 0..36 {
        let got = with_held(|s| lots::with_parcels(|p| {
            let was = s.clone();
            let lot = job(s, p);
            let got = ready(s, p, &lot);
            if got.is_none() { *s = was; }
            Ok(got.map(|x| (lot, x)))
        })).unwrap();
        if let Some(x) = got { return x; }
        month();
    }
    panic!("three years and no letter")
}
/// The next letter on the job.
fn letter(s: &mut GameState, lot: &str) -> Option<LOI> {
    s.developments.get_mut(lot).unwrap().preletAcc = Some(JsNum(40_000.0));
    devlease::tick_construction_leasing(s);
    s.lois.iter().find(|l| l.bbl == lot).cloned()
}
fn answer(s: &mut GameState, p: &P, id: f64, how: respond::Action) { let mut sn = lots::TownSnap::new(s, p); respond::respond_loi(s, p, &mut sn, id, how, None).unwrap(); }
fn seeker(s: &GameState, fid: f64) -> Option<&Seeker> { s.econ.seekers.iter().flatten().find(|k| k.fid.0 == fid) }
/// Where each company is: the street's rolls, the player's buildings, and those on the list with no space.
fn places(s: &GameState) -> HashMap<u64, Vec<String>> {
    let mut at: HashMap<u64, Vec<String>> = HashMap::new();
    for (b, r) in s.econ.streetRolls.as_ref().unwrap().0.iter() { for t in &r.t { if let Some(f) = t.fid { at.entry(f.0.to_bits()).or_default().push(b.clone()); } } }
    for (b, h) in s.holdings.0.iter() { for t in &h.tenants { if let Some(f) = t.fid { at.entry(f.0.to_bits()).or_default().push(b.clone()); } } }
    for k in s.econ.seekers.iter().flatten() { if k.t.is_some() { at.entry(k.fid.0.to_bits()).or_default().push("looking".into()); } }
    at
}
fn closed(s: &GameState, fid: f64) -> bool { s.econ.streetFailed.iter().flatten().any(|f| f.fid.is_some_and(|x| x.0 == fid)) }

/// Signs every letter that comes until one from a company in a suite and one from a company with no space are signed.
fn sign_both(s: &mut GameState, p: &P, lot: &str) -> Vec<LOI> {
    let mut signed: Vec<LOI> = Vec::new();
    for _ in 0..12 {
        let Some(l) = letter(s, lot) else { break };
        let fid = l.fid.expect("a pre-lease letter from no company of the town's").0;
        let k = seeker(s, fid).expect("a pre-lease letter from a company that is not looking");
        let housed = k.t.is_none();
        let firm = streetmonth::firm_of_seeker(s, s.econ.seekers.as_ref().unwrap().iter().position(|x| x.fid.0 == fid).unwrap()).unwrap();
        assert!(l.name == firm.name && l.ind == firm.ind && l.credit == firm.credit && l.sf.0 >= 0.9 * k.want.0.min(l.sf.0), "{} writes as {}", firm.name, l.name);
        let from = match (k.why, k.startup) { (SeekerWhy::New, Some(true)) => LOIOrigin::Startup, (SeekerWhy::New, _) => LOIOrigin::Away, _ => LOIOrigin::Town };
        assert_eq!(l.origin, Some(from));
        assert!(!signed.iter().any(|x| x.fid == l.fid), "{} writes twice", l.name);
        let has = signed.iter().any(|x| seeker(s, x.fid.unwrap().0).unwrap().t.is_none() == housed);
        answer(s, p, l.id.0, if has { respond::Action::Pass } else { respond::Action::Accept });
        if !has { signed.push(l); }
        if signed.len() == 2 { break; }
    }
    signed
}

#[cfg_attr(test, test)]
fn a_company_that_signs_ahead_waits_and_comes_with_its_books() {
    let (lot, signed) = when(|s, p, lot| { let l = sign_both(s, p, lot); (l.len() == 2).then_some(l) });
    with_held(|s| lots::with_parcels(|p| {
        let was = places(s);
        let m = s.month.0;
        for i in 1..LATE as i32 {
            s.month = JsNum(m + i as f64);
            streetmonth::tick_street_rolls(s, p);
            devlease::end_broken_prelets(s);
            for l in &signed {
                let fid = l.fid.unwrap().0;
                if closed(s, fid) { continue; }
                assert_eq!(places(s).get(&fid.to_bits()), was.get(&fid.to_bits()), "{} moved in month {i} of its wait", l.name);
                assert!(seeker(s, fid).is_some(), "{} gave up in month {i} of its wait", l.name);
            }
        }
        s.month = JsNum(m + LATE);
        let books: Vec<Option<Tenant>> = signed.iter().map(|l| {
            let at = s.econ.seekers.as_ref().unwrap().iter().position(|k| k.fid == l.fid.unwrap())?;
            streetmonth::firm_of_seeker(s, at)
        }).collect();
        devmonth::tick_developments(s);
        assert!(s.developments.get(&lot).is_none(), "the building did not open");
        let mut came = 0;
        for (l, b) in signed.iter().zip(&books) {
            let Some(b) = b else { continue };
            let fid = l.fid.unwrap();
            let t = s.holdings.get(&lot).unwrap().tenants.iter().find(|t| t.fid == Some(fid)).unwrap_or_else(|| panic!("{} did not move in", l.name));
            assert!(t.staff == b.staff && t.fin == b.fin && t.ind == b.ind, "{} came without its people or its books", l.name);
            assert_eq!(places(s).get(&fid.0.to_bits()), Some(&vec![lot.clone()]), "{} is in two places", l.name);
            assert!(seeker(s, fid.0).is_none(), "{} has moved in and still looks", l.name);
            came += 1;
        }
        assert!(came > 0, "both companies closed while they waited");
        Ok(())
    })).unwrap();
}

/// A letter the listing broker brought pays its fee, whether or not it has been let go by the day it is signed (month/signing.rs
/// `exclusive_fee_rate`). Nobody listed the building for the second one.
#[cfg_attr(test, test)]
fn a_broker_let_go_is_still_owed_for_its_letter() {
    let (lot, bare) = when(|s, _, lot| { let bare = s.clone(); letter(s, lot).map(|_| bare) });
    with_held(|s| lots::with_parcels(|p| {
        for (listed, fee) in [(true, Some(JsNum(0.06))), (false, None)] {
            *s = bare.clone();
            s.holdings.get_mut(&lot).unwrap().broker = listed.then_some(true);
            let l = letter(s, &lot).unwrap();
            s.holdings.get_mut(&lot).unwrap().broker = None;
            answer(s, p, l.id.0, respond::Action::Accept);
            assert_eq!(s.developments.get(&lot).unwrap().signed.as_ref().unwrap().last().unwrap().fee, fee, "listed with a broker: {listed}");
        }
        Ok(())
    })).unwrap();
}

#[cfg_attr(test, test)]
fn the_deal_ends_with_the_company_the_letter_or_the_job() {
    let (lot, bare) = when(|s, _, lot| { let bare = s.clone(); letter(s, lot).map(|_| bare) });
    with_held(|s| lots::with_parcels(|p| {
        *s = bare.clone();
        // nobody looking: no letter, and the interest does not pile up past the space there is
        s.econ.seekers = Some(Vec::new());
        for _ in 0..3 { assert!(letter(s, &lot).is_none(), "a letter from nobody"); }
        *s = bare.clone();

        // a letter turned down puts its company back in the market, and so does a job that is gone
        let l = letter(s, &lot).unwrap();
        let fid = l.fid.unwrap().0;
        let free = |s: &mut GameState| streetmonth::seeker_firm(s, fid, seeker(s, fid).unwrap().want.0).is_some();
        assert!(!free(s), "{} has a letter open and may sign elsewhere", l.name);
        answer(s, p, l.id.0, respond::Action::Pass);
        assert!(free(s), "{} was turned down and is not looking", l.name);
        *s = bare.clone();
        let l = letter(s, &lot).unwrap();
        answer(s, p, l.id.0, respond::Action::Accept);
        assert!(!free(s), "{} has signed and may sign elsewhere", l.name);
        let signed = s.clone();
        s.developments.remove(&lot);
        assert!(free(s), "the job is gone and {} is not looking", l.name);

        // a company that closes leaves its space to let, and the player is told
        *s = signed;
        s.econ.seekers.as_mut().unwrap().retain(|k| k.fid.0 != fid);
        for (_, r) in s.econ.streetRolls.as_mut().unwrap().0.iter_mut() { r.t.retain(|t| t.fid.is_none_or(|f| f.0 != fid)); }
        devlease::end_broken_prelets(s);
        assert!(s.developments.get(&lot).unwrap().signed.as_ref().unwrap().is_empty(), "{} has closed and still has a deal", l.name);
        assert!(s.news[0].text.starts_with(&format!("{} closed before moving into ", l.name)), "{}", s.news[0].text);

        // an older save's pre-lets name no company: they stand, and move in
        *s = bare;
        let mut old = letter(s, &lot).unwrap();
        (old.fid, old.origin, old.name) = (None, None, "Acme".into());
        s.lois.retain(|x| x.id != old.id);
        s.lois.push(old.clone());
        answer(s, p, old.id.0, respond::Action::Accept);
        devlease::end_broken_prelets(s);
        s.month = JsNum(s.month.0 + LATE);
        devmonth::tick_developments(s);
        assert!(s.holdings.get(&lot).unwrap().tenants.iter().any(|t| t.name == "Acme"), "an older save's tenant did not move in");
        Ok(())
    })).unwrap();
}

#[cfg_attr(test, test)]
fn the_other_builders_tenants_are_the_towns_too() {
    town();
    let mut waiting: HashMap<u64, String> = HashMap::new();
    let mut came = 0;
    for _ in 0..60 {
        // every job in town has had the interest a letter takes
        with_held(|s| { for j in s.cityJobs.iter_mut().flatten() { j.preletAcc = Some(JsNum(40_000.0)); } Ok(()) }).unwrap();
        month();
        with_held(|s| {
            for (f, at) in places(s) { assert!(at.len() == 1, "company {} is at {at:?}", f64::from_bits(f)); }
            let jobs = s.cityJobs.iter().flatten().filter(|j| j.orphaned != Some(true)).flat_map(|j| j.signed.iter().flatten().map(|p| (j.bbl.clone(), p.clone())));
            let done = s.econ.preleased.iter().flat_map(|p| p.0.iter()).flat_map(|(b, r)| r.iter().map(|p| (b.clone(), p.clone())));
            let now: Vec<(String, PreLet)> = jobs.chain(done).collect();
            waiting.retain(|f, at| now.iter().any(|(_, p)| p.loi.as_ref().and_then(|l| l.fid).is_some_and(|x| x.0.to_bits() == *f)) || {
                came += places(s).get(f).is_some_and(|x| x[0] == *at) as usize;
                false
            });
            for (b, p) in now {
                let Some(fid) = p.loi.as_ref().and_then(|l| l.fid) else { continue };
                assert!(seeker(s, fid.0).is_some() || s.holdings.0.iter().any(|(_, h)| h.tenants.iter().any(|t| t.fid == Some(fid))) || closed(s, fid.0), "{} signed for {b} and is nowhere", p.name);
                waiting.insert(fid.0.to_bits(), b);
            }
            Ok(())
        }).unwrap();
    }
    println!("{came} companies moved into a building they had signed for while it went up, {} wait", waiting.len());
    assert!(came > 0, "no company moved into a new building");
}

/// A tower's core and stairs take more of each floor, so less of it can be let than of a low building. The job knows its share,
/// and what is signed for while it goes up is held to it: tenants were signed by the old rule for more than would open.
#[cfg_attr(test, test)]
fn a_tower_going_up_signs_for_the_room_it_will_have() {
    town();
    with_held(|s| lots::with_parcels(|p| {
        let base = p.0.iter().find(|(_, r)| r.class.as_str() == "land" && r.lotArea.0 > 8_000.0).unwrap().1.clone();
        let job = |net| devlease::Job { bbl: base.bbl.clone(), use_: "office".into(), mix: None, sf: 60_000.0, floors: 42.0, net, spec: None, deliver_m: s.month.0 + LATE, start_m: s.month.0 - LATE, anchors_sf: 0.0, taken: 0.0 };
        let room = |net| lots::use_rentable_sf(&devlease::as_built_view(&base, &job(net), None).0, "office");
        assert_eq!(room(Some(JsNum(0.7))).round(), 42_000.0);
        assert!(room(None) > 42_000.0, "the old rule gives a tower no more than this one has: the test says nothing");
        Ok(())
    })).unwrap();
}

#[cfg(not(test))]
fn main() {
    a_company_that_signs_ahead_waits_and_comes_with_its_books();
    a_broker_let_go_is_still_owed_for_its_letter();
    the_deal_ends_with_the_company_the_letter_or_the_job();
    the_other_builders_tenants_are_the_towns_too();
    a_tower_going_up_signs_for_the_room_it_will_have();
}
