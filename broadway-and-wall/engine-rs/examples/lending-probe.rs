// A GAME PLAYED FOR DECADES BY A BORROWER, AND ANY PAGE'S READ ASKED OF IT: what the lending audit measures with.
//   lending-probe parcels.json adjacency.json size seed <new|state.json>        then one command a line on stdin:
//     month N [bot]   N months, the bot (a borrower that buys on credit and keeps its loans paid) playing them
//     year            one line of the year: lenders, new loans, late loans, firms, prices (measure/table.mjs reads it)
//     save PATH       the state as JSON
//     ask NAME ARGS   a read, args a JSON list, its answer as JSON
//     act NAME ARGS   an action: ok, or the refusal
//     cash X          the player's cash set (a probe's own money, never a finding)
use engine_rs::actions::{act_held, call_held};
use engine_rs::month::{heldviews, with_held};
use engine_rs::state::{types::*, JsNum};
use serde_json::{json, Value};
use std::io::{BufRead, Write};

fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn fresh() { heldviews::new_hold(); engine_rs::actions::drop_copy(); }
fn ask(name: &str, a: &str) -> Result<Value, String> {
    let t = call_held(name, a, true)?;
    Ok(serde_json::from_str(t.split('\u{1}').nth(1).unwrap_or("null")).unwrap_or(Value::Null))
}
fn q(name: &str, a: Value) -> Value { ask(name, &a.to_string()).unwrap_or(Value::Null) }
fn act(name: &str, a: &str) -> Result<(), String> {
    let t = act_held(name, a)?;
    let h: Value = serde_json::from_str(t.split('\u{1}').next().unwrap()).unwrap_or(Value::Null);
    h["err"].as_str().map_or(Ok(()), |e| Err(e.to_string()))
}
fn f(v: &Value, k: &str) -> f64 { v[k].as_f64().unwrap_or(0.0) }
fn month() -> bool {
    if look(|s| s.gameOver.val().is_some()) { look(|s| { s.gameOver = engine_rs::state::Nullable::Null; s.cash = JsNum(8e6 * s.econ.cpi.map_or(1.0, |c| c.0)); }); fresh(); println!("# the player failed and was given new cash"); }
    let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
    engine_rs::actions::drop_copy();
    r.starts_with("{\"at\":null")
}
const DESKS: [&str; 9] = ["conduit", "agencyFixed", "savings", "savings25", "harbor", "bowline", "ashford", "pelican", "agencyArm"];
/// One building a quarter at most, out of half its cash, at 70% of what the lender with the lowest rate would lend; loans near their date refinanced.
fn bot() {
    let m = look(|s| s.month.0) as i64;
    if m % 3 != 1 { return; }
    let (cash, held) = look(|s| (s.cash.0, s.holdings.0.iter().map(|(b, h)| (b.to_string(), h.loan.val().filter(|l| l.balance.0 > 0.0).map(|l| l.maturityM.0))).collect::<Vec<_>>()));
    for (b, due) in &held {
        if due.is_none_or(|d| d - m as f64 > 12.0) { continue; }
        let rq = q("refiQuotes", json!([b]));
        let mut best: Option<(f64, String, f64)> = None;
        for x in rq["quotes"].as_array().into_iter().flatten() {
            if x["available"] != json!(true) { continue; }
            let most = f(x, "maxProceeds");
            let need = f(&rq, "payoff") * 1.03;
            if most * 1.0 >= need && best.as_ref().is_none_or(|w| f(x, "ratePct") < w.0) { best = Some((f(x, "ratePct"), x["id"].as_str().unwrap().into(), (need / most).min(1.0))); }
        }
        if let Some((_, id, lev)) = best { let _ = act("refinance", &json!([b, id, lev.max(0.6)]).to_string()); fresh(); }
    }
    let ls: Vec<(String, f64)> = look(|s| s.listings.iter().filter(|l| l.halfBuilt.is_none()).map(|l| (l.bbl.clone(), l.ask.0)).collect());
    let mut best: Option<(f64, String, f64, &str)> = None;
    for (b, px) in ls.iter().filter(|l| l.1 * 0.35 < cash * 0.5) { for id in DESKS {
        let x = q("buyQuote", json!([b, px, id, 0.8]));
        if !(f(&x, "principal") > 0.0) || f(&x, "equity") > cash * 0.5 { continue; }
        let r = f(&x, "ratePct");
        // the largest it can afford, at the lowest rate
        if best.as_ref().is_none_or(|w| *px > w.2 * 1.05 || (*b == w.1 && r < w.0)) { best = Some((r, b.clone(), *px, id)); }
    } }
    if let Some((_, b, px, id)) = best { let _ = act("executePurchase", &json!([b, px, id, false, 0.8]).to_string()); fresh(); }
}
/// One line a year: the lenders, the year's new loans [who, lender, product, class, balance, rate, loan to value, months to maturity], every loan's state, the firms, the economy.
fn year() -> Value {
    look(|s| {
        let m = s.month.0;
        let mut new = Vec::new(); let (mut n, mut late, mut foreclosing) = (0, 0, 0); let (mut bal, mut worth) = (0.0, 0.0);
        let all = serde_json::to_value(&*s).unwrap();
        for (who, k) in [("firm", "cityLoans"), ("owner", "streetLoans")] {
            for l in all[k].as_object().into_iter().flatten().map(|x| x.1) {
                let b = f(l, "balance"); if !(b > 0.0) { continue; }
                let val = if who == "firm" { f(l, "origValue") } else { f(l, "value") };
                n += 1; bal += b; worth += val;
                match l["status"].as_str() { Some("default") | Some("workout") | Some("delinquent") => late += 1, Some("foreclosure") => foreclosing += 1, _ => {} }
                if f(l, "originM") > m - 12.0 { new.push(json!([who, l["lender"], l["product"], l["klass"], b.round(), f(l, "ratePct"), if val > 1.0 { (b / val * 1000.0).round() / 1000.0 } else { 0.0 }, f(l, "maturityM") - f(l, "originM")])); }
            }
        }
        let player: Vec<Value> = s.holdings.0.iter().filter_map(|(_, h)| h.loan.val()).filter(|l| l.balance.0 > 0.0).map(|l| json!([l.product, l.product, l.balance.0.round(), l.ratePct.0, l.maturityM.0])).collect();
        let lenders: Vec<Value> = all["lenders"].as_array().into_iter().flatten().map(|l| json!({ "name": l["name"], "kind": l["kind"], "book": f(l, "book").round(), "capital": f(l, "capital").round(), "px": l["px"], "failedM": l["failedM"], "py": l["incPrevYr"], "chargeOffsTotal": f(l, "chargeOffsTotal").round() })).collect();
        let firms = all["rivals"].as_array().unwrap();
        let alive: Vec<&Value> = firms.iter().filter(|r| r["failedM"].is_null()).collect();
        let sum = |k: &str| alive.iter().map(|r| f(r, k)).sum::<f64>().round();
        let failed: Vec<Value> = firms.iter().filter(|r| f(r, "failedM") > m - 12.0).map(|r| r["endReason"].clone()).collect();
        let jobs: Vec<Value> = all["cityJobs"].as_object().map(|o| o.values().cloned().collect::<Vec<_>>()).or_else(|| all["cityJobs"].as_array().cloned()).unwrap_or_default().iter().map(|j| json!([j["lender"], j["use"], f(j, "commitment").round(), f(j, "ratePct"), f(j, "startM")])).collect();
        let e = &all["econ"];
        json!({ "m": m, "cpi": e["cpi"], "u": e["unemployment"], "phase": e["phase"], "short": e["shortIndex"], "long": e["indexRate"], "creditNat": e["creditNat"], "cap": e["capRate"], "rent": e["rentIdx"], "land": e["landIdx"],
            "n": n, "bal": f64::round(bal), "worth": f64::round(worth), "late": late, "foreclosing": foreclosing, "new": new, "lenders": lenders, "jobs": jobs,
            "firms": alive.len(), "failed": failed, "firmDebt": sum("debt"), "firmAum": sum("aum"), "firmCash": sum("cash"),
            "player": player, "facility": all["facility"], "cash": s.cash.0.round(), "nw": all["nwYears"].as_array().and_then(|a| a.last()).map(|x| x["nw1"].clone()), "over": all["gameOver"] })
    })
}
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let text = std::fs::read_to_string(&a[1]).unwrap();
    engine_rs::parcels_load(&text); engine_rs::adjacency_load(&std::fs::read_to_string(&a[2]).unwrap());
    let st = if a[5] == "new" {
        let lots = serde_json::from_str::<Value>(&text).unwrap().as_object().unwrap().len();
        let made = engine_rs::creation_json("newGame", &format!("[{},8000000,{{}},{{\"citySize\":\"{}\",\"cityLots\":{lots}}},true]", a[4], a[3]), "null");
        let st: String = serde_json::from_str(made.split_once('\u{1}').expect(&made).1).unwrap();
        engine_rs::creation_json("firstListings", "[]", &st).split_once('\u{1}').unwrap().0.to_string()
    } else { std::fs::read_to_string(&a[5]).unwrap() };
    assert_eq!(engine_rs::state_hold(&st), "");
    drop(st);
    for line in std::io::stdin().lock().lines() {
        let line = line.unwrap();
        let mut p = line.trim().splitn(3, ' ');
        let (cmd, x, y) = (p.next().unwrap_or(""), p.next().unwrap_or(""), p.next().unwrap_or(""));
        match cmd {
            "month" => { for _ in 0..x.parse::<usize>().unwrap() { if y == "bot" { bot(); } if !month() { println!("ERR the month stopped"); break; } } println!("month {}", look(|s| s.month.0)); }
            "save" => { let t = look(|s| serde_json::to_string(s).unwrap()); std::fs::write(x, t).unwrap(); println!("saved {x}"); }
            "ask" => println!("{}", match ask(x, if y.is_empty() { "[]" } else { y }) { Ok(v) => v.to_string(), Err(e) => format!("ERR {e}") }),
            "act" => { println!("{}", match act(x, if y.is_empty() { "[]" } else { y }) { Ok(()) => "ok".into(), Err(e) => format!("ERR {e}") }); fresh(); }
            "year" => println!("{}", year()),
            "cash" => { let c: f64 = x.parse().unwrap(); look(|s| s.cash = JsNum(c)); fresh(); println!("cash {c}"); }
            "" => {}
            _ => println!("ERR unknown {cmd}"),
        }
        std::io::stdout().flush().unwrap();
    }
}
