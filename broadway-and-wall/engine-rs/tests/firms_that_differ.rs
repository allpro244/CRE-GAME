//! What makes one competitor differ from another (FIRM_CHARACTER_PLAN.md): the feet it runs in a district, by the same rule
//! as yours (month/manage.rs), and the first money it raises, sized on what it sets out to do (founders.rs, syndicators.rs).
#![cfg(feature = "typed-state")]

use engine_rs::month::{dealview, firmbills, firmplans, firmreview, land, lots, manage, maturities::Town, mind, monthclose, room, staff, streetread, syndicators, tape, with_held};
use engine_rs::state::{types::*, JsNum, Nullable};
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
        let (all, gav, people) = lots::with_parcels(|p| (manage::kept_yr(Some(&monthclose::your_run(s, p))), s.prevGav.map_or(0.0, |v| v.0), monthclose::your_payroll_yr(s, p)));
        let charged = lots::with_parcels(|p| monthclose::firm_overhead_monthly(s, p));
        let pms = if s.developments.is_empty() { 0.0 } else { (s.developments.len() as f64 / 3.0).ceil() };
        let before = (firmbills::firm_overhead_annual(s.econ.costIdx.0, gav) + people) / 12.0 + firmbills::dev_team_cost_monthly(s, pms);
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

/// Firms founded in play open with what they raised, and it lasts until their first building opens.
#[cfg_attr(test, test)]
fn a_builder_lives_to_open_its_first_building() {
    // 3 months to close on its site and 16 to build the quickest kind (tables.rs CLOSE_WINDOW_M, the middle of BUILD_MONTHS)
    const OPENS: f64 = 19.0;
    // seven years from each of four points in the town's life: a town founds a builder or two in that time, and one is no sample
    let (mut founded, mut early) = (0, 0);
    for saved in [&include_bytes!("../regress/conserve-550991-m012.state.json.gz")[..], &include_bytes!("../regress/conserve-550991-m060.state.json.gz")[..],
        &include_bytes!("../regress/conserve-550991-m120.state.json.gz")[..], &include_bytes!("../regress/conserve-550991-m239.state.json.gz")[..]] {
        hold(saved);
        let n = read(|s| s.rivals.len());
        for _ in 0..84 { play(); }
        read(|s| for r in s.rivals[n..].iter().filter(|r| r.builderProf.is_some() && r.spawnedFrom.is_none() && s.month.0 - r.bornM.0 > OPENS) {
            founded += 1;
            // (its office, until its first building opens)
            if r.failedM.is_some_and(|m| m.0 - r.bornM.0 < OPENS) { early += 1; }
        });
    }
    println!("{early} of {founded} builders closed before their first building could have opened");
    assert!(founded >= 4, "only {founded} builders founded in 28 years: the test has nothing to hold");
    assert!(early * 4 <= founded, "{early} of {founded} closed before their first building could have opened");
}

/// A builder pays a development manager for the jobs it has under way, one for every three, and none for none: your rule.
#[cfg_attr(test, test)]
fn managers_come_with_the_jobs() {
    town();
    read(|s| {
        let live = |s: &GameState, i: usize| s.cityJobs.iter().flatten().filter(|j| j.firmId.as_deref() == Some(s.rivals[i].id.as_str()) && j.orphaned != Some(true)).count();
        let builds: Vec<usize> = (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none() && s.rivals[i].retiredM.is_none() && s.rivals[i].devTeam.is_some()).collect();
        let (mut idle, mut busy) = (0, 0);
        for i in builds {
            let r = &s.rivals[i];
            let office = (firmbills::firm_overhead_annual(s.econ.costIdx.0, 1e7) - manage::firm_kept_yr(r) + staff::firm_payroll_yr(s, r)) / 12.0;
            let wage = firmbills::office_cost_monthly(s, r, 1e7) - office;
            let n = live(s, i);
            assert!((wage - firmbills::dev_team_cost_monthly(s, (n as f64 / 3.0).ceil())).abs() <= 1.0, "{}: {wage} for {n} jobs", r.name);
            if n == 0 { idle += 1 } else { busy += 1 }
        }
        assert!(idle > 0 && busy > 0, "{idle} with nothing under way, {busy} building");
    });
}

/// What one more job adds to a builder's staff: a manager where those it has are full, as the Build page tells you.
#[cfg_attr(test, test)]
fn a_builder_counts_the_manager_it_takes_on() {
    town();
    read(|s| {
        let live = |s: &GameState, i: usize| s.cityJobs.iter().flatten().filter(|j| j.firmId.as_deref() == Some(s.rivals[i].id.as_str()) && j.orphaned != Some(true)).count();
        let (mut full, mut free) = (0, 0);
        for i in 0..s.rivals.len() {
            if s.rivals[i].failedM.is_some() || s.rivals[i].retiredM.is_some() || s.rivals[i].devTeam.is_none() { continue; }
            let n = live(s, i);
            let more = firmbills::hire_yr(s, &s.rivals[i]);
            // a fourth job takes a second manager: the third is run by the first
            if n % 3 == 0 { assert!((more - 12.0 * firmbills::dev_team_cost_monthly(s, 1.0)).abs() <= 12.0, "{n} jobs, {more}"); full += 1; }
            else { assert_eq!(more, 0.0, "{n} jobs"); free += 1; }
        }
        assert!(full > 0 && free > 0, "{full} would hire, {free} would not");
    });
}

/// Money a scheme on file needs is kept from every other purchase, whether or not the buyer would build there.
#[cfg_attr(test, test)]
fn a_scheme_on_file_keeps_its_money() {
    town();
    let (kept, none) = read(|s| lots::with_parcels(|p| Town::new(s, p).read(s, |lp, recs, _| {
        let (mut kept, mut none) = (0, 0);
        for r in s.rivals.iter().filter(|r| r.failedM.is_none() && r.retiredM.is_none()) {
            let on_file: Vec<&str> = s.cityPlans.iter().flatten().filter(|pl| pl.firmId.as_deref() == Some(r.id.as_str())).map(|pl| pl.bbl.as_str()).collect();
            let keep = room::build_keep(s, lp, recs, r, 0.0, "elsewhere");
            if on_file.is_empty() { assert_eq!(keep, 0.0, "{} keeps money for nothing", r.name); none += 1; continue; }
            if keep > 0.0 { kept += 1; }
            // (a scheme does not keep money from its own site)
            if let [only] = on_file[..] { assert_eq!(room::build_keep(s, lp, recs, r, 0.0, only), 0.0, "{}", r.name); }
        }
        (kept, none)
    })));
    assert!(kept > 0 && none > 0, "{kept} firms keep money for a scheme, {none} have none");
}

/// A founder signs for the site it set up to build on, the month it opens, unless another builder has it by then, or has
/// broken ground elsewhere since and left it a site it would no longer sign for. (A firm starts what it signed for between the
/// founding and the founder's own review: a shed site worth $1 a foot to build on in the morning was worth nothing after.) Or its first review found it a better one, which it signed
/// that month with the money: firmreview.rs takes the site that earns most on the firm's equity first. (One put $235K into a site
/// earning 1.78 on it, where its founding site earned 0.42, and had $49K left for a cheque of $218K.)
#[cfg_attr(test, test)]
fn a_founder_signs_for_its_site() {
    let (mut founded, mut signed, mut passed, mut better, mut left) = (0, 0, 0, 0, Vec::new());
    // three years from each of three points in the town's life, while it still grows and founders come
    let starts: [&[u8]; 3] = [include_bytes!("../regress/conserve-550991-m000.state.json.gz"), include_bytes!("../regress/conserve-550991-m012.state.json.gz"), include_bytes!("../regress/conserve-550991-m060.state.json.gz")];
    let mut from = 0.0;
    for month in 0..36 * starts.len() {
        if month % 36 == 0 { hold(starts[month / 36]); from = read(|s| s.month.0); }
        play();
        read(|s| for r in s.rivals.iter().filter(|r| r.bornM.0 == s.month.0 - 1.0 && r.bornM.0 > from) {
            let Some(site) = r.foundingSite.as_deref() else { continue };
            founded += 1;
            let on = s.cityPlans.iter().flatten().find(|pl| pl.bbl == site || pl.assemble.iter().flatten().any(|b| b == site));
            if on.is_some_and(|pl| pl.firmId.as_deref() == Some(r.id.as_str())) { signed += 1; continue; }
            if on.is_none() && s.cityPlans.iter().flatten().any(|pl| pl.firmId.as_deref() == Some(r.id.as_str()) && pl.decidedM.0 == r.bornM.0) { better += 1; continue; }
            let gone = on.is_some() || s.cityJobs.iter().flatten().any(|j| j.bbl == site) || s.holdings.get(site).is_some() || s.rivals.iter().any(|x| x.id != r.id && x.bbls.iter().any(|b| b == site));
            // (whether this firm would still sign there, on the test it set up on: it can only have changed its mind where ground broke
            // elsewhere this month, after it set up)
            let mk = land::market_of(&s.econ).unwrap();
            let begun = s.cityJobs.iter().flatten().any(|j| j.startM.0 == s.month.0);
            let pays = !begun || lots::with_parcels(|p| firmreview::would_sign(s, p, engine_rs::state::ADJACENCY.with(|a| a.borrow().clone()).as_deref(), &mk, streetread::equity_stretch(&mut s.clone()), r, site)).is_some();
            if !gone && !pays { passed += 1; }
            if !gone && pays { left.push(format!("{} at month {} left {site}, with {:.0}: {:?}", r.id, r.bornM.0, r.cash.0, s.cityPlans.iter().flatten().filter(|pl| pl.firmId.as_deref() == Some(r.id.as_str())).map(|pl| pl.bbl.as_str()).collect::<Vec<_>>())); }
        });
    }
    println!("{signed} of {founded} signed, {passed} turned the site down once ground broke elsewhere, {better} signed for a better one");
    assert!(founded >= 3 && signed > 0, "{signed} of {founded} signed");
    assert!(better * 4 <= founded, "{better} of {founded} left the site they set up on for another");
    assert!(left.is_empty(), "{signed} of {founded} signed, and these left a site nobody else had: {left:#?}");
}

/// Two builders are not the same builder: each borrows what it was set up to borrow and builds the product it was founded on, and
/// its crews' saving is on the finish they know.
#[cfg_attr(test, test)]
fn builders_have_ways_of_their_own() {
    let starts: [&[u8]; 2] = [include_bytes!("../regress/conserve-550991-m000.state.json.gz"), include_bytes!("../regress/conserve-550991-m060.state.json.gz")];
    let (mut debts, mut finishes, mut jobs, mut strays) = (Vec::new(), Vec::new(), 0, Vec::new());
    let note = |v: &mut Vec<i64>, x: f64| { let x = (1000.0 * x).round() as i64; if !v.contains(&x) { v.push(x); } };
    for saved in starts {
        hold(saved);
        for _ in 0..60 {
            play();
            read(|s| for r in s.rivals.iter().filter(|r| r.builderProf.is_some()) {
                let m = mind::mind_of(s, r);
                let Some(spec) = m.edge.spec else { continue };
                note(&mut debts, r.targetLtv.0);
                note(&mut finishes, spec.0);
                for j in s.cityJobs.iter().flatten().filter(|j| j.firmId.as_deref() == Some(r.id.as_str()) && j.startM.0 == s.month.0 - 1.0) {
                    jobs += 1;
                    // (the commitment is written with 12% over: groundbreak.rs)
                    let lent = j.commitment.map_or(0.0, |v| v.0) / 1.12 / j.cost.map_or(1.0, |v| v.0);
                    if lent > r.targetLtv.0 + 0.011 { strays.push(format!("{} borrowed {lent:.3} of its job, over its {:.3}", r.id, r.targetLtv.0)); }
                    let use_ = if j.r#use == "mixed" { "multifamily" } else { j.r#use.as_str() };
                    if r.classes.as_ref().is_some_and(|c| !c.iter().any(|k| k.as_str() == use_)) { strays.push(format!("{} builds {use_}, outside {:?}", r.id, r.classes)); }
                }
            });
        }
    }
    println!("{jobs} jobs; debts {debts:?}, finishes {finishes:?}");
    assert!(strays.is_empty(), "{strays:#?}");
    assert!(jobs >= 2 && debts.len() >= 3, "{jobs} jobs, debts {debts:?}");
}

/// Two institutions of one kind are not the same: each asks its own return for a building under Class A and keeps what it buys
/// for its own number of years, and the one that keeps it longest pays the most for the same building.
#[cfg_attr(test, test)]
fn a_long_view_pays_more() {
    town();
    read(|s| {
        let (mut asks, mut years) = (Vec::new(), Vec::new());
        for k in ["pension_sma", "cross_border", "family_office", "reit_listed"] {
            let Some(r) = s.rivals.iter().find(|r| mind::mind_of(s, r).capital.as_str() == k) else { continue };
            for i in 0..12 {
                let mut r = r.clone();
                r.id = format!("t{i}"); r.mind = None;
                let m = mind::found_mind(s, &r);
                assert_eq!(m.capital.as_str(), k);
                years.push(mind::keeps_yr(&m));
                if k != "family_office" { asks.push(firmplans::off_grade(k, m.r#box.grade.map(|g| g.0), "office", 10.0)); }
            }
        }
        let spread = |v: &[f64]| v.iter().fold(f64::NEG_INFINITY, |a, b| a.max(*b)) - v.iter().fold(f64::INFINITY, |a, b| a.min(*b));
        println!("years kept {years:?}, asked under Class A {asks:?}");
        assert!(years.len() >= 24 && spread(&years) >= 10.0, "{years:?}");
        assert!(spread(&asks) > 0.0, "{asks:?}");
        let i = s.rivals.iter().position(|r| { let m = mind::mind_of(s, r); r.failedM.is_none() && m.r#box.classes.val().is_none() && matches!(m.holdYears, Nullable::Null) && !r.bbls.is_empty() }).unwrap();
        let of = |keeps: f64| { let mut r = s.rivals[i].clone(); let mut m = (*mind::mind_of(s, &r)).clone(); m.r#box.keeps = Some(JsNum(keeps)); r.mind = Some(m); r };
        let (short, long) = (of(4.0), of(19.0));
        let (mut n, mut gain) = (0, 0.0);
        lots::with_parcels(|p| Town::new(s, p).read(s, |lp, recs, _| {
            for (b, _) in p.0.iter().step_by(5) {
                let Some(rec) = recs(b).filter(|r| r.bldgArea.0 > 0.0 && r.class != AssetClass::Land && s.holdings.get(&r.bbl).is_none()) else { continue };
                let v = tape::market_appraisal_as(s, lp, &rec, b, None);
                let Some(view) = dealview::deal_view(s, lp, &rec, b, v, None, None, false, false, false, false) else { continue };
                let at = |r: &Rival| firmplans::plan_values(s, r, &rec, Some(&view), &firmplans::PlanOpts::default(), true, None).into_iter().find(|x| x.plan == "hold").map(|x| x.value);
                let (Some(a), Some(z)) = (at(&short), at(&long)) else { continue };
                assert!(z > a, "{b}: {z:.0} to the long owner, {a:.0} to the short one");
                n += 1; gain += z / a - 1.0;
            }
        }));
        println!("{n} buildings, {:.2}% more on average", 100.0 * gain / n as f64);
        assert!(n > 10);
    });
}

#[cfg(not(test))]
fn main() {}
