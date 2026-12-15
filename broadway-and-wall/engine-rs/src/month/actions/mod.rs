//! THE PLAYER'S ACTIONS (RUST_PORT_PLAN.md phase 4, "the interface's calls into the engine"): what the store
//! dispatches (src/state/store.ts), each as the TypeScript action does it, on the state in place.
//!
//! The entry is `action_json(name, args, state)` (lib.rs): `args` is a JSON array of the TypeScript action's
//! arguments after the state (and after the parcel table, for the actions that take it). test/rs-step.mjs replays
//! each against the TypeScript action as the step `act:<name>` (its ACTIONS table, its arguments in ARGS).
//!
//! One module per owner, each with its own `run` that answers None for an action it does not have; `run` here
//! asks each in turn. An arm leaves the state as TypeScript returns it: on a refusal, the state it was handed
//! (`refuse_or` restores it for an arm that writes before it knows).
use serde_json::Value;
use crate::state::types::GameState;

pub mod settings;
pub mod debt;
pub mod quotes;
pub mod queries;

/// What an action says beside the state, where TypeScript returns `{ s, err?, msg?, ...more }`: its refusal, its
/// message, and the rest of what it returned (`more`, as JSON).
#[derive(Debug, Default)]
pub struct Answer { pub err: Option<String>, pub msg: Option<String>, pub ret: Option<Value> }
impl Answer {
    pub fn err(e: impl Into<String>) -> Answer { Answer { err: Some(e.into()), ..Answer::default() } }
    pub fn msg(m: impl Into<String>) -> Answer { Answer { msg: Some(m.into()), ..Answer::default() } }
    /// `{ err?, msg?, ret? }` as the replay compares it.
    pub fn json(&self) -> Value {
        let mut o = serde_json::Map::new();
        if let Some(e) = &self.err { o.insert("err".into(), Value::String(e.clone())); }
        if let Some(m) = &self.msg { o.insert("msg".into(), Value::String(m.clone())); }
        if let Some(r) = &self.ret { o.insert("ret".into(), r.clone()); }
        Value::Object(o)
    }
}

/// The action `name` on `s` with its arguments: None where no such action is in Rust; Some(None) for an action
/// that returns only the state, Some(Some(answer)) for one that answers.
pub fn run(name: &str, args: &[Value], s: &mut GameState) -> Option<Option<Answer>> {
    settings::run(name, args, s).or_else(|| debt::run(name, args, s)).or_else(|| queries::run(name, args, s))
}

/// Runs `f` on `s`; where it refuses, puts `s` back as it was handed (TypeScript's actions return the original state).
pub fn refuse_or(s: &mut GameState, f: impl FnOnce(&mut GameState) -> Result<Answer, String>) -> Answer {
    let keep = s.clone();
    match f(s) { Ok(a) => a, Err(e) => { *s = keep; Answer::err(e) } }
}

/// An argument read as the TypeScript reads it: a string, a number (None where absent), an object.
pub fn arg_str(a: &[Value], i: usize) -> &str { a.get(i).and_then(Value::as_str).unwrap_or("") }
pub fn arg_num(a: &[Value], i: usize) -> Option<f64> { a.get(i).and_then(Value::as_f64) }
pub fn arg_bool(a: &[Value], i: usize) -> bool { a.get(i).and_then(Value::as_bool).unwrap_or(false) }
pub fn arg_obj(a: &[Value], i: usize) -> &Value { a.get(i).unwrap_or(&Value::Null) }
