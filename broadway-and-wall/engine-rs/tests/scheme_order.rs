//! A firm short of money takes the scheme that earns most on each dollar it puts in, not the dearest one. The firm's own
//! monthly review (month/firmreview.rs firm_dev_review) is run on a saved town: once with money for every scheme it
//! finds, to see them all, and once with money for one.
#![cfg(feature = "typed-state")]

use engine_rs::land::products::PRODUCTS;
use engine_rs::month::{citygrowth, claimjob, devplan, firmreview, investors, land, lots, maturities::Town, mind, position, streetread, with_held};
use engine_rs::state::types::{GameState, GameStateCityPlansItem, ParcelRecord};
use engine_rs::state::{JsMap, JsNum};
use std::collections::HashSet;
use std::io::Read;

fn inflate(bytes: &[u8]) -> String {
    let mut text = String::new();
    flate2::read::GzDecoder::new(bytes).read_to_string(&mut text).unwrap();
    text
}

/// A scheme the review signed, with what it was ranked on: its surplus over the price of its land, and the firm's own
/// share of the equity.
struct Scheme { bbl: String, surplus: f64, equity: f64, deposit: f64 }
impl Scheme {
    fn earns(&self) -> f64 { self.surplus / self.equity.max(1.0) }
}

/// The plans the firm signs this month, in the order it signs them, out of `doors`: vacant lots, each on its own.
fn review(s: &mut GameState, p: &JsMap<ParcelRecord>, doors: &[String], ri: usize) -> Vec<GameStateCityPlansItem> {
    firmreview::firm_dev_review(s, p, doors, &HashSet::new(), None, ri);
    s.cityPlans.clone().unwrap_or_default()
}

/// The two numbers behind a signed plan, struck again on the state the review began on.
fn read(s: &GameState, p: &JsMap<ParcelRecord>, ri: usize, plan: &GameStateCityPlansItem) -> Scheme {
    let r = &s.rivals[ri];
    let mk = land::market_of(&s.econ).unwrap();
    let rec = { let mut snap = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, &plan.bbl).unwrap() };
    let ds = citygrowth::dev_scheme(s, r, &rec, &mk, Some(&citygrowth::Map { p, adj: None })).unwrap();
    let product = ds.product.map(|i| PRODUCTS[i].key);
    let ltv = mind::mind_of(s, r).ltvMax.0;
    let u = devplan::underwrite_development(s, p, &plan.bbl, &plan.r#use, plan.floors.0, plan.plate.0, None, plan.breakM.0 - plan.decidedM.0, product, plan.spec.0, Some(ltv)).unwrap();
    let share = investors::deal_partners(&mut s.clone(), ri, u.plan.equity, claimjob::deal_pitch(&u.plan)).g;
    Scheme { bbl: plan.bbl.clone(), surplus: ds.on.start - u.plan.land_basis, equity: u.plan.equity * share, deposit: plan.contract.as_ref().map_or(0.0, |c| c.deposit.0) }
}

fn most(of: &[Scheme], by: impl Fn(&Scheme) -> f64) -> usize { (0..of.len()).max_by(|&a, &b| by(&of[a]).total_cmp(&by(&of[b]))).unwrap() }

/// A saved month of the town with building at `cost` times its price, so that schemes pay. The first firm whose best return
/// is not its dearest scheme is left money for one of the two and reviews the same lots. False where there is no such
/// firm; `seen` says what each one found.
fn chosen(state: &[u8], cost: f64, seen: &mut Vec<String>) -> bool {
    assert_eq!(engine_rs::state_hold(&inflate(state)), "");
    with_held(|s| lots::with_parcels(|p| {
        s.econ.costIdx = JsNum(s.econ.costIdx.0 * cost);
        // the lots its firms have plans on, with the plans taken off file, and teams big enough to walk and build them all
        let doors: Vec<String> = s.cityPlans.replace(Vec::new()).unwrap().into_iter().filter(|x| x.redev != Some(true)).map(|x| x.bbl).collect();
        for r in s.rivals.iter_mut() { if let Some(t) = r.devTeam.as_mut() { t.L = JsNum(1e4); t.slots = JsNum(1e4); } }
        s.builderOpenings = None;
        let town0 = s.clone();
        seen.push(format!("month {} at {cost} of the cost, {} lots", s.month.0, doors.len()));
        for ri in 0..town0.rivals.len() {
            let r = &town0.rivals[ri];
            if r.failedM.is_some() || r.retiredM.is_some() || r.devTeam.is_none() || streetread::builds_without_bank(&town0, r) { continue; }
            let mut start = town0.clone();
            start.rivals[ri].cash = JsNum(2e9);
            let mut rich = start.clone();
            let found: Vec<Scheme> = review(&mut rich, p, &doors, ri).iter().map(|plan| read(&start, p, ri, plan)).collect();
            seen.push(format!("{} {} ({} it could not take)", r.name, found.len(), rich.builderOpenings.map_or(0, |o| o.len())));
            if found.len() < 2 { continue; }
            let (best, dear) = (&found[most(&found, Scheme::earns)], &found[most(&found, |x| x.surplus * x.equity)]);
            if best.bbl == dear.bbl { continue; }
            // money for either of the two, not for both
            let money = best.equity.max(dear.equity) + 1.0;
            let mut short = start;
            let has = |s: &GameState| { let town = Town::new(s, p); position::position_of(s, Some(&town), &s.rivals[ri]).deployable };
            let cash = short.rivals[ri].cash.0 - (has(&short) - money);
            short.rivals[ri].cash = JsNum(cash);
            if (has(&short) - money).abs() > 0.5 || best.equity + dear.equity <= money + 0.5 || cash < best.deposit.max(dear.deposit) { continue; }
            let signed: Vec<String> = review(&mut short, p, &doors, ri).iter().map(|x| x.bbl.clone()).collect();
            let say = |x: &Scheme| format!("{} (${:.0} on ${:.0} of its own, {:.0}%)", x.bbl, x.surplus, x.equity, 100.0 * x.earns());
            assert!(signed.first() == Some(&best.bbl) && !signed.contains(&dear.bbl),
                "{} found {} schemes and had money for one: it left {} and signed {signed:?}; the dearest was {}", r.name, found.len(), say(best), say(dear));
            return Ok(true);
        }
        Ok(false)
    }))
    .unwrap()
}

#[cfg_attr(test, test)]
fn a_firm_with_money_for_one_scheme_takes_the_better_return() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    let months: [&[u8]; 2] = [include_bytes!("../regress/conserve-550991-m239.state.json.gz"), include_bytes!("../regress/conserve-550991-m060.state.json.gz")];
    let mut seen = Vec::new();
    assert!(months.iter().any(|m| [0.7, 0.5, 0.3].iter().any(|&cost| chosen(m, cost, &mut seen))),
        "no firm finds a best return that is not its dearest scheme, so this checks nothing: {}", seen.join(", "));
}

#[cfg(not(test))]
fn main() { a_firm_with_money_for_one_scheme_takes_the_better_return(); }
