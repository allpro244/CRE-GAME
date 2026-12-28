//! You click, and ground breaks that month: a competitor's plans wait for the city, yours are never filed (owner, 28 December 2026).
//! And a building put up to be sold is a builder's stock (FINDINGS_BUILDERS.md).
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::{sale, with_held};
use engine_rs::state::types::GameState;
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::collections::HashSet;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
/// The saved town in its tenth year, with money to buy in it.
fn town() { town_at(include_bytes!("../regress/conserve-550991-m120.state.json.gz")) }
fn town_at(save: &[u8]) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(save)), "");
    look(|s| s.cash = JsNum(1e8));
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn act(name: &str, args: Value) -> Result<String, String> {
    let out = actions::act_held(name, &args.to_string()).unwrap();
    let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
    match head["err"].as_str() { Some(e) => Err(e.to_string()), None => Ok(head["msg"].as_str().unwrap_or("").to_string()) }
}
fn building(b: &str) -> bool { look(|s| s.developments.get(b).is_some()) }

/// Lots of the town nobody owns, and a job to try on one.
fn bare() -> Vec<String> {
    look(|s| engine_rs::month::lots::with_parcels(|p| p.0.iter().filter(|(b, r)| !(r.bldgArea.0 > 0.0) && s.holdings.get(b).is_none()).map(|(b, _)| b.clone()).collect()))
}
/// `b` built on now: under way from this month, its first draw paid and in the books.
fn breaks_ground(b: &str) -> bool {
    let (month, cash) = look(|s| (s.month.0, s.cash.0));
    if act("startDevelopment", json!([b, "multifamily", 3, 0.6, "gmp"])).is_err() { return false; }
    look(|s| {
        let d = s.developments.get(b).unwrap_or_else(|| panic!("{b}: the click was taken and nothing began"));
        assert_eq!(d.startM.0, month);
        assert!(d.equitySpent.0 > 0.0 && s.cash.0 < cash, "{b}: under way with no first draw");
        assert!(!s.cityPlans.iter().flatten().any(|p| p.bbl == b), "{b}: your building is in line with the city");
    });
    true
}

/// The month you buy a lot you can build on it, and that month's click starts the job.
#[cfg_attr(test, test)]
fn you_wait_for_nobody() {
    town();
    let began = bare().iter().filter(|b| act("executePurchase", json!([b, 100_000.0, "cash", true, 1])).is_ok() && breaks_ground(b)).take(3).count();
    assert_eq!(began, 3, "too few lots to build on");
    assert!(actions::act_held("filePlans", "[\"x\"]").is_err(), "plans can still be filed");
}

/// The old building comes down and the new one starts in the same month.
#[cfg_attr(test, test)]
fn a_cleared_lot_is_built_on_the_month_it_is_cleared() {
    town();
    let built: Vec<(String, f64)> = look(|s| engine_rs::month::lots::with_parcels(|p| s.listings.iter().filter(|l| l.halfBuilt.is_none() && p.get(&l.bbl).is_some_and(|r| r.bldgArea.0 > 0.0)).map(|l| (l.bbl.clone(), l.ask.0)).collect()));
    for (b, ask) in built {
        if act("executePurchase", json!([b, ask, "cash", false, 1])).is_err() { continue; }
        let _ = act("buyOutTenants", json!([b]));
        if act("demolish", json!([b])).is_ok() && breaks_ground(&b) { return; }
    }
    panic!("no building could be cleared and replaced");
}

/// A save from the two days when plans went to the city: filed or answered, it opens, keeps the draft, and the lot is built on at once.
#[cfg_attr(test, test)]
fn plans_in_an_old_save_hold_nothing_up() {
    town();
    let mut seen = 0;
    for b in bare() {
        if act("executePurchase", json!([b, 100_000.0, "cash", true, 1])).is_err() { continue; }
        for wait in [15.0, -3.0] {
            let mut save: Value = look(|s| serde_json::to_value(&*s).unwrap());
            let at = save["month"].as_f64().unwrap() + wait;
            let h = &mut save["holdings"][b.as_str()];
            h["plansM"] = json!(at);
            h["devDraft"] = json!({ "tab": "programme", "use": "multifamily", "cov": 0.6, "floors": 3, "contract": "gmp", "ltcWant": 1, "bank": "", "spec": 0.5, "split": { "retail": 15, "office": 45, "multifamily": 40 } });
            assert_eq!(engine_rs::state_hold(&save.to_string()), "", "a save with plans in it did not open");
            assert!(look(|s| s.holdings.get(&b).unwrap().devDraft.as_ref().is_some_and(|d| d.floors.0 == 3.0)), "{b}: the draft was lost");
            if wait < 0.0 && breaks_ground(&b) { seen += 1; } else if wait > 0.0 {
                let kept: String = look(|s| serde_json::to_string(&*s).unwrap());
                if breaks_ground(&b) { seen += 1; }
                assert_eq!(engine_rs::state_hold(&kept), "");
            }
        }
        if seen >= 2 { return; }
    }
    panic!("no lot to build on");
}
fn play() {
    let run: Value = serde_json::from_str(&engine_rs::month_run_held(r#"{"prologue":true}"#, 0)).unwrap();
    assert!(run["at"].is_null());
}

/// A tenant that signs for a building gives you a year to start it, the usual clause: nothing stands between you and the start.
#[cfg_attr(test, test)]
fn a_signed_tenant_gives_you_a_year() {
    town();
    let bare: Vec<String> = look(|s| engine_rs::month::lots::with_parcels(|p| p.0.iter().filter(|(b, r)| !(r.bldgArea.0 > 0.0) && s.holdings.get(b).is_none()).map(|(b, _)| b.clone()).collect()));
    let mut offered = 0;
    for b in bare {
        if act("executePurchase", json!([b, 100_000.0, "cash", true, 1])).is_err() { continue; }
        for u in ["industrial", "retail", "office"] { if act("proposeBuildToSuit", json!([b, u, 1, 0.6, 15])).is_ok() { offered += 1; break; } }
        if offered >= 12 { break; }
    }
    assert!(offered > 0, "no site to offer");
    for _ in 0..90 {
        look(|s| for (_, h) in s.holdings.0.iter_mut() { if let Some(o) = h.btsOffer.as_mut() { o.lookAcc = Some(JsNum(0.9999)); } });
        play();
        if let Some((signed, by)) = look(|s| s.btsProspects.as_ref().and_then(|m| m.0.first().map(|(_, x)| (x.signedM.0, x.startByM.unwrap().0)))) {
            assert_eq!(by, signed + 12.0);
            return;
        }
    }
    panic!("no tenant signed");
}

/// A competitor's building on a lot it already owns had its plans before the city.
#[cfg_attr(test, test)]
fn a_competitor_waits_on_its_own_lot() {
    town();
    let mut began = 0;
    for _ in 0..48 {
        let (jobs, plans): (HashSet<String>, HashSet<String>) = look(|s| (s.cityJobs.iter().flatten().map(|j| j.bbl.clone()).collect(),
            s.cityPlans.iter().flatten().map(|p| p.bbl.clone()).chain(s.rivals.iter().flat_map(|r| r.approved.iter().flat_map(|a| &a.0).map(|(b, _)| b.clone()))).collect()));
        let run: Value = serde_json::from_str(&engine_rs::month_run_held(r#"{"prologue":true}"#, 0)).unwrap();
        assert!(run["at"].is_null());
        for (b, reuse) in look(|s| s.cityJobs.iter().flatten().map(|j| (j.bbl.clone(), j.shell.is_some())).collect::<Vec<_>>()) {
            if reuse || jobs.contains(&b) { continue; }
            began += 1;
            assert!(plans.contains(&b), "{b}: ground broke with no plans before the city");
        }
    }
    println!("{began} began");
    assert!(began > 0, "nothing began in four years");
}

/// The city's answer stands while a competitor holds the lot: a job it could not pay for the month the
/// answer came starts later without asking again. It used to file afresh and wait 19 months more.
#[cfg_attr(test, test)]
fn an_answer_stands_for_a_competitor_too() {
    let (mut kept, mut late) = (HashSet::new(), 0);
    // (two towns: in the first a competitor built on two such lots in six years at best, too few to survive any change to who bids)
    for save in [&include_bytes!("../regress/conserve-550991-m120.state.json.gz")[..], &include_bytes!("../regress/conserve-550991-m060.state.json.gz")[..]] { town_at(save); for _ in 0..72 {
        let before: HashSet<(String, String)> = look(|s| s.rivals.iter().flat_map(|r| r.approved.iter().flat_map(|a| &a.0).map(|(b, _)| (r.id.clone(), b.clone()))).collect());
        let jobs: HashSet<String> = look(|s| s.cityJobs.iter().flatten().map(|j| j.bbl.clone()).collect());
        play();
        look(|s| {
            for r in &s.rivals { for (b, _) in r.approved.iter().flat_map(|a| &a.0) {
                assert!(r.bbls.contains(b), "{b}: {} has the city's answer for a lot it no longer owns", r.name);
                assert!(!s.cityPlans.iter().flatten().any(|p| p.bbl == *b), "{b}: asked the city twice");
                kept.insert(b.clone());
            } }
            late += s.cityJobs.iter().flatten().filter(|j| !jobs.contains(&j.bbl) && before.iter().any(|(f, b)| *b == j.bbl && Some(f) == j.firmId.as_ref())).count();
        });
    } }
    println!("{} lots kept their answer, {late} built on later", kept.len());
    assert!(late > 0, "{} lots kept their answer and none was built on", kept.len());
}

/// Sold within a year of its opening, the profit is income, and there is no swap. Kept longer, it is an investment.
#[cfg_attr(test, test)]
fn a_building_put_up_to_be_sold_is_taxed_as_income() {
    town();
    look(|s| {
        let mut h = s.holdings.0[0].1.clone();
        let price = 10.0 * h.costBasis.0.max(1.0);
        h.deliveredM = Some(JsNum(s.month.0 - 24.0));
        let (_, _, kept, _, up) = sale::sale_tax_quote(&h, price, s);
        assert!(sale::sale_closes_into_exchange(s, &h, kept) || sale::exchange_needs_consent(s, &h));
        h.deliveredM = Some(JsNum(s.month.0 - 6.0));
        let (_, _, built, _, _) = sale::sale_tax_quote(&h, price, s);
        assert!(built > kept && up > 0.0, "taxed ${built:.0} six months after it opened and ${kept:.0} two years after");
        assert!(!sale::sale_closes_into_exchange(s, &h, built), "a builder's stock was swapped");
    });
}

#[cfg(not(test))]
fn main() {}
