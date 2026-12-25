//! A PANIC IN THE ENGINE LEAVES ITS PLACE, AND ITS CALLER AN ANSWER.
//!
//! A job that panicked ended its lane's thread: the jobs after it were dropped without a word, and the month the page
//! waited for never came. Now the panic is noted where it happens (`watch`: thread, message, file, line, the call being
//! run) and printed, so it is in the log on the disk; the caller is answered (`job`); and the lane lives.
//!
//! What a panic leaves on the thread is not to be trusted: the held state half changed, a month's kept answers and marks
//! still set (month/heldviews.rs `standing`), any of which could make a later month quietly wrong. So the thread goes and
//! a new one takes its mailbox over (lib.rs `start_lane`), holding no state: the next call hands it over again. The town
//! moves with it (`Town`), as the page does not know to send it again.
use engine_rs::state::{types::ParcelRecord, JsMap, ADJACENCY, PARCELS};
use std::cell::Cell;
use std::collections::VecDeque;
use std::panic::{catch_unwind, set_hook, take_hook, AssertUnwindSafe, PanicHookInfo};
use std::sync::{Arc, Mutex, MutexGuard, Once};

/// One panic, as it happened. `taken`: the report has it.
struct Note { lane: Option<usize>, thread: String, message: String, file: String, line: u32, call: String, taken: bool }
static NOTES: Mutex<VecDeque<Note>> = Mutex::new(VecDeque::new());
/// The notes kept: a report wants the first few, and an answer its own.
const KEPT: usize = 32;
fn notes() -> MutexGuard<'static, VecDeque<Note>> { NOTES.lock().unwrap_or_else(|e| e.into_inner()) }

/// The call each lane is running.
static CALLS: [Mutex<String>; crate::LANES] = [const { Mutex::new(String::new()) }; crate::LANES];
thread_local! {
    /// The lane this thread works for: the engine thread, and the threads its months share their reads out to.
    static LANE: Cell<Option<usize>> = const { Cell::new(None) };
    /// The town went with a stop (`Town`): nothing plays on it until it is loaded again.
    static LOST: Cell<bool> = const { Cell::new(false) };
    /// This thread's job panicked: the lots the town had before it.
    static STOPPED: Cell<Option<Option<usize>>> = const { Cell::new(None) };
}
/// This thread works for lane `lane`.
pub fn on_lane(lane: usize) { LANE.set(Some(lane)); }

/// Notes every panic from now on, before the hook that is there (godot-rust's) runs, and prints it as one line.
pub fn watch(print: fn(&str)) {
    static ONCE: Once = Once::new();
    ONCE.call_once(|| {
        let before = take_hook();
        set_hook(Box::new(move |info| {
            let line = note(info);
            before(info);
            print(&line);
        }));
    });
}
fn note(info: &PanicHookInfo) -> String {
    let message = said(info.payload());
    let (file, line) = info.location().map_or(("?".into(), 0), |l| (in_repo(l.file()), l.line()));
    let lane = LANE.try_with(Cell::get).unwrap_or(None);
    let call = lane.and_then(|l| CALLS.get(l)).map(|c| c.lock().unwrap_or_else(|e| e.into_inner()).clone()).unwrap_or_default();
    let thread = std::thread::current().name().unwrap_or("?").to_string();
    let text = format!("ENGINE PANIC: {message} ({file}:{line}), thread {thread}{}", if call.is_empty() { String::new() } else { format!(", call {call}") });
    let mut all = notes();
    // several of a month's threads can fail at one place at once: that is one panic to report
    if !all.iter().any(|n| !n.taken && n.lane == lane && n.line == line && n.file == file && n.call == call) {
        if all.len() >= KEPT { all.pop_front(); }
        all.push_back(Note { lane, thread, message, file, line, call, taken: false });
    }
    text
}
/// The first panic no report has yet, as JSON, or "".
pub fn take() -> String {
    let mut all = notes();
    let Some(n) = all.iter_mut().find(|n| !n.taken) else { return String::new() };
    n.taken = true;
    serde_json::json!({ "thread": n.thread, "message": n.message, "file": n.file, "line": n.line, "call": n.call }).to_string()
}

/// A panic's own words, on one line and not too many of them.
fn said(payload: &(dyn std::any::Any + Send)) -> String {
    let t = payload.downcast_ref::<&str>().copied().or_else(|| payload.downcast_ref::<String>().map(String::as_str)).unwrap_or("a panic without words");
    t.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(300).collect()
}
/// A source file's place in the repository, or in the crate it is from: never the build machine's own folders.
fn in_repo(file: &str) -> String {
    let f = file.replace('\\', "/");
    const APP: &str = "broadway-and-wall/";
    if let Some(i) = f.rfind(APP) { return f[i..].to_string(); }
    // cargo gives this crate's own files from its folder
    if f.starts_with("src/") { return format!("{APP}engine-gd/{f}"); }
    if let Some(i) = f.rfind("/engine-rs/").or_else(|| f.rfind("/engine-gd/")) { return format!("{APP}{}", &f[i + 1..]); }
    // a crate from the registry: .../registry/src/<index>/<crate>/src/...
    if let Some((_, rest)) = f.split_once("/registry/src/") { return rest.split_once('/').map_or(rest, |(_, r)| r).to_string(); }
    // Rust's own library
    if let Some(i) = f.rfind("/library/") { return format!("rust{}", &f[i..]); }
    f.rsplit('/').next().unwrap_or("?").to_string()
}

/// Whether a call plays on the town. Not a save being opened or a new game's steps: they come before their town, which
/// the page loads afresh for them.
fn plays_on_town(call: &str, a: &str) -> bool { matches!(call, "month_run_held" | "month_run" | "iface_act" | "iface_acts" | "iface_many") || call == "iface_call" && a != "prepareSaveForResume" }
fn lots() -> Option<usize> { PARCELS.with(|p| p.borrow().as_ref().map(JsMap::len)) }

/// One job on this lane: its answer, or the words for its caller when it panicked ("error: the engine stopped: ...") or
/// the lane has lost what the call needs. The page hears an Err as `err`, on which it hands its state over again.
pub fn job(call: &str, a: &str, f: impl FnOnce() -> String) -> Result<String, String> {
    if LOST.get() && plays_on_town(call, a) { return Err("error: the engine stopped: the town has to be loaded again".into()); }
    if let Some(c) = LANE.get().and_then(|l| CALLS.get(l)) {
        // the interface's calls and a new game's steps by their own names; every other `a` is a text
        let name = if matches!(call, "iface_call" | "iface_act" | "iface_acts" | "creation_json") { a.split('\u{1}').next().unwrap_or("") } else { "" };
        let mut c = c.lock().unwrap_or_else(|e| e.into_inner());
        c.clear();
        c.push_str(call);
        if !name.is_empty() { c.push(' '); c.extend(name.chars().take(60)); }
    }
    let town = lots();
    match catch_unwind(AssertUnwindSafe(f)) {
        Ok(out) => {
            if call == "parcels_load" && !out.starts_with("error") { LOST.set(false); }
            // after a stop the page may still think its state is held
            if matches!(call, "iface_call" | "iface_act" | "iface_acts") && out == "error: no state held" { return Err(out); }
            Ok(out)
        }
        Err(e) => {
            STOPPED.set(Some(town));
            let message = said(&*e);
            // the place comes from the note: one a month's own thread raised is raised here again, without its place
            let (all, lane) = (notes(), LANE.get());
            let mine = || all.iter().rev().filter(|n| n.lane == lane);
            let at = mine().find(|n| n.message == message).or_else(|| mine().next());
            Err(match at {
                Some(n) => format!("error: the engine stopped: {message} ({}:{})", n.file, n.line),
                None => format!("error: the engine stopped: {message}"),
            })
        }
    }
}

/// The town of a lane that stopped, on its way to the thread that takes the lane over.
pub struct Town { parcels: Option<JsMap<ParcelRecord>>, adjacency: Option<Arc<JsMap<Vec<String>>>>, lost: bool }
/// After a job: None, the lane goes on. Some, it panicked: this thread's state is dropped and it takes no more jobs.
pub fn stopped() -> Option<Town> {
    let before = STOPPED.take()?;
    // a text that is no state leaves nothing held (month/mod.rs hold_json), with no state written out
    engine_rs::state_hold("");
    // Only a cut changes the table, and every cut adds a lot (month/splits.rs). One made by the job that stopped is in
    // no state the page has, so a town with more lots than before is not the page's town.
    let lost = LOST.get() || lots() != before;
    let parcels = PARCELS.with(|p| p.borrow_mut().take()).filter(|_| !lost);
    Some(Town { parcels, adjacency: ADJACENCY.with(|a| a.borrow_mut().take()), lost })
}
impl Town {
    /// On the new thread, before its first job.
    pub fn settle(self) {
        PARCELS.with(|p| *p.borrow_mut() = self.parcels);
        ADJACENCY.with(|a| *a.borrow_mut() = self.adjacency);
        LOST.set(self.lost);
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::{lane_tx, pool, send_on, Job};
    use serde_json::{json, Value};

    /// The lanes, their answers and the notes are one a process: the tests that use them take turns.
    static TURN: Mutex<()> = Mutex::new(());
    pub(crate) fn turn() -> MutexGuard<'static, ()> {
        let t = TURN.lock().unwrap_or_else(|e| e.into_inner());
        watch(|t| eprintln!("{t}"));
        while !take().is_empty() {}
        t
    }
    fn ask(lane: i64, call: &str, a: &str, b: &str) -> String { send(lane, Job { id: crate::next_id(), call: call.into(), a: a.into(), b: b.into(), n: 0, read: false, raw: false }) }
    fn ask_raw(m: Value) -> Value { serde_json::from_str(&send(0, Job { id: crate::next_id(), call: String::new(), a: m.to_string(), b: String::new(), n: 0, read: false, raw: true })).unwrap() }
    fn send(lane: i64, job: Job) -> String {
        let id = send_on(lane, job);
        loop {
            let (got, text, _, _) = pool().lock().unwrap().done.recv_timeout(std::time::Duration::from_secs(120)).expect("no answer");
            if got == id { return text; }
        }
    }
    /// A game with no town, held: its month asks for the town's table, which is a panic (month/lots.rs with_parcels).
    fn hold_a_game(lane: i64) {
        let made = ask(lane, "creation_json", "newGame\u{1}[7,5000000,null,null,false]", "null");
        let state: String = serde_json::from_str(made.split('\u{1}').next_back().unwrap()).unwrap();
        assert_eq!(ask(lane, "state_hold", &state, ""), "");
    }

    #[test]
    fn a_panic_is_answered_noted_once_and_the_lane_lives() {
        let _t = turn();
        for lane in [0, 1] {
            hold_a_game(lane);
            let out = ask(lane, "month_run_held", "{}", "");
            // (with no town loaded the month panics; at which of its steps is the engine's business)
            let n: Value = serde_json::from_str(&take()).unwrap();
            let (message, file) = (n["message"].as_str().unwrap(), n["file"].as_str().unwrap());
            assert!(message.len() > 5 && file.starts_with("broadway-and-wall/engine-rs/src/month/") && n["call"] == "month_run_held", "{n}");
            assert_eq!(out, format!("error: the engine stopped: {message} ({file}:{})", n["line"]));
            assert!(n["thread"].as_str().unwrap().starts_with("bw-"), "{n}");
            assert_eq!(take(), "");
            // the half changed state is gone, the lane answers, and takes the state again
            assert_eq!(ask(lane, "state_held", "", ""), "error: no state held");
            assert_eq!(ask(lane, "version", "", ""), engine_rs::version());
            hold_a_game(lane);
            assert!(ask(lane, "state_held", "", "").starts_with('{'));
        }
    }

    #[test]
    fn the_page_hears_it_as_an_error_and_the_town_stays() {
        let _t = turn();
        assert_eq!(ask(0, "parcels_load", "{}", ""), "0");
        assert_eq!(ask(0, "adjacency_load", "{\"a\":[\"b\"]}", ""), "1");
        // a page's message whose call panics
        let r = ask_raw(json!({ "t": "eng", "id": 41, "call": "panic", "a": "", "b": "", "n": 0, "read": false, "parts": true }));
        assert_eq!((&r["t"], &r["id"], r.get("out")), (&json!("eng-r"), &json!(41), None));
        assert!(r["err"].as_str().unwrap().starts_with("error: the engine stopped: on purpose (broadway-and-wall/engine-gd/src/lib.rs:"), "{r}");
        // no state is held now, and the page is told so in the way that makes it hand its state over
        let r = ask_raw(json!({ "t": "eng", "id": 42, "call": "iface_call", "a": "ordinal", "b": "[1]", "read": true }));
        assert_eq!((&r["id"], &r["err"], r.get("out")), (&json!(42), &json!("error: no state held"), None));
        let r = ask_raw(json!({ "t": "eng", "id": 43, "call": "iface_act", "a": "buyAllCash", "b": "[]" }));
        assert_eq!((&r["id"], &r["err"], r.get("out")), (&json!(43), &json!("error: no state held"), None));
        // the town is still the lane's
        let stock = ask(0, "creation_json", "stockFromParcels\u{1}[]", "null");
        assert!(!stock.contains("no parcels loaded") && !stock.contains("the town has to be loaded"), "{stock}");
        assert!(!take().is_empty() && take().is_empty());
    }

    #[test]
    fn a_town_cut_by_the_job_that_stopped_is_loaded_again_first() {
        let _t = turn();
        std::thread::spawn(|| {
            PARCELS.with(|p| *p.borrow_mut() = Some(JsMap::new()));
            assert!(job("month_run_held", "", || { PARCELS.with(|p| *p.borrow_mut() = None); panic!("after a cut") }).is_err());
            let town = stopped().unwrap();
            assert!(town.lost && town.parcels.is_none() && stopped().is_none());
            town.settle();
            for call in ["month_run_held", "iface_act"] { assert_eq!(job(call, "", || unreachable!()).unwrap_err(), "error: the engine stopped: the town has to be loaded again"); }
            // a save can still be opened, which hands its state over and then its town
            for (call, a) in [("state_hold", ""), ("iface_call", "prepareSaveForResume")] { assert_eq!(job(call, a, || "kept".into()).unwrap(), "kept"); }
            assert_eq!(job("parcels_load", "{}", || engine_rs::parcels_load("{}")).unwrap(), "0");
            assert_eq!(job("month_run_held", "", || "played".into()).unwrap(), "played");
        }).join().unwrap();
        while !take().is_empty() {}
    }

    #[test]
    fn a_panic_raised_again_keeps_its_first_place() {
        let _t = turn();
        std::thread::spawn(|| {
            on_lane(1);
            let line = line!() + 2;
            let out = job("month_run_held", "", || {
                let r = std::thread::Builder::new().name("bw-lane".into()).spawn(|| { on_lane(1); panic!("lot\n  {}", 9) }).unwrap().join();
                std::panic::resume_unwind(r.unwrap_err())
            });
            assert_eq!(out.unwrap_err(), format!("error: the engine stopped: lot 9 (broadway-and-wall/engine-gd/src/panics.rs:{line})"));
            let n: Value = serde_json::from_str(&take()).unwrap();
            assert_eq!(n, json!({ "thread": "bw-lane", "message": "lot 9", "file": "broadway-and-wall/engine-gd/src/panics.rs", "line": line, "call": "month_run_held" }));
        }).join().unwrap();
    }

    #[test]
    fn a_job_for_a_lane_that_is_gone_is_answered() {
        let _t = turn();
        lane_tx(&mut pool().lock().unwrap(), 1);
        let real = std::mem::replace(&mut pool().lock().unwrap().tx[1], std::sync::mpsc::channel().0);
        assert!(ask(1, "version", "", "").starts_with("error: the engine stopped"));
        pool().lock().unwrap().tx[1] = real;
        assert_eq!(ask(1, "version", "", ""), engine_rs::version());
    }

    #[test]
    fn paths_are_cut_to_the_repository() {
        for (from, to) in [
            ("/home/someone/work/CRE-GAME/broadway-and-wall/engine-rs/src/month/lots.rs", "broadway-and-wall/engine-rs/src/month/lots.rs"),
            ("C:\\Users\\someone\\broadway-and-wall\\engine-rs\\src\\lib.rs", "broadway-and-wall/engine-rs/src/lib.rs"),
            ("src/lib.rs", "broadway-and-wall/engine-gd/src/lib.rs"),
            ("/home/someone/copy/engine-rs/src/rng.rs", "broadway-and-wall/engine-rs/src/rng.rs"),
            ("/root/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/serde_json-1.0.1/src/ser.rs", "serde_json-1.0.1/src/ser.rs"),
            ("/rustc/abc/library/core/src/option.rs", "rust/library/core/src/option.rs"),
            ("/home/someone/other.rs", "other.rs"),
        ] { assert_eq!(in_repo(from), to); }
    }
}
