//! THE PLAYER'S ACTIONS (RUST_PORT_PLAN.md phase 4): an engine function the interface calls, run in Rust on a
//! state's JSON. `action_json(name, args, state)`: `args` is a JSON array of the TypeScript action's arguments
//! after (s, parcels). The answer is the state after it + "\u{1}" + `{"err"?, "msg"?}` + "\u{1}" + the action's
//! other return fields (JSON, "null" where none).
//!
//! TypeScript returns the ORIGINAL state on a refusal; an action here works on the state it is handed and, where
//! it refuses after a change, puts it back (each arm says how), so the replay (test/rs-action.mjs) compares the
//! whole state and the error string.
//!
//! One dispatcher, one module per owner: debt.rs (the loans session's: the player's debt).
use crate::state::types::GameState;
use serde_json::Value;

pub mod debt;

/// What an action answers besides the state.
#[derive(Default)]
pub struct Outcome { pub err: Option<String>, pub msg: Option<String>, pub ret: Option<Value> }
impl Outcome {
    pub fn err(e: impl Into<String>) -> Outcome { Outcome { err: Some(e.into()), ..Default::default() } }
    pub fn ok() -> Outcome { Outcome::default() }
}

/// The argument at `i` of the action's JSON array.
pub fn arg(args: &[Value], i: usize) -> &Value { args.get(i).unwrap_or(&Value::Null) }
/// A number argument as JavaScript reads it (`undefined`/`null` NaN).
pub fn num(args: &[Value], i: usize) -> f64 { arg(args, i).as_f64().unwrap_or(f64::NAN) }
pub fn text(args: &[Value], i: usize) -> String { arg(args, i).as_str().unwrap_or("").to_string() }

/// The action `name` on the state `text` with `args`.
pub fn action_json(name: &str, args: &str, text: &str) -> Result<String, String> {
    let mut s: GameState = serde_json::from_str(text).map_err(|e| format!("typed: {e}"))?;
    let args: Vec<Value> = match serde_json::from_str::<Value>(args).map_err(|e| format!("args: {e}"))? { Value::Array(a) => a, Value::Null => Vec::new(), v => vec![v] };
    // a state read in is a new state to the month's memos
    crate::month::credit::loc_memo_clear();
    let Some(o) = debt::run(name, &mut s, &args) else { return Err(format!("no action {name} in Rust")) };
    let out = serde_json::to_string(&s).map_err(|e| format!("write: {e}"))?;
    let mut head = serde_json::Map::new();
    if let Some(e) = o.err { head.insert("err".into(), Value::String(e)); }
    if let Some(m) = o.msg { head.insert("msg".into(), Value::String(m)); }
    let ret = o.ret.map_or("null".to_string(), |v| v.to_string());
    Ok(format!("{out}\u{1}{}\u{1}{ret}", Value::Object(head)))
}
