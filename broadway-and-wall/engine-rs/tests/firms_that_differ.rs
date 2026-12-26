//! What makes one competitor differ from another (FIRM_CHARACTER_PLAN.md): the feet it runs in a district, by the same rule
//! as yours (month/manage.rs), and the first money it raises, sized on what it sets out to do (founders.rs, syndicators.rs).
#![cfg(feature = "typed-state")]

use engine_rs::month::{dealview, firmbills, firmplans, lots, manage, maturities::Town, monthclose, syndicators, tape, with_held};
use engine_rs::state::types::*;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn town() { hold(include_bytes!("../regress/conserve-550991-m120.state.json.gz")); }
fn hold(saved: &[u8]) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(saved)), "");
}
fn read<T>(f: impl FnOnce(&mut GameState) -> T) -> T {
    let mut out = None;
    with_held(|s| { out = Some(f(s)); Ok(()) }).unwrap();
    out.unwrap()
}
fn play() { let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0); assert!(r.starts_with("{\"at\":null"), "{}", &r[..r.len().min(200)]); }

/// The same feet and fees take the same off your G&A and a competitor's.
#[cfg_attr(test, test)]
fn one_rule_for_you_and_them() {
    town();
    read(|s| {
        let i = (0..s.rivals.len()).find(|&i| s.rivals[i].failedM.is_none() && s.rivals[i].devTeam.is_none()).unwrap();
        let mut run = manage::Run::new();
        manage::note(&mut run, "a", 400_000.0, 300_000.0);
        manage::note(&mut run, "b", 40_000.0, 30_000.0);
        s.rivals[i].run = None;
        let plain = firmbills::office_cost_monthly(s, &s.rivals[i], 50e6);
        s.rivals[i].run = Some(run.clone());
        let less = plain - firmbills::office_cost_monthly(s, &s.rivals[i], 50e6);
        assert!((less - 300_000.0 * manage::kept(400_000.0) / 12.0).abs() <= 1.0, "{less}");
        // yours: what the page says each building saves, taken one at a time, is what they save together
        let (all, gav) = lots::with_parcels(|p| (manage::kept_yr(Some(&monthclose::your_run(s, p))), s.prevGav.map_or(0.0, |v| v.0)));
        let charged = lots::with_parcels(|p| monthclose::firm_overhead_monthly(s, p));
        let pms = if s.developments.is_empty() { 0.0 } else { (s.developments.len() as f64 / 3.0).ceil() };
        let before = firmbills::firm_overhead_annual(s.econ.costIdx.0, gav) / 12.0 + firmbills::dev_team_cost_monthly(s, pms);
        assert!((before - all / 12.0 - charged).abs() <= 1.0, "{before} less {all} a year, charged {charged}");
    });
}

/// A firm pays more for a building where it runs others than the same firm would with nothing there.
#[cfg_attr(test, test)]
fn a_firm_pays_more_near_its_own() {
    town();
    let (more, same) = read(|s| {
        let i = (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none()).max_by_key(|&i| s.rivals[i].bbls.len()).unwrap();
        let mut away = s.rivals[i].clone();
        away.run = None;
        let mut near = away.clone();
        let (mut more, mut same) = (0, 0);
        lots::with_parcels(|p| Town::new(s, p).read(s, |lp, recs, lot_for| {
            for (b, _) in p.0.iter().step_by(5) {
                let Some(rec) = recs(b).filter(|r| r.bldgArea.0 > 0.0 && r.class != AssetClass::Land && s.holdings.get(&r.bbl).is_none() && !away.bbls.contains(&r.bbl)) else { continue };
                let v = tape::market_appraisal_as(s, lp, &rec, b, None);
                let Some(view) = dealview::deal_view(s, lp, &rec, b, v, None, None, false, false, false, false) else { continue };
                let o = firmplans::PlanOpts::default();
                let mut run = manage::Run::new();
                manage::note(&mut run, &rec.district, 500_000.0, 400_000.0);
                near.run = Some(run);
                let at = |r: &Rival| firmplans::firm_limit(s, lp, recs, r, &rec, Some(&view), &o, lot_for(&rec).as_ref()).map(|l| (l.plan.plan, l.max));
                let (Some(a), Some(n)) = (at(&away), at(&near)) else { continue };
                assert!(n.1 >= a.1 - 1.0, "{b}: {a:?} alone, {n:?} beside its own");
                if n.1 > a.1 + 1.0 { more += 1 } else { same += 1 }
            }
        }));
        (more, same)
    });
    assert!(more > 10 && more > same, "{more} worth more, {same} no more");
}

/// A new syndicator raises what one building for sale takes, and the lot is there to buy.
#[cfg_attr(test, test)]
fn a_syndicator_raises_for_a_building() {
    town();
    read(|s| lots::with_parcels(|p| {
        let f = syndicators::first_building(s, p, "r9999", 1e9).expect("no building for sale a syndicator would buy");
        let li = s.listings.iter().find(|l| l.bbl == f.bbl).unwrap();
        assert!(f.need < li.ask.0 * 1.6 && f.need > li.ask.0 * 0.1, "{} raised for {}", f.need, li.ask.0);
        assert!(syndicators::first_building(s, p, "r9999", f.need - 1.0).is_none_or(|g| g.need < f.need), "it raised more than there is");
        assert!(syndicators::first_building(s, p, "r9999", 0.0).is_none());
    }));
}

/// Firms founded in play open with what they raised, and it outlasts their first building's plans.
#[cfg_attr(test, test)]
fn a_builder_lives_to_open_its_first_building() {
    // seven years from each of four points in the town's life: a town founds a builder or two in that time, and one is no sample
    let (mut founded, mut early) = (0, 0);
    for saved in [&include_bytes!("../regress/conserve-550991-m012.state.json.gz")[..], &include_bytes!("../regress/conserve-550991-m060.state.json.gz")[..],
        &include_bytes!("../regress/conserve-550991-m120.state.json.gz")[..], &include_bytes!("../regress/conserve-550991-m239.state.json.gz")[..]] {
        hold(saved);
        let n = read(|s| s.rivals.len());
        for _ in 0..84 { play(); }
        read(|s| for r in s.rivals[n..].iter().filter(|r| r.builderProf.is_some() && r.spawnedFrom.is_none() && s.month.0 - r.bornM.0 >= 20.0) {
            founded += 1;
            // (its office and one manager, for the 19 months before it can start)
            if r.failedM.is_some_and(|m| m.0 - r.bornM.0 < 19.0) { early += 1; }
        });
    }
    println!("{early} of {founded} builders closed before they could have started");
    assert!(founded >= 4, "only {founded} builders founded in 28 years: the test has nothing to hold");
    assert!(early * 4 <= founded, "{early} of {founded} closed before they could have started");
}

#[cfg(not(test))]
fn main() {}
