//! A tax break saves its owner only the tax the owner pays. On space that is let on leases that pass the tax on, that is until it
//! is let. It was valued at today's saving to its last year, so a new shop with one was worth more empty than let
//! (test/opening-value.mjs).
#![cfg(feature = "typed-state")]

use engine_rs::month::{appraise, holding, land, lots, value, with_held};
use engine_rs::state::types::{AssetClass, GameState, ParcelRecord, Tenant};
use engine_rs::state::JsNum;
use serde_json::json;
use std::io::Read;

const PCT: f64 = 0.7;
const YEARS: f64 = 15.0;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn town(f: impl FnOnce(&GameState)) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| { f(s); Ok(()) }).unwrap();
}
/// The town's buildings of one use, each as if it had just opened.
fn opened(s: &GameState, k: AssetClass) -> Vec<ParcelRecord> {
    lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        p.0.iter().filter_map(|(b, _)| lots::resolve_rec(p, s, &mut snap, b)).filter(|r| r.class == k && r.bldgArea.0 > 0.0 && r.lotArea.0 > 0.0 && lots::uses_ref(r).len() == 1)
            .map(|mut r| { r.yearBuilt = JsNum(2000.0 + s.month.0 / 12.0); r }).take(40).collect()
    })
}
/// A building of the player's that has just opened, empty, on the tax roll at $300 a foot.
fn vessel<'a>(s: &'a GameState, rec: &'a ParcelRecord) -> holding::HoldView<'a> {
    let mut h = appraise::conveyed_vessel(s, rec, false, Some("good"));
    (h.delivered_m, h.tenants, h.cond_idx, h.assessed) = (Some(s.month.0), &[], Some(0.9), Some(300.0 * rec.bldgArea.0));
    if rec.class == AssetClass::Multifamily { h.occ = Some(0.0); }
    h
}
/// The whole building let today, at the market, on leases that pass their costs on.
fn net_lease(s: &GameState, rec: &ParcelRecord, h: &holding::HoldView, sf: f64) -> Vec<Tenant> {
    let u = rec.class.as_str();
    vec![serde_json::from_value(json!({ "name": "", "sector": "finance", "credit": 0.7, "sf": sf, "rentPsf": holding::managed_rent_psf_yr(rec, &s.econ, h, u), "net": true,
        "startM": s.month.0, "endM": s.month.0 + 180.0 })).unwrap()]
}

#[test]
fn a_building_with_a_tax_break_is_worth_less_empty_than_let() {
    town(|s| {
        let mk = land::market_of(&s.econ);
        let lp = value::LandPx::new(&s.econ, mk.as_ref());
        for k in [AssetClass::Retail, AssetClass::Industrial] {
            let (mut read, mut dear) = (0, vec![]);
            for rec in opened(s, k) {
                let mut h = vessel(s, &rec);
                let roll = net_lease(s, &rec, &h, lots::rentable_sf(&rec) * value::stabilised_occupancy(&rec, &s.econ));
                let mut worth = |tenants, pct: Option<f64>| {
                    (h.tenants, h.tax_abate) = (tenants, pct.map(|p| (p, s.month.0 + YEARS * 12.0)));
                    appraise::holding_value(&lp, &rec, &s.econ, &h, Some(s.month.0))
                };
                let (none, none_let) = (worth(&[], None), worth(&roll, None));
                if none >= none_let { continue; }   // (worth its land)
                let (empty, full) = (worth(&[], Some(PCT)), worth(&roll, Some(PCT)));
                assert!(empty >= none && full >= none_let, "{}: a break takes nothing off a building", rec.bbl);
                if empty >= full { dear.push(format!("{}: ${empty:.0} empty, ${full:.0} let, without the break ${none:.0} and ${none_let:.0}", rec.bbl)); }
                read += 1;
            }
            assert!(read >= 5, "{read} {} buildings", k.as_str());
            assert!(dear.is_empty(), "{} of {read} {} buildings are worth more empty than let: {}", dear.len(), k.as_str(), dear[0]);
        }
    });
}

/// The same worth, counted month by month: the owner's tax bill with the break and without, empty until the space is let and
/// with the usual space empty from then on.
#[test]
fn a_tax_break_is_worth_the_tax_it_saves_the_owner() {
    town(|s| {
        for k in [AssetClass::Retail, AssetClass::Industrial, AssetClass::Office, AssetClass::Multifamily] {
            let mut read = 0;
            for rec in opened(s, k) {
                let (e, u) = (&s.econ, rec.class.as_str());
                let mut h = vessel(s, &rec);
                let let_sf = lots::rentable_sf(&rec) * engine_rs::month::rent::use_occupancy(&rec, e, u, true);
                let roll = net_lease(s, &rec, &h, if u == "office" { 0.08 * let_sf } else { let_sf });   // (an office tenant pays 8% of the bill on its floor: its leases carry a base year)
                h.tax_abate = Some((PCT, s.month.0 + YEARS * 12.0));
                let bill = |h: &holding::HoldView, tenants| { let mut h = h.clone(); h.tenants = tenants; let with = appraise::property_tax_yr(&rec, &h, e); h.tax_abate = None; appraise::property_tax_yr(&rec, &h, e) - with };
                let (empty, later) = (bill(&h, &[]), bill(&h, if u == "multifamily" { &[] } else { &roll }));
                let wait = value::own_to_let_months(&rec, e, u, h.cond_idx, &[], None);
                let y = value::cap_rate_for(&rec, e, h.condition, h.cond_idx) / 100.0 + value::tax_rate(e) * value::tax_borne_share(&rec);
                let mut pv = 0.0;
                for m in 0..(YEARS * 12.0) as i32 {
                    let m = f64::from(m);
                    let dark = (wait - m).clamp(0.0, 1.0);   // the share of the month before it is let
                    pv += (dark * empty + (1.0 - dark) * later) / 12.0 * (1.0 + y).powf(-(m + 0.5) / 12.0);
                }
                let got = appraise::tax_break_pv(&rec, e, &h, s.month.0);
                // (the appraiser counts each year's money at the end of the year, as it does everywhere: some 4% less)
                assert!(got > 0.0 && (got / pv - 0.97).abs() < 0.03, "{} {u}: ${got:.0} against ${pv:.0} counted month by month, let after {wait:.0} months", rec.bbl);
                read += 1;
            }
            assert!(read >= 5, "{read} {} buildings", k.as_str());
        }
    });
}
