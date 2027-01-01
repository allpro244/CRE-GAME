//! You click, and ground breaks that month: nobody's plans wait for the city (owner, 28 and 29 December 2026).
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

/// A competitor builds on a lot it already owns the month it decides to, with no plans on file, and on a site it signs for the
/// month it closes on it.
#[cfg_attr(test, test)]
fn a_competitor_waits_for_nobody_either() {
    // two years from each of two points while the town still grows
    let starts: [&[u8]; 2] = [include_bytes!("../regress/conserve-550991-m012.state.json.gz"), include_bytes!("../regress/conserve-550991-m060.state.json.gz")];
    let (mut own, mut signed) = (0, 0);
    for t in 0..24 * starts.len() {
        if t % 24 == 0 { town_at(starts[t / 24]); }
        let (jobs, plans): (HashSet<String>, HashSet<String>) = look(|s| (s.cityJobs.iter().flatten().map(|j| j.bbl.clone()).collect(), s.cityPlans.iter().flatten().map(|p| p.bbl.clone()).collect()));
        play();
        look(|s| {
            for j in s.cityJobs.iter().flatten().filter(|j| j.shell.is_none() && !jobs.contains(&j.bbl)) { if plans.contains(&j.bbl) { signed += 1 } else { own += 1 } }
            // (one more month where the site is being talked about)
            for p in s.cityPlans.iter().flatten() { assert!(s.month.0 <= p.decidedM.0 + 3.0 || s.talks.as_ref().is_some_and(|t| t.get(&p.bbl).is_some()) || s.negs.iter().flat_map(|m| &m.0).any(|(_, n)| n.bbl == p.bbl), "{}: signed for in {} and still waiting", p.bbl, p.decidedM.0); }
        });
    }
    println!("{own} on lots owned, {signed} on sites signed for");
    assert!(own > 0 && signed > 0);
}

/// A save from when a competitor's plans went to the city opens, and its sites bought long ago break ground the next month.
#[cfg_attr(test, test)]
fn an_old_save_does_not_wait_out_its_plans() {
    town();
    // each firm's bare lots with a scheme on file, the site bought 10 months ago and the city's answer 9 months off
    let filed: Vec<(String, String, String, f64)> = look(|s| s.rivals.iter().filter(|r| r.failedM.is_none() && r.retiredM.is_none())
        .flat_map(|r| r.bbls.iter().map(|b| (r.id.clone(), b.clone()))).collect::<Vec<_>>()).into_iter().filter_map(|(f, b)| {
            let read = look(|s| engine_rs::actions::valuereads::run("landRead", s, &[json!(b)])).unwrap().ret?;
            Some((f, b, read["best"]["use"].as_str()?.to_string(), read["best"]["floors"].as_f64()?))
        }).collect();
    let mut old: Value = look(|s| serde_json::to_value(&*s).unwrap());
    let (month, plans) = (old["month"].as_f64().unwrap(), old["cityPlans"].as_array_mut().unwrap());
    plans.clear();
    for (f, b, u, floors) in &filed {
        plans.push(json!({ "bbl": b, "use": u, "floors": floors, "plate": 0.6, "spec": 0.5, "ltc": 0.6, "decidedM": month - 10.0, "breakM": month + 9.0, "firmId": f, "contract": { "price": 1, "deposit": 1, "limit": 1 } }));
    }
    for r in old["rivals"].as_array_mut().unwrap() { r["approved"] = json!({ "x": month }); }
    engine_rs::month::hold_state(serde_json::from_value(old).expect("an old save opens"));
    engine_rs::month::step_held("breakCommittedPlans").unwrap();
    let began = look(|s| {
        // (one its firm is talking about selling waits for the answer, a month at a time)
        assert!(!s.cityPlans.iter().flatten().any(|p| p.breakM.0 > s.month.0 + 1.0), "a site already bought still waits");
        filed.iter().filter(|x| s.cityJobs.iter().flatten().any(|j| j.bbl == x.1)).count()
    });
    println!("{} schemes on file, {began} broke ground", filed.len());
    assert!(began > 0, "{} schemes on file and none broke ground", filed.len());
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
