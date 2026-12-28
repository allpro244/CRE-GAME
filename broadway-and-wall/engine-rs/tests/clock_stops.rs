//! THE CLOCK STOPS FOR WHAT 24 PLAYERS MISSED (docs/many-players/FINDINGS_DETAIL.md SKIP, NO-LEAVING-NEWS, NO-APPROVAL-NEWS,
//! NO-SUBFAIL-NEWS, NO-BTS-NEWS): a request about to lapse, a tenant that matters going, plans approved, a subcontractor
//! gone under and a tenant signed for a building not yet begun.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::attention::{self, Item, StopRule};
use engine_rs::month::{autolease, leasingmonth, lots, with_held};
use engine_rs::state::types::GameState;
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
/// The saved town in its tenth year, money in hand and every building for sale bought for cash.
fn town() -> Vec<String> {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    look(|s| s.cash = JsNum(2e8));
    let list: Vec<(String, f64)> = look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect());
    list.into_iter().filter(|(b, px)| {
        let out = actions::act_held("executePurchase", &json!([b, px, "cash", true, 1]).to_string()).unwrap();
        let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
        head["err"].as_str().is_none()
    }).map(|x| x.0).collect()
}
/// The row under `head` in the held state as `edit` leaves it, and whether it stops a run that began without it.
fn row(head: &str, edit: impl FnOnce(&mut GameState)) -> Option<(Item, bool)> {
    look(|s| {
        let mut c = s.clone();
        c.alerts = None;
        edit(&mut c);
        lots::with_parcels(|p| {
            let all = attention::attention_items(&mut c, Some(p));
            let it = all.iter().find(|a| a.key.starts_with(head)).cloned()?;
            let rule = StopRule { before: all.into_iter().map(|a| a.key).filter(|k| *k != it.key).collect(), ..Default::default() };
            let stops = attention::stop_at(&rule, &mut c, Some(p)).is_some_and(|a| a.key == it.key);
            Some((it, stops))
        })
    })
}

#[cfg_attr(test, test)]
fn a_request_stops_the_clock_in_its_last_month() {
    let mine = town();
    let ask = |left: f64| { let b = mine[0].clone(); row("tenant-ask:", move |s| s.asks = Some(vec![serde_json::from_value(json!({ "id": 9, "bbl": b, "name": "Shop", "tenantStartM": 0, "sf": 2000,
        "currentPsf": 40, "askPsf": 30, "addM": 0, "arrivedM": s.month.0, "expiresM": s.month.0 + left })).unwrap()])).unwrap() };
    assert!(!ask(3.0).1, "it stops with two months left to answer");
    assert!(ask(1.0).1, "it ran out unsaid");
}

#[cfg_attr(test, test)]
fn a_tenant_that_matters_stops_the_clock_as_it_goes() {
    town();
    // the largest and the smallest lease of everything owned; the largest pays ten times its rent below, so it is over a tenth of all of it
    let (big, small, share) = look(|s| lots::with_parcels(|p| {
        let mut sn = lots::TownSnap::new(s, p);
        let all = leasingmonth::rent_collected(s, p, &mut sn);
        let mut v: Vec<(String, usize, f64)> = s.holdings.0.iter().filter(|(_, h)| h.groundLeased != Some(true)).flat_map(|(b, h)| h.tenants.iter().enumerate().map(|(i, t)| (b.clone(), i, t.rentPsf.0 * t.sf.0 / all)).collect::<Vec<_>>()).collect();
        v.sort_by(|a, b| a.2.total_cmp(&b.2));
        let (small, big) = (v[0].clone(), v[v.len() - 1].clone());
        let share = |x: &(String, usize, f64)| { let r = lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), &x.0).unwrap(); s.holdings.get(&x.0).unwrap().tenants[x.1].sf.0 / autolease::commercial_sf(&r) };
        let sh = share(&small);
        (big, small, sh)
    }));
    assert!(10.0 * big.2 / (1.0 + 9.0 * big.2) >= leasingmonth::MAJOR_TENANT && small.2 < 0.01, "{} and {}", big.2, small.2);
    let goes = |x: &(String, usize, f64), head: &str, ago: Option<f64>| { let (x, major) = (x.clone(), x.2 == big.2); row(&format!("{head}:{}:", x.0), move |s| {
        let m = s.month.0;
        for t in s.holdings.get_mut(&x.0).unwrap().tenants.iter_mut() { (t.nonRenewM, t.leavingFor) = (None, None); }
        let t = &mut s.holdings.get_mut(&x.0).unwrap().tenants[x.1];
        t.endM = JsNum(m + 30.0);
        if major { t.rentPsf = JsNum(t.rentPsf.0 * 10.0); }
        if let Some(a) = ago { t.nonRenewM = Some(JsNum(m - a)); } else { t.leavingFor = Some("signed at Acme's new building, 1 Test St".into()); }
    }) };
    assert!(goes(&big, "nonrenew", Some(0.0)).unwrap().1, "its notice went by");
    assert!(goes(&big, "nonrenew", Some(3.0)).is_some(), "its row was gone in three months, the tenant still there");
    let (it, stops) = goes(&big, "leaving", None).expect("signed elsewhere and not a word");
    assert!(stops && it.label.contains("signed at Acme's"), "{}", it.label);
    assert!(!goes(&small, "nonrenew", Some(0.0)).unwrap().1, "a small tenant's notice is a notice");
    if share < 0.25 { assert!(goes(&small, "leaving", None).is_none() && goes(&small, "nonrenew", Some(3.0)).is_none()); }
}

#[cfg_attr(test, test)]
fn approved_plans_stop_the_clock_and_stay() {
    let mine = town();
    let plans = |ago: f64| { let b = mine[0].clone(); row("plans:", move |s| { let m = s.month.0; s.holdings.get_mut(&b).unwrap().plansM = Some(JsNum(m - ago)); }) };
    assert!(plans(-1.0).is_none(), "the city has not answered");
    assert!(plans(0.0).unwrap().1, "the answer went by");
    assert!(plans(10.0).is_some(), "ten months on nothing says the lot can be built");
    let b = mine[0].clone();
    assert!(row("plans:", move |s| { let m = s.month; s.holdings.get_mut(&b).unwrap().plansM = Some(m); let l = json!({ (b.as_str()): m.0 }); s.landmarks = Some(serde_json::from_value(l).unwrap()); }).is_none(), "a landmark cannot be replaced");
}

#[cfg_attr(test, test)]
fn a_signed_build_to_suit_has_a_date() {
    let mine = town();
    let bts = |left: f64, filed: bool| { let b = mine[0].clone(); row("bts:", move |s| {
        let m = s.month.0;
        if filed { s.holdings.get_mut(&b).unwrap().plansM = Some(JsNum(m + 1.0)); }
        let x = json!({ (b.as_str()): { "name": "Heron Exhaust Systems", "sector": "logistics", "credit": 1, "use": "industrial", "sf": 6100, "rentPsf": 20, "termM": 120, "tiPsf": 0, "recovery": "nnn", "signedM": m, "startByM": m + left } });
        s.btsProspects = Some(serde_json::from_value(x).unwrap());
    }).unwrap() };
    let (it, stops) = bts(31.0, false);
    assert!(stops && it.label.contains("File plans by") && !it.key.ends_with(":near"), "{}", it.label);
    let (it, stops) = bts(20.0, false);
    assert!(stops && it.key.ends_with(":file:near"), "{}", it.key);
    let (it, stops) = bts(6.0, true);
    assert!(stops && it.key.ends_with(":start:near") && it.label.contains("Break ground by") && it.label.ends_with("or it leaves"), "{}", it.label);
    assert!(!bts(12.0, false).0.label.contains("or it leaves"), "plans filed now come back too late, and it does not say so");
    let late = row("bts:", { let b = mine[0].clone(); move |s| { let m = s.month.0; s.holdings.get_mut(&b).unwrap().plansM = Some(JsNum(m + 19.0));
        s.btsProspects = Some(serde_json::from_value(json!({ (b.as_str()): { "name": "Heron", "sector": "logistics", "credit": 1, "use": "industrial", "sf": 6100, "rentPsf": 20, "termM": 120, "tiPsf": 0, "recovery": "nnn", "signedM": m, "startByM": m + 12.0 } })).unwrap()); } }).unwrap().0;
    assert!(late.label.contains("It leaves after") && !late.label.contains("Break ground by"), "filed too late: {}", late.label);
}

#[cfg_attr(test, test)]
fn a_failed_subcontractor_stops_the_clock_and_stays() {
    let mine = town();
    let set = |kind: &'static str, ago: f64, over: f64, late: f64| { let b = mine[0].clone(); row("job-setback:", move |s| {
        let m = s.month.0;
        let d = json!({ (b.as_str()): { "bbl": b, "use": "office", "mix": { "office": 1 }, "sf": 50000, "floors": 5, "costTotal": 2e7, "hardCost": 1.4e7, "contract": "gmp", "contingency": 7e5, "contingencyUsed": 7e5,
            "commitment": 1.2e7, "drawn": 6e6, "loanBalance": 6e6, "interestReserve": 5e5, "reserveUsed": 1e5, "equityBudget": 8e6, "equitySpent": 8e6, "ratePct": 8, "startM": m - 12.0, "deliverM": m + 12.0, "baseMonths": 24, "events": 1,
            "setbackLog": [{ "m": m - ago, "kind": kind, "cost": 347000, "overrun": over, "months": late }] } });
        s.developments = serde_json::from_value(d).unwrap();
    }) };
    assert!(set("sub", 0.0, 72_000.0, 1.0).unwrap().1, "a subcontractor failed and the clock ran on");
    assert!(set("delay", 0.0, 0.0, 3.0).unwrap().1, "a quarter late and the clock ran on");
    assert!(!set("change", 0.0, 0.0, 0.0).unwrap().1, "a change order the contingency covers is a notice");
    assert!(set("sub", 5.0, 72_000.0, 1.0).is_some_and(|x| x.0.critical.is_none()), "gone from the list with the job still under way");
    assert!(set("change", 1.0, 0.0, 0.0).is_none(), "a covered change order is one month's notice");
    let (gc, stops) = set("gc", 0.0, 0.0, 4.0).unwrap();
    assert!(stops && gc.label.contains("contractor failed"), "{}", gc.label);
}

#[cfg(not(test))]
fn main() { a_request_stops_the_clock_in_its_last_month(); a_tenant_that_matters_stops_the_clock_as_it_goes(); approved_plans_stop_the_clock_and_stay(); a_signed_build_to_suit_has_a_date(); a_failed_subcontractor_stops_the_clock_and_stays(); }
