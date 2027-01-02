//! THE NEXT LOAN TEST, READ AHEAD (month/loantest.rs): what the page warns a loan test will take is what the test takes.
//! Buildings are bought on loans and left to themselves, and each paydown the months then make is set beside what was read
//! the month before, and beside the figure on that month's own books, which the page used to show.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::streetmonth::DeskViews;
use engine_rs::month::{credit, lots, with_held};
use engine_rs::state::types::GameState;
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn month() {
    let run: Value = serde_json::from_str(&engine_rs::month_run_held(r#"{"prologue":true}"#, 0)).unwrap();
    assert!(run["at"].is_null());
}
fn ask(name: &str, args: Value) -> Value {
    let out = engine_rs::iface_call(name, &args.to_string(), true);
    assert!(!out.starts_with("error"), "{name}: {out}");
    serde_json::from_str(out.split_once('\u{1}').unwrap().1).unwrap()
}
/// (the loan's own start, what tests have taken so far, its rate, what is owed) by building
fn paid() -> HashMap<String, (f64, f64, f64, f64)> {
    look(|s| s.holdings.0.iter().filter_map(|(b, h)| h.loan.val().map(|l| (b.clone(), (l.originM.0, l.curedPaid.map_or(0.0, |v| v.0), l.ratePct.0, l.balance.0)))).collect())
}

struct Test { kind: String, taken: f64, ahead: f64, before: f64, year: Option<f64>,
    /// a tenant came or left in the test's own month (its income moved by a twentieth), which nobody could have said before it: on a paydown of 2% of a small
    /// loan, income 7% down that month took $3,022 where $2,159 was said
    moved: bool,
    /// a floating rate that moved in the test's own month: the loan the income carries moves with it, by this much. On a loan to
    /// value test, a value that moved that month: the lender's yearly appraisal goes 40% of the way to it. Income that moved
    /// that month is one month of the twelve tested, and a dollar a year carries $12 of loan: $318 less took $12,869 where
    /// $10,202 was said
    rate: f64 }
/// What each of these buildings would be appraised at today.
fn values(of: &[String]) -> HashMap<String, f64> {
    look(|s| lots::with_parcels(|p| {
        let (mut dv, mut snap) = (DeskViews::new(p), lots::TownSnap::new(s, p));
        of.iter().filter_map(|b| {
            let h = s.holdings.get(b)?.clone();
            let rec = lots::resolve_rec(p, s, &mut snap, b)?;
            Some((b.clone(), credit::live_holding_value(s, &mut dv, &rec, &h)))
        }).collect()
    }))
}

fn play(state: &[u8], months: usize) -> Vec<Test> { play_with(state, months, |_, _| {}) }
fn play_with(state: &[u8], months: usize, mut each: impl FnMut(&str, &Value)) -> Vec<Test> {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(state)), "");
    let mut out = Vec::new();
    // what was read of each loan's first failure, by the month it was read in
    let mut read: HashMap<String, Vec<(f64, f64, f64)>> = HashMap::new();
    let mut last: HashMap<String, (String, f64, f64, f64)> = HashMap::new();
    let mut was = paid();
    for m in 0..months {
        if m < 5 {
            look(|s| s.cash = JsNum(4e8));
            let list: Vec<(String, f64)> = look(|s| s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect());
            for (i, (bbl, px)) in list.iter().enumerate() {
                for product in [["harborFloat", "savings", "harbor"], ["harbor", "savings25", "harborFloat"]][i % 2] {
                    let r = actions::act_held("executePurchase", &json!([bbl, px, product, true, 1]).to_string()).unwrap();
                    if !r.contains("\"err\"") { break; }
                }
            }
            // nobody leases them: tenants leave, and the loans begin to fail
            look(|s| for h in s.holdings.0.iter_mut() { h.1.leasingHold = Some(true); });
            was = paid();
        }
        let now = look(|s| s.month.0);
        last.clear();
        for b in was.keys() {
            let t = ask("loanTestAhead", json!([b]));
            each(b, &t);
            if t["fails"].is_null() { continue; }
            let (at, need) = (t["fails"]["testM"].as_f64().unwrap(), t["fails"]["need"].as_f64().unwrap());
            read.entry(b.clone()).or_default().push((now, at, need));
            last.insert(b.clone(), (t["fails"]["kind"].as_str().unwrap().into(), at, need, ask("equityCureNeed", json!([b])).as_f64().unwrap()));
        }
        // (a building is appraised for the calendar year each January)
        let worth = if (now + 1.0) % 12.0 == 0.0 { values(&was.keys().cloned().collect::<Vec<_>>()) } else { HashMap::new() };
        month();
        let is = paid();
        for (b, (o, p, rate, owed)) in &is {
            let Some((o0, p0, rate0, _)) = was.get(b) else { continue };
            if o0 != o || p - p0 < 1.0 { continue; }
            let (kind, at, need, before) = last.get(b).cloned().unwrap_or(("unsaid".into(), 0.0, 0.0, 0.0));
            let year = read.get(b).and_then(|v| v.iter().find(|r| r.1 == now + 1.0 && r.0 <= now - 5.0)).map(|r| r.2);
            let (by, was_noi) = look(|s| { let n: Vec<f64> = s.holdings.get(b).unwrap().noi12.iter().flatten().map(|v| v.0).collect(); let k = n.len(); if k >= 2 { ((n[k - 1] - n[k - 2]).abs(), n[k - 2].abs()) } else { (0.0, 0.0) } });
            let moved = by > 0.05 * was_noi;
            let said = at == now + 1.0;
            let kind = if said { kind } else { "unsaid".into() };
            // An unexpected January markdown can itself trigger the test. In that
            // case there is no forecast kind. Count the change only when the new
            // LTV limit explains the exact whole-dollar cure and the old mark
            // would have covered the full pre-cure balance.
            let value = worth.get(b).map_or(0.0, |v| look(|s| {
                let h = s.holdings.get(b).unwrap();
                let Some(mark) = h.yrApprV else { return 0.0 };
                if kind == "LTV" { return 0.4 * owed * (mark.0 / v - 1.0).abs(); }
                if said || h.apprM.map(|m| m.0) != Some(now + 1.0) { return 0.0; }
                let Some(appraisal) = h.apprV else { return 0.0 };
                let limit = h.loan.val().unwrap().maxLTV.0;
                let covered = appraisal.0 * limit;
                let lost = 0.4 * (v.round() - mark.0) * limit;
                if (0.0..1.0).contains(&(covered - owed)) && owed + (p - p0) <= covered + lost { lost } else { 0.0 }
            }));
            out.push(Test { kind, taken: p - p0, ahead: if said { need } else { 0.0 }, before, year, moved, rate: owed * (rate / rate0 - 1.0).abs() + value + 12.0 * by });
        }
        was = is;
    }
    out
}

/// Every paydown was said the month before, on the test's own date, and far closer to it than that month's books were.
fn close(all: &[Test], at_least: usize) {
    let off = |a: f64, b: f64| (a - b).abs() / b;
    for t in all { if t.rate > 0.0 { println!("(its rate, value or income moved that month: ${:.0} on what is owed)", t.rate); } println!("{:6}{} took {:>9.0}  said {:>9.0} ({:>5.1}% off)  that month's books {:>9.0} ({:>5.1}% off)  six months or more before {:?}", t.kind, if t.moved { " (income moved)" } else { "" }, t.taken, t.ahead, 100.0 * off(t.ahead, t.taken), t.before, 100.0 * off(t.before, t.taken), t.year.map(f64::round)); }
    assert!(all.len() >= at_least, "{} tests took cash", all.len());
    // (the books are kept in whole dollars a month, and a dollar a month of income carries $144 of loan: a test missed by a few
    // hundred dollars is read a few dollars out, not wrong)
    let near = |t: &Test| off(t.ahead, t.taken) < 0.2 || (t.ahead - t.taken).abs() <= 5.0 * 144.0 + t.rate;
    for t in all { assert!(t.moved || near(t), "{} said, {} taken ({}), ${:.0} of it the month's own", t.ahead, t.taken, t.kind, t.rate); }
    let miss = |f: fn(&Test) -> f64| all.iter().map(|t| (f(t) - t.taken).abs()).sum::<f64>();
    let (ours, books) = (miss(|t| t.ahead), miss(|t| t.before));
    // (a third, not nothing: a rent can still change in the test's own month, and every miss is counted here, `moved` too)
    assert!(ours < books / 3.0, "{ours} off in all, that month's books {books}");
}

// (three games, a test each so they run side by side: 19 loan tests between them when written, and fewer asked for, since each game changes with the engine)
#[cfg_attr(test, test)]
fn a_year_in() { close(&play(include_bytes!("../regress/conserve-550991-m012.state.json.gz"), 64), 1); }
#[cfg_attr(test, test)]
fn five_years_in() { close(&play(include_bytes!("../regress/conserve-550991-m060.state.json.gz"), 40), 3); }
#[cfg_attr(test, test)]
fn ten_years_in() { close(&play(include_bytes!("../regress/conserve-550991-m120.state.json.gz"), 40), 3); }

#[cfg(not(test))]
fn main() { a_year_in(); five_years_in(); ten_years_in(); }

/// A RATE THAT FLOATS IS THE TEST'S TOO: "about $2,827" was said in May and June took $16K, because the rate had risen 0.15
/// points. What a quarter point more would take is read with the test, for a loan that floats and for no other.
#[cfg_attr(test, test)]
fn a_floating_rate_is_read_with_its_test() {
    let (mut floats, mut fixed) = (0, 0);
    let all = play_with(include_bytes!("../regress/conserve-550991-m060.state.json.gz"), 24, |b, t| {
        let f = &t["fails"];
        if f.is_null() || f["need"].as_f64().unwrap() <= 0.0 { return; }
        let floating = look(|s| engine_rs::month::balloon::floats(s.holdings.get(b).unwrap().loan.val().unwrap()));
        match f["rateUp"].as_f64() {
            Some(up) => { assert!(floating && up >= f["need"].as_f64().unwrap(), "{f}"); floats += 1; }
            None => { assert!(!floating, "{f}"); fixed += 1; }
        }
    });
    assert!(!all.is_empty() && floats > 0 && fixed > 0, "{floats} floating, {fixed} fixed");
}
