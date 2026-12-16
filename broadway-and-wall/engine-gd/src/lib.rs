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

struct EngineGd;
#[gdextension]
unsafe impl ExtensionLibrary for EngineGd {}

/// A job for the engine thread: its id, the call, and its arguments (strings, and a number where the call takes one).
struct Job { id: i64, call: String, a: String, b: String, n: u32, read: bool }

/// The engine thread's mailbox and the finished jobs' (id, answer), shared by every BwEngine.
struct Thread { tx: Sender<Job>, done: Receiver<(i64, String)> }
fn thread() -> &'static Mutex<Thread> {
    static T: OnceLock<Mutex<Thread>> = OnceLock::new();
    T.get_or_init(|| {
        let (tx, rx) = channel::<Job>();
        let (dtx, done) = channel::<(i64, String)>();
        std::thread::Builder::new().name("bw-engine".into()).spawn(move || {
            for j in rx {
                let out = run(&j);
                if dtx.send((j.id, out)).is_err() { break; }
            }
        }).expect("the engine thread");
        Mutex::new(Thread { tx, done })
    })
}
/// One job, on the engine thread: the WebAssembly build's call of the same name.
fn run(j: &Job) -> String {
    match j.call.as_str() {
        "version" => engine_rs::version(),
        "parcels_load" => engine_rs::parcels_load(&j.a),
        "adjacency_load" => engine_rs::adjacency_load(&j.a),
        "state_hold" => engine_rs::state_hold(&j.a),
        "state_held" => engine_rs::state_held(),
        "state_release" => engine_rs::state_release(),
        "iface_call" => engine_rs::iface_call(&j.a, &j.b, j.read),
        "month_run_held" => engine_rs::month_run_held(&j.a, j.n),
        "month_run" => engine_rs::month_run(&j.a, &j.b, j.n),
        "month_table" => engine_rs::month_table(),
        "creation_json" => { let (name, args) = j.a.split_once('\u{1}').unwrap_or((&j.a, "[]")); engine_rs::creation_json(name, args, &j.b) }
        c => format!("error: no call {c} in engine-gd"),
    }
}

/// The engine, for GDScript: `submit` a call, `poll` for answers.
#[derive(GodotClass)]
#[class(base = RefCounted, init, internal)]
struct BwEngine { base: Base<RefCounted> }

#[godot_api]
impl BwEngine {
    /// Send `call` to the engine thread with its arguments; returns the job's id (its answer comes from `poll`).
    /// `a`/`b`: the call's strings in the WebAssembly build's order; `n`: its number (month_run's `from`); `read`:
    /// iface_call's read flag.
    #[func]
    fn submit(&self, call: GString, a: GString, b: GString, n: i64, read: bool) -> i64 {
        // ids from one counter: every BwEngine shares the one engine thread and its answers
        static NEXT: std::sync::atomic::AtomicI64 = std::sync::atomic::AtomicI64::new(0);
        let job = Job { id: NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1, call: call.to_string(), a: a.to_string(), b: b.to_string(), n: n.max(0) as u32, read };
        let id = job.id;
        let _ = thread().lock().unwrap().tx.send(job);
        id
    }
    /// The jobs finished since the last poll, as [id, answer] pairs, in the order they finished.
    #[func]
    fn poll(&self) -> Array<Variant> {
        let t = thread().lock().unwrap();
        let mut out = Array::new();
        while let Ok((id, s)) = t.done.try_recv() {
            let mut pair = Array::<Variant>::new();
            pair.push(&id.to_variant());
            pair.push(&GString::from(s.as_str()).to_variant());
            out.push(&pair.to_variant());
        }
        out
    }
}
