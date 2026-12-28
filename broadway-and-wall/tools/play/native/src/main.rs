//! engine-gd's lanes over stdin and stdout, one JSON message a line. See Cargo.toml.
use std::io::{BufRead, Write};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::mpsc::{channel, Sender};
#[path = "../../../../engine-gd/src/answer.rs"]
mod answer;
#[derive(serde::Deserialize)]
struct PageMsg { id: serde_json::Value, call: String, #[serde(default)] a: String, #[serde(default)] b: String, #[serde(default)] n: f64, #[serde(default)] read: bool, #[serde(default)] parts: bool, #[serde(default)] lane: usize }
fn run(j: &PageMsg) -> String {
    let e = |r: Result<(), String>| r.err().map(|e| format!("error: {e}")).unwrap_or_default();
    match j.call.as_str() {
        "version" => engine_rs::version(),
        "parcels_load" => engine_rs::parcels_load(&j.a),
        "adjacency_load" => engine_rs::adjacency_load(&j.a),
        "state_hold" => engine_rs::state_hold(&j.a),
        "state_open" => engine_rs::state_open(&j.a),
        "state_deal" => engine_rs::state_deal(&j.a),
        "iface_acts" => engine_rs::iface_acts(&j.a, &j.b),
        "iface_many" => engine_rs::iface_many(&j.a, &j.b),
        "state_held" if !j.b.is_empty() => engine_rs::month::passed_with_cuts(&j.b).unwrap_or_else(|e| format!("error: {e}")),
        "state_held" if j.a == "cuts" => engine_rs::month::held_with_cuts().unwrap_or_else(|e| format!("error: {e}")),
        "state_held" => engine_rs::state_held(),
        "state_patch" => engine_rs::state_patch(&j.a),
        "state_release" => engine_rs::state_release(),
        "state_lend" => e(match j.b.strip_prefix('+') { Some(old) => engine_rs::month::lend_beside(&j.a, old).map(|_| ()), None => engine_rs::month::lend(&j.a).map(|_| ()) }.map_err(|e| e.to_string())),
        "pc_free_mb" => "8000".into(),
        "state_drop" => { engine_rs::month::let_go(); String::new() }
        "state_take" => { engine_rs::actions::drop_copy(); e(engine_rs::month::take_passed(&j.a).map(|_| ()).map_err(|e| e.to_string())) }
        "iface_call" => engine_rs::iface_call(&j.a, &j.b, j.read),
        "iface_act" => engine_rs::iface_act(&j.a, &j.b),
        "month_run_held" => engine_rs::month_run_held(&j.a, j.n as _),
        "month_run" => engine_rs::month_run(&j.a, &j.b, j.n as _),
        "month_drop" => String::new(),
        "month_table" => engine_rs::month_table(),
        "creation_json" => { let (name, args) = j.a.split_once('\u{1}').unwrap_or((&j.a, "[]")); engine_rs::creation_json(name, args, &j.b) }
        c => format!("error: no call {c}"),
    }
}
fn main() {
    let (otx, orx) = channel::<String>();
    let lanes: Vec<Sender<PageMsg>> = (0..3).map(|_| {
        let (tx, rx) = channel::<PageMsg>();
        let out = otx.clone();
        std::thread::Builder::new().stack_size(64 << 20).spawn(move || {
            engine_rs::month::lanes::start_lanes_with(|| {});
            let mut job = 0i64;
            for m in rx {
                job += 1;
                match catch_unwind(AssertUnwindSafe(|| run(&m))) {
                    Ok(o) => if m.parts && o.len() > answer::PART { answer::parts(&m.id, job * 10 + m.lane as i64, &o, &mut |t, _| out.send(t).is_ok()); } else { let _ = out.send(answer::message(&m.id, &o)); },
                    Err(_) => { eprintln!("PANIC in {} {}", m.call, m.a.chars().take(300).collect::<String>()); let _ = out.send(serde_json::json!({"t":"eng-r","id":m.id,"err":"the engine panicked"}).to_string()); }
                }
            }
        }).unwrap();
        tx
    }).collect();
    std::thread::spawn(move || { let so = std::io::stdout(); for l in orx { let mut o = so.lock(); let _ = o.write_all(l.as_bytes()); let _ = o.write_all(b"\n"); let _ = o.flush(); } });
    for l in std::io::stdin().lock().lines() {
        let Ok(l) = l else { break };
        if l.is_empty() { continue; }
        match serde_json::from_str::<PageMsg>(&l) { Ok(m) => { if m.lane == 1 && m.call == "month_drop" { engine_rs::month::runner::drop_guesses(m.a.parse().unwrap_or(0)); } let _ = lanes[m.lane.min(2)].send(m); }, Err(e) => eprintln!("bad message {e}") }
    }
}
