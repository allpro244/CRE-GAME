//! WHOEVER LEAVES ONE TOWN ARRIVES IN ANOTHER, AND PEOPLE COME FROM ABROAD (`arrivals_m`, households.rs). A town that pays as
//! the nation does takes in as many households as it loses, and a few from abroad besides. It took in fewer, whatever it paid:
//! its renters left at the renters' rate and came at the average household's, and its jobless left and none came.
//! And a town wins no orders for its firms growing apart, as the nation's do (`tick_quality`, economy.rs).
#![cfg(feature = "typed-state")]

use engine_rs::month::with_held;
use engine_rs::state::types::GameState;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }

fn hold(saved: &[u8]) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(saved)), "");
}
fn month() {
    let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
    assert!(r.starts_with("{\"at\":null"), "the runner stops: {}", &r[..r.len().min(200)]);
    look(|s| s.gameOver = engine_rs::state::Nullable::Null);
}

/// How much better a household's pay does here than in the nation, as a mover reads it: what it buys, and the city's services.
fn pay(s: &GameState) -> f64 {
    let e = &s.econ;
    let v = |x: Option<engine_rs::state::JsNum>| x.map_or(1.0, |x| x.0);
    v(e.wageIdx) / v(e.natWageIdx) / (v(e.cpi) / v(e.natCpi)) * v(e.fiscalRel)
}
/// The town's unemployment over the nation's.
fn slack(s: &GameState) -> f64 { s.econ.unemployment.unwrap().0 - s.econ.nat.as_ref().unwrap().unemp.0 }

#[cfg_attr(test, test)]
fn a_town_like_the_nation_takes_in_as_many_as_it_loses_and_some_from_abroad() {
    hold(include_bytes!("../regress/conserve-550991-m060.state.json.gz"));
    let (mut net, mut went, mut homes, mut people) = (0.0, 0.0, 0.0, 0.0);
    const YEARS: f64 = 10.0;
    for _ in 0..(12.0 * YEARS) as usize {
        // what a mover reads is last month's figures
        let (k, u) = look(|s| (pay(s).powi(3), slack(s)));
        month();
        look(|s| {
            let l = engine_rs::month::economy::register_labour(s).unwrap();
            let f = &s.households.as_ref().unwrap().flow;
            homes = l.households; people = l.persons;
            // had pay and unemployment been the nation's
            net += f.arrived.unwrap().0 / k - f.left.unwrap().0 + 0.26 / 12.0 * u * homes; went += f.left.unwrap().0;
        });
    }
    let of = |x: f64| 1000.0 * x / homes / YEARS;
    println!("{people:.0} people; for each 1,000 households a year {:.1} left, and {:+.1} net would have come at the nation's pay and unemployment", of(went), of(net));
    // from abroad a town of this size takes 1 to 2 in 1,000 (Census 2011 to 2019), and who happens to leave in ten years is worth
    // about 1 either way. As it was, the town lost 3.9.
    assert!(of(net) > -1.5 && of(net) < 4.0, "a town that does as well as the nation gains {:.1} households in 1,000 a year from outside", of(net));
}

/// The same town beside a nation as slack as it is and beside one with three points fewer out of work, held near so for three
/// years: how many fewer come for each point. (Those who go are left out: by chance they are half as many again from month to month.)
#[cfg_attr(test, test)]
fn more_out_of_work_keeps_movers_away() {
    let come = |more: f64| {
        hold(include_bytes!("../regress/conserve-550991-m060.state.json.gz"));
        let (mut came, mut gap) = (0.0, 0.0);
        for _ in 0..36 {
            look(|s| s.econ.nat.as_mut().unwrap().unemp = engine_rs::state::JsNum(s.econ.unemployment.unwrap().0 - more));
            let k = look(|s| pay(s).powi(3));
            month();
            look(|s| {
                let homes = engine_rs::month::economy::register_labour(s).unwrap().households;
                came += 100.0 * s.households.as_ref().unwrap().flow.arrived.unwrap().0 / k / homes / 3.0;
                gap += 100.0 * slack(s) / 36.0;
            });
        }
        (came, gap)
    };
    let ((near, g0), (far, g1)) = (come(0.0), come(0.03));
    let each = (near - far) / (g1 - g0);
    println!("came, % of the households a year: {near:.2} with {g0:.1} points over the nation, {far:.2} with {g1:.1}: {each:.2} fewer a point");
    // 0.26 for each point, those who leave out of work a small part of it (House, Proebsting and Tesar 2025). It was 0.09
    assert!(g1 - g0 > 1.0, "the town was no slacker beside the one nation than beside the other");
    assert!(each > 0.17 && each < 0.35, "{each:.2}% of the households a year fewer for each point of unemployment");
}

#[cfg_attr(test, test)]
fn a_towns_average_firm_is_as_good_as_the_nations() {
    // twenty years on, when its firms are no longer alike
    hold(include_bytes!("../regress/conserve-550991-m239.state.json.gz"));
    month();
    let (mean, apart) = look(|s| {
        let e = s.economy.as_ref().unwrap();
        let (f, n) = (&e.f, e.L.slot.n.0 as usize);
        let heads: f64 = (0..n).map(|i| f.hc.get(i)).sum();
        // by heads: what a buyer gets for the same price, over the nation's average, and how far apart the firms are
        ((0..n).map(|i| f.hc.get(i) * f.q.get(i).exp()).sum::<f64>() / heads, (0..n).map(|i| f.hc.get(i) * f.q.get(i).powi(2)).sum::<f64>() / heads)
    });
    println!("the average firm's quality is {mean:.3} of the nation's; the firms are {:.2} apart", apart.sqrt());
    assert!(apart.sqrt() > 0.1, "the firms are all alike: this says nothing");
    assert!((mean - 1.0).abs() < 0.01, "the town's average firm counts as {mean:.3} of the nation's");
}
