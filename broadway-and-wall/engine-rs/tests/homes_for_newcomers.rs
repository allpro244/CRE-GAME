//! A TOWN THAT GROWS HOUSES AND HIRES ITS NEWCOMERS, AND FLATS' RENTS KEEP UP WITH PRICES (FINDINGS_SHOCKS.md, faults 4, 6,
//! 7 and 10). Each on a kept town that is changed in one thing only.
#![cfg(feature = "typed-state")]

use engine_rs::month::with_held;
use engine_rs::state::types::GameState;
use engine_rs::state::JsNum;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn town() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn live(months: usize) {
    for _ in 0..months {
        let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(r.starts_with("{\"at\":null"), "the runner stops: {}", &r[..r.len().min(200)]);
        look(|s| s.gameOver = engine_rs::state::Nullable::Null);
    }
}

/// Of the households that would rent across the water: by how they live (3 rents there, 2 with others for want of a home),
/// their number and what they could pay, out of 30% of their pay.
fn offers(s: &GameState) -> Vec<(f64, f64, f64)> {
    let r = s.households.as_ref().unwrap();
    let a = r.a.as_ref().unwrap();
    let works = |x: f64| x >= 0.0 || x < -16.0 || x == -3.0 || x == -4.0;
    (0..r.n.0 as usize).filter_map(|i| {
        let pay = [(&a.emp1, &a.wage1), (&a.emp2, &a.wage2)].iter().map(|(e, w)| if works(e.get(i)) { w.get(i) } else { 0.0 }).sum::<f64>();
        let t = a.ten.get(i);
        (pay > 0.0 && (t == 3.0 || (t == 2.0 && a.disp.get(i) == 1.0))).then(|| (t, a.wt.get(i), 0.3 * pay / 12.0))
    }).collect()
}

#[cfg_attr(test, test)]
fn a_home_goes_to_who_offers_most_not_to_who_came_first() {
    town();
    live(3);
    let (kept_out, poorer) = look(|s| {
        let l = offers(s);
        let renters: f64 = l.iter().filter(|x| x.0 == 3.0).map(|x| x.1).sum();
        // the middle renter's offer
        let mut by: Vec<_> = l.iter().filter(|x| x.0 == 3.0).copied().collect();
        by.sort_by(|p, q| p.2.total_cmp(&q.2));
        let (mut t, mut mid) = (0.0, 0.0);
        for x in &by { t += x.1; if t >= renters / 2.0 { mid = x.2; break; } }
        (l.iter().filter(|x| x.0 == 2.0 && x.2 > mid).map(|x| x.1).sum::<f64>() / renters, mid)
    });
    println!("doubled up while offering more than the middle renter's ${poorer:.0}: {:.1}% of the renters' number", 100.0 * kept_out);
    assert!(kept_out < 0.03, "{:.1}% as many households as rent there offer more than the middle renter and live with others for want of a home", 100.0 * kept_out);
}

#[cfg_attr(test, test)]
fn a_bigger_workforce_wins_the_orders_to_employ_it() {
    let orders = |grown: f64| {
        town();
        live(1);
        look(|s| { let e = s.economy.as_mut().unwrap(); let was = e.lf0.expect("the workforce the town opened with").0; e.lf0 = Some(JsNum(was / grown)); });
        live(24);
        look(|s| s.economy.as_ref().unwrap().xoTot.as_ref().unwrap().iter().map(|x| x.0).sum::<f64>())
    };
    let (same, grown) = (orders(1.0), orders(1.28));
    println!("orders won after two years: {:+.1}% in the town whose workforce had grown by 28%", 100.0 * (grown / same - 1.0));
    assert!(grown > 1.08 * same, "28% more workers win {:+.1}% more orders in two years", 100.0 * (grown / same - 1.0));
}

#[cfg_attr(test, test)]
fn twice_the_nations_unemployment_costs_a_tenth_of_the_log_of_two() {
    let gap = engine_rs::month::economy::pay_slack(0.10, 0.05);
    assert!((gap + 0.1 * 2f64.ln()).abs() < 1e-12, "{gap}");
    // the same town, whose employers look for more people than they did: the same number are out of work, so pay is the same.
    // It used to answer the openings as well, on top of what the unemployment they go with costs
    let pay = |wanted: f64| {
        town();
        live(1);
        look(|s| for x in s.economy.as_mut().unwrap().emp.as_mut().unwrap() { x.0 *= wanted; });
        live(1);
        look(|s| { let p = s.economy.as_ref().unwrap().posted.as_ref().unwrap(); (p.wage.0, p.openings.0, p.unemp.0) })
    };
    let ((w0, o0, u0), (w1, o1, u1)) = (pay(1.0), pay(1.15));
    println!("openings {o0:.0} and {o1:.0}, out of work {:.2}% and {:.2}%, pay {:+.3}%", 100.0 * u0, 100.0 * u1, 100.0 * (w1 / w0 - 1.0));
    assert!(o1 > 1.5 * o0 && (u1 / u0 - 1.0).abs() < 0.15, "the openings were to grow and the unemployment to stand");
    assert!((w1 / w0 - 1.0).abs() < 0.002, "pay moves {:+.2}% in a month for openings alone", 100.0 * (w1 / w0 - 1.0));
}

#[cfg_attr(test, test)]
fn fewer_new_homes_do_not_make_every_home_dearer() {
    // how many want a flat in town, and what the newest homes across the water let for
    let month = |aged: f64| {
        town();
        live(1);
        look(|s| {
            // years without building: this part of the newest homes has aged into the next
            let mk = s.households.as_mut().unwrap().mk.as_mut().unwrap();
            let aged = aged * mk.homes.0;
            mk.homes = JsNum(mk.homes.0 - aged);
            let h = mk.hB.as_mut().unwrap();
            h[0] = JsNum(h[0].0 + aged);
        });
        live(1);
        look(|s| { let r = s.households.as_ref().unwrap(); (r.islandWant.unwrap().0, r.mainRent.0) })
    };
    let ((want0, new0), (want1, new1)) = (month(0.0), month(0.9));
    println!("nine in ten of the newest homes aged: the rest let for {:+.1}%, and {:+.1}% as many want a flat in town", 100.0 * (new1 / new0 - 1.0), 100.0 * (want1 / want0 - 1.0));
    assert!(new1 > 1.3 * new0, "the newest homes were to grow scarce");
    assert!(want1 < 1.1 * want0, "{:.0}% more want a flat in town for want of new homes elsewhere", 100.0 * (want1 / want0 - 1.0));
}

#[cfg_attr(test, test)]
fn flats_rents_keep_up_with_prices() {
    let year = |infl: f64| {
        town();
        // last year's prices were lower by `infl`, and the rest of the town is the same
        look(|s| { let n = s.econ.history.len(); let now = s.econ.cpiXS.unwrap().0; for h in &mut s.econ.history[n.saturating_sub(13)..] { h.cpiXS = Some(JsNum(now / (1.0 + infl))); } });
        live(1);
        look(|s| s.econ.rentIdx.get("multifamily").unwrap().0)
    };
    let (still, up) = (year(0.0), year(0.24));
    println!("a month's flats' rent, with prices up 24% in a year over prices that stood still: {:+.2}%", 100.0 * (up / still - 1.0));
    assert!((up / still - 1.02).abs() < 0.004, "a month of 24% a year moves flats' rents {:+.2}%", 100.0 * (up / still - 1.0));
}

#[cfg(not(test))]
fn main() {
    a_home_goes_to_who_offers_most_not_to_who_came_first();
    a_bigger_workforce_wins_the_orders_to_employ_it();
    twice_the_nations_unemployment_costs_a_tenth_of_the_log_of_two();
    fewer_new_homes_do_not_make_every_home_dearer();
    flats_rents_keep_up_with_prices();
}
