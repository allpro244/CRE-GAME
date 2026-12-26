//! A COMPANY WITH MORE SPACE THAN IT NEEDS LETS SOME OF IT ON (month/streetmonth.rs `offer_sublets`), and shops' and sheds' good and bad
//! years last as offices' do (month/tenant.rs FIRM_Z_RHO). Why: FINDINGS_SHOCKS.md, "Tenants in bad years".
#![cfg(feature = "typed-state")]

use engine_rs::month::with_held;
use engine_rs::state::types::{GameState, Tenant};
use std::collections::HashMap;
use std::io::Read;

fn town() {
    let inflate = |data: &[u8]| { let mut s = String::new(); flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap(); s };
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn month() {
    let run: serde_json::Value = serde_json::from_str(&engine_rs::month_run_held(r#"{"prologue":true}"#, 0)).unwrap();
    assert!(run["at"].is_null());
}
fn use_of(t: &Tenant) -> &'static str { t.r#use.map_or("office", |u| u.as_str()) }
type Rolls = HashMap<(String, u64), Tenant>;
fn rolls(s: &GameState) -> Rolls {
    s.econ.streetRolls.as_ref().unwrap().0.iter().flat_map(|(b, r)| r.t.iter().filter_map(move |t| Some(((b.clone(), t.fid?.0 as u64), t.clone())))).collect()
}

#[test]
fn spare_space_is_let_on_and_the_landlord_is_paid_as_before() {
    town();
    let (mut let_on, mut under, mut offered) = (0, 0.0, 0.0);
    for _ in 0..60 {
        let was = look(|s| rolls(s));
        month();
        let (m, now, on) = look(|s| (s.month.0, rolls(s), s.econ.streetSpace.as_ref().unwrap().get("office").unwrap().onOffer.unwrap().0));
        offered += on / 60.0;
        for ((bbl, id), t) in &now {
            let Some(old) = was.get(&(bbl.clone(), *id)).filter(|o| o.endM == t.endM && t.sf.0 < o.sf.0) else { continue };
            // the newcomers in its space: here since this month, to the day its own lease ends
            let new: Vec<&Tenant> = now.iter().filter(|((b, i), x)| b == bbl && use_of(x) == use_of(t) && x.startM.0 == m && x.endM == t.endM && !was.contains_key(&(b.clone(), *i))).map(|x| x.1).collect();
            assert!(use_of(t) != "retail", "a shop is one room and is not divided");
            let feet: f64 = new.iter().map(|x| x.sf.0).sum();
            assert_eq!(feet, old.sf.0 - t.sf.0, "{} gave up {} feet in mid lease and {feet} were let on", t.name, old.sf.0 - t.sf.0);
            let rent = |t: &Tenant| t.rentPsf.0 * t.sf.0;
            let paid: f64 = rent(t) + new.iter().map(|x| rent(x)).sum::<f64>();
            // (its own rent may step up this month as its lease says)
            assert!(paid >= rent(old) - 0.01 * t.sf.0 - 1.0, "the landlord had {:.0} a year and now has {paid:.0}", rent(old));
            let_on += 1;
            under += new.iter().map(|x| rent(x)).sum::<f64>() / feet / old.rentPsf.0;
        }
    }
    println!("{let_on} sublets in five years, at {:.0}% of the first tenant's rent; {offered:.0} feet of offices on offer on average", 100.0 * under / let_on as f64);
    assert!(let_on >= 5, "{let_on} sublets in five years");
}

/// Of US workplaces with 20 to 99 people that stay open, shops cut 8.7% of their jobs in a year and sheds 8.2%, offices 9.9% (Census Bureau, Business Dynamics
/// Statistics 2023, 2000 to 2019: https://www2.census.gov/programs-surveys/bds/tables/time-series/2023/bds2023_sec_iez.csv, sectors 44 to 45 and 72, 31 to 33,
/// 42 and 48 to 49, 51 to 55). Shops cut 4.8% here and sheds 6.1%: their bad years were over too soon, and staff followed 70% of them.
#[test]
fn shops_and_sheds_cut_jobs_as_in_life() {
    town();
    let mut by: HashMap<&str, (f64, f64)> = HashMap::new();
    for _ in 0..8 {
        let was = look(|s| rolls(s));
        for _ in 0..12 { month(); }
        let now = look(|s| rolls(s));
        for (k, a) in &was {
            let Some(b) = now.get(k) else { continue };
            let (x, y) = (engine_rs::month::tenantmkt::tenant_heads(a), engine_rs::month::tenantmkt::tenant_heads(b));
            if !(20.0..100.0).contains(&x) { continue; }
            let o = by.entry(use_of(a)).or_default();
            o.0 += (x - y).max(0.0); o.1 += (x + y) / 2.0;
        }
    }
    let cut = |k: &str| 100.0 * by[k].0 / by[k].1;
    let (shops, sheds) = (cut("retail"), cut("industrial"));
    println!("jobs cut in a year by firms of 20 to 99 that stay: shops {shops:.1}%, sheds {sheds:.1}%, offices {:.1}%", cut("office"));
    assert!((5.5..=12.0).contains(&shops) && (6.0..=13.0).contains(&sheds), "shops {shops:.1}%, sheds {sheds:.1}%");
}
