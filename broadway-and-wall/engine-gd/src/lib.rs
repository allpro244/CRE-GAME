//! THE ENGINE IN THE DESKTOP APP (RUST_PORT_PLAN.md phase 6): engine-rs natively inside Godot.
//!
//! The engine keeps its state per thread (the held state, the town, the month's memos: `thread_local!`s), so one OS
//! thread owns all of it: the ENGINE THREAD, started with the first BwEngine. Every call is a job sent to it; Godot's
//! thread never runs the engine, so a month (a second or two) never stalls a frame. GDScript submits a job and gets
//! its id, then collects finished jobs with `poll()` each frame (no Godot object is touched off Godot's thread).
//! The calls and their strings are the WebAssembly build's (engine-rs lib.rs): the protocol the interface switch
//! proved (src/iface) carries over unchanged.
use godot::prelude::*;
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::{Mutex, OnceLock};

mod answer;
mod memory;
mod panics;
mod vitals;
#[cfg(any(windows, test))]
mod webview_style;

/// THE ENGINE'S MEMORY ON WINDOWS (CPU_USE_REPORT.md section 24). A month asks for four million small pieces and gives
/// them back, on every core at once; the process heap takes its time over each. This engine's own Rust only: Godot,
/// the web view and the driver keep theirs.
#[cfg(windows)]
#[global_allocator]
static HEAP: mimalloc::MiMalloc = mimalloc::MiMalloc;

struct EngineGd;
#[gdextension]
unsafe impl ExtensionLibrary for EngineGd {
    fn on_stage_init(stage: InitStage) { if stage == InitStage::Core { panics::watch(|t| godot_error!("{t}")); } }
}

/// A job for the engine thread: its id, the call, and its arguments (strings, and a number where the call takes one).
struct Job { id: i64, call: String, a: String, b: String, n: u32, read: bool, raw: bool }

/// THE PAGE'S MESSAGE AS IT CAME (`submit_raw`, CPU_USE_REPORT.md fix 4): `{t:"eng", id, lane?, call, a, b, n, read}`,
/// parsed here on the engine thread, and the answer written here as the whole `{t:"eng-r", id, out}` message, so a
/// 36 MB state is never parsed or written by GDScript on Godot's main thread (~0.35 s and ~0.45 s, two frozen frames).
#[derive(serde::Deserialize)]
struct PageMsg { id: serde_json::Value, call: String, #[serde(default)] a: String, #[serde(default)] b: String, #[serde(default)] n: f64, #[serde(default)] read: bool, #[serde(default)] parts: bool }
/// Answers the page's message through `send`, whose flag says whether more of the same answer follows.
fn run_raw(msg: &str, job: i64, send: &mut dyn FnMut(String, bool) -> bool) -> bool {
    match serde_json::from_str::<PageMsg>(msg) {
        Ok(m) => {
            let j = Job { id: 0, call: m.call, a: m.a, b: m.b, n: if m.n > 0.0 { m.n as u32 } else { 0 }, read: m.read, raw: false };
            let out = match panics::job(&j.call, &j.a, || run(&j)) {
                Ok(out) => out,
                Err(e) => return send(serde_json::json!({ "t": "eng-r", "id": m.id, "err": e }).to_string(), false),
            };
            if m.parts && out.len() > answer::PART { return answer::parts(&m.id, job, &out, send); }
            send(answer::message(&m.id, &out), false)
        }
        Err(e) => send(serde_json::json!({ "t": "eng-r", "id": serde_json::Value::Null, "err": format!("engine-gd: a page message it cannot read: {e}") }).to_string(), false),
    }
}
/// The lane a raw message asks for: the page writes `"lane":1` before the call's strings (engineClient.ts), so only
/// the message's head is read.
fn lane_of(msg: &str) -> i64 {
    let head = &msg.as_bytes()[..msg.len().min(80)];
    head.windows(8).find_map(|w| match w { b"\"lane\":1" => Some(1), b"\"lane\":2" => Some(2), _ => None }).unwrap_or(0)
}

/// A finished job's id, its answer (or one part of it), whether it is the page's whole message, and whether more of the
/// same answer follows.
type Done = (i64, String, bool, bool);
/// The engine threads' mailboxes, one a lane, and the finished jobs, shared by every BwEngine. Lane 0 plays
/// the months and answers the page; lane 1 plays the next months ahead while the player reads (CPU_USE_REPORT.md fix 2);
/// lane 2 plays nothing: it writes out the states lane 1 leaves waiting, while lane 1 plays on (section 21).
/// Each lane is its own OS thread with its own thread_local engine (its own town and held state): two lanes play the
/// same month byte for byte (tools/native-bench, THREADS).
struct Pool { tx: Vec<Sender<Job>>, dtx: Sender<Done>, done: Receiver<Done> }
const LANES: usize = 3;
fn pool() -> &'static Mutex<Pool> {
    static T: OnceLock<Mutex<Pool>> = OnceLock::new();
    T.get_or_init(|| {
        let (dtx, done) = channel::<Done>();
        Mutex::new(Pool { tx: Vec::new(), dtx, done })
    })
}
/// Lane `lane`'s mailbox, its thread started on first use.
fn lane_tx(p: &mut Pool, lane: usize) -> Sender<Job> {
    while p.tx.len() <= lane {
        let (tx, rx) = channel::<Job>();
        start_lane(p.tx.len(), rx, p.dtx.clone(), None);
        p.tx.push(tx);
    }
    p.tx[lane].clone()
}
/// Lane `lane_no`'s thread, on its mailbox. After a panic another takes its place, with the town it had (panics.rs).
fn start_lane(lane_no: usize, rx: Receiver<Job>, dtx: Sender<Done>, town: Option<panics::Town>) {
    let name = if lane_no == 0 { "bw-engine".to_string() } else { format!("bw-engine-{lane_no}") };
    std::thread::Builder::new().name(name).spawn(move || {
        lane_thread(lane_no);
        // the threads a month shares its reads out over yield as this one does
        engine_rs::month::lanes::start_lanes_with([|| lane_thread(0), || lane_thread(1), || lane_thread(2)][lane_no]);
        if let Some(t) = town { t.settle(); }
        let mut stopped = None;
        for j in &rx {
            let sent = if j.raw { run_raw(&j.a, j.id, &mut |text, more| dtx.send((j.id, text, true, more)).is_ok()) }
                else { dtx.send((j.id, panics::job(&j.call, &j.a, || run(&j)).unwrap_or_else(|e| e), false, false)).is_ok() };
            if !sent { break; }
            stopped = panics::stopped();
            if stopped.is_some() { break; }
        }
        engine_rs::month::lanes::end_lanes();
        if stopped.is_some() { start_lane(lane_no, rx, dtx, stopped); }
    }).expect("an engine thread");
}
/// What a thread of lane `lane` does first.
fn lane_thread(lane: usize) { panics::on_lane(lane); lower_priority(lane % 2); }
/// The engine yields to Godot (CPU_SCALING_PLAN.md: a core is kept for Godot and one for the panels): when the
/// PC is busy, the frame is drawn first and the month waits. The month played ahead (lane 1) is a guess and
/// yields to everything. Only the scheduler's order changes, never what a month computes.
fn lower_priority(lane: usize) {
    #[cfg(windows)]
    {
        #[link(name = "kernel32")]
        extern "system" { fn GetCurrentThread() -> isize; fn SetThreadPriority(h: isize, p: i32) -> i32; }
        // THREAD_PRIORITY_BELOW_NORMAL = -1, THREAD_PRIORITY_LOWEST = -2
        unsafe { SetThreadPriority(GetCurrentThread(), if lane == 0 { -1 } else { -2 }); }
    }
    #[cfg(target_os = "linux")]
    {
        extern "C" { fn setpriority(which: i32, who: u32, prio: i32) -> i32; fn gettid() -> i32; }
        // PRIO_PROCESS with a thread id sets that thread's nice value on Linux
        unsafe { setpriority(0, gettid() as u32, if lane == 0 { 5 } else { 10 }); }
    }
    #[cfg(not(any(windows, target_os = "linux")))]
    let _ = lane;
}
/// One job, on the engine thread: the WebAssembly build's call of the same name.
fn run(j: &Job) -> String {
    match j.call.as_str() {
        "version" => engine_rs::version(),
        "parcels_load" => engine_rs::parcels_load(&j.a),
        "adjacency_load" => engine_rs::adjacency_load(&j.a),
        "state_hold" => engine_rs::state_hold(&j.a),
        "state_open" => engine_rs::state_open(&j.a),
        "state_deal" => engine_rs::state_deal(&j.a),
        "state_held" if !j.b.is_empty() => engine_rs::month::passed_with_cuts(&j.b).unwrap_or_else(|e| format!("error: {e}")),   // (one that waits: month/mod.rs PASSED)
        "state_held" if j.a == "cuts" => engine_rs::month::held_with_cuts().unwrap_or_else(|e| format!("error: {e}")),
        "state_held" => engine_rs::state_held(),
        "state_patch" => engine_rs::state_patch(&j.a),
        "state_release" => engine_rs::state_release(),
        // the two threads' states pass between them without the page (month/mod.rs PASSED)
        "state_lend" => (match j.b.strip_prefix('+') { Some(old) => engine_rs::month::lend_beside(&j.a, old), None => engine_rs::month::lend(&j.a) }).err().map(|e| format!("error: {e}")).unwrap_or_default(),
        "pc_free_mb" => vitals::free_mb().map(|mb| mb.to_string()).unwrap_or_default(),
        "state_drop" => { engine_rs::month::let_go(); String::new() }
        "state_take" => { engine_rs::actions::drop_copy(); engine_rs::month::take_passed(&j.a).err().map(|e| format!("error: {e}")).unwrap_or_default() }
        "iface_call" => engine_rs::iface_call(&j.a, &j.b, j.read),
        "iface_act" => engine_rs::iface_act(&j.a, &j.b),
        "iface_acts" => engine_rs::iface_acts(&j.a, &j.b),
        "iface_many" => engine_rs::iface_many(&j.a, &j.b),
        "month_run_held" => engine_rs::month_run_held(&j.a, j.n),
        "month_run" => engine_rs::month_run(&j.a, &j.b, j.n),
        "month_drop" => String::new(),   // (submit_raw has done it)
        "month_table" => engine_rs::month_table(),
        "creation_json" => { let (name, args) = j.a.split_once('\u{1}').unwrap_or((&j.a, "[]")); engine_rs::creation_json(name, args, &j.b) }
        #[cfg(test)]
        "panic" => panic!("on purpose"),
        c => format!("error: no call {c} in engine-gd"),
    }
}

/// The engine, for GDScript: `submit` a call, `poll` for answers.
#[derive(GodotClass)]
#[class(base = RefCounted, init, internal)]
struct BwEngine { base: Base<RefCounted> }

/// Job ids from one counter: every BwEngine and every lane share the answers' queue.
fn next_id() -> i64 {
    static NEXT: std::sync::atomic::AtomicI64 = std::sync::atomic::AtomicI64::new(0);
    NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1
}
/// A job onto lane `lane`'s engine thread (unknown lanes go to 0); its id.
fn send_on(lane: i64, job: Job) -> i64 {
    let id = job.id;
    let lane = if (0..LANES as i64).contains(&lane) { lane as usize } else { 0 };
    let mut p = pool().lock().unwrap();
    // a lane whose thread is gone answers too
    if let Err(gone) = lane_tx(&mut p, lane).send(job) {
        let (j, why) = (gone.0, "error: the engine stopped: its thread is gone");
        let page = |j: &Job| serde_json::from_str::<PageMsg>(&j.a).map_or(serde_json::Value::Null, |m| m.id);
        let text = if j.raw { serde_json::json!({ "t": "eng-r", "id": page(&j), "err": why }).to_string() } else { why.to_string() };
        let _ = p.dtx.send((id, text, j.raw, false));
    }
    id
}

#[godot_api]
impl BwEngine {
    /// Called on the UI thread only, independently of the simulation lanes.
    #[func]
    fn restore_webview_background() -> i64 {
        #[cfg(windows)]
        { webview_style::restore() }
        #[cfg(not(windows))]
        { 0 }
    }

    /// Where the process's memory is, as JSON in MB (memory.rs): the PC benchmark and `--mem` only.
    #[func]
    fn memory_split() -> GString { GString::from(&memory::split()) }

    /// The game's and the PC's memory as last sampled, as JSON in MB (vitals.rs), "" before the first; `vitals_start`
    /// starts the thread that samples every minute.
    #[func]
    fn vitals() -> GString { GString::from(&vitals::last()) }
    #[func]
    fn vitals_start() { vitals::start(); }
    /// Whether process `pid` runs, is this same program, and is not this very process.
    #[func]
    fn another_runs(pid: i64) -> bool { vitals::another_runs(pid) }
    /// The first panic not yet taken, as JSON `{thread, message, file, line, call}`, or "" (panics.rs).
    #[func]
    fn take_panic() -> GString { GString::from(&panics::take()) }

    /// Send `call` to the engine thread with its arguments; returns the job's id (its answer comes from `poll`).
    /// `a`/`b`: the call's strings in the WebAssembly build's order; `n`: its number (month_run's `from`); `read`:
    /// iface_call's read flag.
    #[func]
    fn submit(&self, call: GString, a: GString, b: GString, n: i64, read: bool) -> i64 {
        self.submit_on(0, call, a, b, n, read)
    }
    /// `submit` on lane `lane` (0: the month and the page's calls; 1: the month ahead, CPU_USE_REPORT.md fix 2).
    #[func]
    fn submit_on(&self, lane: i64, call: GString, a: GString, b: GString, n: i64, read: bool) -> i64 {
        send_on(lane, Job { id: next_id(), call: call.to_string(), a: a.to_string(), b: b.to_string(), n: n.max(0) as u32, read, raw: false })
    }
    /// The page's `{t:"eng"}` message as it came, unparsed: read and answered on the engine thread (`run_raw`); its
    /// answer comes from `poll` as the whole `{t:"eng-r"}` message, to post as it is.
    #[func]
    fn submit_raw(&self, msg: GString) -> i64 {
        let s = msg.to_string();
        let lane = lane_of(&s);
        // the months ahead nobody waits for any more stop where they are (month/runner.rs drop_guesses): said to them
        // here, since a job in their mailbox would be read once they had ended
        if lane == 1 && s.as_bytes()[..s.len().min(80)].windows(12).any(|w| w == b"\"month_drop\"") {
            let n = s.split_once("\"a\":\"").and_then(|(_, r)| r.split('"').next()).and_then(|n| n.parse().ok());
            engine_rs::month::runner::drop_guesses(n.unwrap_or(0));
        }
        send_on(lane, Job { id: next_id(), call: String::new(), a: s, b: String::new(), n: 0, read: false, raw: true })
    }
    /// How much of a new game's opening is dealt, in thousandths; -1 when none is being dealt (the start screen).
    #[func]
    fn opening_dealt() -> i64 { engine_rs::creation::dealt::now() as i64 }

    /// The jobs finished since the last poll, as [id, answer, raw, more] in the order they finished: `raw`, the answer
    /// is the page's message as it is to be posted (`submit_raw`); else the call's answer string. `more`: a part of a
    /// long answer, the rest of it still to come under the same id.
    #[func]
    fn poll(&self) -> Array<Variant> {
        let t = pool().lock().unwrap();
        let mut out = Array::new();
        while let Ok((id, s, raw, more)) = t.done.try_recv() {
            let mut pair = Array::<Variant>::new();
            pair.push(&id.to_variant());
            pair.push(&GString::from(s.as_str()).to_variant());
            pair.push(&raw.to_variant());
            pair.push(&more.to_variant());
            out.push(&pair.to_variant());
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_job_the_engine_fails_in_is_answered_and_the_next_one_starts_clean() {
        let _t = panics::tests::turn();
        let (tx, rx) = channel::<Job>();
        let (dtx, done) = channel::<Done>();
        start_lane(1, rx, dtx, None);
        let ask = |id: i64, call: &str, raw: bool| {
            let (call, a) = if raw { (String::new(), serde_json::json!({ "t": "eng", "id": id, "call": call }).to_string()) } else { (call.to_string(), "{\"100\":{}}".to_string()) };
            tx.send(Job { id, call, a, b: String::new(), n: 0, read: false, raw }).unwrap();
            done.recv_timeout(std::time::Duration::from_secs(60)).expect("an answer")
        };
        assert_eq!(ask(1, "version", false).1, engine_rs::version());
        let failed = ask(2, "panic", false);
        assert!(failed.0 == 2 && failed.1.starts_with("error: the engine stopped: on purpose ("), "{}", failed.1);
        assert_eq!(ask(3, "version", false).1, engine_rs::version());
        assert!(ask(4, "panic", true).1.contains("the engine stopped: on purpose"));
        assert!(ask(5, "version", true).1.contains(&engine_rs::version()));
    }
}
