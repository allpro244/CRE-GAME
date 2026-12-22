//! What a builder keeps for a building is what the start will ask of it: from signing to the start (month/room.rs
//! contracted_equity), when it bids for the site (build_equity_of), and when a founder raises the money to set up for one
//! (month/founders.rs).
#![cfg(feature = "typed-state")]

use engine_rs::month::{breakplans, claimjob, devplan, firmbills, firmdeals, firmplans, firmreview, founders, investors, land, lots, maturities, mind, room, tables, value, with_held};
use engine_rs::state::types::{AssetClass, BuildMode, GameState, GameStateCityPlansItem, ParcelRecord};
use engine_rs::state::{JsMap, JsNum, ADJACENCY};
use std::io::Read;

const STATES: [&[u8]; 4] = [include_bytes!("../regress/conserve-550991-m012.state.json.gz"), include_bytes!("../regress/conserve-550991-m060.state.json.gz"), include_bytes!("../regress/conserve-550991-m120.state.json.gz"), include_bytes!("../regress/conserve-550991-m239.state.json.gz")];
fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn town() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
}
fn rec_of(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> Option<ParcelRecord> {
    let mut sn = lots::TownSnap::new(s, p);
    lots::resolve_rec(p, s, &mut sn, bbl)
}
/// Living firms that build, in no trouble.
fn builders(s: &GameState) -> Vec<usize> {
    (0..s.rivals.len()).filter(|&i| { let r = &s.rivals[i]; r.failedM.is_none() && r.retiredM.is_none() && r.stressMs.is_none_or(|v| v.0 == 0.0) && mind::mind_of(s, r).build != BuildMode::None }).collect()
}
fn held(s: &GameState, p: &JsMap<ParcelRecord>, i: usize, but: Option<&str>) -> f64 { room::contracted_equity(s, &|b: &str| rec_of(s, p, b), &s.rivals[i], but) }
/// What the start asks of the firm for a scheme on a site it must buy (claimjob.rs claim_job).
fn start_asks(s: &mut GameState, p: &JsMap<ParcelRecord>, i: usize, x: &GameStateCityPlansItem) -> Option<f64> {
    let land_ = x.contract.as_ref().map(|c| c.price.0);
    let u = devplan::underwrite_development(s, p, &x.bbl, &x.r#use, x.floors.0, x.plate.0, land_, 0.0, None, x.spec.0, Some(x.ltc.0))?;
    let ltc = if u.financeable { u.plan.ltc.min(mind::mind_of(s, &s.rivals[i]).ltvMax.0) } else { 0.0 };
    let equity = ((u.plan.cost_total + u.plan.land_basis) * (1.0 - ltc)).round();
    let pitch = claimjob::deal_pitch(&u.plan);
    Some(equity * investors::deal_partners(s, i, equity, pitch).g)
}

/// Signed: the money is spoken for, on every other deal, at what the start will ask; at the start it is the scheme's own.
#[cfg_attr(test, test)]
fn a_signed_scheme_keeps_its_money() {
    town();
    let (mut signed, mut started) = (0, 0);
    let mut off: Vec<f64> = Vec::new();
    for state in STATES {
        assert_eq!(engine_rs::state_hold(&inflate(state)), "");
        let adj = ADJACENCY.with(|a| a.borrow().clone());
        with_held(|s| lots::with_parcels(|p| {
            // money and staff enough that neither decides what is signed, and time to walk the whole town
            for i in builders(s) { let r = &mut s.rivals[i]; r.cash = JsNum(r.cash.0 + 200e6); if let Some(t) = r.devTeam.as_mut() { t.slots = JsNum(t.slots.0 + 20.0); t.L = JsNum(400.0); } }
            let was: Vec<GameStateCityPlansItem> = s.cityPlans.clone().unwrap_or_default();
            let free: Vec<f64> = (0..s.rivals.len()).map(|i| held(s, p, i, None)).collect();
            let keys: Vec<String> = p.keys().map(str::to_string).collect();
            firmreview::firm_dev_reviews(s, p, &keys, adj.as_deref());
            let new: Vec<GameStateCityPlansItem> = s.cityPlans.iter().flatten().filter(|x| !was.iter().any(|y| y.bbl == x.bbl && y.decidedM.0 == x.decidedM.0) && x.assemble.is_none() && x.redev != Some(true)).cloned().collect();
            for x in &new {
                let i = s.rivals.iter().position(|r| Some(&r.id) == x.firmId.as_ref()).unwrap();
                let kept = held(s, p, i, None) - held(s, p, i, Some(&x.bbl));
                signed += 1;
                assert!(kept > 0.0 && held(s, p, i, None) > free[i], "{} signed a scheme on {} and none of its money is spoken for", s.rivals[i].name, x.bbl);
                let before = s.clone();
                if let Some(asks) = start_asks(s, p, i, x) { off.push(kept / asks); }
                *s = before.clone();
                // due today: does it start with money no object, and with what it kept and the year's bills alone?
                let month = s.month;
                let due = |s: &mut GameState| { s.cityPlans.as_mut().unwrap().iter_mut().find(|y| y.bbl == x.bbl && y.firmId == x.firmId).unwrap().breakM = month; };
                let job = |s: &GameState| s.cityJobs.iter().flatten().any(|j| j.bbl == x.bbl);
                due(s);
                breakplans::break_committed_plans(s, p, adj.as_deref());
                if job(s) {
                    *s = before.clone();
                    due(s);
                    let others = held(s, p, i, Some(&x.bbl));
                    let bills = { let t = maturities::Town::new(s, p); t.read(s, |lp, recs, _| firmbills::bills_of(s, lp, recs, &s.rivals[i]).reserve) };
                    s.rivals[i].cash = JsNum(kept * 1.02 + others + bills);
                    breakplans::break_committed_plans(s, p, adj.as_deref());
                    assert!(job(s), "{} kept {kept:.0} for {} and could not start on it", s.rivals[i].name, x.bbl);
                    started += 1;
                }
                *s = before;
            }
            Ok(())
        })).unwrap();
    }
    off.sort_by(|a, b| a.partial_cmp(b).unwrap());
    println!("{signed} schemes signed, {started} started on the money kept; kept over asked {:.3} .. {:.3}", off[0], off[off.len() - 1]);
    assert!(signed >= 15 && started >= 5, "{signed} schemes signed, {started} started: too few to test anything");
    let near = off.iter().filter(|x| (**x - 1.0).abs() < 0.05).count();
    assert!(near * 10 >= off.len() * 9, "only {near} of {} schemes keep what their start asks", off.len());
}

/// Bidding for a lot: what the firm keeps back for the building is what its own review will ask once it owns the lot.
#[cfg_attr(test, test)]
fn a_bid_keeps_back_what_the_start_asks() {
    town();
    let mut off: Vec<f64> = Vec::new();
    for state in STATES {
        assert_eq!(engine_rs::state_hold(&inflate(state)), "");
        with_held(|s| lots::with_parcels(|p| {
            let mk = land::market_of(&s.econ).unwrap();
            for i in builders(s) { s.rivals[i].cash = JsNum(s.rivals[i].cash.0 + 200e6); }
            let sites: Vec<ParcelRecord> = s.streetDeedHolder.iter().flat_map(|h| h.0.iter().map(|x| x.0.clone())).filter_map(|b| rec_of(s, p, &b)).filter(|r| r.class == AssetClass::Land && r.lotArea.0 > 1500.0).take(60).collect();
            for rec in &sites {
                let Some(lot) = firmplans::lot_of(s, rec, &mk) else { continue };
                let Some(sc) = lot.sc.as_ref().filter(|x| x.psf > 0.0) else { continue };
                for i in builders(s).into_iter().take(8) {
                    let kept = { let lp = value::LandPx::new(&s.econ, Some(&mk)); firmdeals::limit_today(s, &lp, &|b: &str| rec_of(s, p, b), &s.rivals[i], rec, None, Some(&lot)).1 };
                    if !(kept > 0.0) { continue; }
                    // the lot's scheme as ownsites.rs signs it
                    let use_ = land::class_of(sc.use_);
                    let product = sc.product.map(|k| engine_rs::land::products::PRODUCTS[k].key);
                    let Some(u) = devplan::underwrite_development(s, p, &rec.bbl, use_, sc.floors, sc.coverage, None, tables::PLAN_LEAD_M[0].1, product, 0.5, None) else { continue };
                    let pitch = claimjob::deal_pitch(&u.plan);
                    let asks = u.plan.equity * investors::deal_partners(s, i, u.plan.equity, pitch).g;
                    off.push(kept / asks);
                }
            }
            Ok(())
        })).unwrap();
    }
    off.sort_by(|a, b| a.partial_cmp(b).unwrap());
    assert!(off.len() >= 50, "{} bids: too few to test anything", off.len());
    println!("{} bids: kept over asked {:.3} .. {:.3} .. {:.3}", off.len(), off[0], off[off.len() / 2], off[off.len() - 1]);
    assert!((off[off.len() / 2] - 1.0).abs() < 0.02 && off[off.len() / 20] > 0.9, "a bid keeps back {:.2} of what the start asks (a twentieth of them {:.2} or less)", off[off.len() / 2], off[off.len() / 20]);
}

/// A founder raises what its site takes: its cheque, its office until the ground is broken, and the year the start holds back.
/// One firm to a site.
#[cfg_attr(test, test)]
fn a_founder_can_fund_its_site() {
    town();
    let lead = tables::PLAN_LEAD_M.iter().map(|x| x.1).fold(0.0, f64::max);
    let (mut tried, mut founded, mut signed) = (0, 0, 0);
    for state in STATES {
        assert_eq!(engine_rs::state_hold(&inflate(state)), "");
        let adj = ADJACENCY.with(|a| a.borrow().clone());
        with_held(|s| lots::with_parcels(|p| {
            // seats on the street, and nobody yet set up this year
            s.firmLive0 = Some(JsNum(1e6));
            s.firstCloseYr = None;
            let vacant: Vec<String> = s.streetDeedHolder.iter().flat_map(|h| h.0.iter().map(|x| x.0.clone())).filter(|b| rec_of(s, p, b).is_some_and(|r| r.class == AssetClass::Land && r.lotArea.0 > 1500.0)
                && !s.cityPlans.iter().flatten().any(|x| x.bbl == *b) && !s.rivals.iter().any(|r| r.foundingSite.as_deref() == Some(b.as_str()))).collect();
            let mk = land::market_of(&s.econ).unwrap();
            let was = s.clone();
            for bbl in vacant.iter().take(250) {
                let rec = rec_of(s, p, bbl).unwrap();
                let Some(sc) = firmplans::lot_of(s, &rec, &mk).and_then(|l| l.sc).filter(|x| x.psf > 0.0) else { continue };
                let Some(u) = devplan::underwrite_development(s, p, bbl, land::class_of(sc.use_), sc.floors, sc.coverage, Some(1.0), lead, None, 0.5, None).filter(|u| u.financeable) else { continue };
                tried += 1;
                // the same site goes begging twice
                for _ in 0..2 {
                    s.builderOpenings = None;
                    firmreview::note_opening(s, bbl, u.plan.basis_total, u.plan.ltc, None);
                    founders::tick_builders(s, p);
                }
                let new: Vec<usize> = (0..s.rivals.len()).filter(|&i| s.rivals[i].foundingSite.as_deref() == Some(bbl.as_str())).collect();
                assert!(new.len() <= 1, "{} firms were founded for {bbl} while the first held it", new.len());
                if let [i] = new[..] {
                    founded += 1;
                    let raised = s.rivals[i].cash.0;
                    // it alone goes looking this month
                    for k in 0..i { s.rivals[k].devTeam = None; }
                    firmreview::firm_dev_reviews(s, p, &[], adj.as_deref());
                    let own = s.rivals[i].id.clone();
                    if let Some(x) = s.cityPlans.iter().flatten().find(|x| x.bbl == *bbl && x.firmId.as_ref() == Some(&own)).cloned() {
                        signed += 1;
                        let asks = start_asks(s, p, i, &x).unwrap();
                        let month = firmbills::firm_overhead_annual(s.econ.costIdx.0, 0.0) / 12.0 + firmbills::dev_team_cost_monthly(s, 1.0);
                        let left = raised - (lead + 12.0) * month;
                        assert!(left >= asks * 0.98, "{} raised {raised:.0} for {bbl}: after {lead} months of office and the year its start holds back it has {left:.0} for a cheque of {asks:.0}", s.rivals[i].name);
                    }
                }
                *s = was.clone();
            }
            Ok(())
        })).unwrap();
    }
    println!("{tried} sites, {founded} founders, {signed} signed their site with the money its start asks");
    assert!(signed >= 5, "{signed} founders signed their site: too few to test anything");
}

#[cfg(not(test))]
fn main() {
    a_signed_scheme_keeps_its_money();
    a_bid_keeps_back_what_the_start_asks();
    a_founder_can_fund_its_site();
}
