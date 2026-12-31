//! WHAT A SALE SAYS OF THE LOTS AROUND IT (apprmonth.rs tick_land_comps). A few odd sales do not price a district, a lender
//! looks past an appraisal nobody would pay, an old shed on a rich site is appraised by what such sheds sell for, and a
//! request for a loan goes when its building does. Each failed on main at 18dd9e5e9.
#![cfg(feature = "typed-state")]

use engine_rs::month::{appraise, apprmonth, balloon, comps, flats, land, lots, streetmonth, value, with_held};
use engine_rs::state::types::{AssetClass, Comp2, GameState, Holding, ParcelRecord, PrivateCreditAsk};
use engine_rs::state::{JsMap, JsNum};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn town(f: impl FnOnce(&mut GameState)) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
    with_held(|s| { f(s); Ok(()) }).unwrap();
}
fn all(s: &GameState, p: &JsMap<ParcelRecord>) -> Vec<ParcelRecord> {
    let mut snap = lots::TownSnap::new(s, p);
    p.0.iter().filter_map(|(b, _)| lots::resolve_rec(p, s, &mut snap, b)).filter(|r| r.lotArea.0 > 1000.0).collect()
}
fn empty(r: &ParcelRecord) -> bool { r.class == AssetClass::Land && !(r.bldgArea.0 > 0.0) }
/// The lot's income approach a foot, and what this month's evidence comes to (what the kept price moves toward).
fn evidence(s: &GameState, rec: &ParcelRecord) -> (f64, f64) {
    let mk = land::market_of(&s.econ).unwrap();
    let mut kr = land::rec_of(rec, &s.econ).unwrap();
    kr.kept = None;
    let r = engine_rs::land::land_read_whole(&kr, &engine_rs::land::Ctx::new(&mk));
    (r.income, r.psf)
}

/// Two lots sold in a month a builder would have paid next to nothing for them. That month's sum says nothing of what the
/// district's other lots are worth a season later.
#[test]
fn two_odd_sales_do_not_price_a_district() {
    town(|s| lots::with_parcels(|p| {
        assert_eq!(s.month.0 % 3.0, 0.0);
        apprmonth::tick_land_comps(s, p);
        apprmonth::tick_land_kept(s, p);
        let lots_: Vec<ParcelRecord> = all(s, p).into_iter().filter(empty).collect();
        let mut by: Vec<(String, usize)> = Vec::new();
        for r in &lots_ { match by.iter_mut().find(|x| x.0 == r.district) { Some(x) => x.1 += 1, None => by.push((r.district.clone(), 1)) } }
        let d = by.iter().max_by_key(|x| x.1).unwrap().0.clone();
        let here: Vec<&ParcelRecord> = lots_.iter().filter(|r| r.district == d).collect();
        assert!(here.len() >= 8, "{} lots", here.len());
        // (a thin market: nothing else has sold there)
        s.landTape = None;
        let there: Vec<String> = all(s, p).iter().filter(|r| r.district == d).map(|r| r.bbl.clone()).collect();
        s.comps.as_mut().unwrap().retain(|c| c.sf.0 != 0.0 || !there.contains(&c.bbl));
        apprmonth::tick_land_comps(s, p);
        let before: Vec<f64> = here.iter().map(|r| evidence(s, r).1).collect();
        for r in &here[..2] {
            let (income, _) = evidence(s, r);
            let c: Comp2 = serde_json::from_value(serde_json::json!({ "m": s.month.0, "bbl": r.bbl, "address": r.address, "cls": "land", "price": (income * r.lotArea.0).round(),
                "sf": 0, "psf": income, "capRate": 0, "buyer": "a builder", "seller": "an owner", "mark": income, "inc": income / 100.0 })).unwrap();
            s.comps.as_mut().unwrap().push(c);
        }
        apprmonth::tick_land_comps(s, p);
        let worst = here[2..].iter().zip(&before[2..]).map(|(r, b)| evidence(s, r).1 / b).fold(0.0, f64::max);
        println!("{} lots in {d}: the most any of the others' readings rose is {worst:.2} times", here.len());
        assert!(worst < 1.5, "two sales at the lots' own worth raised another lot's reading {worst:.1} times");
    }));
}

/// A lot on the books at ten times what anybody would pay is worth what somebody would pay to a lender.
#[test]
fn a_lender_does_not_count_what_no_buyer_would_pay() {
    town(|s| lots::with_parcels(|p| {
        apprmonth::tick_land_comps(s, p);
        apprmonth::tick_land_kept(s, p);
        let owned: Vec<String> = s.rivals.iter().flat_map(|r| r.bbls.iter().cloned()).collect();
        let rec = all(s, p).into_iter().find(|r| empty(r) && !owned.contains(&r.bbl) && s.listings.iter().all(|l| l.bbl != r.bbl)).unwrap();
        let h: Holding = serde_json::from_value(serde_json::json!({ "bbl": rec.bbl, "boughtM": 30, "costBasis": 100000, "loan": null, "condition": "standard", "tenants": [], "cfHistory": [], "programsDone": {} })).unwrap();
        s.holdings.set(&rec.bbl, h.clone());
        let lent = |s: &mut GameState| {
            let (mut dv, mut snap) = (streetmonth::DeskViews::new(p), lots::TownSnap::new(s, p));
            let rec = lots::resolve_rec(p, s, &mut snap, &rec.bbl).unwrap();
            balloon::debt_collateral(s, &mut dv, p, &mut snap, &h, &rec).value
        };
        let fair = lent(s);
        let k = s.landKept.as_mut().unwrap().get_mut(&rec.bbl).unwrap();
        k.0 = JsNum(k.0.0 * 10.0);
        let puffed = lent(s);
        println!("a lender counts the lot at ${fair:.0}, and at ${puffed:.0} once it is appraised at ten times as much");
        assert!(fair > 0.0 && puffed < 3.0 * fair, "a lender counts ${puffed:.0} on a lot worth ${fair:.0}");
    }));
}

/// The town's old buildings on rich sites go on selling at what they earn. Their neighbours are not appraised at their
/// whole site a year and a half later.
#[test]
fn a_shed_on_a_rich_site_is_appraised_by_what_such_sheds_fetch() {
    town(|s| lots::with_parcels(|p| {
        apprmonth::tick_land_comps(s, p);
        apprmonth::tick_land_kept(s, p);
        // (sites worth four times what they were, so there are buildings to read)
        for (_, k) in &mut s.siteKept.as_mut().unwrap().0 { k.0 = JsNum(k.0.0 * 4.0); }
        for (_, k) in &mut s.landKept.as_mut().unwrap().0 { k.0 = JsNum(k.0.0 * 4.0); }
        let read = |s: &GameState, r: &ParcelRecord| {
            let mk = land::market_of(&s.econ);
            let lp = value::LandPx::new(&s.econ, mk.as_ref());
            (appraise::conveyed_value(s, &lp, r, false, None), value::income_value_as_is(r, &s.econ, flats::grade_of(s, r), None))
        };
        let rich: Vec<(ParcelRecord, f64, f64)> = all(s, p).into_iter().filter(|r| !empty(r)).filter_map(|r| { let (v, own) = read(s, &r); (own > 0.0 && v > 2.0 * own).then_some((r, v, own)) }).collect();
        assert!(rich.len() >= 13, "{} buildings on rich sites", rich.len());
        for (r, _, own) in &rich[..12] { comps::record_comp(s, r, *own, "a landlord", "an owner", false, None, false, None); }
        for _ in 0..6 { apprmonth::tick_land_comps(s, p); }
        let (r, was, own) = rich.last().unwrap();
        let (now, _) = read(s, r);
        println!("{}: ${own:.0} on its income, appraised at ${was:.0}, and at ${now:.0} after twelve such buildings sold for what they earn", r.address);
        assert!(now - own < 0.6 * (was - own), "still appraised at ${now:.0}");
    }));
}

/// A request for a loan is gone once the building is not the firm's.
#[test]
fn a_loan_request_goes_with_the_building() {
    let id = "P999";
    town(|s| {
        let i = s.rivals.iter().position(|r| r.failedM.is_none() && r.bbls.len() > 3).unwrap();
        let (r, m) = (&s.rivals[i], s.month.0);
        let bbl = r.bbls[0].clone();
        let ask: PrivateCreditAsk = serde_json::from_value(serde_json::json!({ "id": id, "rivalId": r.id, "rivalName": r.name, "bbl": bbl, "address": "1 Test St", "face": 500000, "ratePct": 11,
            "points": 0.02, "termM": 12, "ltv": 0.5, "asIs": 1000000, "why": "A test.", "offeredM": m, "expiresM": m + 12.0 })).unwrap();
        s.privateAsks.get_or_insert_with(Vec::new).push(ask);
        s.rivals[i].bbls.retain(|b| *b != bbl);
    });
    let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
    assert!(r.starts_with("{\"at\":null"), "{}", &r[..r.len().min(200)]);
    with_held(|s| {
        assert!(s.privateAsks.iter().flatten().all(|a| a.id != id), "the request is still open");
        Ok(())
    }).unwrap();
}

/// A town built out to its last few empty lots goes on pricing all its land near what it was priced at. Four lots priced the
/// whole town, by a line with five terms, and a district no land had sold in went to thousands of times its price in a quarter.
#[test]
fn a_town_nearly_built_out_keeps_its_land_prices() {
    town(|s| lots::with_parcels(|p| {
        apprmonth::tick_land_comps(s, p);
        apprmonth::tick_land_kept(s, p);
        let every = all(s, p);
        let bare: Vec<String> = every.iter().filter(|r| empty(r)).map(|r| r.bbl.clone()).collect();
        // (one lot has sold lately, and all the empty lots but four are gone)
        s.landTape = None;
        let one = s.comps.iter().flatten().rev().find(|c| c.sf.0 == 0.0 && c.inc.is_some_and(|v| v.0 > 0.0) && c.distress != Some(true)).unwrap().bbl.clone();
        s.comps.as_mut().unwrap().retain(|c| c.sf.0 != 0.0 || c.bbl == one);
        let kept = s.landKept.clone().unwrap();
        let (mut worst, mut n) = (0.0, 0);
        for four in bare.chunks_exact(4).take(8) {
            let mut k = kept.clone();
            k.0.retain(|(b, _)| !bare.contains(b) || four.contains(b));
            // (what the last four lots of such a town, seed 202, were carried at in its 31st year, in its opening dollars)
            for (b, px) in four.iter().zip([68.1, 147.0, 174.0, 2400.0]) { if let Some(x) = k.get_mut(b) { x.0 = JsNum(px); } }
            s.landKept = Some(engine_rs::state::JsMap::of(k.0));
            apprmonth::tick_land_comps(s, p);
            for r in every.iter().filter(|r| !empty(r)) {
                let Some(was) = kept.get(&r.bbl).filter(|k| k.0.0 > 0.0) else { continue };
                let now = evidence(s, r).1;
                if now > 0.0 { worst = f64::max(worst, now / was.0.0 / s.econ.cpi.map_or(1.0, |v| v.0)); n += 1; }
            }
        }
        println!("{} empty lots, four at a time: the most any of {n} readings came to is {worst:.1} times the lot's price", bare.len());
        assert!(n > 100 && worst < 10.0, "a lot reads at {worst:.0} times its price");
    }));
}
