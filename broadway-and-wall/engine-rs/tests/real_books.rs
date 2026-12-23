//! ONE SET OF BOOKS (month/tenant.rs, month/economy.rs): what a landlord reads about a tenant is that tenant's own row of
//! the town's economy, its sales, its payroll, its cash and its debts. A second set, worked backwards from its rent, let a
//! firm afford whatever it was asked for.
#![cfg(feature = "typed-state")]

use engine_rs::month::{economy, tenant, with_held};
use engine_rs::state::types::*;
use std::collections::HashMap;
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
fn new_game() {
    town();
    let made = engine_rs::creation_json("newGame", r#"[4242,5000000,{},{"citySize":"town"},true]"#, "null");
    let st: String = serde_json::from_str(made.split_once('\u{1}').expect(&made).1).unwrap();
    let st = engine_rs::creation_json("firstListings", "[]", &st);
    assert!(!st.starts_with("error"), "{}", &st[..st.len().min(300)]);
    assert_eq!(engine_rs::state_hold(st.split_once('\u{1}').unwrap().0), "");
}
fn month() {
    let run = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
    assert!(!run.starts_with("error"), "{}", &run[..run.len().min(300)]);
}
fn firms(s: &GameState) -> Vec<&Tenant> {
    let street = s.econ.streetRolls.iter().flat_map(|r| r.0.iter()).flat_map(|(_, r)| r.t.iter());
    street.chain(s.holdings.0.iter().flat_map(|(_, h)| h.tenants.iter()))
        .filter(|t| t.fid.is_some() && COMM.contains(&t.r#use.map_or("office", |u| u.as_str()))).collect()
}
/// Every firm's row of the town's books, by its id.
fn rows(s: &GameState) -> HashMap<u64, tenant::Row> {
    firms(s).iter().filter_map(|t| { let id = t.fid.unwrap().0; Some((id.to_bits(), economy::row_of(s, Some(id))?)) }).collect()
}
fn close(a: f64, b: f64) -> bool { (a - b).abs() <= 1e-6 * (1.0 + a.abs().max(b.abs())) }

/// Its lease reads the cash and the debts of its own row, and a firm of another trade does not sell what this one's rent needs.
#[cfg_attr(test, test)]
fn a_tenant_has_one_set_of_books() {
    new_game();
    for _ in 0..4 { month(); }
    let was = with_held(|s| Ok(rows(s))).unwrap();
    assert!(was.len() > 200, "only {} firms have a row", was.len());
    month();
    with_held(|s| {
        let (mut seen, mut off) = (0, Vec::new());
        for t in firms(s) {
            let (Some(f), Some(r)) = (t.fin.as_ref(), was.get(&t.fid.unwrap().0.to_bits())) else { continue };
            assert_eq!(f.own, Some(true), "{} keeps a second set of books", t.name);
            seen += 1;
            if !close(f.cash.0, r.cash) || !close(f.debt.0, r.debt) { off.push(format!("{} cash {} against {}, debt {} against {}", t.name, f.cash.0, r.cash, f.debt.0, r.debt)); }
        }
        assert!(seen > 200, "{seen} firms read");
        assert!(off.is_empty(), "{} of {seen}: {}", off.len(), off[..off.len().min(5)].join("; "));
        Ok(())
    }).unwrap();
}

/// A firm out of cash at the end of its bank's line closes, and the bank writes off what it was owed: no firm is carried.
#[cfg_attr(test, test)]
fn a_firm_that_cannot_pay_is_not_carried() {
    new_game();
    for _ in 0..14 { month(); }
    let lost = |s: &GameState| s.economy.as_ref().unwrap().L.chargeOffs.0.iter().fold(0.0, |a, (_, v)| a + v.0);
    let (before, broke) = with_held(|s| Ok((lost(s), {
        let e = s.economy.as_mut().unwrap();
        // every tenth firm loses its cash and its credit
        let mut ids = Vec::new();
        for n in (0..e.f.id.len()).step_by(10) { if e.f.rev.get(n) > 0.0 && e.f.id.get(n) > 0.0 { e.L.slot.cash.set(n, 0.0); e.f.line.set(n, 0.0); ids.push(e.f.id.get(n)); } }
        ids
    }))).unwrap();
    assert!(broke.len() > 20, "{} firms picked", broke.len());
    for _ in 0..3 { month(); }
    with_held(|s| {
        let here: std::collections::HashSet<u64> = firms(s).iter().map(|t| t.fid.unwrap().0.to_bits()).collect();
        let gone = broke.iter().filter(|x| !here.contains(&x.to_bits())).count();
        assert!(gone > 0, "none of {} broke firms closed", broke.len());
        assert!(gone < broke.len(), "a firm that earns its costs lives on, yet all {gone} closed");
        assert!(lost(s) > before, "no bank lost a dollar");
        Ok(())
    }).unwrap();
}

/// A save from before opens: its firms' books become their own rows in the first month, with no step in what the town pays.
#[cfg_attr(test, test)]
fn an_older_save_moves_to_the_one_set() {
    new_game();
    month(); month();
    with_held(|s| {
        let turn = |t: &mut Tenant| if let Some(f) = t.fin.as_mut() { f.own = None; f.pay = None; f.left = None; f.debt.0 *= 3.0; f.cash.0 *= 5.0; };
        if let Some(r) = s.econ.streetRolls.as_mut() { r.0.iter_mut().for_each(|(_, r)| r.t.iter_mut().for_each(turn)); }
        Ok(())
    }).unwrap();
    let was = with_held(|s| Ok(rows(s))).unwrap();
    month();
    with_held(|s| {
        for t in firms(s) {
            let (Some(f), Some(r)) = (t.fin.as_ref(), was.get(&t.fid.unwrap().0.to_bits())) else { continue };
            assert!(f.own == Some(true) && close(f.cash.0, r.cash) && close(f.debt.0, r.debt), "{} still keeps the old books", t.name);
        }
        Ok(())
    }).unwrap();
}

/// Every firm's own money is its cash less its debts, month after month, and its landlord holds the deposit its lease asks for.
#[cfg_attr(test, test)]
fn a_firm_is_worth_what_it_has_less_what_it_owes() {
    new_game();
    for _ in 0..5 { month(); }
    with_held(|s| {
        let e = s.economy.as_ref().unwrap();
        let (mut n, mut held) = (0, 0);
        let at: HashMap<u64, usize> = (0..e.L.slot.n.0 as usize).filter(|&i| e.f.id.get(i) > 0.0 && e.f.rev.get(i) > 0.0).map(|i| (e.f.id.get(i).to_bits(), i)).collect();
        for t in firms(s) {
            let Some(&i) = at.get(&t.fid.unwrap().0.to_bits()) else { continue };
            let (eq, own) = (e.f.eq.get(i), e.L.slot.cash.get(i) - e.L.slot.debt.get(i));
            assert!((eq - own).abs() <= 1.0 + 1e-6 * own.abs(), "{}: worth {eq} on its books, {own} in cash less debts", t.name);
            n += 1;
            if e.f.dep.get(i) > 0.0 { held += 1; }
        }
        assert!(n > 200, "{n} firms read");
        assert!(held > n / 2, "only {held} of {n} firms have a deposit with their landlord");
        Ok(())
    }).unwrap();
}

/// A town saved before firms had books of their own does not lose them all at once when it opens.
#[cfg_attr(test, test)]
fn an_older_town_keeps_its_firms() {
    town();
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
    let ids = |s: &GameState| firms(s).iter().map(|t| t.fid.unwrap().0.to_bits()).collect::<std::collections::HashSet<u64>>();
    let was = with_held(|s| Ok(ids(s))).unwrap();
    for _ in 0..3 { month(); }
    let now = with_held(|s| Ok(ids(s))).unwrap();
    let gone = was.difference(&now).count();
    println!("{gone} of {} firms gone three months after an older town opens", was.len());
    assert!(was.len() > 200 && (gone as f64) < 0.05 * was.len() as f64, "{gone} of {} firms gone in three months", was.len());
}
