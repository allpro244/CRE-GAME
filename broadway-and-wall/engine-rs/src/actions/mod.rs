//! THE PLAYER'S ACTIONS (RUST_PORT_PLAN.md phase 4): an engine function the interface calls, run in Rust on a
//! state's JSON. `action_json(name, args, state)`: `args` is a JSON array of the TypeScript action's arguments
//! after (s, parcels). The answer is the state after it + "\u{1}" + `{"err"?, "msg"?}` + "\u{1}" + the action's
//! other return fields (JSON, "null" where none).
//!
//! TypeScript returns the ORIGINAL state on a refusal; an action here works on the state it is handed and, where
//! it refuses after a change, puts it back (each arm says how), so the replay (test/rs-action.mjs) compares the
//! whole state and the error string.
//!
//! One dispatcher, one module per owner: debt.rs (the loans session's: the player's debt, with the debt screens'
//! quotes in quotes.rs); queries.rs (read-only queries the interface asks: an answer, the state untouched);
//! settings.rs, filings.rs and jv.rs (the month close's: the player's settings on its buildings and sale book; its
//! tax appeals, zoning filings and raises withdrawn; its partners in a deed); leasehold.rs (the land under its
//! buildings sold and leased back, and bought back); recap.rs (a syndicate's investors bought out); reads.rs (the month close's reads: the
//! Portfolio, Books, property-file, sale and partners screens' quotes and views).
use crate::state::types::GameState;
use serde_json::Value;

pub mod debt;
pub mod leasing;
pub mod queries;
pub mod quotes;
pub mod settings;
pub mod filings;
pub mod jv;
pub mod leasehold;
pub mod recap;
pub mod reads;
pub mod views;
pub mod standing;

/// What an action answers besides the state.
#[derive(Default)]
pub struct Outcome {
    pub err: Option<String>, pub msg: Option<String>, pub ret: Option<Value>,
    /// the state stays as the arm left it: on a refusal, TypeScript handed back its working copy, not the state it was
    /// handed; on success, the arm already settled the clone's monthReserve (TypeScript returns the state itself
    /// where nothing applies: setAutoLease on a lot not held keeps it)
    pub keep: bool,
}
impl Outcome {
    pub fn err(e: impl Into<String>) -> Outcome { Outcome { err: Some(e.into()), ..Default::default() } }
    pub fn ok() -> Outcome { Outcome::default() }
}

/// vehicles.ts ConsentAction.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Consent { Debt, Redevelop, Assemble, GroundLease, Pledge, Stake, Exchange }
/// vehicles.ts JV_CONSENT / SYN_CONSENT
pub const JV_CONSENT: &str = "Your partner has consent on that — buy them out first.";
pub const SYN_CONSENT: &str = "Your investors bought this business plan — that needs their consent, and they will not give it.";
/// vehicles.ts consentFor: can the sponsor take `action` on this deed alone? None when it can; the refusal when not.
pub fn consent_for(s: &GameState, h: Option<&crate::state::types::Holding>, action: Consent) -> Option<String> {
    use crate::month::sale::Vehicle;
    let h = h?;
    let v = crate::month::sale::vehicle_of(s, h)?;
    match v {
        Vehicle::Jv(_) => if action == Consent::Exchange { None } else { Some(JV_CONSENT.into()) },
        Vehicle::Syn(_) => if action == Consent::Debt { None } else { Some(SYN_CONSENT.into()) },
        _ => {
            if matches!(v, Vehicle::Co(_)) && action == Consent::Pledge { return Some("The fund owns part of it — its LPs' share is not collateral for your facility.".into()); }
            match action {
                Consent::Stake => Some("It is a fund deed — the fund's LPs are its partners.".into()),
                Consent::GroundLease => Some("The fund's documents do not allow selling the land out from under a vehicle deed.".into()),
                Consent::Exchange => Some("A fund deed's gain belongs to the vehicle — it cannot roll into your own 1031.".into()),
                _ => None,
            }
        }
    }
}
/// fund.ts advanceCapRefusal: the vehicle taken past what its LPA lets it owe its GP by this action.
pub fn advance_cap_refusal(before: &GameState, after: &GameState) -> Option<String> {
    use crate::month::tables as T;
    let live = |g: &GameState| g.fund.as_ref().and_then(|f| f.val()).filter(|f| f.settled != Some(true)).cloned();
    let f = live(after)?;
    let was = live(before).map_or(0.0, |b| b.gpAdvance.map_or(0.0, |v| v.0));
    let now = f.gpAdvance.map_or(0.0, |v| v.0);
    let cap = crate::jsnum::round(T::FUND_BORROW_CAP * f.size.0);
    if !(now > cap) || !(now > was) { return None; }
    Some(format!("The fund cannot pay this: its GP advance would reach {} against the {} its LPA allows ({}% of commitments). Sell a fund building or call capital first.",
        crate::month::demand::money(now), crate::month::demand::money(cap), crate::fmt::number_to_string(crate::jsnum::round(T::FUND_BORROW_CAP * 100.0))))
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
    // TypeScript returns the state it was handed on a refusal (`{ s, err }`, and fund.ts withinAdvanceCap): an
    // action here may have moved this one before it refused, so a refusal hands back the copy
    let before = s.clone();
    let Some(o) = debt::run(name, &mut s, &args).or_else(|| leasing::run(name, &mut s, &args)).or_else(|| queries::run(name, &mut s, &args)).or_else(|| settings::run(name, &mut s, &args)).or_else(|| filings::run(name, &mut s, &args)).or_else(|| jv::run(name, &mut s, &args)).or_else(|| leasehold::run(name, &mut s, &args)).or_else(|| recap::run(name, &mut s, &args)).or_else(|| reads::run(name, &mut s, &args)) else { return Err(format!("no action {name} in Rust")) };
    if o.err.is_some() && !o.keep { s = before; }
    // an action that goes through hands back TypeScript's copy (types.ts cloneState), and the month's noted reserves
    // belong to the state object that noted them: the copy does not carry them (a query or quote returns no copy)
    else if o.err.is_none() && o.ret.is_none() && !o.keep { s.monthReserve = None; }
    let out = serde_json::to_string(&s).map_err(|e| format!("write: {e}"))?;
    let mut head = serde_json::Map::new();
    if let Some(e) = o.err { head.insert("err".into(), Value::String(e)); }
    if let Some(m) = o.msg { head.insert("msg".into(), Value::String(m)); }
    let ret = o.ret.map_or("null".to_string(), |v| v.to_string());
    Ok(format!("{out}\u{1}{}\u{1}{ret}", Value::Object(head)))
}
