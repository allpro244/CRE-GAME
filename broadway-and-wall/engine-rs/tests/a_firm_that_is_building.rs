//! A FIRM WITH A JOB UNDER WAY CAN BE BOUGHT (actions/takeprivate.rs `run_close`, month/takeover.rs `assume_job`): its construction
//! loans are repaid with its debt, the job goes on as yours with its contractor, its month and its leases, a half-built site
//! counts at the work on it, as on the firm's balance sheet, and a firm out of money does not read Healthy.
#![cfg(feature = "typed-state")]

use engine_rs::month::with_held;
use engine_rs::state::types::GameState;
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn town(state: &[u8]) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(state)), "");
    look(|s| s.cash = JsNum(1e9));
}
const TOWNS: [&[u8]; 3] = [include_bytes!("../regress/conserve-550991-m060.state.json.gz"), include_bytes!("../regress/conserve-550991-m120.state.json.gz"), include_bytes!("../regress/conserve-550991-m239.state.json.gz")];
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn ask(name: &str, args: Value) -> Value {
    let out = engine_rs::iface_call(name, &args.to_string(), true);
    assert!(!out.starts_with("error"), "{name}: {out}");
    serde_json::from_str(out.split_once('\u{1}').unwrap().1).unwrap()
}
fn n(v: &Value, k: &str) -> f64 { v[k].as_f64().unwrap_or(f64::NAN) }
/// The firms with a job on a lot of their own, running or stopped.
fn builders() -> Vec<String> {
    look(|s| s.rivals.iter().filter(|r| r.failedM.is_none() && s.cityJobs.iter().flatten().any(|j| j.firmId.as_deref() == Some(r.id.as_str()) && r.bbls.contains(&j.bbl))).map(|r| r.id.clone()).collect())
}

#[cfg_attr(test, test)]
fn a_builder_is_bought_with_its_jobs() {
    let (mut seen, mut bought, mut carried, mut stopped) = (0, 0, 0, 0);
    for t in TOWNS {
        town(t);
        let start = look(|s| s.clone());
        for id in builders() {
            look(|s| *s = start.clone());
            seen += 1;
            let q = ask("takePrivateQuote", json!([id]));
            if q["available"] != true { println!("{}: {}", q["name"], q["why"]); continue; }
            let jobs = look(|s| s.cityJobs.iter().flatten().filter(|j| j.firmId.as_deref() == Some(id.as_str())).cloned().collect::<Vec<_>>());
            // the site counts at the work on it
            for j in &jobs {
                let d = q["deeds"].as_array().unwrap().iter().find(|d| d["bbl"] == j.bbl.as_str()).unwrap();
                let work = (j.spent.map_or(0.0, |v| v.0) - j.site.map_or(0.0, |v| v.0)).max(0.0);
                assert!(n(d, "value") >= work - 1.0 && d["work"]["stopped"] == (j.orphaned == Some(true)), "{}: {d}", q["name"]);
            }
            let t = ask("takePrivateTerms", json!([id, q["ask"], "debt"]));
            assert!(t["blocked"].is_null() && n(&t, "short") == 0.0, "{}: {} short {}", q["name"], t["blocked"], t["short"]);
            assert_eq!(t["jobs"], json!(jobs.len()));
            let lost = || look(|s| serde_json::to_string(&s.lenders).unwrap());
            let before = lost();
            let out = engine_rs::actions::act_held("offerTakePrivate", &json!([id, q["ask"], "debt"]).to_string()).unwrap();
            let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
            assert!(head["err"].is_null(), "{}", head["err"]);
            let charged = |t: &str| t.matches("stalled project sold").count();
            assert_eq!(charged(&before), charged(&lost()), "{}: a lender repaid at par booked a loss", q["name"]);
            look(|s| for j in &jobs {
                let d = s.developments.get(&j.bbl).expect("the job is not yours");
                assert!(s.holdings.get(&j.bbl).is_some_and(|h| h.loan.val().is_none()));
                if j.orphaned == Some(true) { stopped += 1; continue; }
                assert_eq!((d.gc.map(|v| v.0), d.sf.0, d.draw.map(|v| v.0), d.signed.clone().unwrap_or_default()), (j.gc.map(|v| v.0), j.sf.0, j.draw.map(|v| v.0), j.signed.clone().unwrap_or_default()));
                assert!((d.deliverM.0 - j.deliverM.0.max(s.month.0 + 1.0)).abs() < 1e-9, "opens {} and was due {}", d.deliverM.0, j.deliverM.0);
                assert!(!s.cityJobs.iter().flatten().any(|x| x.bbl == j.bbl), "the job is still the firm's too");
                if !d.signed.as_ref().is_none_or(|x| x.is_empty()) { carried += 1; }
            });
            println!("{}: {} job(s), asks {:.0}, needs {:.0}, {:.0} of it to finish", q["name"], jobs.len(), n(&q, "ask"), n(&t, "need"), n(&t, "toBuild"));
            // and the town plays on with them in it
            if bought < 3 {
                let run: Value = serde_json::from_str(&engine_rs::month_run_held(r#"{"prologue":true}"#, 0)).unwrap();
                assert!(run["at"].is_null(), "{}: the month stops at {}", q["name"], run["at"]);
            }
            bought += 1;
        }
        look(|s| *s = start);
    }
    println!("{seen} builders seen, {bought} bought, {carried} jobs with leases signed, {stopped} stopped");
    assert!(bought * 2 > seen, "{bought} of {seen}");
}

#[cfg_attr(test, test)]
fn a_stopped_job_starts_again_and_a_signed_lease_comes_across() {
    town(TOWNS[1]);
    let start = look(|s| s.clone());
    let id = builders().into_iter().find(|id| ask("takePrivateQuote", json!([id]))["available"] == true).expect("a builder for sale");
    let buy = || {
        let q = ask("takePrivateQuote", json!([id]));
        let out = engine_rs::actions::act_held("offerTakePrivate", &json!([id, q["ask"], "cash"]).to_string()).unwrap();
        let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap();
        assert!(head["err"].is_null() && look(|s| s.rivals.iter().any(|r| r.id == id && r.takenPrivateM.is_some())), "{head}");
    };
    let mine = |j: &engine_rs::state::types::GameStateCityJobsItem| j.firmId.as_deref() == Some(id.as_str());
    // stopped: what stands is still there after the month that clears a frame nobody took on
    let bbl = look(|s| { let j = s.cityJobs.iter_mut().flatten().find(|j| mine(j)).unwrap(); j.orphaned = Some(true); j.bbl.clone() });
    buy();
    let run: Value = serde_json::from_str(&engine_rs::month_run_held(r#"{"prologue":true}"#, 0)).unwrap();
    assert!(run["at"].is_null());
    assert!(look(|s| s.developments.get(&bbl).is_some()), "the stopped building was paid for and is gone");
    // running, with a lease signed and a centre's draw
    look(|s| { *s = start; let j = s.cityJobs.iter_mut().flatten().find(|j| mine(j)).unwrap(); j.draw = Some(JsNum(0.7));
        j.signed = Some(vec![serde_json::from_value(json!({ "sf": 2000, "use": "retail", "discount": 0, "name": "Harbor Books" })).unwrap()]); });
    buy();
    look(|s| { let d = s.developments.get(&bbl).unwrap(); assert_eq!((d.draw.map(|v| v.0), d.signed.as_ref().map_or(0, |v| v.len())), (Some(0.7), 1)); });
}

#[cfg_attr(test, test)]
fn a_buyer_that_cannot_finish_the_job_is_told_so() {
    town(TOWNS[1]);
    let start = look(|s| s.clone());
    let mut told = 0;
    for id in builders() {
        look(|s| *s = start.clone());
        let q = ask("takePrivateQuote", json!([id]));
        if q["available"] != true { continue; }
        let rich = ask("takePrivateTerms", json!([id, q["ask"], "cash"]));
        if !(n(&rich, "toBuild") > 50_000.0) { continue; }
        // enough to close, and nothing over
        look(|s| { s.cash = JsNum(n(&rich, "need") - n(&rich, "toBuild") + 1_000.0); s.loc.balance = JsNum(1e12); });
        let t = ask("takePrivateTerms", json!([id, q["ask"], "cash"]));
        assert!(n(&t, "short") > 0.0, "{}: closes with nothing to finish the job", q["name"]);
        assert!((n(&t, "need") - n(&t, "purse") - n(&t, "short")).abs() < 2.0, "{t}");
        told += 1;
        if told >= 4 { break; }
    }
    assert!(told > 0);
}

#[cfg_attr(test, test)]
fn a_firm_out_of_money_is_not_healthy() {
    town(TOWNS[2]);
    let firms: Vec<String> = look(|s| s.rivals.iter().filter(|r| r.failedM.is_none() && r.bbls.len() > 1 && r.debt.0 > 0.0).map(|r| r.id.clone()).collect());
    let start = look(|s| s.clone());
    let (mut fine, mut flagged) = (0, 0);
    for id in firms {
        look(|s| *s = start.clone());
        if ask("takePrivateQuote", json!([id]))["situation"] != "healthy" { continue; }
        fine += 1;
        look(|s| { let r = s.rivals.iter_mut().find(|r| r.id == id).unwrap(); r.cash = JsNum(3_000.0); r.uncalled = Some(JsNum(0.0)); r.distRecent = Some(JsNum(0.0)); r.lineBal = Some(JsNum(1e12)); });
        let q = ask("takePrivateQuote", json!([id]));
        if q["situation"] == "strained" { flagged += 1; if flagged == 1 { println!("{}", q["situationWhy"]); } }
    }
    println!("{fine} healthy firms; with $3K and no credit, {flagged} are under pressure");
    assert!(fine > 0 && flagged == fine, "{flagged} of {fine}");
}

#[cfg(not(test))]
fn main() {
    a_builder_is_bought_with_its_jobs();
    a_stopped_job_starts_again_and_a_signed_lease_comes_across();
    a_buyer_that_cannot_finish_the_job_is_told_so();
    a_firm_out_of_money_is_not_healthy();
}
