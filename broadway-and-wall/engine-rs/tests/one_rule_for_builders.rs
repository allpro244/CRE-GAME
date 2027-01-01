//! A building costs a competitor what it costs you, and its sale is taxed on that (FINDINGS_BUILDERS.md).
#![cfg(feature = "typed-state")]

use engine_rs::month::{cityjobs, deliveries, devplan, firmend, groundbreak, lots, mind, seller, value, with_held};
use engine_rs::state::types::{BuildMode, GameState, ParcelRecord};
use engine_rs::state::{JsMap, JsNum};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn town(f: impl FnOnce(&mut GameState)) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| { f(s); Ok(()) }).unwrap();
}
/// A firm that builds, with money, on a bare lot it holds: the job as it starts, its plan, and the firm as it was before.
fn starts(s: &GameState, p: &JsMap<ParcelRecord>, mut f: impl FnMut(&mut GameState, usize, &str, &devplan::Plan, &GameState)) {
    let mut read = 0;
    for i in 0..s.rivals.len() {
        if read == 3 { break; }
        if s.rivals[i].failedM.is_some() || mind::mind_of(s, &s.rivals[i]).build == BuildMode::None { continue; }
        for b in s.rivals[i].bbls.iter().map(|b| b.to_string()).collect::<Vec<_>>() {
            let Some(rec) = lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), &b) else { continue };
            if rec.bldgArea.0 > 0.0 || !(rec.lotArea.0 > 2500.0) || s.cityJobs.iter().flatten().any(|j| j.bbl == b) || s.listings.iter().any(|l| l.bbl == b) { continue; }
            let Some(u) = devplan::underwrite_development(s, p, &b, "multifamily", 3.0, 0.6, None, 0.0, None, 0.5, None, None).filter(|u| u.plan.commitment > 0.0) else { continue };
            let mut t = s.clone();
            t.rivals[i].cash = JsNum(1e9);
            if let Some(l) = t.cityLoans.as_mut() { l.remove(&b); }
            let before = t.clone();
            groundbreak::break_ground(&mut t, p, i, &b, &rec, "multifamily", &u.plan, false, false, None);
            f(&mut t, i, &b, &u.plan, &before);
            read += 1;
            break;
        }
    }
    assert!(read > 0, "no builder with a lot");
}
fn works(t: &mut GameState, b: &str) -> f64 {
    loop {
        let j = t.cityJobs.as_ref().unwrap().iter().find(|j| j.bbl == b).unwrap().clone();
        assert!(j.orphaned != Some(true), "{b}: stopped with a billion in the bank");
        if t.month.0 >= j.deliverM.0 { return j.spent.unwrap().0; }
        cityjobs::fund_jobs(t);
        t.month.0 += 1.0;
    }
}

/// The money set aside to let a building is not spent on the works: yours is held until it is open.
#[cfg_attr(test, test)]
fn the_letting_budget_is_not_built_in() {
    town(|s| lots::with_parcels(|p| starts(s, p, |t, _, b, plan, _| {
        assert!(plan.lease_up > 1000.0, "{b}: a plan with nothing to let it");
        let spent = works(t, b);
        let j = t.cityJobs.as_ref().unwrap().iter().find(|j| j.bbl == b).unwrap();
        let (cost, left) = (j.cost.unwrap().0, j.contingency.unwrap().0);
        assert!(spent + left + plan.lease_up <= cost + 2.0, "{b}: the works took ${spent:.0} of a ${cost:.0} budget with ${left:.0} of its contingency left and ${:.0} set aside to let the building", plan.lease_up);
    })));
}

/// On opening day the loan pays over what is left of that budget, and the firm owes it.
#[cfg_attr(test, test)]
fn the_budget_comes_with_the_opening() {
    town(|s| lots::with_parcels(|p| starts(s, p, |t, i, b, plan, _| {
        works(t, b);
        let (cash, debt) = (t.rivals[i].cash.0, t.rivals[i].debt.0);
        deliveries::tick_deliveries(t, p);
        let (up, owes) = (t.rivals[i].cash.0 - cash, t.rivals[i].debt.0 - debt);
        assert!(up > 0.0 && up <= plan.lease_up + 1.0, "{b}: ${up:.0} came in on opening day for a letting budget of ${:.0}", plan.lease_up);
        assert!((up - owes).abs() <= 2.0, "{b}: ${up:.0} came in and ${owes:.0} more is owed");
    })));
}

/// The construction lender's fee is paid the day its loan closes, as yours is.
#[cfg_attr(test, test)]
fn a_builder_pays_its_lenders_fee() {
    town(|s| lots::with_parcels(|p| starts(s, p, |t, i, b, plan, before| {
        assert!(plan.points_cost > 0.0, "{b}: a loan with no fee");
        let partners = t.rivals[i].jvs.as_ref().and_then(|j| j.get(b)).map_or(0.0, |j| j.lp.0);
        let paid = before.rivals[i].cash.0 + partners - t.rivals[i].cash.0;
        let first = (plan.equity * 0.40).round();
        assert!((paid - first - plan.points_cost).abs() <= 2.0, "{b}: ${paid:.0} paid on the first day, ${first:.0} of it equity, and the lender's fee is ${:.0}", plan.points_cost);
    })));
}

/// A new building sold for what its lot and its works cost made nothing, so there is nothing to tax. The firm's other deeds,
/// and what they cost, have no part in it.
#[cfg_attr(test, test)]
fn a_sale_is_taxed_on_what_that_building_cost() {
    town(|s| lots::with_parcels(|p| starts(s, p, |t, i, b, _, _| {
        // three more lots that cost next to nothing, as a builder's do
        let others: Vec<String> = p.0.iter().map(|x| x.0.clone()).filter(|x| engine_rs::state::firm_of(&t.rivals, x).is_none() && t.holdings.get(x).is_none()).take(3).collect();
        for o in others { t.rivals[i].bbls.push(o); }
        works(t, b);
        let job = t.cityJobs.as_ref().unwrap().iter().find(|j| j.bbl == b).unwrap().clone();
        let cost = cityjobs::job_cost_now(&job);
        deliveries::job_delivered(t, p, b, &t.rivals[i].id.clone(), cost, &mut firmend::StreetMemo::new());
        t.rivals[i].mind.as_mut().unwrap().capital = engine_rs::state::types::CapitalSource::MerchantBuilder;
        let m = engine_rs::month::land::market_of(&t.econ);
        let lp = value::LandPx::new(&t.econ, m.as_ref());
        let rec = lots::resolve_rec(p, t, &mut lots::TownSnap::new(t, p), b).unwrap();
        // (sold for the works alone: whatever the lot cost, that is no gain)
        let tax = seller::gains_tax_on(t, &lp, &t.rivals[i], b, Some(&rec), cost);
        assert_eq!(tax, 0.0, "{b}: sold for the ${cost:.0} its works cost and taxed ${tax:.0}, with {} deeds on the firm's books", t.rivals[i].bbls.len());
        let up = seller::gains_tax_on(t, &lp, &t.rivals[i], b, Some(&rec), 3.0 * cost);
        assert!(up > 0.0, "{b}: sold for three times what it cost and not taxed");
    })));
}

#[cfg(not(test))]
fn main() {}
