//! WHAT HEIGHT COSTS HOLDS A BUILDING DOWN. Each added floor must cost more than the last, and the quick search for the best
//! height must find what trying every floor finds, on real lots, at today's rents and at two and three times them.
#![cfg(feature = "typed-state")]

use engine_rs::land::{self, market::{Rents, MULTIFAMILY, OFFICE}, value as v, Ctx};
use engine_rs::month::{self, land as mland, lots};
use std::io::Read;

fn gz(name: &str) -> String {
    let p = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("regress").join(name);
    let mut s = String::new();
    flate2::read::GzDecoder::new(std::fs::File::open(p).unwrap()).read_to_string(&mut s).unwrap();
    s
}

#[test]
fn each_added_floor_costs_more_than_the_last() {
    for u in [OFFICE, MULTIFAMILY] {
        // the whole building's cost at a plate of 10,000 sf on a wide lot, from the last frame change up
        let total = |f: f64| 10_000.0 * f * (v::use_cost_psf(u, f, 10_000.0, 10_000.0 * f) + v::slender_steel_psf(10_000.0, f, 100.0, 100.0));
        let per_let = |f: f64| total(f) / (10_000.0 * f * v::new_net_share(10_000.0, f, if u == MULTIFAMILY { 1.0 } else { 0.0 }));
        let mut last = 0.0;
        for f in 9..=150 {
            let add = total(f as f64) - total(f as f64 - 1.0);
            assert!(add > last, "use {u}: floor {f} costs {add:.0}, the one below it {last:.0}");
            assert!(per_let(f as f64) > per_let(f as f64 - 1.0), "use {u}: a let foot is cheaper at {f} floors than one floor lower");
            last = add;
        }
    }
}

#[test]
fn a_wider_building_and_a_second_warehouse_floor_cost_what_they_cost_in_life() {
    use engine_rs::land::market::{INDUSTRIAL, RETAIL};
    let close = |got: f64, want: f64, by: f64, what: &str| assert!((got - want).abs() <= by, "{what}: {got:.3}, not {want}");
    // the middle building of its kind is what HARD_COST_PSF is the price of, whatever its height
    for (u, f, plate) in [(OFFICE, 4.0, 10_000.0), (MULTIFAMILY, 8.0, 10_000.0), (RETAIL, 1.0, 4_000.0), (INDUSTRIAL, 1.0, 20_000.0)] {
        assert_eq!(v::use_cost_psf(u, f, plate, plate * f), v::HARD_COST_PSF[u]);
    }
    // RSMeans 2024: its middle store, 22,000 sf, is $210 a foot
    close(v::use_cost_psf(RETAIL, 1.0, 22_000.0, 22_000.0), 210.0, 3.0, "a 22,000 sf store");
    // three and a half times the usual width is 4% to 11% cheaper a foot, and it does not matter how many floors that is
    for u in [OFFICE, RETAIL, MULTIFAMILY, INDUSTRIAL] { close(v::size_cost(u, 3.5 * v::TYPICAL_PLATE_SF[u]), 0.92, 0.04, "3.5 times as wide"); }
    // a warehouse on two floors against the same area on one, at the assessors' manuals' sizes
    for (sf, want) in [(5_000.0, 1.35), (10_000.0, 1.21), (50_000.0, 1.10)] {
        close(v::use_cost_psf(INDUSTRIAL, 2.0, sf / 2.0, sf) / v::use_cost_psf(INDUSTRIAL, 1.0, sf, sf), want, 0.03, "a second warehouse floor");
    }
}

#[test]
fn the_quick_search_finds_what_every_floor_finds() {
    engine_rs::state::load_parcels(&gz("town0.parcels-6a0d2a4c.json.gz")).unwrap();
    // (the size where the bid stops climbing moves with the town's builders: 78,000 sf at month 12, 52,000 at 60, none to speak of at 239)
    for save in ["m012", "m060", "m120", "m239"] { quick_search_against_every_floor(save); }
}
fn quick_search_against_every_floor(save: &str) {
    month::hold_state(serde_json::from_str(&gz(&format!("conserve-550991-{save}.state.json.gz"))).unwrap());
    let (mut n, mut off, mut worst, mut tries, mut tall) = (0, 0, 0.0f64, 0usize, 0.0f64);
    month::with_held(|s| {
        let mk = mland::market_of(&s.econ).unwrap();
        lots::with_parcels(|p| for (i, (_, rec)) in p.0.iter().enumerate() {
            if i % 5 != 0 || rec.lotArea.0 < 1_500.0 { continue; }
            let Some(r0) = mland::rec_of(rec, &s.econ) else { continue };
            for rents in [1.0, 2.0, 3.0] {
                let r = r0.clone();
                let cx = Ctx { m: &mk, own: Rents::of(&mk), uw: v::underwriting_rents(&mk, rents), plain: false, lead_m: v::PLAN_LEAD_M };
                let lot = r.lot_area;
                let worth = |s: &land::Scheme| land::pro_forma(&r, &cx, s).filter(|p| p.exit_yield_pct > 0.0).map(|p| (p.stab_noi / (p.exit_yield_pct / 100.0) / (1.0 + v::DEV_MARGIN) - p.non_land_basis - p.lease_up_forgone) / (1.0 + p.land_carry_rate));
                // the schemes the search tried, by use
                let mut found = [(f64::NEG_INFINITY, 0.0); 4];
                let mut env = [0.0; 4];
                land::residual_core_with(&r, &cx, &mut |s, _| if s.product.is_none() {
                    tries += 1; env[s.use_] = s.envelope_far;
                    if let Some(w) = worth(s) { if w > found[s.use_].0 { found[s.use_] = (w, s.floors); } }
                });
                for u in [OFFICE, MULTIFAMILY] {
                    let mut best = (f64::NEG_INFINITY, 0.0);
                    let mut f = 1.0;
                    while f <= v::floors_top(u, env[u]) {
                        let s = land::Scheme { use_: u, floors: f, coverage: v::coverage_at(u, env[u], f), envelope_far: env[u], product: None, cost_mult: r.ground, lead_m: v::PLAN_LEAD_M };
                        if let Some(w) = worth(&s) { if w > best.0 { best = (w, f); } }
                        f += 1.0;
                    }
                    if !(best.0 > 0.0) { continue; }
                    n += 1; tall = tall.max(best.1);
                    let gap = (best.0 - found[u].0) / lot;
                    if gap > 0.01 * best.0 / lot { off += 1; println!("lot {i} use {u} rents x{rents}: {} floors {:.0} a foot, every floor {} {:.0}", found[u].1, found[u].0 / lot, best.1, best.0 / lot); }
                    worst = worst.max(gap / (best.0 / lot));
                }
            }
        });
        Ok(())
    }).unwrap();
    println!("{save}: {n} paying searches, tallest {tall}, {off} more than 1% short, worst {:.2}%, {tries} tries", worst * 100.0);
    assert!(n > 200, "{save}: only {n} searches paid: the test has nothing to hold");
    assert!(off * 100 <= n && worst < 0.05, "{save}: {off} of {n} searches missed the best height by over 1%, worst {:.1}%", worst * 100.0);
}
