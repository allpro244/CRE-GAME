//! A firm that clears a let building pays the tenants on its roll to go, at the sum the player pays for the same leases
//! (month/holding.rs vacant_possession_cost), whether it owned the building (month/ownsites.rs) or bought it under
//! contract to build on (month/breakplans.rs). Where it does better to let the leases end, it waits for them.
#![cfg(feature = "typed-state")]

use engine_rs::month::{appraise, breakplans, firmreview, holding, lots, mark, ownsites, with_held};
use engine_rs::state::{JsMap, JsNum, types::{GameState, GameStateCityJobsItem, ParcelRecord, Rival}};
use std::io::Read;

/// A building this little let comes down as it is (month/firmplans.rs CLEAR_LET_MAX).
const LET_MAX: f64 = 0.2;
type Parcels = JsMap<ParcelRecord>;

fn inflate(bytes: &[u8]) -> String {
    let mut text = String::new();
    flate2::read::GzDecoder::new(bytes).read_to_string(&mut text).unwrap();
    text
}

/// A saved month of a town where clearing pays: `room` times the ground round each building.
fn town(state: &[u8], room: f64) -> Parcels {
    let mut p: Parcels = serde_json::from_str(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).unwrap();
    for (_, r) in p.0.iter_mut() { r.lotArea = JsNum(r.lotArea.0 * room); }
    assert!(engine_rs::parcels_load(&serde_json::to_string(&p).unwrap()).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(state)), "");
    p
}
/// Cheap building, and firms with the money for what they decide: what stops a teardown is the decision.
fn ready(s: &mut GameState, cost: f64) {
    s.econ.costIdx = JsNum(s.econ.costIdx.0 * cost);
    for r in s.rivals.iter_mut().filter(|r| r.failedM.is_none()) { r.cash = JsNum(2e9); }
}
fn stands(s: &GameState, p: &Parcels, bbl: &str) -> Option<ParcelRecord> {
    lots::resolve_rec_only(p, s, bbl).filter(|r| r.class.as_str() != "land" && r.bldgArea.0 > 0.0)
}
/// How much of the building is let, and what emptying it costs at the player's terms. `own`: the firm that holds it.
fn owed(s: &GameState, rec: &ParcelRecord, own: Option<&Rival>) -> (f64, f64) {
    let v = appraise::conveyed_vessel(s, rec, false, own.map(|r| mark::asset_grade(r, rec)));
    let d = appraise::owner_disclosure(rec, &v, own.map(|r| mark::deed_cond_idx(s, r, rec))).unwrap();
    let h = holding::as_if_owned(s, &rec.bbl, 0.0, &d, rec);
    (holding::physical_occ(rec, &h), holding::vacant_possession_cost(rec, &s.econ, &h, s.month.0))
}
/// The job begun on a lot this month, and every dollar the firm, its line, its investors and its lender have put into it.
fn put_up<'a>(was: &GameState, s: &'a GameState, ri: usize, bbl: &str) -> Option<(&'a GameStateCityJobsItem, f64)> {
    let j = s.cityJobs.iter().flatten().find(|j| j.bbl == bbl && j.startM.0 == s.month.0)?;
    let (now, then) = (&s.rivals[ri], &was.rivals[ri]);
    let line = |r: &Rival| r.lineBal.map_or(0.0, |v| v.0);
    let investors = now.jvs.as_ref().and_then(|m| m.get(bbl)).map_or(0.0, |v| v.lp.0);
    Some((j, then.cash.0 - now.cash.0 + line(now) - line(then) + investors + j.debt.map_or(0.0, |v| v.0)))
}

#[derive(Default)]
struct Seen { bought_out: usize, near_empty: usize, wrong: Vec<String> }
impl Seen {
    fn judge(&mut self, bbl: &str, (let_, owed): (f64, f64), paid: f64) {
        let due = if let_ > LET_MAX { owed.round() } else { 0.0 };
        if due > 0.0 { self.bought_out += 1 } else { self.near_empty += 1 }
        if (paid - due).abs() > 2.0 { self.wrong.push(format!("{bbl}, {:.0}% let: ${due:.0} buys the leases out, ${paid:.0} was paid to the tenants", let_ * 100.0)); }
    }
    fn close(&self, what: &str) {
        println!("{what}: {} bought out, {} near empty, {} wrong", self.bought_out, self.near_empty, self.wrong.len());
        assert!(self.bought_out >= 5, "{what}: {} let buildings cleared: too few to test anything", self.bought_out);
        assert!(self.wrong.is_empty(), "{what}: {} of {} teardowns did not pay what the leases cost\n{}", self.wrong.len(), self.bought_out + self.near_empty, self.wrong.join("\n"));
    }
}

#[cfg_attr(test, test)]
fn a_firm_clearing_its_own_let_building_pays_the_tenants_or_waits() {
    let p = town(include_bytes!("../regress/conserve-550991-m000.state.json.gz"), 3.0);
    with_held(|s| {
        ready(s, 0.5);
        let was = s.clone();
        let mut seen = Seen::default();
        let mut waited = 0;
        for ri in 0..was.rivals.len() {
            let Some(r) = was.rivals.get(ri).filter(|r| r.failedM.is_none()) else { continue };
            for bbl in &r.bbls {
                let Some(rec) = stands(&was, &p, bbl) else { continue };
                // this deed's review is due and no other's
                let due = |s: &mut GameState| {
                    let m = s.month.0;
                    let last = s.rivals[ri].lastReviewM.get_or_insert_with(JsMap::new);
                    for b in &r.bbls { last.set(b, JsNum(if b == bbl { m - 12.0 } else { m })); }
                };
                *s = was.clone();
                due(s);
                ownsites::review_own_sites(s, &p, ri);
                let let_now = owed(&was, &rec, Some(r));
                if stands(s, &p, bbl).is_none() {
                    // the works' first cheque is two fifths of the equity in them, and the job keeps the other three
                    let (j, up) = put_up(&was, s, ri, bbl).unwrap();
                    seen.judge(bbl, let_now, up - j.equityLeft.unwrap().0 / 0.6 * 0.4);
                } else if let_now.0 > LET_MAX {
                    // the same building reviewed again with its leases run out
                    if let Some(x) = s.econ.streetRolls.as_mut().and_then(|m| m.get_mut(bbl)) { x.t.clear(); }
                    if let Some(x) = s.econ.flatRolls.as_mut().and_then(|m| m.get_mut(bbl)) { x.occ = JsNum(0.0); }
                    due(s);
                    ownsites::review_own_sites(s, &p, ri);
                    if stands(s, &p, bbl).is_none() { waited += 1; }
                }
            }
        }
        println!("own sites: {waited} left standing for their leases, and cleared once empty");
        seen.close("own sites");
        assert!(waited >= 3, "{waited} buildings waited for their leases: too few to test anything");
        Ok(())
    })
    .unwrap();
}

#[cfg_attr(test, test)]
fn a_firm_clearing_a_building_it_contracted_for_pays_the_tenants_or_waits() {
    let mut seen = Seen::default();
    let (mut waited, mut cleared) = (0, Vec::new());
    for state in [&include_bytes!("../regress/conserve-550991-m012.state.json.gz")[..], include_bytes!("../regress/conserve-550991-m060.state.json.gz")] {
        let p = town(state, 6.0);
        let adj: JsMap<Vec<String>> = serde_json::from_str(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).unwrap();
        with_held(|s| {
            ready(s, 0.3);
            // the month's looks go to standing buildings only
            let keys: Vec<String> = p.keys().filter(|b| stands(s, &p, b).is_some()).map(String::from).collect();
            s.cityPlans = Some(Vec::new());
            for _ in 0..12 { firmreview::firm_dev_reviews(s, &p, &keys, Some(&adj)); }
            let was = s.clone();
            for pl in was.cityPlans.iter().flatten().filter(|x| x.redev == Some(true)) {
                let Some(rec) = stands(&was, &p, &pl.bbl) else { continue };
                // the plan comes due today, over leases at `rent` times what the tenants pay
                let due = |s: &mut GameState, rent: f64| {
                    *s = was.clone();
                    let mut due = pl.clone();
                    due.breakM = s.month;
                    s.cityPlans = Some(vec![due]);
                    // a copy of the roll an owner sent out before anybody was in: not who is in the building today
                    s.approaches.set(&pl.bbl, serde_json::from_value(serde_json::json!({ "q": s.month.0 - 11.0, "refused": false, "roll": [], "occ": 0 })).unwrap());
                    for t in s.econ.streetRolls.as_mut().and_then(|m| m.get_mut(&pl.bbl)).map_or(&mut [][..], |r| &mut r.t[..]) { t.rentPsf = JsNum(t.rentPsf.0 * rent); }
                    breakplans::break_committed_plans(s, &p, Some(&adj));
                };
                due(s, 1.0);
                if stands(s, &p, &pl.bbl).is_some() { continue; }
                let ri = was.rivals.iter().position(|r| Some(&r.id) == pl.firmId.as_ref()).unwrap();
                let (j, up) = put_up(&was, s, ri, &pl.bbl).unwrap();
                // the rest of the price went to the seller
                seen.judge(&pl.bbl, owed(&was, &rec, None), up - (j.site.unwrap().0 - pl.contract.as_ref().unwrap().deposit.0));
                // leases at ten times the rent are worth keeping: it takes the building and waits for them
                if was.econ.streetRolls.as_ref().and_then(|m| m.get(&pl.bbl)).is_none_or(|r| r.t.is_empty()) { continue; }
                due(s, 10.0);
                if stands(s, &p, &pl.bbl).is_some() { waited += 1; } else { cleared.push(pl.bbl.clone()); }
            }
            Ok(())
        })
        .unwrap();
    }
    println!("contracts: {waited} left standing for their leases, {} cleared over them", cleared.len());
    assert!(waited + cleared.len() >= 5, "{} dear rolls: too few to test anything", waited + cleared.len());
    seen.close("contracts");
    assert!(cleared.is_empty(), "contracts: {} buildings cleared over leases worth more left to end: {cleared:?}", cleared.len());
}

#[cfg(not(test))]
fn main() {
    a_firm_clearing_its_own_let_building_pays_the_tenants_or_waits();
    a_firm_clearing_a_building_it_contracted_for_pays_the_tenants_or_waits();
}
