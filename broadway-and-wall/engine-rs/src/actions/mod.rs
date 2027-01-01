//! THE PLAYER'S ACTIONS (RUST_PORT_PLAN.md phase 4): an engine function the interface calls, run in Rust on a
//! state's JSON. `action_json(name, args, state)`: `args` is a JSON array of the TypeScript action's arguments
//! after (s, parcels). The answer is the state after it + "\u{1}" + `{"err"?, "msg"?}` + "\u{1}" + the action's
//! other return fields (JSON, "null" where none).
//!
//! TypeScript returns the ORIGINAL state on a refusal; an action here works on the state it is handed and, where
//! it refuses after a change, puts it back (each arm says how), so the replay (test/rs-action.mjs) compares the
//! whole state and the error string.
//!
//! One dispatcher, one module per area, each saying in its own header what it holds; RUNS lists them one a line in
//! alphabetical order, and each module's replay entries are test/rs-action/<module>.mjs.
use crate::state::types::GameState;
use serde_json::Value;

pub mod acquire;
pub mod assembly;
pub mod buy;
pub mod buybox;
pub mod buying;
pub mod city;
pub mod closingcheck;
pub mod comps;
pub mod creation;
pub mod credit;
pub mod creditreads;
pub mod debt;
pub mod debtreads;
pub mod deskreads;
pub mod dev;
pub mod filings;
pub mod firmreads;
pub mod fund;
pub mod groundlease;
pub mod jv;
pub mod leasehold;
pub mod leasereads;
pub mod leasing;
pub mod lendersreads;
pub mod loanbook;
pub mod mix;
pub mod offmarket;
pub mod opening;
pub mod owners;
pub mod paper;
pub mod peers;
pub mod portfolio;
pub mod purchase;
pub mod queries;
pub mod quotes;
pub mod reads;
pub mod recap;
pub mod renovation;
pub mod sell;
pub mod settings;
pub mod sitegeo;
pub mod standing;
pub mod stories;
pub mod storyline;
pub mod street;
pub mod study;
pub mod takeprivate;
pub mod valuereads;
pub mod views;
pub mod zoning;

/// What an action answers besides the state.
#[derive(Default)]
pub struct Outcome {
    pub err: Option<String>, pub msg: Option<String>, pub ret: Option<Value>,
    /// the state stays as the arm left it: on a refusal, TypeScript handed back its working copy, not the state it was
    /// handed; on success, the arm already settled the clone's monthReserve (TypeScript returns the state itself
    /// where nothing applies: setAutoLease on a lot not held keeps it, walkAway with no talk keeps it)
    pub keep: bool,
    /// what it returns as JSON text, written in its own order (a state's maps: serde_json's Value would sort their
    /// keys, and a map's order is what a later step walks it in); taken over `ret` where set
    pub ret_text: Option<String>,
}
impl Outcome {
    pub fn err(e: impl Into<String>) -> Outcome { Outcome { err: Some(e.into()), ..Default::default() } }
    pub fn ok() -> Outcome { Outcome::default() }
    pub fn msg(m: impl Into<String>) -> Outcome { Outcome { msg: Some(m.into()), ..Default::default() } }
}

/// vehicles.ts ConsentAction.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Consent { Debt, Redevelop, Assemble, GroundLease, Pledge, Exchange }
/// vehicles.ts JV_CONSENT / SYN_CONSENT
pub const JV_CONSENT: &str = "Your partner must agree to that, and has not. Buy them out first.";
pub const SYN_CONSENT: &str = "This is not in the plan your investors bought. It needs their consent, and they will not give it.";
/// vehicles.ts consentFor: can the sponsor take `action` on this deed alone? None when it can; the refusal when not.
pub fn consent_for(s: &GameState, h: Option<&crate::state::types::Holding>, action: Consent) -> Option<String> {
    use crate::month::sale::Vehicle;
    let h = h?;
    let v = crate::month::sale::vehicle_of(s, h)?;
    match v {
        Vehicle::Jv(_) => if action == Consent::Exchange { None } else { Some(JV_CONSENT.into()) },
        Vehicle::Syn(_) => if action == Consent::Debt { None } else { Some(SYN_CONSENT.into()) },
        _ => {
            if matches!(v, Vehicle::Co(_)) && action == Consent::Pledge { return Some("The fund owns part of this building, so it cannot back your facility.".into()); }
            match action {
                // (the loan is yours and its cash goes to you)
                Consent::Pledge => Some("The fund owns this building, so it cannot back your portfolio loan.".into()),
                Consent::GroundLease => Some("The fund's documents do not allow a ground lease on land it owns.".into()),
                Consent::Exchange => Some("The gain on a fund building belongs to the fund. It cannot go into your own 1031 exchange.".into()),
                _ => None,
            }
        }
    }
}
/// fund.ts advanceCapRefusal: the vehicle taken past what its LPA lets it owe its GP by this action.
pub fn advance_cap_refusal(before: &GameState, after: &GameState) -> Option<String> {
    use crate::month::tables as T;
    if let Some(why) = crate::month::fundlimits::bound(after).and_then(|_| crate::month::lots::with_parcels(|p| crate::month::fundlimits::loan_refusal(before, after, p))) { return Some(why); }
    let live = |g: &GameState| g.fund.as_ref().and_then(|f| f.val()).filter(|f| f.settled != Some(true)).cloned();
    let f = live(after)?;
    let was = live(before).map_or(0.0, |b| b.gpAdvance.map_or(0.0, |v| v.0));
    let now = f.gpAdvance.map_or(0.0, |v| v.0);
    let cap = crate::jsnum::round(T::FUND_BORROW_CAP * f.size.0);
    if !(now > cap) || !(now > was) { return None; }
    Some(format!("The fund cannot pay this: it would owe you {}, more than the {} ({}% of its size) its agreement allows. Sell a fund building or call capital first.",
        crate::month::demand::money(now), crate::month::demand::money(cap), crate::fmt::number_to_string(crate::jsnum::round(T::FUND_BORROW_CAP * 100.0))))
}

/// The argument at `i` of the action's JSON array.
pub fn arg(args: &[Value], i: usize) -> &Value { args.get(i).unwrap_or(&Value::Null) }
/// A number argument as JavaScript reads it (`undefined`/`null` NaN).
/// A number in a read's answer as the page's number: NaN and the infinities cross as "\u{0}NaN", "\u{0}Infinity" and
/// "\u{0}-Infinity", which the interface switch reads back as those numbers (src/iface/runtime.ts reviver); JSON
/// itself has no way to write them (TS_RETIRE_PLAN.md step 2).
pub fn jn(x: f64) -> Value {
    if x.is_finite() { serde_json::Number::from_f64(x).map_or(Value::Null, Value::Number) }
    else { Value::String(format!("\u{0}{}", if x.is_nan() { "NaN" } else if x > 0.0 { "Infinity" } else { "-Infinity" })) }
}
pub fn num(args: &[Value], i: usize) -> f64 { arg(args, i).as_f64().unwrap_or(f64::NAN) }
pub fn text(args: &[Value], i: usize) -> String { arg(args, i).as_str().unwrap_or("").to_string() }
/// An argument the call may leave out. The page writes one it leaves out as null, so null is left out too; a number that is not
/// one (NaN) never arrives as null: the page does not send it, and a test sends it as a marked string.
pub fn given(args: &[Value], i: usize) -> Option<&Value> { args.get(i).filter(|v| !v.is_null()) }

thread_local! {
    /// The action's arguments as sent: an object argument read through `Value` comes back with its keys sorted, and
    /// where an action reads an object's ORDER (a use mix: its dominant use is the first key holding the largest
    /// share) it reads the argument from this text (`ordered_arg`), in which JsMap keeps the keys as written.
    static RAW_ARGS: std::cell::RefCell<String> = const { std::cell::RefCell::new(String::new()) };
    /// A branch of an action not ported yet, named by the action (`unported`): action_json answers an error rather
    /// than a state, so a caller plays that call in TypeScript.
    static UNPORTED: std::cell::RefCell<Option<String>> = const { std::cell::RefCell::new(None) };
}
/// An action called from inside the engine (a month step that runs one, as raise.ts closeRaise runs
/// startDevelopment) with its arguments written as JSON text in their order: `f` reads them as the arms do, and the
/// caller's own arguments are put back after.
pub fn with_raw_args<R>(text: &str, f: impl FnOnce(&[Value]) -> R) -> R {
    let old = RAW_ARGS.with(|r| r.replace(text.to_string()));
    let args: Vec<Value> = serde_json::from_str(text).unwrap_or_default();
    let out = f(&args);
    RAW_ARGS.with(|r| r.replace(old));
    out
}
/// This call takes a branch Rust does not have yet; the answer is an error naming it.
pub fn unported(why: &str) -> Outcome {
    UNPORTED.with(|u| *u.borrow_mut() = Some(why.to_string()));
    Outcome::ok()
}
/// An argument in its written order (see RAW_ARGS).
#[derive(serde::Deserialize, Clone, Debug)]
#[serde(untagged)]
pub enum Ordered { Obj(crate::state::JsMap<Ordered>), Arr(Vec<Ordered>), Num(f64), Text(String), Bool(bool), Null(()) }
/// The argument at `i`, its object keys in the order they were written; None where the arguments do not parse.
pub fn ordered_arg(i: usize) -> Option<Ordered> {
    RAW_ARGS.with(|r| serde_json::from_str::<Vec<Ordered>>(&r.borrow()).ok()).and_then(|v| v.into_iter().nth(i))
}
/// A use mix argument (`{ office: 0.5, multifamily: 0.5 }`), in its written order; `path` walks into an object
/// argument (custom.mix). None where it is absent or not an object of numbers.
pub fn ordered_mix(i: usize, path: &[&str]) -> Option<crate::state::JsMap<crate::state::JsNum>> {
    let mut v = ordered_arg(i)?;
    for k in path { v = match v { Ordered::Obj(m) => m.get(k).cloned()?, _ => return None }; }
    let Ordered::Obj(m) = v else { return None };
    let mut out = crate::state::JsMap::new();
    for (k, x) in m.0.iter() { match x { Ordered::Num(n) => out.set(k, crate::state::JsNum(*n)), _ => return None } }
    Some(out)
}

/// Every module's actions, one a line in alphabetical order (a new module adds its own line, so modules landing at
/// once do not touch the same one): each answers its own names and None for the rest. No two answer the same name,
/// so the order decides nothing.
type Run = fn(&str, &mut GameState, &[Value]) -> Option<Outcome>;
const RUNS: &[Run] = &[
    acquire::run,
    assembly::run,
    buy::run,
    buybox::run,
    buying::run,
    city::run,
    closingcheck::run,
    comps::run,
    creation::run,
    credit::run,
    creditreads::run,
    debt::run,
    debtreads::run,
    deskreads::run,
    dev::run,
    filings::run,
    firmreads::run,
    fund::run,
    groundlease::run,
    jv::run,
    leasehold::run,
    leasereads::run,
    leasing::run,
    lendersreads::run,
    loanbook::run,
    mix::run,
    offmarket::run,
    opening::run,
    owners::run,
    paper::run,
    peers::run,
    portfolio::run,
    purchase::run,
    queries::run,
    reads::run,
    recap::run,
    renovation::run,
    sell::run,
    settings::run,
    sitegeo::run,
    stories::run,
    storyline::run,
    street::run,
    study::run,
    takeprivate::run,
    valuereads::run,
    zoning::run,
];

/// The action `name` on the state `text` with `args`.
pub fn action_json(name: &str, args: &str, text: &str) -> Result<String, String> {
    let mut s: GameState = serde_json::from_str(text).map_err(|e| format!("typed: {e}"))?;
    let tail = answer(name, &mut s, args)?;
    let out = serde_json::to_string(&s).map_err(|e| format!("write: {e}"))?;
    Ok(format!("{out}\u{1}{tail}"))
}
/// The action `name` with `args` on the state `s`, in place: `{err?, msg?}` + "\u{1}" + what else it returned. One body
/// for `action_json` (a state's JSON) and `call_held` (the state held in Rust).
fn answer(name: &str, s: &mut GameState, args: &str) -> Result<String, String> {
    // TypeScript returns the state it was handed on a refusal (`{ s, err }`, and fund.ts withinAdvanceCap): an
    // action here may have moved this one before it refused, so a refusal hands back the copy
    let before = s.clone();
    let (out, refused) = answer_from(name, s, args)?;
    if refused { *s = before; }
    Ok(out)
}
/// `answer`, and whether it was refused: the caller then puts the copy it made back.
fn answer_from(name: &str, s: &mut GameState, args: &str) -> Result<(String, bool), String> {
    RAW_ARGS.with(|r| r.replace(args.to_string()));
    UNPORTED.with(|u| *u.borrow_mut() = None);
    let args: Vec<Value> = match serde_json::from_str::<Value>(args).map_err(|e| format!("args: {e}"))? { Value::Array(a) => a, Value::Null => Vec::new(), v => vec![v] };
    // a state read in is a new state to the month's memos
    crate::month::credit::loc_memo_clear();
    let Some(o) = crate::month::fund::acting(|| RUNS.iter().find_map(|run| run(name, s, &args))) else { return Err(format!("no action {name} in Rust")) };
    if let Some(why) = UNPORTED.with(|u| u.borrow_mut().take()) { return Err(format!("{name}: {why} is not in Rust yet")); }
    let refused = o.err.is_some() && !o.keep;
    if o.err.is_none() { portfolio::off_market(s, name, &args); }
    // an action that goes through hands back TypeScript's copy (types.ts cloneState), and the month's noted reserves
    // belong to the state object that noted them: the copy does not carry them (a query or quote returns no copy)
    if o.err.is_none() && o.ret.is_none() && !o.keep { s.monthReserve = None; }
    Ok((encode_answer(o), refused))
}

// Both reads and actions may supply ordered JSON directly, notably a resumed save.
fn encode_answer(o: Outcome) -> String {
    let mut head = serde_json::Map::new();
    if let Some(e) = o.err { head.insert("err".into(), Value::String(e)); }
    if let Some(m) = o.msg { head.insert("msg".into(), Value::String(m)); }
    let ret = match o.ret_text { Some(t) => t, None => o.ret.map_or("null".to_string(), |v| v.to_string()) };
    format!("{}\u{1}{ret}", Value::Object(head))
}

/// A read on `s` in place: `answer` without the copy it keeps to undo a refused action.
fn answer_read(name: &str, s: &mut GameState, args: &str) -> Result<String, String> {
    // a read that keeps an object's order (dominantOf's mix) reads this call's text, not the call before's
    RAW_ARGS.with(|r| r.replace(args.to_string()));
    UNPORTED.with(|u| *u.borrow_mut() = None);
    let args: Vec<Value> = match serde_json::from_str::<Value>(args).map_err(|e| format!("args: {e}"))? { Value::Array(a) => a, Value::Null => Vec::new(), v => vec![v] };
    crate::month::credit::loc_memo_clear();
    // (a tenant's shopping marks a trade it meets for the first time, tenantBooks.ts rentCapacity: a month's to do, not a screen's)
    let marks = s.econ.revAnchor.clone();
    let o = crate::month::fund::acting(|| RUNS.iter().find_map(|run| run(name, s, &args)));
    s.econ.revAnchor = marks;
    let Some(o) = o else { return Err(format!("no action {name} in Rust")) };
    if let Some(why) = UNPORTED.with(|u| u.borrow_mut().take()) { return Err(format!("{name}: {why} is not in Rust yet")); }
    Ok(encode_answer(o))
}

/// WHAT AN OWNER SHOWED YOU STAYS KNOWN TO YOU AFTER IT ENDS THE TALKS: a page's read of the building with those papers open
/// again. Only the reads that draw your page ask this way. The street prices the building on papers of its own.
pub(super) fn as_shown<R>(s: &mut GameState, bbl: &str, f: impl FnOnce(&mut GameState) -> R) -> R {
    let ended = !s.listings.iter().any(|l| l.bbl == bbl) && s.approaches.get(bbl).is_some_and(|a| a.refused && (a.roll.is_some() || a.occ.is_some()));
    if ended { s.approaches.get_mut(bbl).unwrap().refused = false; }
    let out = f(s);
    if ended { s.approaches.get_mut(bbl).unwrap().refused = true; }
    out
}

thread_local! {
    /// The copy `on_copy` works on, by the held state it was made of (heldviews.rs held_key).
    static COPY: std::cell::RefCell<Option<((u64, f64), Box<crate::state::types::GameState>)>> = const { std::cell::RefCell::new(None) };
}
/// A READ THAT MARKS THE BOOK, ON A COPY OF THE STATE (the desks' views are built through a state they may write). One
/// copy serves every such read of the same held state: a building's file prices thirteen loans, and a copy of the
/// largest city for each was ~22 ms of the ~23 a quote took. `drop_copy` lets go of it when the held state moves on.
pub(crate) fn on_copy<R>(s: &crate::state::types::GameState, f: impl FnOnce(&mut crate::state::types::GameState) -> R) -> R {
    let Some(key) = crate::month::heldviews::held_key(s) else { return f(&mut s.clone()) };
    let mut c = match COPY.with(|c| c.borrow_mut().take()) { Some((k, c)) if k == key => c, _ => Box::new(s.clone()) };
    let r = f(&mut c);
    COPY.with(|x| *x.borrow_mut() = Some((key, c)));
    r
}
/// The copy let go of: a state is about to be read in or changed, and two are enough to hold at once.
pub fn drop_copy() { COPY.with(|c| *c.borrow_mut() = None); }

/// THE INTERFACE'S CALL ON THE HELD STATE (src/iface, RUST_PORT_PLAN.md phase 5 prep): `name` with `args` on the state
/// month/mod.rs HELD keeps, the same slot the month's held steps and runner use, so the interface and the month share
/// one copy. A read (`read`) answers on the held state and leaves it as it was (proved, not copied), as a TypeScript read leaves the
/// store's object: `{err?, msg?}` + "\u{1}" + ret. An action runs on the held state and leaves its after-state held,
/// and adds "\u{1}" + that state's JSON, or "" where the state is as it was (a refusal, or nothing to do: TypeScript
/// hands back the very object it was given, and the switch does too).
/// THE INTERFACE'S CALL THAT MAKES A STATE (sim.ts newGame): no state is held before it; the one it makes is held
/// after it, and its JSON handed back (`{err?, msg?}` + "\u{1}" + the state). The town is Rust's (parcels_load).
pub fn make_held(name: &str, args: &str) -> Result<String, String> {
    let args: Vec<Value> = match serde_json::from_str::<Value>(args).map_err(|e| format!("args: {e}"))? { Value::Array(a) => a, Value::Null => Vec::new(), v => vec![v] };
    let s = match name { "newGame" => creation::new_game(&args)?, _ => return Err(format!("no action {name} in Rust")) };
    let text = serde_json::to_string(&s).map_err(|e| format!("write: {e}"))?;
    crate::month::hold_state(s);
    Ok(format!("{{}}\u{1}{text}"))
}

pub fn call_held(name: &str, args: &str, read: bool) -> Result<String, String> {
    crate::month::with_held(|s| {
        // a read answers on the held state itself, with no copy: rs-action --held proves every read arm leaves the
        // state as it was (each later case finds the held state the first one left); a copy per read cost the page
        // ~5 ms a call on a 2-month state (tools/iface-probe.mjs)
        if read {
            // A READ ON A SCREEN'S OWN COPY OF A DEED (src/iface/runtime.ts "holding", a copy whose content is not the
            // state's): `{"over": {"holdings": {bbl: holding}}, "args": [...]}`. The copy stands in the deed's place for
            // this one read and the state's own deed is put back after, its views dropped both times (new_hold), so the
            // read sees exactly what TypeScript's call on the copy saw.
            if args.starts_with('{') {
                let v: Value = serde_json::from_str(args).map_err(|e| format!("args: {e}"))?;
                let inner = serde_json::to_string(v.get("args").unwrap_or(&Value::Null)).map_err(|e| e.to_string())?;
                let mut put: Vec<(String, Option<crate::state::types::Holding>)> = Vec::new();
                if let Some(over) = v.get("over").and_then(|o| o.get("holdings")).and_then(Value::as_object) {
                    for (b, h) in over {
                        let h: crate::state::types::Holding = serde_json::from_value(h.clone()).map_err(|e| format!("holding {b}: {e}"))?;
                        put.push((b.clone(), s.holdings.get(b).cloned()));
                        s.holdings.set(b, h);
                    }
                }
                crate::month::heldviews::new_hold();
                let out = answer_read(name, s, &inner);
                for (b, was) in put.into_iter().rev() { match was { Some(h) => s.holdings.set(&b, h), None => { s.holdings.remove(&b); } } }
                crate::month::heldviews::new_hold();
                return out;
            }
            return answer_read(name, s, args);
        }
        let before = serde_json::to_string(&*s).map_err(|e| format!("write: {e}"))?;
        // an action works on TypeScript's fresh copy (cloneState), whose views start empty: so do the held state's
        // (month/heldviews.rs), and again after it if it changed the state, which is then a new object to the page
        crate::month::heldviews::new_hold();
        let out = answer(name, s, args)?;
        let after = serde_json::to_string(&*s).map_err(|e| format!("write: {e}"))?;
        if after != before { crate::month::heldviews::new_hold(); }
        Ok(format!("{out}\u{1}{}", if after == before { "" } else { after.as_str() }))
    })
}
/// An action on the held state (`call_held`), answered with the fields it changed (state/patch.rs) in place of the
/// whole after-state: `{err?, msg?}` + "\u{1}" + ret + "\u{1}" + the patch, "" where the state is as it was.
pub fn act_held(name: &str, args: &str) -> Result<String, String> {
    drop_copy();
    crate::month::with_held(|s| {
        crate::month::heldviews::new_hold();
        let was = s.clone();
        let (out, refused) = answer_from(name, s, args)?;
        if refused { *s = was; return Ok(format!("{out}\u{1}")); }
        let changed = crate::state::patch::between(&was, s)?;
        if changed.is_some() { crate::month::heldviews::new_hold(); }
        Ok(format!("{out}\u{1}{}", changed.unwrap_or_default()))
    })
}
/// One action for a list of arguments, each on the state the one before it left, as so many `act_held`: `calls` is a JSON
/// list of argument texts. Answers the list of what each said (`{err?, msg?}` + "\u{1}" + ret) + "\u{2}" + one patch for
/// all of them, "" where the state is as it was. A copy of the largest city and a comparison of the two take most of an
/// action's time: here there is one of each, and two copies more for every action that is refused.
pub fn acts_held(name: &str, calls: &str) -> Result<String, String> {
    drop_copy();
    let calls: Vec<String> = serde_json::from_str(calls).map_err(|e| format!("calls: {e}"))?;
    crate::month::with_held(|s| {
        let was = s.clone();
        let r = each_act(name, s, &calls, &was);
        if r.is_err() { *s = was.clone(); }
        crate::month::heldviews::new_hold();
        let said = serde_json::to_string(&r?).map_err(|e| format!("write: {e}"))?;
        Ok(format!("{said}\u{2}{}", crate::state::patch::between(&was, s)?.unwrap_or_default()))
    })
}
fn each_act(name: &str, s: &mut GameState, calls: &[String], was: &GameState) -> Result<Vec<String>, String> {
    // the last state copied, and the actions that went through since: a refused one may have written before it was, so
    // the state goes back to the copy and they are done again
    let (mut kept, mut since): (Option<GameState>, Vec<&String>) = (None, Vec::new());
    let mut said = Vec::with_capacity(calls.len());
    for args in calls {
        crate::month::heldviews::new_hold();
        let (out, refused) = answer_from(name, s, args)?;
        said.push(out);
        if !refused { since.push(args); continue; }
        *s = kept.as_ref().unwrap_or(was).clone();
        for again in since.drain(..) { crate::month::heldviews::new_hold(); answer_from(name, s, again)?; }
        kept = Some(s.clone());
    }
    Ok(said)
}
/// The held state moved on by a patch (state/patch.rs). On an error it is part-way between two and is let go of: hold a
/// whole one. (What is held is always a whole state: a page opened after one that died goes on from it.)
pub fn patch_held(text: &str) -> Result<(), String> {
    drop_copy();
    let r = crate::month::with_held(|s| {
        let r = crate::state::patch::apply(s, text);
        crate::month::heldviews::new_hold();
        r
    });
    if r.is_err() { let _ = crate::month::release_json(); }
    r
}
