//! WHAT BUILDING COSTS (month/citygrowth.rs tick_crews, month/contractors.rs, month/tenders.rs, month/econ.rs build_cost). The
//! contractors price on the region's crews and work. When they priced on the mapped town's alone, one busy year there moved the
//! cost of every building, and a new game's first margin was struck on ten crews that nobody had counted.
#![cfg(feature = "typed-state")]

use engine_rs::month::with_held;
use serde_json::Value;
use std::io::Read;

fn gz(name: &str) -> String {
    let p = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("regress").join(name);
    let mut s = String::new();
    flate2::read::GzDecoder::new(std::fs::File::open(p).unwrap()).read_to_string(&mut s).unwrap();
    s
}
fn hold(text: &str) { assert_eq!(engine_rs::state_hold(text), ""); }
/// The recorded town at month `m`: m000 is an opening, the others are saves from before the crews were the region's.
fn town(m: &str) {
    assert!(!engine_rs::parcels_load(&gz("town0.parcels-6a0d2a4c.json.gz")).starts_with("error"));
    assert!(!engine_rs::adjacency_load(&gz("town0.adjacency.json.gz")).starts_with("error"));
    hold(&gz(&format!("conserve-550991-{m}.state.json.gz")));
}
fn month() {
    let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
    assert!(!r.starts_with("error"), "{r}");
}
fn step(name: &str) { let r = engine_rs::state_step_held(name); assert!(!r.starts_with("error"), "{name}: {r}"); }
fn econ() -> Value { serde_json::from_str::<Value>(&engine_rs::state_held()).unwrap()["econ"].take() }
fn n(v: &Value) -> f64 { v.as_f64().unwrap_or(f64::NAN) }
/// The margin a job of `load` typical ones (26,000 sf) is expected to draw.
fn expected(e: &Value, load: f64) -> f64 {
    let i = e["tenderExp"]["loads"].as_array().unwrap().iter().position(|x| n(x) == load).unwrap();
    n(&e["tenderExp"]["markup"][i])
}
/// Building cost is the inputs and the going margin on them, and nothing else.
fn adds_up(e: &Value) { let c = n(&e["costInputIdx"]) * (1.0 + n(&e["gcs"]["idx"])); assert!((c / n(&e["costIdx"]) - 1.0).abs() < 1e-9, "{c} against {}", e["costIdx"]); }

#[test]
fn a_new_game_opens_at_the_bid_a_typical_job_draws() {
    town("m000");
    let was = n(&econ()["costIdx"]);
    month();
    let e = econ();
    adds_up(&e);
    let (idx, typical) = (n(&e["gcs"]["idx"]), expected(&e, 1.0));
    println!("month 1: going margin {:.1}%, a typical job {:.1}%, crews {:.0}, {:.0} of their loads off the map", idx * 100.0, typical * 100.0, n(&e["crewWorkforce"]), n(&e["crewAway"]));
    assert_eq!(n(&e["costIdx"]), was, "the first month moved what building costs");
    // (what is between them is the jobs that broke ground after the book opened that month)
    assert!((idx - typical).abs() < 0.01, "the game opens at a margin of {idx} where a typical job draws {typical}");
    for _ in 1..12 { month(); }
    let e = econ();
    let (idx, typical) = (n(&e["gcs"]["idx"]), expected(&e, 1.0));
    println!("month 12: going margin {:.1}%, a typical job {:.1}%", idx * 100.0, typical * 100.0);
    assert!((idx - typical).abs() < 0.04, "a year on the margin is {idx} where a typical job draws {typical}");
}

#[test]
fn a_tenth_more_work_in_town_hardly_moves_a_bid() {
    town("m120");
    month();
    let base = engine_rs::state_held();
    // the town's jobs and its plans, `k` times as large
    let bid = |k: f64| {
        hold(&base);
        with_held(|s| {
            for j in s.cityJobs.iter_mut().flatten() { j.sf.0 *= k; }
            for m in [&mut s.econ.filed, &mut s.econ.startOwed] { for (_, v) in m.iter_mut().flat_map(|m| m.0.iter_mut()) { v.0 *= k; } }
            Ok(())
        }).unwrap();
        step("tickCrews");
        step("strikeExpectedTenders");
        expected(&econ(), 1.0)
    };
    let (now, more) = (bid(1.0), bid(1.1));
    let up = (1.0 + more) / (1.0 + now) - 1.0;
    println!("a typical job draws {:.2}%, with a tenth more work in town {:.2}%: it costs {:.2}% more", now * 100.0, more * 100.0, up * 100.0);
    // in the US's metros 10% more permits goes with 0.17 to 0.26% dearer building (Gyourko and Saiz 2004, Wharton working paper 453,
    // tables 3 and 4: https://realestate.wharton.upenn.edu/wp-content/uploads/2017/03/453.pdf)
    assert!(up > 0.0 && up < 0.005, "a tenth more work in town lifts the cost by {up}");
}

#[test]
fn a_plan_fills_no_crew_and_counts_in_demand_at_the_share_that_starts() {
    town("m120");
    month();
    let base = engine_rs::state_held();
    let books = |start: f64| {
        hold(&base);
        with_held(|s| {
            for m in [&mut s.econ.filed, &mut s.econ.startOwed] { for (_, v) in m.as_mut().unwrap().0.iter_mut() { v.0 = 260_000.0; } }
            for (_, v) in s.econ.planRho.as_mut().unwrap().0.iter_mut() { v.0 = start; }
            Ok(())
        }).unwrap();
        step("tickCrews");
        let e = econ();
        (n(&e["crewUtil"]), n(&e["buildDemand"]))
    };
    let (none, quarter, all) = (books(0.0), books(0.25), books(1.0));
    println!("40 jobs planned, none, a quarter or all of them starting: crews {:.3} {:.3} {:.3} busy, demand {:.3} {:.3} {:.3}", none.0, quarter.0, all.0, none.1, quarter.1, all.1);
    assert!(none.0 == quarter.0 && quarter.0 == all.0, "a plan with no contract keeps a crew busy");
    assert!(all.1 > none.1 && ((all.1 - none.1) / (quarter.1 - none.1) - 4.0).abs() < 1e-6, "plans do not count at the share that starts");
}

#[test]
fn an_older_save_costs_the_same_the_day_it_loads() {
    for m in ["m012", "m060", "m120", "m239"] {
        town(m);
        let e = econ();
        let (cost, crews) = (n(&e["costIdx"]), n(&e["crewWorkforce"]));
        let backing = |e: &Value| e["gcs"]["firms"].as_array().unwrap().iter().filter(|f| f["failedM"].is_null()).map(|f| n(&f["cash"])).sum::<f64>() / n(&e["crewWorkforce"]);
        let had = backing(&e);
        step("tickCrews");
        let e = econ();
        println!("{m}: crews {crews:.0} to {:.0}, margin {:.1}%, cost {cost:.4}", n(&e["crewWorkforce"]), n(&e["gcs"]["idx"]) * 100.0);
        assert_eq!(n(&e["costIdx"]), cost, "{m}: counting the region's crews moved the cost");
        adds_up(&e);
        assert!(n(&e["crewWorkforce"]) > 2.0 * crews, "{m}: {crews} crews in town, {} in the region", e["crewWorkforce"]);
        assert!((backing(&e) / had - 1.0).abs() < 1e-9, "{m}: a crew's backing went from {had} to {}", backing(&e));
        // once: the next month counts on
        let idx = n(&e["gcs"]["idx"]);
        step("tickCrews");
        assert_eq!(n(&econ()["gcs"]["idx"]), idx, "{m}: the book was struck twice");
        // and played from the save, no month jumps
        town(m);
        let (mut last, mut inputs, mut moved) = (cost, 0.0, Vec::new());
        for i in 1..=6 {
            month();
            let e = econ();
            adds_up(&e);
            let now = n(&e["costIdx"]);
            println!("{m} +{i}: cost {now:.4}, margin {:.4}, busy {:.3}, inputs {:?}", n(&e["gcs"]["idx"]), n(&e["crewUtil"]), n(&e["costInputIdx"]));
            let put_in = n(&e["costInputIdx"]);
            moved.push((now / last, now / last / (put_in / inputs)));
            (last, inputs) = (now, put_in);
        }
        println!("{m}: a month's cost, and what a builder adds to its inputs {moved:?}");
    }
}

#[test]
fn a_save_from_a_games_first_month_keeps_its_contractors() {
    town("m012");
    // such a save's contractors have no capital yet, and the jobs they opened with were let below cost
    with_held(|s| {
        let b = s.econ.gcs.as_mut().unwrap();
        b.funded = None;
        for f in &mut b.firms { f.cash.0 = 0.0; }
        for j in s.cityJobs.iter_mut().flatten() { j.gcBid = j.gc.map(|_| engine_rs::state::JsNum(-0.2)); }
        Ok(())
    }).unwrap();
    for _ in 0..2 { month(); }
    let e = econ();
    for f in e["gcs"]["firms"].as_array().unwrap() { assert!(f["failedM"].is_null() && n(&f["cash"]) > 0.0, "{} went under at once: {f}", f["name"]); }
}

#[test]
fn only_prices_and_pay_move_the_inputs() {
    town("m120");
    month();
    let mut was = econ();
    for _ in 0..12 {
        month();
        let e = econ();
        let of = |e: &Value, k: &str| n(&e["costInputsPrev"][k]);
        // econ.rs build_cost: 55% materials and 45% site labour, whose work gets 0.7% a year cheaper
        let want = 0.55 * (of(&e, "mat") / of(&was, "mat") - 1.0) + 0.45 * (of(&e, "wage") / of(&was, "wage") - 1.0 - 0.007 / 12.0);
        let got = n(&e["costInputIdx"]) / n(&was["costInputIdx"]) - 1.0;
        assert!((got - want).abs() < 1e-9, "the inputs moved {got}, materials and pay {want}");
        was = e;
    }
}

/// City, Markets, Construction: a foot by what it pays for adds up to the figure the Today tab shows, and a taller one costs more.
#[test]
fn the_cost_of_a_foot_is_the_sum_of_its_parts() {
    town("m120");
    month();
    let e = econ();
    let read = |name: &str, k: &str| -> Value {
        let out = engine_rs::iface_call(name, &serde_json::json!([{ "costIdx": e["costIdx"], "costInputIdx": e["costInputIdx"] }, k]).to_string(), true);
        serde_json::from_str(out.split('\u{1}').nth(1).unwrap_or_else(|| panic!("{out}"))).unwrap()
    };
    for k in ["office", "retail", "multifamily", "industrial"] {
        let (all, r) = (n(&read("classBuildCostPsf", k)), read("buildCostRead", k));
        let sum = n(&r["inputs"]) + n(&r["markup"]) + n(&r["soft"]);
        assert!(all > 0.0 && (sum - all).abs() < 1e-9 && (n(&r["total"]) - all).abs() < 1e-9, "{k}: {r} against {all}");
        assert!((n(&r["markup"]) / n(&r["inputs"]) - n(&e["gcs"]["idx"])).abs() < 1e-9, "{k}: the markup is the contractors' own");
        let tall: Vec<f64> = r["heights"].as_array().unwrap().iter().map(|h| n(&h["psf"])).collect();
        if k == "office" || k == "multifamily" {
            assert!((tall[0] - all).abs() < 1e-9 && tall.windows(2).all(|w| w[1] > w[0]), "{k}: {tall:?}");
        } else { assert!(tall.is_empty()); }
    }
}
