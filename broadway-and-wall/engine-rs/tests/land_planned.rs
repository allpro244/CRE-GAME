//! A lot a firm buys goes before its owner's review the month it closes, as a bought building does (month/ownsites.rs).
//! Where building is best the firm signs its scheme that month, with its own money for the job spoken for, and the ground
//! is broken once the planning is done (tables.rs PLAN_LEAD_M). A scheme whose lot has gone leaves nothing behind.
#![cfg(feature = "typed-state")]

use engine_rs::month::{breakplans, firmdebt, land, lots, maturities, mind, ownsites, position, room, tables, with_held, workout};
use engine_rs::state::types::{AssetClass, BuildMode, CityLoan, GameState, GameStateCityPlansItem, ParcelRecord, TenantUse};
use engine_rs::state::{JsNum, JsMap};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn rec_of(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> Option<ParcelRecord> {
    let mut sn = lots::TownSnap::new(s, p);
    lots::resolve_rec(p, s, &mut sn, bbl)
}
/// The vacant lots among `of` with nothing on them: no building, job, listing or plan.
fn free_lots(s: &GameState, p: &JsMap<ParcelRecord>, of: impl Iterator<Item = String>) -> Vec<String> {
    of.filter(|b| {
        !s.cityJobs.iter().flatten().any(|j| j.bbl == **b) && !s.listings.iter().any(|l| l.bbl == **b) && !s.cityPlans.iter().flatten().any(|x| x.bbl == **b)
            && s.merged.as_ref().is_none_or(|m| m.get(b).is_none()) && s.developments.get(b).is_none()
            && rec_of(s, p, b).is_some_and(|r| r.class == AssetClass::Land && r.lotArea.0 > 0.0)
    }).collect()
}
fn plan_on<'a>(s: &'a GameState, bbl: &str) -> Option<&'a GameStateCityPlansItem> { s.cityPlans.iter().flatten().find(|x| x.bbl == bbl) }
fn job_on(s: &GameState, bbl: &str) -> bool { s.cityJobs.iter().flatten().any(|j| j.bbl == bbl) }
/// What the firm's signed cheques hold, and the places free in its development team.
fn held(s: &GameState, p: &JsMap<ParcelRecord>, i: usize) -> (f64, f64) {
    (room::contracted_equity(s, &|b: &str| rec_of(s, p, b), &s.rivals[i], None), room::dev_room(s, &s.rivals[i], s.month.0, None))
}

#[cfg_attr(test, test)]
fn a_bought_lot_is_planned_at_once_and_built_when_the_planning_is_done() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    let lead = tables::PLAN_LEAD_M.iter().map(|x| x.1).fold(f64::INFINITY, f64::min);
    let (mut asked, mut signed, mut started, mut soured, mut owed, mut sold) = (0, 0, 0, 0, 0, 0);
    for state in [&include_bytes!("../regress/conserve-550991-m060.state.json.gz")[..], &include_bytes!("../regress/conserve-550991-m120.state.json.gz")[..], &include_bytes!("../regress/conserve-550991-m239.state.json.gz")[..]] {
        assert_eq!(engine_rs::state_hold(&inflate(state)), "");
        with_held(|s| lots::with_parcels(|p| {
            let m0 = s.month.0;
            let street = free_lots(s, p, s.streetDeedHolder.iter().flat_map(|h| h.0.iter().map(|x| x.0.clone())));
            for i in 0..s.rivals.len() {
                let r = &s.rivals[i];
                if r.failedM.is_some() || r.retiredM.is_some() || r.stressMs.is_some_and(|v| v.0 != 0.0) || mind::mind_of(s, r).build == BuildMode::None { continue; }
                let mut lots_ = free_lots(s, p, r.bbls.iter().cloned());
                let was = s.clone();
                // its own lots and twenty of the street's, all bought this month, and money and staff enough that neither decides
                for b in street.iter().take(20) { s.streetDeedHolder.as_mut().unwrap().remove(b); s.rivals[i].bbls.push(b.clone()); lots_.push(b.clone()); }
                let r = &mut s.rivals[i];
                r.cash = JsNum(r.cash.0 + 500e6);
                if let Some(t) = r.devTeam.as_mut() { t.slots = JsNum(t.slots.0 + 50.0); }
                for b in &lots_ {
                    r.heldSince.get_or_insert_with(JsMap::new).set(b, JsNum(m0));
                    if let Some(x) = r.lastReviewM.as_mut() { x.remove(b); }
                    if let Some(x) = r.siteScheme.as_mut() { x.remove(b); }
                }
                let before = held(s, p, i);
                ownsites::review_own_sites(s, p, i);
                for b in &lots_ {
                    asked += 1;
                    assert!(s.rivals[i].siteScheme.as_ref().is_some_and(|x| x.get(b).is_some()), "{} bought {b} this month and did not look at what to do with it", s.rivals[i].name);
                    assert!(!job_on(s, b), "{} broke ground on {b} the month it bought it", s.rivals[i].name);
                }
                let mine: Vec<String> = lots_.iter().filter(|b| plan_on(s, b).is_some()).cloned().collect();
                if mine.is_empty() { *s = was; continue; }
                let after = held(s, p, i);
                for b in &mine {
                    let x = plan_on(s, b).unwrap();
                    assert!(x.firmId.as_deref() == Some(s.rivals[i].id.as_str()) && x.contract.is_none() && x.decidedM.0 == m0, "a scheme on the firm's own lot {b} is its own, with no land to buy");
                    assert!(x.breakM.0 >= m0 + lead, "{b}: signed in month {m0} to start in month {}, before its {lead} months of planning", x.breakM.0);
                }
                signed += mine.len();
                assert!(after.0 > before.0, "{} signed {} schemes and none of its money is spoken for", s.rivals[i].name, mine.len());
                assert_eq!(after.1, before.1 - mine.len() as f64, "each scheme signed takes one place in the team");
                let filed = s.clone();
                // a month before the planning is done nothing starts; the month it is done, what still pays does
                s.month = JsNum(m0 + lead - 1.0);
                ownsites::review_own_sites(s, p, i);
                assert!(mine.iter().all(|b| plan_on(s, b).is_some() && !job_on(s, b)), "a lot with its scheme on file was started or dropped before its month");
                s.month = JsNum(m0 + lead);
                ownsites::review_own_sites(s, p, i);
                for b in &mine {
                    assert!(!(plan_on(s, b).is_some() && job_on(s, b)), "{b} is built on and its scheme is still on file");
                    if job_on(s, b) { started += 1; }
                }
                // the use it was signed for makes nothing on the lot any more: that scheme is not the one that gets built
                let built: Vec<String> = mine.iter().filter(|b| job_on(s, b)).take(3).cloned().collect();
                let mk = land::market_of(&s.econ).unwrap();
                for b in &built {
                    let all = land::residual_scheme(&rec_of(&filed, p, b).unwrap(), &filed.econ, &mk).ok().flatten().unwrap().all;
                    for k in all.iter().filter(|x| !(x.1 > 0.0)).map(|x| land::class_of(x.0)) {
                        *s = filed.clone();
                        s.month = JsNum(m0 + lead);
                        let x = s.cityPlans.as_mut().unwrap().iter_mut().find(|x| x.bbl == *b).unwrap();
                        (x.r#use, x.lead) = (k.to_string(), TenantUse::from_js(k));
                        let key = format!("{k}|{}|", x.floors.0);
                        s.rivals[i].siteScheme.as_mut().unwrap().set(b, key);
                        ownsites::review_own_sites(s, p, i);
                        soured += 1;
                        assert!(!s.cityJobs.iter().flatten().any(|j| j.bbl == *b && j.r#use == k), "{} built {k} on {b}, where {k} is worth nothing, because it had signed for it", s.rivals[i].name);
                    }
                }
                // a loan on the lot falls due before the start: the money kept for the building pays what a refinance would not, and the lot is not sold
                let any = filed.cityLoans.as_ref().and_then(|l| l.0.first()).map(|x| x.1.clone());
                if let (Some(b), Some(loan)) = (mine.first(), any) {
                    *s = filed.clone();
                    let (id, m) = (s.rivals[i].id.clone(), s.month.0);
                    let kept = plan_on(s, b).unwrap().equity.unwrap().0;
                    for (_, x) in s.cityLoans.as_mut().unwrap().0.iter_mut() { if x.obligorId == id { x.maturityM = JsNum(m + 60.0); } }
                    let owes = |s: &mut GameState, v: f64| s.cityLoans.as_mut().unwrap().set(b, CityLoan { bbl: b.clone(), obligorId: id.clone(), balance: JsNum(v.round()), maturityM: JsNum(m + position::exec_sell_m()), heldBy: None, share: None, ..loan.clone() });
                    // a year's bills and what its schemes hold in the bank: what the loan is short, and what else the firm can call on
                    let read = |s: &mut GameState| {
                        let town = maturities::Town::new(s, p);
                        let pos = position::position_of(s, Some(&town), &s.rivals[i]);
                        let gap = pos.deadlines.iter().find(|d| d.kind == "maturity" && d.bbl.as_ref() == Some(b)).and_then(|d| d.gap).unwrap_or(0.0);
                        s.rivals[i].cash = JsNum((pos.uses12 - gap - pos.noi12).max(0.0) + pos.committed);
                        let more = position::position_of(s, Some(&town), &s.rivals[i]).line + workout::recallable(s, &s.rivals[i]);
                        (gap, more)
                    };
                    let big = 100.0 * kept;
                    owes(s, big);
                    let (gap, more) = read(s);
                    owes(s, big - gap + more + kept / 2.0);
                    let (gap, more) = read(s);
                    if gap > more && gap < more + 0.9 * kept {
                        let mut event: Vec<String> = Vec::new();
                        let town = maturities::Town::new(s, p);
                        firmdebt::maturity_window(s, &town, i, &mut event);
                        owed += 1;
                        assert!(!event.contains(b), "{} keeps {kept:.0} to build on {b} and puts it up for sale over a loan {gap:.0} short", s.rivals[i].name);
                    }
                }
                // the money its schemes hold is counted once when its team is sized, however little it has
                *s = filed.clone();
                s.rivals[i].cash = JsNum(1.0);
                let team = |s: &GameState| room::dev_team_sized_with(s, &s.rivals[i], Some(&maturities::Town::new(s, p))).map(|t| t.slots);
                let holding = team(s);
                for x in s.cityPlans.as_mut().unwrap().iter_mut() { x.equity = None; }
                assert_eq!(holding, team(s), "{} has no money and is given places in its team for what its schemes hold", s.rivals[i].name);
                // the lots gone from its hands: the schemes go, and the money and the places with them
                *s = filed;
                for b in &mine {
                    let mut r = s.rivals[i].clone();
                    r.bbls.retain(|x| x != b);
                    engine_rs::month::firmops::forget_deed(Some(s), &mut r, b);
                    s.rivals[i] = r;
                }
                breakplans::break_committed_plans(s, p, None);
                assert!(mine.iter().all(|b| plan_on(s, b).is_none()), "a scheme is still on file on a lot its firm has sold");
                assert_eq!(held(s, p, i), before, "the schemes on the lots it sold left money or places held");
                sold += mine.len();
                *s = was;
            }
            Ok(())
        })).unwrap();
    }
    println!("{asked} lots bought, {signed} schemes signed, {started} started when planned, {soured} on a use gone sour, {owed} with a loan due, {sold} dropped with their lots");
    assert!(asked >= 200 && signed >= 20 && started >= 10 && soured >= 5 && owed >= 5, "{asked} lots, {signed} schemes signed, {started} started, {soured} gone sour, {owed} with a loan due: too few to test anything");
}

/// A firm that closes on a lot under contract without the money to start has its planning behind it: the scheme stays on
/// file and starts when the money is there, with no second planning.
#[cfg_attr(test, test)]
fn a_lot_closed_under_contract_is_not_planned_twice() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    let (mut closed, mut started) = (0, 0);
    for state in [&include_bytes!("../regress/conserve-550991-m060.state.json.gz")[..], &include_bytes!("../regress/conserve-550991-m120.state.json.gz")[..], &include_bytes!("../regress/conserve-550991-m239.state.json.gz")[..]] {
        assert_eq!(engine_rs::state_hold(&inflate(state)), "");
        with_held(|s| lots::with_parcels(|p| {
            for x in s.cityPlans.clone().unwrap_or_default() {
                let (Some(c), Some(i)) = (&x.contract, s.rivals.iter().position(|r| Some(&r.id) == x.firmId.as_ref() && r.failedM.is_none() && r.retiredM.is_none())) else { continue };
                if x.redev == Some(true) || x.assemble.is_some() { continue; }
                let was = s.clone();
                // due this month, with the price of the land in hand and little more
                let (month, bbl) = (s.month, x.bbl.as_str());
                s.cityPlans.as_mut().unwrap().iter_mut().find(|y| y.bbl == x.bbl).unwrap().breakM = month;
                s.rivals[i].cash = JsNum(c.price.0 - c.deposit.0 + 1.0);
                breakplans::break_committed_plans(s, p, None);
                if s.rivals[i].bbls.iter().any(|b| b == bbl) && !job_on(s, bbl) {
                    closed += 1;
                    let kept = plan_on(s, bbl).unwrap_or_else(|| panic!("{} closed on {bbl} with its scheme drawn, and the scheme is gone", s.rivals[i].name));
                    assert!(kept.contract.is_none() && kept.breakM.0 <= month.0, "{bbl}: the scheme it was bought for has land to buy or planning to do still");
                    s.month = JsNum(month.0 + 1.0);
                    s.rivals[i].cash = JsNum(500e6);
                    ownsites::review_own_sites(s, p, i);
                    assert!(!(plan_on(s, bbl).is_some() && job_on(s, bbl)), "{bbl} is built on and its scheme is still on file");
                    if job_on(s, bbl) { started += 1; }
                }
                *s = was;
            }
            Ok(())
        })).unwrap();
    }
    println!("{closed} lots closed on without the money to start, {started} started the next month with it");
    assert!(closed >= 5 && started >= 1, "{closed} lots closed on, {started} started: too few to test anything");
}

#[cfg(not(test))]
fn main() {
    a_bought_lot_is_planned_at_once_and_built_when_the_planning_is_done();
    a_lot_closed_under_contract_is_not_planned_twice();
}
