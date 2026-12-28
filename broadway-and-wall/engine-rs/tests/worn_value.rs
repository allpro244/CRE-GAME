//! Wear is charged once. A worn building is worth the better of two readings: left as it stands, on the rent it gets and
//! with no repair bill, or repaired, on the rent that earns less the bill (month/dealview.rs value_to, appraise.rs
//! holding_value_parts, firmplans.rs own_read). So doing the repairs adds no more than they cost, and an owner is told
//! once of the parts past due.
#![cfg(feature = "typed-state")]

use engine_rs::attention;
use engine_rs::month::lots::{self, TownSnap};
use engine_rs::month::{appraise, dealview, firmplans, holding, land, value, with_held};
use engine_rs::state::types::{AssetClass, GameState, ParcelRecord};
use engine_rs::state::JsNum;
use std::io::Read;

fn grade(idx: f64) -> &'static str { engine_rs::month::tables::COND_BANDS.iter().find(|b| idx >= b.1).unwrap().0 }
fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn hold(state: &[u8]) {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(state)), "");
}
/// Standing private buildings below standard, read off the town.
fn worn(s: &GameState) -> Vec<ParcelRecord> {
    lots::with_parcels(|p| {
        let mut snap = TownSnap::new(s, p);
        let all: Vec<ParcelRecord> = p.0.iter().filter_map(|(b, _)| lots::resolve_rec(p, s, &mut snap, b))
            .filter(|r| r.class != AssetClass::Land && r.bldgArea.0 > 1500.0 && s.holdings.get(&r.bbl).is_none() && s.developments.get(&r.bbl).is_none())
            .filter(|r| engine_rs::month::stamps::street_cond_idx_at(s, r) < 0.5).collect();
        let step = (all.len() / 60).max(1);
        all.into_iter().step_by(step).collect()
    })
}

#[cfg_attr(test, test)]
fn repairs_add_no_more_than_they_cost() {
    hold(include_bytes!("../regress/conserve-550991-m120.state.json.gz"));
    with_held(|s| {
        let recs = worn(s);
        assert!(recs.len() > 20, "{} worn buildings read", recs.len());
        let mk = land::market_of(&s.econ);
        let lp = value::LandPx::new(&s.econ, mk.as_ref());
        let street = firmplans::street_reader("street", None);
        let b = dealview::Bidder { lean: 0.0, lease: 1.0, ltv_cap: 0.65, eq_prem: 5.0, file_spread: 0.0, builds: false };
        let (mut appraised, mut left, mut done) = (0, 0, 0);
        for rec in &recs {
            let q = engine_rs::month::stamps::street_cond_idx_at(s, rec);
            let m = s.month.0;
            let bill = dealview::catch_up_capex(rec, q, s.econ.costIdx.0, m);
            assert!(bill > 0.0);
            let fixed = dealview::caught_up_idx(rec, q, m, None);
            // the same building and the same leases, worn and with the work done
            let d = |idx: f64| holding::Disclosure { roll: Some(&[]), occ: Some(0.9), cond: Some(grade(idx)), cond_idx: Some(idx), res_rent_psf: Some(20.0) };
            let mark = |idx: f64| { let mut v = holding::as_if_owned(s, &rec.bbl, 1e6, &d(idx), rec); v.assessed = Some(1e6); appraise::holding_value_parts(&lp, rec, &s.econ, &v, Some(m)) };
            let (was, now) = (mark(q), mark(fixed));
            if was.value > was.floor + 1.0 && was.runOff < was.value {
                assert!(now.value - was.value <= bill * 1.02 + 1.0, "{}: {bill} of repairs add {} to its appraisal", rec.address, now.value - was.value);
                assert!((was.repairs - bill).abs() < 1.0);
                appraised += 1;
                if was.catchUp > 0.0 { done += 1 } else { left += 1 }
            }
            let price = |idx: f64| dealview::deal_view(s, &lp, rec, &rec.bbl, 1e6, Some(grade(idx)), Some(idx), false, false, true, true);
            let (v0, v1) = (price(q).unwrap(), price(fixed).unwrap());
            let gain = dealview::value_to(&s.econ, &v1, &b, None).v - dealview::value_to(&s.econ, &v0, &b, None).v;
            assert!(gain <= bill * 1.02 + 1.0, "{}: {bill} of repairs add {gain} to what an owner holds out for", rec.address);
            let gain = firmplans::own_read(s, &street, rec, Some(&v1)) - firmplans::own_read(s, &street, rec, Some(&v0));
            assert!(gain <= bill * 1.02 + 1.0, "{}: {bill} of repairs add {gain} to what buyers think it fetches", rec.address);
        }
        println!("{appraised} appraised: {left} best left as they stand, {done} best repaired");
        assert!(appraised > 10);
        Ok(())
    })
    .unwrap();
}

#[cfg_attr(test, test)]
fn the_owner_is_told_once_of_a_part_past_due() {
    hold(include_bytes!("../regress/conserve-550991-m120.state.json.gz"));
    with_held(|s| {
        let due = |s: &mut GameState| -> Vec<(String, String)> { lots::with_parcels(|p| attention::attention_items(s, Some(p))).into_iter().filter(|x| x.key.starts_with("parts-due:")).map(|x| (x.key, x.label)).collect() };
        let bbl = "1002870008".to_string();
        let h = s.holdings.get_mut(&bbl).unwrap();
        h.program = None; h.autoReplace = None; h.renovatingUntilM = None;
        h.parts = Some(engine_rs::month::parts::to([0.45, 0.8, 0.8, 0.3]));
        let mine = |s: &mut GameState| due(s).into_iter().find(|x| x.0.contains("1002870008"));
        let one = mine(s).expect("the roof and the lobby are past due");
        assert!(one.1.starts_with("Roof and lobby due at ") && one.1.ends_with(" to replace, each at a loss"), "{}", one.1);
        // a month on, the same line
        s.month = JsNum(s.month.0 + 1.0);
        assert_eq!(mine(s).unwrap().0, one.0);
        // the lobby under way is left out, and a standing order says nothing
        s.holdings.get_mut(&bbl).unwrap().autoReplace = Some(true);
        assert!(mine(s).is_none());
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    repairs_add_no_more_than_they_cost();
    the_owner_is_told_once_of_a_part_past_due();
}
