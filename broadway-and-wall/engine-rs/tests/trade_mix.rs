//! Who rents the town's floor follows the work the town has (month/trades.rs): at the opening, in the years after, and in
//! a save from before, which keeps its tenants. And the names: a trade's own, none twice, few with an ampersand.
#![cfg(feature = "typed-state")]

use engine_rs::month::{tables as T, trades, with_held};
use engine_rs::state::types::{Econ, GameState, Tenant};
use std::collections::{BTreeMap, HashSet};
use std::io::Read;

const COMM: [&str; 3] = ["office", "retail", "industrial"];

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn town() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
}
fn month() {
    let run = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
    assert!(!run.starts_with("error"), "{}", &run[..run.len().min(300)]);
}
fn firms(s: &GameState) -> Vec<&Tenant> {
    let street = s.econ.streetRolls.iter().flat_map(|r| r.0.iter()).flat_map(|(_, r)| r.t.iter());
    street.chain(s.holdings.0.iter().flat_map(|(_, h)| h.tenants.iter())).filter(|t| COMM.contains(&t.r#use.map_or("office", |u| u.as_str()))).collect()
}
fn of(t: &Tenant, k: &str) -> bool { t.r#use.map_or("office", |u| u.as_str()) == k }
/// The feet each trade holds on a floor.
fn held(s: &GameState, k: &str) -> Vec<f64> {
    let mut out = vec![0.0; T::INDUSTRY_IDS.len()];
    for t in firms(s) { if of(t, k) { if let Some(i) = t.ind { out[i.0 as usize] += t.sf.0; } } }
    out
}
fn need(e: &Econ, k: &str) -> Vec<f64> { trades::floor_need(e, k) }
fn sum(v: &[f64]) -> f64 { v.iter().fold(0.0, |a, x| a + x) }

/// A new game on the test town. The old rule dealt trades out evenly: sheds opened with 5 to 7 of their 23.
#[cfg_attr(test, test)]
fn the_opening_follows_the_towns_work() {
  let (towns, mut far, mut off) = (4, Vec::<String>::new(), [0.0; 3]);
  for seed in 4242..4242 + towns {
    town();
    let made = engine_rs::creation_json("newGame", &format!(r#"[{seed},5000000,{{}},{{"citySize":"town"}},true]"#), "null");
    let st: String = serde_json::from_str(made.split_once('\u{1}').expect(&made).1).unwrap();
    let st = engine_rs::creation_json("firstListings", "[]", &st);
    assert!(!st.starts_with("error"), "{}", &st[..st.len().min(300)]);
    assert_eq!(engine_rs::state_hold(st.split_once('\u{1}').unwrap().0), "");
    with_held(|s| {
        // (over 30 towns, seeds 4242 to 4271, the wrong trades held 5.4%, 2.6% and 8.3% of the floor in the worst town, 6.7% of the
        // sheds in the next: one town alone can be unlucky, so the towns' average is held too, below)
        for (j, (k, most)) in COMM.into_iter().zip([0.07, 0.025, 0.10]).enumerate() {
            let (h, n) = (held(s, k), need(&s.econ, k));
            let mut wrong = 0.0;
            let (ht, nt, count) = (sum(&h), sum(&n), firms(s).iter().filter(|t| of(t, k)).count());
            let (size, smallest) = (ht / count as f64, T::get(T::SIZE_DIST, k).unwrap()[2]);
            println!("{k}: {count} firms, {ht:.0} sf");
            for i in 0..n.len() {
                let due = ht * n[i] / nt;
                assert!(n[i] > 0.0 || h[i] == 0.0, "{k}: {} is not a trade this floor houses", T::INDUSTRY_IDS[i]);
                let biggest = firms(s).iter().filter(|t| of(t, k) && t.ind.is_some_and(|x| x.0 as usize == i)).map(|t| t.sf.0).fold(0.0, f64::max);
                if n[i] > 0.0 { println!("  {:14} holds {:8.0} of {due:8.0} due, its largest firm {biggest:.0}", T::INDUSTRY_IDS[i], h[i]); }
                // work for one of the smallest suites and no firm on the first day: it was then wanted at nothing for ever
                assert!(due < smallest || h[i] > 0.0, "{k}: {} is due {due:.0} sf and has no firm", T::INDUSTRY_IDS[i]);
                // whole firms cannot match a share to the foot: two firms of the usual size, the largest it has, or 15% (a floor short of one
                // of its biggest trade's biggest firms spreads that room over the rest)
                wrong += (h[i] - due).abs() / 2.0;
                if (h[i] - due).abs() > f64::max(0.15 * due, 2.0 * size).max(biggest) { far.push(format!("{seed} {k}: {} holds {:.0} sf of {due:.0} due", T::INDUSTRY_IDS[i], h[i])); }
            }
            assert!(wrong < most * ht, "{k}: {:.1}% of the floor is held by the wrong trades", 100.0 * wrong / ht);
            off[j] += wrong / ht / towns as f64;
        }
        let (mut seen, mut amp) = (HashSet::new(), 0);
        let all = firms(s);
        for t in &all {
            assert!(seen.insert(t.name.clone()), "two firms are called {}", t.name);
            assert!(!trades::REAL_NAMES.contains(&t.name.as_str()), "{} is a real company", t.name);
            amp += t.name.contains('&') as usize;
        }
        println!("{} firms, {amp} with an ampersand: {:?}", all.len(), all.iter().step_by(all.len() / 12).map(|t| t.name.as_str()).collect::<Vec<_>>());
        assert!(amp * 10 < all.len(), "{amp} of {} names have an ampersand", all.len());
        Ok(())
    }).unwrap();
  }
  // (the average over the 30 towns is 2.8%, 1.2% and 4.8%, and the worst four in a row 3.5%, 1.6% and 5.9%)
  for (j, most) in [0.04, 0.017, 0.062].into_iter().enumerate() { assert!(off[j] < most, "{}: {:.1}% of the floor is held by the wrong trades in the average town", COMM[j], 100.0 * off[j]); }
  // (chance puts 2.4 of the 43 trades of a town further off than that over the 30 towns, and five in the worst: one town alone says little)
  assert!(far.len() <= 4 * towns, "{far:?}");
}

/// A save from before. Its doctors fill a third of the shops and keep them: nobody's staff is cut by the new count, no
/// flood of newcomers comes for the trades that are short, and what a trade past its due gives up goes to one that is short.
#[cfg_attr(test, test)]
fn an_old_save_keeps_its_tenants_and_turns_over() {
    town();
    let save = inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"));
    assert!(!save.contains("floorShare"), "the save is not an old one");
    assert_eq!(engine_rs::state_hold(&save), "");
    let mut was: Vec<f64> = Vec::new();
    let mut before: BTreeMap<u64, f64> = BTreeMap::new();
    with_held(|s| {
        was = s.econ.islandFill.as_ref().unwrap().iter().map(|x| x.0).collect();
        for t in firms(s) { before.insert(t.fid.unwrap().0 as u64, t.staff.map_or(1.0, |x| x.0)); }
        Ok(())
    }).unwrap();
    month();
    let mut late: [f64; 3] = [0.0; 3];
    with_held(|s| {
        let e = &s.econ;
        assert!(e.floorShare.is_some(), "the share of the town's floor was not taken");
        for (i, f) in e.islandFill.as_ref().unwrap().iter().enumerate() {
            if (f.0 - was[i]).abs() > 0.03 { println!("{} {:.2} to {:.2}, firms {:?}", T::INDUSTRY_IDS[i], was[i], f.0, firms(s).iter().filter(|t| t.ind.is_some_and(|x| x.0 as usize == i)).map(|t| (t.name.clone(), t.sf.0, t.staff.map(|x| x.0))).take(6).collect::<Vec<_>>()); }
            // (a trade of one or two firms is those firms: one founded this month for the little it was short can put it over)
            let alone = firms(s).iter().filter(|t| t.ind.is_some_and(|x| x.0 as usize == i)).count() < 3;
            assert!(alone || f.0 <= 1.05 * f64::max(1.0, was[i]), "{} went from {:.2} to {:.2} times its work in a month", T::INDUSTRY_IDS[i], was[i], f.0);
        }
        let gone = before.keys().filter(|f| !firms(s).iter().any(|t| t.fid.unwrap().0 as u64 == **f)).count();
        println!("{} firms, {gone} gone in the month", before.len());
        assert!((gone as f64) < 0.03 * before.len() as f64, "{gone} of {} firms left in the first month", before.len());
        for (k, x) in COMM.iter().zip(late.iter_mut()) { *x = sum(&held(s, k)); }
        Ok(())
    }).unwrap();
    // five years: every newcomer is in a trade that is short of its due
    let (mut short, mut full, mut n) = (0.0, 0.0, 0);
    let share0 = |s: &GameState, k: &str, i: usize| { let (h, d) = (held(s, k), need(&s.econ, k)); h[i] / sum(&h) / (d[i] / sum(&d)) };
    let (mut doctors0, mut doctors1) = (0.0, 0.0);
    let doc = T::INDUSTRY_IDS.iter().position(|x| *x == "ambulatory").unwrap();
    with_held(|s| { doctors0 = share0(s, "retail", doc); Ok(()) }).unwrap();
    for _ in 0..60 {
        month();
        with_held(|s| {
            let m = s.month.0;
            let at: Vec<(Vec<f64>, Vec<f64>)> = COMM.iter().map(|k| (held(s, k), need(&s.econ, k))).collect();
            for sk in s.econ.seekers.iter().flatten() {
                let Some(t) = sk.t.as_ref() else { continue };
                if sk.why.as_str() != "new" || m - sk.since.0 > 0.5 { continue; }
                let Some(k) = COMM.iter().position(|k| *k == sk.r#use.as_str()) else { continue };
                let i = t.ind.expect("a new firm with no trade").0 as usize;
                let (h, d) = &at[k];
                n += 1;
                // on the street's whole floor, a shop's or shed's own feet included. An office company comes at its trade's real size and can fill what
                // its trade is short of by itself: its trade is short where it was before it
                let own = if COMM[k] == "office" { 0.0 } else { sk.want.0 };
                if (h[i] + own) / sum(h) < d[i] / sum(d) * 1.1 { short += sk.want.0 } else { full += sk.want.0 }
            }
            Ok(())
        }).unwrap();
    }
    with_held(|s| {
        doctors1 = share0(s, "retail", doc);
        for (k, x) in COMM.iter().zip(late) {
            let now = sum(&held(s, k));
            println!("{k}: {x:.0} sf let at the count, {now:.0} five years on");
            assert!((now / x - 1.0).abs() < 0.2, "{k}: {x:.0} sf let at the count, {now:.0} five years on");
        }
        Ok(())
    }).unwrap();
    println!("{n} newcomers: {short:.0} sf in trades short of their due, {full:.0} sf in others; doctors {doctors0:.1} times their due in shops, then {doctors1:.1}");
    assert!(n >= 30, "{n} newcomers in five years: too few to test anything");
    assert!(full < 0.1 * (short + full), "{full:.0} sf of newcomers in trades that already have their due, {short:.0} in trades that are short");
    assert!(doctors1 < 0.95 * doctors0, "doctors held {doctors0:.1} times their due in shops and hold {doctors1:.1}");
}

/// Every trade a floor houses has names. Its patterns come in turn, so its ampersands are as rare as they are written,
/// and no name comes twice: once a pattern's words are used up it takes a street of the town.
#[cfg_attr(test, test)]
fn a_name_is_given_once() {
    let mut all = HashSet::new();
    let streets = vec!["Canal Street".to_string(), "Mill Lane".to_string()];
    for (trade, ..) in trades::TRADE_FLOOR { assert!(T::get(trades::TRADE_NAMES, trade).is_some(), "{trade} has no names"); }
    for (trade, pats) in trades::TRADE_NAMES {
        let rounds = pats.iter().map(|p| trades::makes(p)).min().unwrap() + 30;
        let (mut amp, mut street) = (0, 0);
        for n in 0..rounds * pats.len() {
            let name = trades::trade_name(4242.0, trade, n, || &streets);
            amp += name.contains('&') as usize;
            street += name.ends_with(" of Canal Street") as usize;
            assert!(!name.contains('{'), "{trade}: {name}");
            assert!(all.insert(name.clone()), "{trade}: {name} was given twice");
        }
        assert_eq!(amp, rounds * pats.iter().filter(|p| p.contains('&')).count(), "{trade}: ampersands");
        assert!(street >= 30, "{trade}: {street} names took a street");
    }
    println!("{} names, none twice", all.len());
}

#[cfg(not(test))]
fn main() {
    a_name_is_given_once();
    the_opening_follows_the_towns_work();
    an_old_save_keeps_its_tenants_and_turns_over();
}
