// A GAME PLAYED FOR DECADES BY A BORROWER, AND ANY PAGE'S READ ASKED OF IT: what the lending audit measures with.
//   lending-probe parcels.json adjacency.json size seed <new|state.json>        then one command a line on stdin:
//     month N [bot]   N months, the bot (a borrower that buys on credit and keeps its loans paid) playing them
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
            "cash" => { let c: f64 = x.parse().unwrap(); look(|s| s.cash = JsNum(c)); fresh(); println!("cash {c}"); }
            "" => {}
            _ => println!("ERR unknown {cmd}"),
        }
        std::io::stdout().flush().unwrap();
    }
}
