//! What dear money and a lost employer do to jobs. Three points on the policy rate, held for two years, cost the nation what
//! they do in the Federal Reserve's own model (month/nation.rs spend_nation). A trade advertises the jobs its orders need, and
//! the orders of an employer that closes are lost to the town for years (month/households.rs read_demand, month/economy.rs tender_orders).
#![cfg(feature = "typed-state")]

use engine_rs::month::{nation, with_held};
use engine_rs::state::{types::GameState, JsNum};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn hold() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
}
fn month() {
    let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
    assert!(r.starts_with("{\"at\":null"), "the runner stops: {}", &r[..r.len().min(200)]);
    look(|s| s.gameOver = engine_rs::state::Nullable::Null);
}

/// The nation alone, one month, its policy rate held at `at` or more if that is given: unemployment, output and the policy rate.
fn nation_month(s: &mut GameState, at: Option<f64>) -> [f64; 3] {
    s.month = JsNum(s.month.0 + 1.0);
    s.news.clear();
    s.alerts = None;
    let n = s.econ.nat.as_mut().unwrap();
    if let Some(f) = at { n.policy = JsNum(n.policy.0.max(f)); }
    n.policyHold = at.map(|f| serde_json::from_value(serde_json::json!({ "lo": f })).unwrap());
    nation::tick_nation(s);
    let n = s.econ.nat.as_ref().unwrap();
    [n.unemp.0, n.gap.unwrap().0, n.policy.0]
}
#[cfg_attr(test, test)]
fn three_points_on_the_policy_rate_cost_what_they_do_in_life() {
    hold();
    let base = look(|s| s.clone());
    const NATIONS: usize = 40;
    let mut by = vec![[0.0; 2]; 60];
    for k in 0..NATIONS {
        let mut s = base.clone();
        (s.econ.panic, s.econ.natSw) = (None, None);
        (s.seed, s.streams) = (JsNum(1000.0 + k as f64), Some(Default::default()));
        for _ in 0..240 { nation_month(&mut s, None); }
        let mut dear = s.clone();
        let mut twin = s.econ.nat.as_ref().unwrap().policy.0;
        for (m, by) in by.iter_mut().enumerate() {
            let b = nation_month(&mut dear, (m < 24).then_some(twin + 3.0));
            let a = nation_month(&mut s, None);
            twin = a[2];
            for j in 0..2 { by[j] += 100.0 * (b[j] - a[j]) / NATIONS as f64; }
        }
    }
    let most = by.iter().map(|x| x[0]).fold(0.0, f64::max);
    println!("output {:.1} and {:.1}% lower after one year and two, unemployment {most:.1} points up at the worst and {:.1} after five years", -by[11][1], -by[23][1], by[59][0]);
    // one point held costs 0.6 and 1.7% of output (Reifschneider, Tetlow and Williams 1999, table 3). Three cost 3.8 and 8.7 here
    assert!((-3.0..=-1.2).contains(&by[11][1]), "output after a year: {:.1}%", by[11][1]);
    assert!((-6.5..=-3.7).contains(&by[23][1]), "output after two years: {:.1}%", by[23][1]);
    // 0.4 to 1.6 points for each (Coibion 2012). It was 2.8: 8.5 in all
    assert!(most > 1.5 && most < 6.5, "unemployment {most:.1} points up");
}

#[cfg_attr(test, test)]
fn a_trade_advertises_the_jobs_its_orders_need() {
    hold();
    let mut over = 0.0;
    for _ in 0..12 {
        month();
        look(|s| {
            let e = s.economy.as_ref().unwrap();
            let on = engine_rs::month::economy::register_payroll(s).unwrap().1;
            let (need, floor) = (e.emp.as_ref().unwrap(), &e.cur.as_ref().unwrap().heads);
            for (i, left) in s.households.as_ref().unwrap().vacLeft.as_ref().unwrap().iter().enumerate() {
                over += f64::max(0.0, floor[i].0 - need[i].0);
                assert!(left.0 <= f64::max(0.0, need[i].0 - on[i]) + 1.0, "trade {i} employs {:.0}, has orders for {:.0} and still advertises {:.0} jobs", on[i], need[i].0, left.0);
            }
        });
    }
    assert!(over > 100.0, "no trade had more floor than orders: this says nothing");
}

#[cfg_attr(test, test)]
fn a_closed_employers_orders_stay_lost() {
    // the town's largest firm goes, and every other firm stays as it is
    let run = |shut: bool| {
        hold();
        month();
        let (id, ind, share) = look(|s| {
            let e = s.economy.as_ref().unwrap();
            let n = (0..e.L.slot.n.0 as usize).filter(|n| e.f.id.get(*n) >= 0.0).max_by(|a, b| e.f.xo.get(*a).total_cmp(&e.f.xo.get(*b))).unwrap();
            let ind = e.f.ind.get(n) as usize;
            (e.f.id.get(n), ind, e.f.hc.get(n) / e.cur.as_ref().unwrap().heads[ind].0)
        });
        if shut { look(|s| for r in s.econ.streetRolls.as_mut().unwrap().0.iter_mut() { r.1.t.retain(|t| t.fid.is_none_or(|f| f.0 != id)); }); }
        let at = |m: usize| { for _ in 0..m { month(); } look(|s| { let e = s.economy.as_ref().unwrap(); (e.bidders.as_ref().unwrap()[ind].0, e.xoTot.as_ref().unwrap()[ind].0) }) };
        (share, at(2), at(10), at(24))
    };
    let ((share, _, a1, a3), (_, b0, b1, b3)) = (run(false), run(true));
    println!("{:.0}% of its trade: bidders {:.2}, {:.2} and {:.2}, orders {:.2} and {:.2} of the town that kept it", 100.0 * share, b0.0, b1.0, b3.0, b1.1 / a1.1, b3.1 / a3.1);
    assert!(share > 0.05, "too small a firm to say anything");
    assert!(b0.0 < 1.0 - 0.7 * share, "the bidders left: {:.2}", b0.0);
    assert!(b1.1 / a1.1 < 1.0 - 0.4 * share, "a year on its trade has {:.2} of the orders", b1.1 / a1.1);
}

#[cfg(not(test))]
fn main() {
    three_points_on_the_policy_rate_cost_what_they_do_in_life();
    a_trade_advertises_the_jobs_its_orders_need();
    a_closed_employers_orders_stay_lost();
}
