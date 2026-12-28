//! A tenant in the player's building decides on its renewal as the town's other firms do (month/streetmonth.rs
//! renewal_for_player): it stays when staying is its best deal and pays, or when it has nowhere else to go, and a tenant
//! that goes says truly why, has signed where it says, and moves in there when its lease is over. The landlord's read of
//! its odds (leasedesk.rs renewal_intent) forecasts that comparison.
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
/// It shuts the office, whatever the rent and wherever else it could go: the street's are left out of the count below as failures are
const CLOSING: &str = "the owners are closing this office or merging it into another";

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn rec_of(s: &GameState, p: &P, bbl: &str) -> Option<ParcelRecord> { let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, bbl) }

/// The firms that have signed for a building still going up. Such a firm is not deciding on a renewal: it goes there.
fn signed_away(s: &GameState) -> Vec<f64> {
    s.cityJobs.iter().flatten().filter(|j| j.orphaned != Some(true)).flat_map(|j| j.signed.iter().flatten())
        .chain(s.econ.preleased.iter().flat_map(|l| l.0.iter()).flat_map(|(_, l)| l.iter())).filter_map(|l| Some(l.loi.as_ref()?.fid?.0)).collect()
}
/// One in every `every` of the town's office and shop rolls, from the `skip`th on, where every tenant has its lease to decide on.
fn picked(s: &GameState, p: &P, every: usize, skip: usize) -> Vec<String> {
    let rolls = s.econ.streetRolls.as_ref().unwrap();
    let gone = signed_away(s);
    rolls.0.iter().filter(|(b, r)| !r.t.is_empty() && r.t.iter().all(|t| matches!(t.r#use.map(|u| u.as_str()), Some("office") | Some("retail")) && !t.fid.is_some_and(|f| gone.contains(&f.0)))
        && !s.holdings.get(b).is_some() && rec_of(s, p, b).is_some()).map(|(b, _)| b.clone()).skip(skip).step_by(every).collect()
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
/// The answer this month of every tenant whose lease ends in six: (building, its place, why it goes, or None where it
/// wrote a renewal letter).
fn answers(s: &mut GameState, p: &P, bbls: &[String]) -> Vec<(String, usize, Option<String>)> {
    let mut sn = lots::TownSnap::new(s, p);
    leasingmonth::tick_leasing(s, p, &mut sn);
    let mut out = Vec::new();
    for b in bbls {
        for (i, t) in s.holdings.get(b).unwrap().tenants.iter().enumerate() {
            if t.endM.0 != s.month.0 + 6.0 { continue; }
            let wrote = s.lois.iter().any(|l| l.bbl == *b && l.kind == LOIKind::Renewal && l.tenantIdx.map(|x| x.0) == Some(i as f64));
            assert!(wrote != t.nonRenewM.is_some(), "{} at {b} neither renews nor says it is leaving, or does both", t.name);
            out.push((b.clone(), i, t.nonRenewM.map(|_| t.nonRenewWhy.clone().unwrap_or_default())));
        }
    }
    out
}

/// A town's leases end a few at a time, so the firms are asked in this many groups, each in the town as it was.
const GROUPS: usize = 12;
fn in_group(at: &mut usize, g: usize) -> bool { *at += 1; *at % GROUPS == g }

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

/// What one saved town said; `read` is the desk's read summed over `of` tenants, `alone` the answers and those that stay.
struct Town { better: usize, room: usize, served: usize, read: f64, of: f64, alone: (usize, usize) }
/// One saved town: how many of its leavers named a better building, and how many a building with the room they need.
/// (`skip`: which third of its buildings the player is handed: of a sixth, too few leave to judge now that landlords meet offers they would rather meet)
fn town(state: &[u8], skip: usize) -> Town {
    assert_eq!(engine_rs::state_hold(&inflate(state)), "");
    // an older save's firms have no books of their own until its first months are played (real_books.rs)
    for _ in 0..3 { let run = engine_rs::month_run_held(r#"{"prologue":true}"#, 0); assert!(!run.starts_with("error"), "{}", &run[..run.len().min(300)]); }
    with_held(|s| lots::with_parcels(|p| {
        let was = s.clone();
        let m = was.month.0;
        let bbls = picked(&was, p, 3, skip);
        let mine: HashSet<String> = bbls.iter().cloned().collect();
        let streets: HashSet<String> = was.econ.streetRolls.as_ref().unwrap().keys().filter_map(|b| rec_of(&was, p, b)).map(|r| r.address).collect();

        // with nothing else to let in town, only the rent can send a tenant away
        hand_over(s, p, &bbls, 0.0, 0.55);
        for (_, r) in s.econ.streetRolls.as_mut().unwrap().0.iter_mut() {
            r.ready = Some([BuiltClass::Office, BuiltClass::Retail].map(|u| StreetRollReadyItem { r#use: u, sf: JsNum(1e9), readyM: JsNum(m + 24.0) }).to_vec());
        }
        let alone = answers(s, p, &bbls);
        let nowhere: Vec<&String> = alone.iter().filter_map(|x| x.2.as_ref()).filter(|w| *w != RENT && *w != CLOSING).collect();
        assert!(nowhere.is_empty(), "there is nothing else to let in town, and {} of {} tenants leave, the first because \"{}\"", nowhere.len(), alone.len(), nowhere[0]);

        // which firms stay where they are, a few leases ending at a time as a town's do: with the landlord each has, which is
        // where it is once its last month, the search it may make from there and the answer that ends it are over (a firm that
        // fails in those months answers nobody), and with the player, at the market's rent and at the rent that landlord asked
        let mut kept = [0usize; 3];
        let mut asked = 0;
        // (answers, and those that stay, with the player at the market's rent)
        let mut alone_in = (0usize, 0usize);
        for g in 0..GROUPS {
            *s = was.clone();
            let mut fids: Vec<(String, u64)> = Vec::new();
            let mut at = 0;
            for (b, r) in s.econ.streetRolls.as_mut().unwrap().0.iter_mut() {
                if !mine.contains(b) { continue; }
                for t in r.t.iter_mut().filter(|_| in_group(&mut at, g)) { t.endM = JsNum(m); fids.push((b.clone(), t.fid.unwrap().0.to_bits())); }
            }
            s.econ.seekers.as_mut().unwrap().retain(|k| !fids.iter().any(|f| f.1 == k.fid.0.to_bits()));
            for i in 0..=6 { s.month = JsNum(m + i as f64); streetmonth::tick_street_rolls(s, p); }
            let failed: HashSet<u64> = s.econ.streetFailed.iter().flatten().filter(|f| f.why == Some(EconStreetFailedItemWhy::Dark)).filter_map(|f| f.fid).map(|f| f.0.to_bits()).collect();
            let rolls = s.econ.streetRolls.as_ref().unwrap();
            let street: Vec<(u64, bool)> = fids.iter().filter(|f| !failed.contains(&f.1))
                .map(|(b, f)| (*f, rolls.get(b).is_some_and(|r| r.t.iter().any(|t| t.fid.is_some_and(|x| x.0.to_bits() == *f))))).collect();
            asked += street.len();
            // one with nowhere else to go that cannot pay the least its landlord takes is turned out and leaves town: it asked to stay, and
            // it is the player who answers the same letter here
            let in_town: HashSet<u64> = rolls.0.iter().flat_map(|(_, r)| r.t.iter()).filter_map(|t| t.fid).chain(s.econ.seekers.iter().flatten().map(|k| k.fid)).map(|f| f.0.to_bits()).collect();
            kept[0] += street.iter().filter(|x| x.1 || !in_town.contains(&x.0)).count();
            for (at_its_ask, n) in [(false, 1), (true, 2)] {
                *s = was.clone();
                hand_over(s, p, &bbls, 0.0, 0.55);
                let mut at = 0;
                for b in &bbls {
                    let book = was.econ.streetRolls.as_ref().unwrap().get(b).unwrap().ask.clone();
                    let h = s.holdings.get_mut(b).unwrap();
                    for t in h.tenants.iter_mut() { if !in_group(&mut at, g) { t.endM = JsNum(m + 60.0); } }
                    if at_its_ask { h.ask = book; }
                }
                let got = answers(s, p, &bbls);
                if n == 1 { alone_in.0 += got.len(); alone_in.1 += got.iter().filter(|x| x.2.is_none()).count(); }
                kept[n] += got.iter().filter(|(b, i, w)| w.as_deref().is_none_or(|w| w == CLOSING) && street.iter().any(|f| f.0 == s.holdings.get(b).unwrap().tenants[*i].fid.unwrap().0.to_bits())).count();
            }
        }

        // and with the player, at the market's rent
        *s = was.clone();
        hand_over(s, p, &bbls, 0.0, 0.55);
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
            else { assert!(w == RENT || w == CLOSING, "tenant {i} at {b} goes because \"{w}\""); }
        }
        // each has signed at the building it names, which keeps the space for it, and moves in when its lease here is over
        let leavers: Vec<(String, f64, TenantNext)> = got.iter().filter(|x| x.2.as_deref().is_some_and(|w| w != RENT && w != CLOSING)).map(|(b, i, w)| {
            let t = &s.holdings.get(b).unwrap().tenants[*i];
            let next = t.next.as_deref().unwrap_or_else(|| panic!("{} at {b} goes because \"{}\" and has signed nowhere", t.name, w.as_deref().unwrap())).clone();
            let at = rec_of(s, p, &next.bbl).unwrap().address;
            assert!(w.as_deref().unwrap().contains(&at), "{} says \"{}\" and signed at {at}", t.name, w.as_deref().unwrap());
            assert!(next.lease.startM.0 == t.endM.0 && next.lease.endM.0 > t.endM.0, "{}'s next lease does not follow on from this one", t.name);
            (t.name.clone(), t.fid.unwrap().0, next)
        }).collect();
        let there = |s: &GameState, x: &(String, f64, TenantNext)| s.econ.streetRolls.as_ref().unwrap().get(&x.2.bbl).is_some_and(|r| r.t.iter().any(|t| t.fid.is_some_and(|f| f.0 == x.1)));
        let holds = |s: &GameState, x: &(String, f64, TenantNext)| s.econ.streetRolls.as_ref().unwrap().get(&x.2.bbl)
            .is_some_and(|r| r.ready.iter().flatten().any(|h| h.sf == x.2.lease.sf && h.readyM.0 == m + 7.0));
        for i in 1..=6 {
            assert!(leavers.iter().all(|x| holds(s, x)), "a building let go of space it had signed away");
            s.month = JsNum(m + i as f64);
            streetmonth::tick_street_rolls(s, p);
            let mut sn = lots::TownSnap::new(s, p);
            leasingmonth::tick_leasing(s, p, &mut sn);
        }
        let failed: HashSet<u64> = s.econ.streetFailed.iter().flatten().filter_map(|f| f.fid).map(|f| f.0.to_bits()).collect();
        let moved = leavers.iter().filter(|x| there(s, x)).count();
        for x in &leavers {
            assert!(there(s, x) != holds(s, x) || failed.contains(&x.1.to_bits()), "{} neither moved into the space it signed for nor lost it", x.0);
            assert!(!s.econ.seekers.iter().flatten().any(|k| k.fid.0 == x.1), "{} has a lease and is still looking", x.0);
        }
        assert!(moved * 10 >= leavers.len() * 9, "{moved} of {} moved into the space they had signed for", leavers.len());
        // which suites its broker shows a firm is chance, so the two are judged by how many stay and not one by one
        let [there, here, same] = kept;
        assert!(asked >= 120 && there + 10 <= asked, "too few to judge: {there} of {asked} stay on the street");
        assert!((same as f64 - there as f64).abs() <= 0.1 * asked as f64, "of {asked} tenants {same} stay with the player at the ask {there} stay at on the street");
        // (the desk's read against those answers, judged over the towns together below)
        let read = ps.iter().sum::<f64>() / ps.len() as f64;
        let share = alone_in.1 as f64 / alone_in.0 as f64;

        // better service makes the space worth more to the firm in it, and nobody likes it less for it
        let mut by_service = Vec::new();
        for (svc, idx) in [(-1.0, 0.22), (0.0, 0.55), (1.0, 0.90)] {
            *s = was.clone();
            hand_over(s, p, &bbls, svc, idx);
            by_service.push(reads(s, p, &bbls));
        }
        for w in by_service.windows(2) {
            assert!(w[0].iter().zip(&w[1]).all(|(a, b)| *b >= a - 1e-3), "a tenant is likelier to go for better service");
        }
        // (an office firm's luck with a building is fixed, so its answer is a yes or a no, and few are near enough to change it)
        let served = by_service[0].iter().zip(&by_service[2]).filter(|(a, b)| b > a).count();
        println!("month {m}: of {asked} tenants {there} stay on the street, {same} with the player at the same ask and {here} at the market's; {stayed} of {n} stayed, {share:.3} alone, read {read:.3}; {better} go to a better building, {room} for room; {served} stay for the service, read by service {:?}",
            by_service.iter().map(|v| v.iter().sum::<f64>() / n as f64).collect::<Vec<_>>());
        Ok(Town { better, room, served, read: ps.iter().sum::<f64>(), of: ps.len() as f64, alone: alone_in })
    }))
    .unwrap()
}

#[cfg_attr(test, test)]
fn a_players_tenant_renews_where_staying_is_best() {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    let early = include_bytes!("../regress/conserve-550991-m012.state.json.gz");
    // (few leave for room in any one third of the buildings: two of them)
    let of = [town(early, 0), town(early, 1), town(include_bytes!("../regress/conserve-550991-m120.state.json.gz"), 0)];
    let sum = |f: fn(&Town) -> usize| of.iter().map(f).sum::<usize>();
    let (better, room, served) = (sum(|x| x.better), sum(|x| x.room), sum(|x| x.served));
    // the read the desk shows forecasts those answers, each firm's as if it looked alone: with every lease in these buildings ending
    // at once, the first to go take the room the rest would have gone to. Over the towns together: in one, 150 answers are out by
    // 0.04 on luck alone, and which firms are in the buildings is luck too
    let (read, share) = (of.iter().map(|x| x.read).sum::<f64>() / of.iter().map(|x| x.of).sum::<f64>(), sum(|x| x.alone.1) as f64 / sum(|x| x.alone.0) as f64);
    println!("over the towns: read {read:.3}, {share:.3} stayed of {}", sum(|x| x.alone.0));
    assert!((read - share).abs() < 0.08, "the desk's read says {read:.2} renew and {share:.2} did");
    assert!(served > 0, "service is worth nothing to anyone");
    assert!(better >= 3 && room >= 10, "too few leave to judge why: {better} for a better building, {room} for room");
}

#[cfg(not(test))]
fn main() {
    a_players_tenant_renews_where_staying_is_best();
}
