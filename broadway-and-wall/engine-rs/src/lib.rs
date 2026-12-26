//! Broadway & Wall's engine in Rust (RUST_PORT_PLAN.md).
//!
//! Every function here gives the same numbers as the TypeScript engine, value
//! for value, on the same inputs. The TypeScript is the reference until a piece
//! is switched over; `test/rs-parity.mjs` proves each piece against it.
use wasm_bindgen::prelude::*;

pub mod fmath;
pub mod fmt;
pub mod fxhash;
#[cfg(feature = "typed-state")]
pub mod fingerprint;
pub mod jsmap;
pub mod jsnum;
pub mod jsvalue;
pub mod land;
pub mod rng;
#[cfg(feature = "typed-state")]
pub mod state;
#[cfg(feature = "typed-state")]
pub mod month;
#[cfg(feature = "typed-state")]
pub mod actions;
#[cfg(feature = "typed-state")]
pub mod creation;
#[cfg(feature = "typed-state")]
pub mod attention;

/// The crate's version, read by the bridge to show the WebAssembly loaded.
#[wasm_bindgen]
pub fn version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

/// For the parity tests: one of V8's math functions over many inputs.
/// `op`: pow exp log hypot cbrt log1p expm1 cos atan2 sin tanh log2 log10 atan;
/// two-argument functions read `b`.
#[wasm_bindgen]
pub fn math_batch(op: &str, a: &[f64], b: &[f64]) -> Vec<f64> {
    use fmath::*;
    let f: fn(f64, f64) -> f64 = match op {
        "pow" => pow,
        "exp" => |x, _| exp(x),
        "log" => |x, _| log(x),
        "hypot" => |x, y| hypot(&[x, y]),
        "cbrt" => |x, _| cbrt(x),
        "log1p" => |x, _| log1p(x),
        "expm1" => |x, _| expm1(x),
        "cos" => |x, _| cos(x),
        "sin" => |x, _| sin(x),
        "atan2" => atan2,
        "atan" => |x, _| atan(x),
        "tanh" => |x, _| tanh(x),
        "log2" => |x, _| log2(x),
        "log10" => |x, _| log10(x),
        _ => panic!("math_batch: no function {op}"),
    };
    a.iter().enumerate().map(|(i, &x)| f(x, if b.is_empty() { 0.0 } else { b[i] })).collect()
}

/// For the parity tests: Math.hypot over any number of arguments.
#[wasm_bindgen]
pub fn math_hypot(args: &[f64]) -> f64 {
    fmath::hypot(args)
}

/// For the parity tests: a stream's draws. `state` is `s.rng` (or a channel's state).
#[wasm_bindgen]
pub fn rng_draws(state: f64, n: usize) -> Vec<f64> {
    let mut s = rng::Streams { rng: state, seed: None, streams: None };
    (0..n).map(|_| s.draw("econ")).collect()
}

/// For the parity tests: a game's streams (`seed`, and `s.streams` as
/// initStreams makes them unless `legacy`), drawn on the channels named in
/// `channels` (one per line); returns the draws, then the streams' final
/// states in their key order as "name=value" lines after a blank line.
#[wasm_bindgen]
pub fn rng_replay(seed: f64, legacy: bool, channels: &str) -> String {
    let mut s = rng::Streams { rng: if seed == 0.0 { 1.0 } else { seed }, seed: Some(seed), streams: if legacy { None } else { Some(rng::init_streams(seed)) } };
    let mut out = String::new();
    for ch in channels.lines() {
        out += &fmt::number_to_string(s.draw(ch));
        out.push('\n');
    }
    out.push('\n');
    if let Some(st) = &s.streams {
        for (k, v) in st.iter() { out += &format!("{k}={}\n", fmt::number_to_string(*v)); }
    }
    out += &format!("rng={}", fmt::number_to_string(s.rng));
    out
}

/// For the parity tests: `channelSeed(seed, ch)`.
#[wasm_bindgen]
pub fn rng_channel_seed(seed: f64, ch: &str) -> f64 { rng::channel_seed(seed, ch) }

/// For the parity tests: replays "set key" / "del key" lines on a JsMap and
/// returns its keys in iteration order, one per line.
#[wasm_bindgen]
pub fn keys_replay(ops: &str) -> String {
    let mut m = jsmap::JsMap::new();
    let mut n = 0u32;
    for op in ops.lines() {
        if let Some(k) = op.strip_prefix("set ") { m.set(k, n); n += 1; } else if let Some(k) = op.strip_prefix("del ") { m.remove(k); }
    }
    m.iter().map(|(k, v)| format!("{k}:{v}")).collect::<Vec<_>>().join("\n")
}

/// For the parity tests: a formatter over many numbers, one result per line.
/// `op`: "string", "fixed" (with `digits`), "locale", "precision" (with `digits`).
#[wasm_bindgen]
pub fn fmt_batch(op: &str, xs: &[f64], digits: u32) -> String {
    let f = |x: f64| match op {
        "string" => fmt::number_to_string(x),
        "fixed" => fmt::to_fixed(x, digits),
        "locale" => fmt::to_locale_string(x),
        "precision" => fmt::to_precision(x, digits),
        _ => panic!("fmt_batch: no formatter {op}"),
    };
    xs.iter().map(|&x| f(x)).collect::<Vec<_>>().join("\n")
}

/// Phase 1: the land prices of a run of lots (src/engine/landRs.ts lays
/// them out; land/market.rs reads them). Returns the prices, then a 1 or 0 a
/// lot for priced here or not.
#[wasm_bindgen]
pub fn land_prices(market_json: &str, recs: &[f64]) -> Vec<f64> {
    land::land_prices(market_json, recs)
}

/// Phase 1: a market read once for many single-lot prices (land/mod.rs);
/// its id, 0 if it cannot be read.
#[wasm_bindgen]
pub fn land_market(market_json: &str) -> u32 {
    land::land_market(market_json)
}

/// Phase 1: one lot's price on a market `land_market` read: [price, 1], or
/// [0, 0] when that market is no longer kept.
#[wasm_bindgen]
pub fn land_price(id: u32, rec: &[f64]) -> Vec<f64> {
    land::land_price(id, rec).to_vec()
}

/// Phase 1: every scheme the land residual tries on one lot, and its pro
/// forma's lines (land/mod.rs land_schemes); [0] when that market is no
/// longer kept.
#[wasm_bindgen]
pub fn land_schemes(id: u32, rec: &[f64]) -> Vec<f64> {
    land::land_schemes(id, rec)
}

#[cfg(feature = "typed-state")]
/// Phase 3: one ported step of the month (month/mod.rs) on a state's JSON:
/// the state's JSON after it, or "error: ..." (test/rs-step.mjs).
#[wasm_bindgen]
pub fn state_step(name: &str, text: &str) -> String {
    month::step_json(name, text).unwrap_or_else(|e| format!("error: {e}"))
}

#[cfg(feature = "typed-state")]
/// Phase 4: one of the player's actions (actions/mod.rs) on a state's JSON with its arguments (a JSON array):
/// the state after it, "\u{1}", {err?, msg?}, "\u{1}", what else it returned; or "error: ..." (test/rs-action.mjs).
#[wasm_bindgen]
pub fn action_json(name: &str, args: &str, text: &str) -> String {
    actions::action_json(name, args, text).unwrap_or_else(|e| format!("error: {e}"))
}

#[cfg(feature = "typed-state")]
/// Group (c), a new game (creation/mod.rs): one of newGame's steps on a state's JSON, or one of its pure pieces
/// (state "null"), with its arguments (a JSON array). The state after it + "\u{1}" + what it returned; or "error: ...".
#[wasm_bindgen]
pub fn creation_json(name: &str, args: &str, text: &str) -> String {
    creation::creation_json(name, args, text).unwrap_or_else(|e| format!("error: {e}"))
}

#[cfg(feature = "typed-state")]
/// What needs the principal and what stops the clock (attention.rs): `attentionItems`, `stopRule` or `stopAt` on a
/// state's JSON, with its arguments (a JSON array). The answer's JSON, or "error: ...".
#[wasm_bindgen]
pub fn attention_json(name: &str, args: &str, text: &str) -> String {
    attention::attention_json(name, args, text).unwrap_or_else(|e| format!("error: {e}"))
}

#[cfg(feature = "typed-state")]
/// The state held in Rust between ported steps (month/mod.rs HELD): read it in. "" or "error: ...".
#[wasm_bindgen]
pub fn state_hold(text: &str) -> String {
    actions::drop_copy();
    month::hold_json(text).err().map(|e| format!("error: {e}")).unwrap_or_default()
}

#[cfg(feature = "typed-state")]
/// A save opened, and held as play goes on from it (actions/creation.rs open_save): the state's text with its big fields
/// marked off, "refused: ..." or "error: ...".
#[wasm_bindgen]
pub fn state_open(text: &str) -> String {
    actions::drop_copy();
    actions::creation::open_save(text).unwrap_or_else(|e| format!("error: {e}"))
}
#[cfg(feature = "typed-state")]
/// A new game dealt on the town loaded, and held (actions/creation.rs deal): its text likewise, or "error: ...".
#[wasm_bindgen]
pub fn state_deal(args: &str) -> String {
    actions::drop_copy();
    actions::creation::deal(args).unwrap_or_else(|e| format!("error: {e}"))
}

#[cfg(all(feature = "typed-state", target_arch = "wasm32"))]
#[wasm_bindgen]
extern "C" {
    /// The page's text of a big field it held as a mark (src/iface/runtime.ts `marked`).
    #[wasm_bindgen(js_namespace = globalThis, js_name = bwBigField)]
    fn big_field(at: &str) -> Option<String>;
}
#[cfg(all(feature = "typed-state", target_arch = "wasm32"))]
/// `state_hold` of a state with a mark where each of its big fields stands (state/later.rs): the page's own engine reads
/// one when a call looks at it.
#[wasm_bindgen]
pub fn state_hold_marked(text: &str) -> String {
    state::later::ask_with(|at| big_field(at));
    actions::drop_copy();
    month::hold_marked(text).err().map(|e| format!("error: {e}")).unwrap_or_default()
}

#[cfg(all(feature = "typed-state", target_arch = "wasm32"))]
/// The state after the one held, put together beside it (month/mod.rs NEXT): a piece of it, then held in its place, or let go.
#[wasm_bindgen]
pub fn state_next(patch: &str) -> String {
    state::later::ask_with(|at| big_field(at));
    month::next_piece(patch).err().map(|e| format!("error: {e}")).unwrap_or_default()
}
#[cfg(all(feature = "typed-state", target_arch = "wasm32"))]
#[wasm_bindgen]
pub fn state_next_take() -> String {
    actions::drop_copy();
    month::next_take().err().map(|e| format!("error: {e}")).unwrap_or_default()
}
#[cfg(all(feature = "typed-state", target_arch = "wasm32"))]
#[wasm_bindgen]
pub fn state_next_drop() { month::next_drop(); }

#[cfg(feature = "typed-state")]
/// Many reads of the state that waits under `key` (month/mod.rs PASSED): `calls` is a JSON list of [name, arguments' text],
/// and the answers are what `iface_call` answers each, U+0002 between them. The page asks the month ahead what its
/// screens ask of the one on screen.
#[wasm_bindgen]
pub fn iface_many(calls: &str, key: &str) -> String {
    let calls: Vec<(String, String)> = match serde_json::from_str(calls) { Ok(c) => c, Err(e) => return format!("error: calls: {e}") };
    actions::drop_copy();
    let r = month::with_passed(key, || calls.iter().map(|(name, args)| iface_call(name, args, true)).collect::<Vec<_>>().join("\u{2}"));
    actions::drop_copy();
    r.unwrap_or_else(|e| format!("error: {e}"))
}

#[cfg(feature = "typed-state")]
/// One ported step on the held state: "\u{1}" and what it returned, "" when it returns nothing, or "error: ...".
#[wasm_bindgen]
pub fn state_step_held(name: &str) -> String {
    actions::drop_copy();
    match month::step_held(name) { Ok(Some(r)) => format!("\u{1}{r}"), Ok(None) => String::new(), Err(e) => format!("error: {e}") }
}

#[cfg(feature = "typed-state")]
/// The held state's JSON, given back (no longer held), or "error: ...".
#[wasm_bindgen]
pub fn state_release() -> String {
    actions::drop_copy();
    month::release_json().unwrap_or_else(|e| format!("error: {e}"))
}

#[cfg(feature = "typed-state")]
/// The interface's call (src/iface) on the held state (`state_hold`, the month's own slot): `{err?, msg?}` +
/// "\u{1}" + what it returned, or "error: ...". `read`: answered on a copy, the held state left as it was; else an
/// action, its after-state held and added after a third "\u{1}" ("" where the state is as it was).
#[wasm_bindgen]
pub fn iface_call(name: &str, args: &str, read: bool) -> String {
    if !read { actions::drop_copy(); }
    actions::call_held(name, args, read).unwrap_or_else(|e| format!("error: {e}"))
}

#[cfg(feature = "typed-state")]
/// An action as `iface_call` answers one, with the fields it changed (state/patch.rs) in place of the whole state.
#[wasm_bindgen]
pub fn iface_act(name: &str, args: &str) -> String {
    actions::act_held(name, args).unwrap_or_else(|e| format!("error: {e}"))
}

#[cfg(feature = "typed-state")]
/// One action for a list of arguments, answered with one patch for all of them (actions/mod.rs acts_held).
#[wasm_bindgen]
pub fn iface_acts(name: &str, calls: &str) -> String {
    actions::acts_held(name, calls).unwrap_or_else(|e| format!("error: {e}"))
}

#[cfg(feature = "typed-state")]
/// The held state moved on by the fields that changed (state/patch.rs). "" or "error: ...": then hold a whole one.
#[wasm_bindgen]
pub fn state_patch(text: &str) -> String {
    actions::patch_held(text).err().map(|e| format!("error: {e}")).unwrap_or_default()
}

#[cfg(feature = "typed-state")]
/// The interface's call that makes a state (sim.ts newGame) on the town Rust holds: the state made is held after it.
/// `{err?, msg?}` + "\u{1}" + the state's JSON, or "error: ...".
#[wasm_bindgen]
pub fn iface_make(name: &str, args: &str) -> String {
    actions::make_held(name, args).unwrap_or_else(|e| format!("error: {e}"))
}

#[cfg(feature = "typed-state")]
/// The held state's JSON, still held, or "error: ...".
#[wasm_bindgen]
pub fn state_held() -> String {
    month::held_json().unwrap_or_else(|e| format!("error: {e}"))
}

#[cfg(feature = "typed-state")]
/// The runner on the held state (`month_run` without the crossing): `{"at": index | null, "ctx": ...}`, or "error: ...".
#[wasm_bindgen]
pub fn month_run_held(ctx: &str, from: u32) -> String {
    actions::drop_copy();
    month::month_run_held(ctx, from as usize).unwrap_or_else(|e| format!("error: {e}"))
}

#[cfg(feature = "typed-state")]
/// Phase 4's runner (month/runner.rs): the month from entry `from` on a state's JSON and the locals' JSON, run in
/// Rust to the next TypeScript stretch. Returns `{"at": index | null, "ctx": ..., "state": ...}`, or "error: ...".
#[wasm_bindgen]
pub fn month_run(text: &str, ctx: &str, from: u32) -> String {
    month::month_run_json(text, ctx, from as usize).unwrap_or_else(|e| format!("error: {e}"))
}

#[cfg(feature = "typed-state")]
/// The month's entries (month/runner.rs MONTH): `[[name, "rs" | "ts", when], ...]`, in order.
#[wasm_bindgen]
pub fn month_table() -> String {
    let t: Vec<(&str, &str, String)> = month::runner::MONTH.iter()
        .map(|e| (e.name, if e.kind == month::runner::Kind::Rs { "rs" } else { "ts" }, format!("{:?}", e.when))).collect();
    serde_json::to_string(&t).unwrap()
}

#[cfg(feature = "typed-state")]
/// Phase 3's timing (tools/rs-step-bench.mjs): one ported step run `n` times on
/// fresh copies of a state read once. Returns `n`, or "error: ...". The caller
/// times two counts and takes the difference, so the JSON is not in the time.
#[wasm_bindgen]
pub fn state_step_n(name: &str, text: &str, n: u32) -> String {
    month::step_n(name, text, n).map(|k| k.to_string()).unwrap_or_else(|e| format!("error: {e}"))
}

#[cfg(feature = "typed-state")]
/// The parcel table (bbl -> ParcelRecord) handed to the steps that read lots: its size, or "error: ...".
#[wasm_bindgen]
pub fn parcels_load(text: &str) -> String {
    actions::drop_copy();   // (a state held through this is as if held after it)
    state::load_parcels(text).map(|n| n.to_string()).unwrap_or_else(|e| format!("error: {e}"))
}

#[cfg(feature = "typed-state")]
/// The city's lot adjacency (bbl -> touching bbls, or null) for the steps that assemble sites: its size, or "error: ...".
#[wasm_bindgen]
pub fn adjacency_load(text: &str) -> String {
    actions::drop_copy();
    month::heldviews::new_hold();
    state::load_adjacency(text).map(|n| n.to_string()).unwrap_or_else(|e| format!("error: {e}"))
}

#[cfg(feature = "typed-state")]
/// The parcel table read into its Rust type and back: "ok" or what did not come back (as state_check).
#[wasm_bindgen]
pub fn parcels_check(text: &str) -> String {
    match state::check_parcels(text) {
        Ok((0, _)) => "ok".to_string(),
        Ok((n, kinds)) => {
            let mut out = format!("{n} value(s) did not come back");
            for (k, c, ex) in kinds.iter().take(40) { out.push_str(&format!("\n{c:>7}  {k}\n         e.g. {ex}")); }
            out
        }
        Err(e) => e,
    }
}

#[cfg(feature = "typed-state")]
/// Phase 2: a state's JSON read into the typed state (state/types.rs,
/// generated from types.ts) and back: "ok" or a line per kind of value that
/// did not come back (state/mod.rs check).
#[wasm_bindgen]
pub fn state_check(text: &str) -> String {
    match state::check(text) {
        Ok((0, _)) => "ok".to_string(),
        Ok((n, kinds)) => {
            let mut out = format!("{n} value(s) did not come back");
            for (k, c, ex) in kinds.iter().take(40) { out.push_str(&format!("\n{c:>7}  {k}\n         e.g. {ex}")); }
            out
        }
        Err(e) => e,
    }
}

/// Parity debugging: one lot's schemes, a line each (land/mod.rs land_explain).
#[wasm_bindgen]
pub fn land_explain(market_json: &str, rec: &[f64]) -> String {
    land::land_explain(market_json, rec)
}

/// Phase 2: `JSON.stringify(JSON.parse(text))` through Rust's value tree
/// (jsvalue.rs): the save comes back byte for byte, or an error line.
#[wasm_bindgen]
pub fn json_roundtrip(text: &str) -> String {
    match jsvalue::parse(text) { Ok(v) => jsvalue::stringify(&v), Err(e) => format!("error at {}: {}", e.0, e.1) }
}

/// TEMP: a switch for the measuring runs: BW_OFF=abc turns those cures off
pub fn probe(c: char) -> bool { static OFF: std::sync::OnceLock<String> = std::sync::OnceLock::new(); OFF.get_or_init(|| std::env::var("BW_OFF").unwrap_or_default()).contains(c) }
