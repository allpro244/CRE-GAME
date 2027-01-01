//! A building nobody touched is worth about what it was: what set its appraisal leaping once the land under it held still
//! (appraisals_hold_still.rs), and four figures beside it that were wrong in the same games (TODO.md, "Every screen looked at").
#![cfg(feature = "typed-state")]

use engine_rs::month::{appraise, balloon, dealview, firmend, holding, land, lots, orphans, playerloans, quote, streetmonth::DeskViews, value, with_held};
use engine_rs::state::types::{AssetClass, GameState, ParcelRecord};
use engine_rs::state::{JsMap, JsNum};
use serde_json::json;
use std::io::Read;

const DEED: &str = "1002870008";
fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
/// The saved town in its tenth year: one building of the player's, with a bank loan on it.
fn town(f: impl FnOnce(&mut GameState)) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| { f(s); Ok(()) }).unwrap();
}
fn standing(s: &GameState) -> Vec<ParcelRecord> {
    lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        p.0.iter().filter_map(|(b, _)| lots::resolve_rec(p, s, &mut snap, b)).filter(|r| r.class != AssetClass::Land && r.bldgArea.0 > 0.0 && r.lotArea.0 > 0.0).collect()
    })
}

/// 1 Broad St: a new block of flats was appraised at $1.7M full and at $5.1M the January one flat stood empty. Its lot is
/// priced off its neighbours' sales at more than any builder would pay for it.
#[test]
fn an_empty_flat_adds_nothing_to_a_new_building() {
    town(|s| {
        let s = &*s;
        let mk = land::market_of(&s.econ);
        let lp = value::LandPx::new(&s.econ, mk.as_ref());
        let mut read = 0;
        for mut rec in standing(s).into_iter().filter(|r| r.class == AssetClass::Multifamily && lots::uses_ref(r).len() == 1) {
            rec.yearBuilt = JsNum(2000.0 + s.month.0 / 12.0 - 1.0);
            // (as new: in a worn one an empty flat is done up and let for more while the let ones wait for their leases to end)
            let grade = "good";
            let mut h = appraise::conveyed_vessel(s, &rec, false, Some(grade));
            // (its tenants pay today's rent, so what is let and what is not are worth the same a foot)
            (h.delivered_m, h.tenants, h.res_rent_psf, h.cond_idx) = (Some(s.month.0 - 12.0), &[], None, Some(0.9));
            let mut worth = |occ: f64, rec: &ParcelRecord| { h.occ = Some(occ); appraise::holding_value(&lp, rec, &s.econ, &h, Some(s.month.0)) };
            let full = worth(1.0, &rec);
            // its lot at three times the building, on the comps; nothing to a builder
            let cpi = s.econ.cpi.map_or(1.0, |v| v.0);
            rec.landKept = Some((JsNum(3.0 * full / rec.lotArea.0 / cpi), rec.lotArea));
            rec.siteKept = Some((JsNum(0.0), rec.lotArea));
            let (full, part) = (worth(1.0, &rec), worth(0.8, &rec));
            assert!(part <= full * 1.001, "{}: ${full:.0} with every flat let, ${part:.0} with a fifth of them empty", rec.bbl);
            read += 1;
        }
        assert!(read > 20, "{read} blocks of flats");
    });
}

/// An address is read between the bands of its class, as its rent is: an office scoring 70 for its place does not yield six
/// points more than the one next door scoring 69.
#[test]
fn the_next_address_has_about_the_same_yield() {
    town(|s| {
        let office = standing(s).into_iter().find(|r| r.class == AssetClass::Office).unwrap();
        let n = |x: &[f64]| x.iter().map(|v| JsNum(*v)).collect::<Vec<_>>();
        // what one town's offices came to in month 58
        let bk = s.econ.bands.as_mut().unwrap().get_mut("office").unwrap();
        bk.stock = n(&[0.0, 0.0, 0.0, 0.0, 0.0, 156e3, 368e3, 476e3, 0.0, 0.0]);
        s.econ.locRisk.get_or_insert_with(JsMap::new).set("office", serde_json::from_value(json!({ "prem": [0, 0, 0, 0, 0, -1.55, -2.87, 2.74, 0, 0], "g": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] })).unwrap());
        let mk = land::market_of(&s.econ).unwrap();
        let _ = mk;
        let at = |demand: f64| { let mut r = office.clone(); r.demandScore = JsNum(demand); dealview::loc_risk_premium(&s.econ, &r, "office").0 };
        let reads: Vec<f64> = (0..=1000).map(|i| at(i as f64 / 10.0)).collect();
        let (lo, hi) = reads.iter().fold((9.0f64, -9.0f64), |a, x| (a.0.min(*x), a.1.max(*x)));
        let step = reads.windows(2).map(|w| (w[1] - w[0]).abs()).fold(0.0, f64::max);
        assert!(hi - lo > 1.0, "the places of this town all yield the same: {lo:.2} to {hi:.2}");
        assert!(step < 0.2, "a tenth of a point of place moves the yield {step:.2} points");
    });
}

/// How long a space has stood dark says nothing of how long it will: over 4 towns and 15 years, shops empty two years or more let in 9
/// months in the middle, as shops empty a month did, and the appraisal had them waiting 50 (LAND_VALUE_FINDINGS.md).
#[test]
fn how_long_space_has_stood_dark_is_no_part_of_its_value() {
    town(|s| {
        let m = s.month.0;
        let s = &*s;
        let mk = land::market_of(&s.econ);
        let lp = value::LandPx::new(&s.econ, mk.as_ref());
        let mut read = 0;
        for rec in standing(s).into_iter().filter(|r| r.class != AssetClass::Multifamily) {
            let mut worth = |since: f64| {
                let mut dark = JsMap::new();
                for u in lots::uses_ref(&rec) { dark.set(u, JsNum(since)); }
                let mut h = appraise::conveyed_vessel(s, &rec, false, None);
                (h.tenants, h.occ, h.vac) = (&[], None, Some(&dark));
                let p = appraise::holding_value_parts(&lp, &rec, &s.econ, &h, Some(m));
                (p.value, p.vacCost)
            };
            assert_eq!(worth(m), worth(m - 36.0), "{}: empty since today, and for three years", rec.bbl);
            read += 1;
        }
        assert!(read > 50);
    });
}

/// Shops under flats take as long to let as shops do: the empty space of a building of two uses waits on each use's own clock.
#[test]
fn each_use_waits_its_own_time() {
    town(|s| {
        let s = &*s;
        let mk = land::market_of(&s.econ);
        let lp = value::LandPx::new(&s.econ, mk.as_ref());
        let mut read = 0;
        for rec in standing(s).into_iter().filter(|r| lots::uses_ref(r).len() > 1) {
            let mut h = appraise::conveyed_vessel(s, &rec, false, Some("good"));
            (h.tenants, h.occ, h.cond_idx, h.assessed) = (&[], Some(0.0), Some(0.9), Some(1e6));
            let p = appraise::holding_value_parts(&lp, &rec, &s.econ, &h, Some(s.month.0));
            if !(p.vacN > 0.0) || !(p.vacCost > 0.0) || p.works > 0.0 { continue; }
            let (mut noi, mut lost, mut fee) = (0.0, 0.0, 0.0);
            for (u, sf) in holding::empty_by_use(&rec, &s.econ, &h) {
                let n = holding::use_gap_noi_yr(&rec, &s.econ, &h, u, sf);
                noi += n; lost += n * value::waited_years(value::own_to_let_months(&rec, &s.econ, u, h.cond_idx, h.tenants, None) / 12.0, p.yAll);
                fee += sf * value::let_commission_psf(&s.econ, u, engine_rs::month::rent::appr_rent_psf_yr(&rec, &s.econ, h.condition, u, h.cond_idx));
            }
            let want = p.vacN * lost / noi + fee;
            assert!((p.vacCost / want - 1.0).abs() < 1e-6, "{}: filling it costs ${:.0}, and ${want:.0} use by use", rec.bbl, p.vacCost);
            read += 1;
        }
        assert!(read >= 5, "{read} buildings of two uses");
    });
}

/// A building bought for $1M, paid a level income for fifteen years and sold for what it cost earns that income.
#[test]
fn a_long_hold_has_a_return() {
    for years in [5usize, 13, 15, 40] {
        let mut cf = vec![0.0, -1e6];
        for m in 1..=12 * years { cf.extend([m as f64, if m == 12 * years { 1e6 + 5e3 } else { 5e3 }]); }
        let irr = firmend::deed_irr(&cf).unwrap_or_else(|| panic!("no return on a building held {years} years"));
        assert!((irr - (1.005f64.powi(12) - 1.0)).abs() < 1e-6, "{irr} over {years} years");
    }
}

/// $1.46M owed, and the least any lender writes is more: the new loan is that least, and the rest is the owner's cash.
#[test]
fn a_small_balance_renews_at_the_least_a_lender_writes() {
    town(|s| {
        s.cash = JsNum(5e6);
        lots::with_parcels(|p| {
            let (mut snap, mut dv) = (lots::TownSnap::new(s, p), DeskViews::new(p));
            let rec = lots::resolve_rec(p, s, &mut snap, DEED).unwrap();
            let h = s.holdings.get(DEED).unwrap().clone();
            // what each lender's least is, and the most any would write here
            let open = balloon::balloon_ladder(s, &mut dv, p, &mut snap, &h, &rec, 1e12);
            let least = quote::loan_min(s, &open.product);
            assert!(open.principal > least, "{} would write {:.0} here and nothing under {least:.0}", open.product.lender, open.principal);
            let bal = 60_000.0;
            {
                let m = s.month;
                let l = s.holdings.get_mut(DEED).unwrap().loan.val_mut().unwrap();
                (l.balance, l.maturityM, l.minDSCR, l.maxLTV) = (JsNum(bal), m, JsNum(0.0), JsNum(9.0));
            }
            let (cash, booked) = (s.cash.0, s.books.last().map_or(0.0, |b| b.borrowed.map_or(0.0, |v| v.0)));
            assert!(playerloans::settle_maturity(s, &mut dv, p, &mut snap, &rec, DEED, 0.0).is_none(), "the loan is left to the player");
            let l = s.holdings.get(DEED).unwrap().loan.val().expect("paid off out of the owner's cash with lenders willing to renew it");
            assert!(l.balance.0 > bal && s.cash.0 > cash, "owed {bal:.0}, the new loan is {:.0} and cash went from {cash:.0} to {:.0}", l.balance.0, s.cash.0);
            let lent = s.books.last().map_or(0.0, |b| b.borrowed.map_or(0.0, |v| v.0)) - booked;
            assert!((lent - (l.balance.0 - bal)).abs() < 1.0, "{lent:.0} on the books as borrowed, {:.0} more owed", l.balance.0 - bal);
        });
    });
}

/// A building somebody else left nearly done is worth more than its lot to whoever finishes it, and is appraised so.
#[test]
fn a_half_built_lot_is_appraised_with_what_stands_on_it() {
    town(|s| {
        // the dearest lot a builder would put something on, with the building on it all but paid for
        let (rec, use_, floors, sf) = lots::with_parcels(|p| {
            let mk = land::market_of(&s.econ).unwrap();
            let mut snap = lots::TownSnap::new(s, p);
            p.0.iter().filter(|(b, _)| s.holdings.get(b).is_none() && !s.cityJobs.iter().flatten().any(|j| j.bbl == *b)).filter_map(|(b, _)| lots::resolve_rec(p, s, &mut snap, b)).filter(|r| r.class == AssetClass::Land && r.lotArea.0 > 3000.0)
                .filter_map(|r| { let x = land::residual_scheme(&r, &s.econ, &mk).ok().flatten()?; let u = land::class_of(x.use_); (u != "mixed").then(|| (r.clone(), u, x.built.floors, x.built.bldg_area)) })
                .max_by(|a, b| a.0.lotArea.0.total_cmp(&b.0.lotArea.0)).expect("no lot anybody would build on")
        });
        let read = |s: &GameState| {
            let mk = land::market_of(&s.econ);
            let lp = value::LandPx::new(&s.econ, mk.as_ref());
            (engine_rs::month::tape::market_appraisal_as(s, &lp, &rec, &rec.bbl, None), lp.value(&rec))
        };
        let (bare, lot) = read(s);
        assert_eq!(bare, lot);
        s.cityJobs.get_or_insert_with(Vec::new).push(serde_json::from_value(json!({ "bbl": rec.bbl, "firmId": "gone", "use": use_, "sf": sf, "floors": floors, "startM": s.month.0 - 12.0, "deliverM": s.month.0 + 1.0,
            "cost": 1e6, "spent": 0.94e6, "orphaned": true })).unwrap());
        assert!(orphans::frame_pays(s, &rec), "no builder would finish it");
        let (built, _) = read(s);
        assert!(built > lot * 1.05, "{}: ${lot:.0} bare, ${built:.0} with {floors} floors of {use_} 94% done", rec.bbl);
    });
}

/// Buyers ask a price for filling an empty building, and only for the part there is to fill. All of it came off a building the
/// month it fell under 75% let, whatever was still let: a 70,000 foot office lost 15% over a tenant of 1,400 feet.
#[test]
fn a_building_part_empty_is_marked_down_for_that_part() {
    town(|s| {
        // (the saved town is older than the survey of what buyers ask: a tenth, about what they do)
        let asked = s.econ.unletCut.get_or_insert_with(JsMap::new);
        for k in ["office", "retail", "industrial", "multifamily"] { asked.set(k, JsNum(0.1)); }
        let s = &*s;
        let m = s.month.0;
        let mk = land::market_of(&s.econ);
        let lp = value::LandPx::new(&s.econ, mk.as_ref());
        let (mut read, mut mixed) = (0, 0);
        for rec in standing(s) {
            let uses = lots::uses_ref(&rec);
            let one: Vec<_> = uses.iter().filter(|u| **u != "multifamily").map(|u| {
                let sf = lots::use_rentable_sf(&rec, u) * value_occ(s, &rec, u);
                (*u, sf)
            }).collect();
            // the share it takes off what it would be worth but for that, with `share` of what each use lets in a usual year let
            let off = |share: f64| {
                let roll: Vec<engine_rs::state::types::Tenant> = one.iter().filter(|_| share > 0.0).map(|(u, sf)| serde_json::from_value(json!({
                    "name": "", "sector": "finance", "credit": 0, "use": u, "sf": sf * share, "rentPsf": 20, "net": false, "startM": m - 12.0, "endM": m + 48.0 })).unwrap()).collect();
                let mut h = appraise::conveyed_vessel(s, &rec, false, Some("good"));
                (h.tenants, h.cond_idx, h.assessed) = (&roll, Some(0.9), Some(1e6));
                h.occ = h.occ.map(|_| value_occ(s, &rec, "multifamily") * share);
                let p = appraise::holding_value_parts(&lp, &rec, &s.econ, &h, Some(m));
                1.0 - (p.marked + p.works + p.catchUp) / p.firstUp
            };
            let empty = off(0.0);
            if !(empty > 0.001) || !empty.is_finite() { continue; }
            // let as in a usual year: nothing off. A quarter, a half, three quarters of it: that part of what an empty one gives up
            for share in [1.0, 0.8, 0.75, 0.7, 0.5, 0.25] {
                let (is, want) = (off(share), empty * (1.0 - share));
                assert!((is - want).abs() < 1e-6, "{}: {:.1}% off with {:.0}% of it let, and {:.1}% empty", rec.bbl, 100.0 * is, 100.0 * share, 100.0 * empty);
            }
            read += 1; mixed += (uses.len() > 1) as usize;
        }
        assert!(read > 50 && mixed > 3, "{read} buildings, {mixed} of them of two uses");
    });
}
fn value_occ(s: &GameState, rec: &ParcelRecord, u: &str) -> f64 { engine_rs::month::rent::use_occupancy(rec, &s.econ, u, true) }
