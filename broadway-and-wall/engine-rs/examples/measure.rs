// measure parcels.json adjacency.json size seed years
use engine_rs::month::{with_held, lots, land, value};
use engine_rs::state::types::*;
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let rd = |p: &str| std::fs::read_to_string(p).unwrap();
    let text = rd(&a[1]); engine_rs::parcels_load(&text); engine_rs::adjacency_load(&rd(&a[2]));
    let n = serde_json::from_str::<serde_json::Value>(&text).unwrap().as_object().unwrap().len();
    let (size, seed, years) = (&a[3], &a[4], a[5].parse::<usize>().unwrap());
    let made = engine_rs::creation_json("newGame", &format!("[{seed},5000000,{{}},{{\"citySize\":\"{size}\",\"cityLots\":{n}}},true]"), "null");
    let st: String = serde_json::from_str(made.split_once('\u{1}').expect(&made).1).unwrap();
    let o = engine_rs::creation_json("firstListings", "[]", &st); assert!(!o.starts_with("error"), "{o}");
    let h = engine_rs::state_hold(o.split_once('\u{1}').unwrap().0); assert!(h.is_empty(), "{h}");
    let (mut sales, mut forced, mut lots_sold, mut late, mut fail) = (0.0, 0.0, 0.0, 0.0, 0.0);
    let (mut psf, mut caps): (Vec<f64>, Vec<f64>) = (vec![], vec![]);
    let (mut lv, mut rent, mut px_y) = (vec![], vec![], vec![]);
    let t0 = std::time::Instant::now();
    for m in 0..=years * 12 {
        if m > 0 { let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0); assert!(!r.starts_with("error"), "{r}"); }
        with_held(|s| {
            let now = s.month.0; let ci = s.econ.costIdx.0;
            if m > 0 { for c in s.comps.iter().flatten().filter(|c| c.m.0 == now) {
                if c.cls == "land" { lots_sold += 1.0; continue; }
                sales += 1.0; if c.distress == Some(true) || c.forced == Some(true) { forced += 1.0; }
                psf.push(c.psf.0 / ci); if c.capRate.0 > 0.0 && c.capRate.0 < 30.0 { caps.push(c.capRate.0); }
            } }
            if m > 0 {
                let c: Vec<f64> = s.cityLoans.iter().flat_map(|l| l.0.iter()).map(|(_, l)| (l.arrearsMs.map_or(0.0, |v| v.0) > 0.0) as u8 as f64).chain(s.streetLoans.iter().flat_map(|l| l.0.iter()).map(|(_, l)| (l.arrearsMs.0 > 0.0) as u8 as f64)).collect();
                late += c.iter().sum::<f64>() / (c.len().max(1) as f64);
                fail += s.rivals.iter().filter(|r| r.failedM.is_some_and(|x| x.0 == now) && !matches!(r.endReason, Some(RivalEndReason::Absorbed) | Some(RivalEndReason::TakenPrivate) | Some(RivalEndReason::Retired))).count() as f64;
            }
            if m <= 12 || m % 12 == 0 {
                lots::with_parcels(|p| {
                    let mk = land::market_of(&s.econ); let lp = value::LandPx::new(&s.econ, mk.as_ref());
                    let mut sn = lots::TownSnap::new(s, p); let (mut v, mut ar) = (0.0, 0.0);
                    for (b, _) in p.0.iter() { if let Some(r) = lots::resolve_rec(p, s, &mut sn, b) { if r.class == AssetClass::Land || !(r.bldgArea.0 > 0.0) { v += lp.value(&r); ar += r.lotArea.0; } } }
                    lv.push(v / ar / ci);
                    if m <= 12 { println!("  open m{m} land {:.2} idx {:.4}", v / ar, s.econ.landIdx.0); }
                });
                let mut x = 0.0; for (k, v) in s.econ.rentIdx.0.iter() { let _ = k; x += v.0; } rent.push(x / 4.0 / ci); px_y.push(m);
            }
            Ok(())
        }).unwrap();
    }
    let med = |v: &mut Vec<f64>| { v.sort_by(|a, b| a.total_cmp(b)); v.get(v.len() / 2).copied().unwrap_or(f64::NAN) };
    let mean = |v: &[f64]| v.iter().sum::<f64>() / v.len().max(1) as f64;
    let live = with_held(|s| Ok(s.rivals.iter().filter(|r| r.failedM.is_none()).count())).unwrap();
    println!("RESULT {size} {seed} sales {sales} forced {forced} lots {lots_sold} psf {:.2} cap {:.3} late {:.4} failed {fail} live {live} land {:.3} rent {:.4} secs {:.0}",
        med(&mut psf), med(&mut caps), late / (years * 12) as f64, mean(&lv[12..]), mean(&rent[12..]), t0.elapsed().as_secs_f64());
}
