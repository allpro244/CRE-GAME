//! The city takes as long to answer you as anybody, and a building put up to be sold is a builder's stock (FINDINGS_BUILDERS.md).
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::{sale, with_held};
use engine_rs::state::types::GameState;
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::collections::HashSet;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
/// The saved town in its tenth year, with money to buy in it.
fn town() { town_at(include_bytes!("../regress/conserve-550991-m120.state.json.gz")) }
fn town_at(save: &[u8]) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(save)), "");
    look(|s| s.cash = JsNum(1e8));
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn act(name: &str, args: Value) -> Result<String, String> {
    let out = actions::act_held(name, &args.to_string()).unwrap();
    let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    match head["err"].as_str() { Some(e) => Err(e.to_string()), None => Ok(head["msg"].as_str().unwrap_or("").to_string()) }
}
fn building(b: &str) -> bool { look(|s| s.developments.get(b).is_some()) }

/// The month you ask to build, the plans go to the city; ground breaks 19 months on, as on a site a builder signs for.
#[cfg_attr(test, test)]
fn you_wait_for_the_city() {
    town();
    let bare: Vec<String> = look(|s| engine_rs::month::lots::with_parcels(|p| p.0.iter().filter(|(b, r)| !(r.bldgArea.0 > 0.0) && s.holdings.get(b).is_none()).map(|(b, _)| b.clone()).collect()));
    for b in bare {
        if act("executePurchase", json!([b, 100_000.0, "cash", true, 1])).is_err() { continue; }
        let job = json!([b, "multifamily", 3, 0.6, "gmp"]);
        if act("startDevelopment", job.clone()).is_err() { continue; }
        assert!(!building(&b), "{b}: ground broke the month it was asked for");
        look(|s| s.month.0 += 18.0);
        assert!(act("startDevelopment", job.clone()).is_err() && !building(&b), "{b}: ground broke before the city answered");
        look(|s| s.month.0 += 1.0);
        act("startDevelopment", job).unwrap_or_else(|e| panic!("{b}: {e}"));
        assert!(building(&b), "{b}: the city answered and nothing began");
        return;
    }
    panic!("no lot to build on");
}

/// Plans go in while the old building stands and earns, as a competitor's do, and the city's answer is said.
#[cfg_attr(test, test)]
fn plans_go_in_with_a_building_standing() {
    town();
    let built = |b: &str| engine_rs::month::lots::with_parcels(|p| p.get(b).is_some_and(|r| r.bldgArea.0 > 0.0));
    let asked: Vec<(String, f64)> = look(|s| s.listings.iter().filter(|l| l.halfBuilt.is_none() && built(&l.bbl)).map(|l| (l.bbl.clone(), l.ask.0)).collect());
    let b = asked.into_iter().find(|(b, ask)| act("executePurchase", json!([b, ask, "cash", false, 1])).is_ok()).expect("a building to buy").0;
    act("filePlans", json!([b])).unwrap();
    let (at, now) = look(|s| (s.holdings.get(&b).unwrap().plansM.unwrap().0, s.month.0));
    assert_eq!(at, now + 19.0);
    assert!(act("filePlans", json!([b])).is_err(), "filed twice");
    look(|s| s.holdings.get_mut(&b).unwrap().plansM = Some(JsNum(now + 1.0)));
    play();
    assert!(look(|s| s.news.iter().any(|n| n.text.starts_with("Plans approved"))), "nobody said the city had answered");
}
fn play() {
    let run: Value = serde_json::from_str(&engine_rs::month_run_held(r#"{"prologue":true}"#, 0)).unwrap();
    assert!(run["at"].is_null());
}

/// A tenant that signs for a building waits for the city's answer and a year more: it walked after a year, seven months
/// before ground could break.
#[cfg_attr(test, test)]
fn a_signed_tenant_waits_for_the_city() {
    town();
    let bare: Vec<String> = look(|s| engine_rs::month::lots::with_parcels(|p| p.0.iter().filter(|(b, r)| !(r.bldgArea.0 > 0.0) && s.holdings.get(b).is_none()).map(|(b, _)| b.clone()).collect()));
    let mut offered = 0;
    for b in bare {
        if act("executePurchase", json!([b, 100_000.0, "cash", true, 1])).is_err() { continue; }
        for u in ["industrial", "retail", "office"] { if act("proposeBuildToSuit", json!([b, u, 1, 0.6, 15])).is_ok() { offered += 1; break; } }
        if offered >= 12 { break; }
    }
    assert!(offered > 0, "no site to offer");
    for _ in 0..90 {
        look(|s| for (_, h) in s.holdings.0.iter_mut() { if let Some(o) = h.btsOffer.as_mut() { o.lookAcc = Some(JsNum(0.9999)); } });
        play();
        if let Some((signed, by)) = look(|s| s.btsProspects.as_ref().and_then(|m| m.0.first().map(|(_, x)| (x.signedM.0, x.startByM.unwrap().0)))) {
            assert_eq!(by, signed + 31.0);
            return;
        }
    }
    panic!("no tenant signed");
}

/// A competitor's building on a lot it already owns had its plans before the city too.
#[cfg_attr(test, test)]
fn a_competitor_waits_on_its_own_lot() {
    town();
    let mut began = 0;
    for _ in 0..48 {
        let (jobs, plans): (HashSet<String>, HashSet<String>) = look(|s| (s.cityJobs.iter().flatten().map(|j| j.bbl.clone()).collect(),
            s.cityPlans.iter().flatten().map(|p| p.bbl.clone()).chain(s.rivals.iter().flat_map(|r| r.approved.iter().flat_map(|a| &a.0).map(|(b, _)| b.clone()))).collect()));
        let run: Value = serde_json::from_str(&engine_rs::month_run_held(r#"{"prologue":true}"#, 0)).unwrap();
        assert!(run["at"].is_null());
        for (b, reuse) in look(|s| s.cityJobs.iter().flatten().map(|j| (j.bbl.clone(), j.shell.is_some())).collect::<Vec<_>>()) {
            if reuse || jobs.contains(&b) { continue; }
            began += 1;
            assert!(plans.contains(&b), "{b}: ground broke with no plans before the city");
        }
    }
    println!("{began} began");
    assert!(began > 0, "nothing began in four years");
}

/// The city's answer stands while a competitor holds the lot, as it does for you: a job it could not pay for the month the
/// answer came starts later without asking again. It used to file afresh and wait 19 months more.
#[cfg_attr(test, test)]
fn an_answer_stands_for_a_competitor_too() {
    let (mut kept, mut late) = (HashSet::new(), 0);
    // (two towns: in the first a competitor built on two such lots in six years at best, too few to survive any change to who bids)
    for save in [&include_bytes!("../regress/conserve-550991-m120.state.json.gz")[..], &include_bytes!("../regress/conserve-550991-m060.state.json.gz")[..]] { town_at(save); for _ in 0..72 {
        let before: HashSet<(String, String)> = look(|s| s.rivals.iter().flat_map(|r| r.approved.iter().flat_map(|a| &a.0).map(|(b, _)| (r.id.clone(), b.clone()))).collect());
        let jobs: HashSet<String> = look(|s| s.cityJobs.iter().flatten().map(|j| j.bbl.clone()).collect());
        play();
        look(|s| {
            for r in &s.rivals { for (b, _) in r.approved.iter().flat_map(|a| &a.0) {
                assert!(r.bbls.contains(b), "{b}: {} has the city's answer for a lot it no longer owns", r.name);
                assert!(!s.cityPlans.iter().flatten().any(|p| p.bbl == *b), "{b}: asked the city twice");
                kept.insert(b.clone());
            } }
            late += s.cityJobs.iter().flatten().filter(|j| !jobs.contains(&j.bbl) && before.iter().any(|(f, b)| *b == j.bbl && Some(f) == j.firmId.as_ref())).count();
        });
    } }
    println!("{} lots kept their answer, {late} built on later", kept.len());
    assert!(late > 0, "{} lots kept their answer and none was built on", kept.len());
}

/// Sold within a year of its opening, the profit is income, and there is no swap. Kept longer, it is an investment.
#[cfg_attr(test, test)]
fn a_building_put_up_to_be_sold_is_taxed_as_income() {
    town();
    look(|s| {
        let mut h = s.holdings.0[0].1.clone();
        let price = 10.0 * h.costBasis.0.max(1.0);
        h.deliveredM = Some(JsNum(s.month.0 - 24.0));
        let (_, _, kept, _, up) = sale::sale_tax_quote(&h, price, s);
        assert!(sale::sale_closes_into_exchange(s, &h, kept) || sale::exchange_needs_consent(s, &h));
        h.deliveredM = Some(JsNum(s.month.0 - 6.0));
        let (_, _, built, _, _) = sale::sale_tax_quote(&h, price, s);
        assert!(built > kept && up > 0.0, "taxed ${built:.0} six months after it opened and ${kept:.0} two years after");
        assert!(!sale::sale_closes_into_exchange(s, &h, built), "a builder's stock was swapped");
    });
}

#[cfg(not(test))]
fn main() {}
