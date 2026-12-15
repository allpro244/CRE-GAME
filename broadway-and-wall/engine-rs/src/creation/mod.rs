//! A NEW GAME (RUST_PORT_PLAN.md group (c), creation and load): sim.ts newGame and its chain, in Rust.
//!
//! `creation_json(name, args, state)`: one of newGame's steps (sim.ts newGameStepHook names them) on a state's
//! JSON, or one of its pure pieces (state "null"), with `args` a JSON array of what TypeScript hands it besides
//! the state. The answer is the state after it ("null" for a pure piece) + "\u{1}" + what it returned (JSON,
//! "null" where nothing). Proved by test/rs-newgame.mjs against the TypeScript on the same states.
//!
//! Nothing here is wired into the game.
use crate::fmt::{number_to_string, to_fixed};
use crate::jsnum::round;
use crate::month::appr::BUILT_CLASSES;
use crate::month::lots::rentable_sf;
use crate::state::types::{AssetClass, Econ, GameState, NewsItem, NewsItemKind, ParcelRecord};
use crate::state::{JsMap, JsNum};
use serde_json::{Map, Value};

// ── the pure pieces ─────────────────────────────────────────────────────

/// JavaScript truthiness of a JSON value (`!!v`).
fn truthy(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().is_some_and(|x| x != 0.0 && !x.is_nan()),
        Some(Value::String(s)) => !s.is_empty(),
        Some(_) => true,
    }
}

/// The characters String.prototype.trim and the regex `\s` strip (ECMAScript WhiteSpace and LineTerminator).
/// Not Rust's `char::is_whitespace`: that one counts U+0085 and not U+FEFF.
pub fn js_space(c: char) -> bool {
    matches!(c, '\t' | '\n' | '\u{b}' | '\u{c}' | '\r' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'..='\u{200a}'
        | '\u{2028}' | '\u{2029}' | '\u{202f}' | '\u{205f}' | '\u{3000}' | '\u{feff}')
}
/// `s.trim()`.
pub fn js_trim(s: &str) -> &str { s.trim_matches(js_space) }

/// setup.ts normalizeSetup: the setup page's answers (any JSON) folded onto DEFAULT_SETUP and made valid.
/// Unknown keys are kept, as the spread keeps them.
pub fn normalize_setup(p: &Value) -> Value {
    let mut s = Map::new();
    s.insert("v".into(), Value::from(1));
    s.insert("field".into(), Value::from("standard"));
    s.insert("inherit".into(), Value::from(0));
    s.insert("home".into(), Value::from("any"));
    s.insert("sandbox".into(), Value::from(false));
    if let Value::Object(o) = p { for (k, v) in o { s.insert(k.clone(), v.clone()); } }
    s.remove("era");
    s.remove("credit");
    if !matches!(s.get("field").and_then(Value::as_str), Some("standard" | "prefunds")) { s.insert("field".into(), Value::from("standard")); }
    // [0, 2, 3, 4].includes: a number, by value
    if !s.get("inherit").and_then(Value::as_f64).is_some_and(|x| x == 0.0 || x == 2.0 || x == 3.0 || x == 4.0) {
        s.insert("inherit".into(), Value::from(0));
    }
    if !matches!(s.get("home").and_then(Value::as_str), Some("any" | "core" | "middle" | "edge")) { s.insert("home".into(), Value::from("any")); }
    // s.firmName?.trim().slice(0, 48) || undefined
    let name = match s.get("firmName") {
        Some(Value::String(n)) => {
            let u: Vec<u16> = js_trim(n).encode_utf16().take(48).collect();
            let t = String::from_utf16_lossy(&u);
            if t.is_empty() { None } else { Some(t) }
        }
        _ => None,
    };
    match name { Some(n) => { s.insert("firmName".into(), Value::from(n)); } None => { s.remove("firmName"); } }
    let sandbox = truthy(s.get("sandbox"));
    s.insert("sandbox".into(), Value::from(sandbox));
    if truthy(s.get("ironman")) && !sandbox { s.insert("ironman".into(), Value::from(true)); } else { s.remove("ironman"); }
    let rc = s.get("rivalCapital").and_then(Value::as_str);
    if !matches!(rc, Some("vlow" | "low" | "high" | "vhigh")) { s.remove("rivalCapital"); }
    s.insert("v".into(), Value::from(1));
    Value::Object(s)
}

const FIRST: [&str; 24] = [
    "Ashgrove", "Bellhaven", "Corbin", "Draymore", "Eastbourne", "Fennimore",
    "Garrick", "Halloran", "Ingersoll", "Jessup", "Kelmscott", "Larkin",
    "Marchmont", "Nevison", "Oldbury", "Pemberton", "Quayle", "Rutherford",
    "Sandiford", "Thorndike", "Underhill", "Vance", "Wexford", "Yardley",
];
const SUFFIX: [&str; 12] = [
    "& Co.", "Partners", "Holdings", "Properties", "Estates", "Group",
    "& Sons", "Realty", "Capital", "Trust", "Development", "Associates",
];
/// firm.ts generateFirmName: (name, short).
pub fn generate_firm_name(seed: f64) -> (String, String) {
    let a = FIRST[(round(seed * 2654435761.0).abs() % FIRST.len() as f64) as usize];
    let b = SUFFIX[(round(seed * 40503.0).abs() % SUFFIX.len() as f64) as usize];
    (format!("{a} {b}"), a.to_string())
}

/// setup.ts shortFirmName: the trailing corporate words dropped.
pub fn short_firm_name(name: &str) -> String {
    // name.trim().split(/\s+/)
    let t = js_trim(name);
    let mut words: Vec<&str> = if t.is_empty() { vec![""] } else { t.split(js_space).filter(|w| !w.is_empty()).collect() };
    // the suffix regex, /i without the u flag: no character outside ASCII folds onto one of its ASCII letters
    const SUF: [&str; 21] = ["capital", "partners", "group", "holdings", "realty", "properties", "company", "co", "co.", "&", "and",
        "llc", "inc", "inc.", "trust", "estate", "estates", "investment", "investments", "development", "associates"];
    let is_suffix = |w: &str| w.is_ascii() && SUF.contains(&w.to_ascii_lowercase().as_str());
    while words.len() > 1 && is_suffix(words[words.len() - 1]) { words.pop(); }
    words.join(" ")
}

/// market.ts stockFromParcels: the rentable feet standing in each class, each at least 7.8% of the town.
pub fn stock_from_parcels(parcels: &JsMap<ParcelRecord>) -> JsMap<JsNum> {
    let mut out = [0.0f64; 4];
    for (_, r) in parcels.0.iter() {
        if r.class == AssetClass::Land || !(r.bldgArea.0 != 0.0 && !r.bldgArea.0.is_nan()) { continue; }
        let let_sf = rentable_sf(r);
        if let Some(m) = &r.mix {
            for (i, k) in BUILT_CLASSES.iter().enumerate() { out[i] += let_sf * m.get(k).map_or(0.0, |v| v.0); }
        } else if let Some(i) = BUILT_CLASSES.iter().position(|k| *k == r.class.as_str()) {
            out[i] += let_sf;
        }
    }
    let total = out.iter().fold(0.0, |a, v| a + v);
    let floor = crate::jsnum::max(150_000.0, total * 0.078);
    let mut m = JsMap::new();
    for (i, k) in BUILT_CLASSES.iter().enumerate() { m.set(k, JsNum(crate::jsnum::max(floor, round(out[i])))); }
    m
}

// ── the steps ───────────────────────────────────────────────────────────

/// market.ts restampOpeningHistory: month 0's line rewritten once the opening is settled.
pub fn restamp_opening_history(e: &mut Econ) {
    if e.history.len() != 1 || e.history[0].q.0 != 0.0 { return; }
    e.history.pop();
    crate::month::econ::record_history(e, 0.0, None, None);
}

/// sim.ts openingNews: the bankroll and the town, then what money costs.
pub fn opening_news(s: &mut GameState, cash0: f64, parcels: Option<&JsMap<ParcelRecord>>) {
    let empty_pct = parcels.and_then(|p| {
        let (mut vacant, mut n) = (0.0f64, 0.0f64);
        for (_, rec) in p.0.iter() {
            n += 1.0;
            if rec.class == AssetClass::Land || !(rec.floors.0 > 0.0) { vacant += 1.0; }
        }
        if n != 0.0 { Some(round((vacant / n) * 100.0)) } else { None }
    });
    let how_empty = match empty_pct {
        None => "A good deal of this town is still empty lots".to_string(),
        Some(p) if p >= 60.0 => format!("Nearly {}% of the lots here are still empty", number_to_string(p)),
        Some(p) if p >= 30.0 => format!("{}% of this town is still empty lots", number_to_string(p)),
        Some(p) => format!("Only {}% of it is still empty lots", number_to_string(p)),
    };
    let size = s.citySize.as_deref();
    let size_label = match size { Some("hamlet") => "a Hamlet", Some("town") => "a Town", Some("metro") => "a Metropolis", Some("giant") => "a Great City", _ => "the City" };
    let cash = to_fixed(cash0 / 1e6, 2);
    let cash = cash.strip_suffix(".00").unwrap_or(&cash).to_string();
    let tail = match size {
        Some("hamlet" | "town") => "This pond is small enough that one firm can matter.",
        Some("metro" | "giant") => "Same cheque, deeper pond — competitors and bank holds are sized to the map.",
        _ => "The standard island: banks and competitors sized to what stands here.",
    };
    let text = format!("{}. You arrive with ${cash}M and a hundred years in {size_label}. {how_empty} — the city will fill in around you, with or without your name on it. {tail}",
        crate::month::econ::month_label(0.0));
    s.news.push(NewsItem { q: JsNum(0.0), kind: NewsItemKind::Info, text, bbl: None, why: None, lease: None });
    let text = format!("Money opens at {}% with the credit window {}% open.", to_fixed(s.econ.indexRate.0, 2), number_to_string(round(s.econ.creditIdx.0 * 100.0)));
    s.news.push(NewsItem { q: JsNum(0.0), kind: NewsItemKind::Info, text, bbl: None, why: None, lease: None });
}

// ── the entry ───────────────────────────────────────────────────────────

fn arg(args: &[Value], i: usize) -> &Value { args.get(i).unwrap_or(&Value::Null) }

/// A pure piece: its answer, or None when `name` is not one.
fn piece(name: &str, args: &[Value]) -> Option<Result<Value, String>> {
    Some(Ok(match name {
        "normalizeSetup" => normalize_setup(arg(args, 0)),
        "generateFirmName" => {
            let (name, short) = generate_firm_name(arg(args, 0).as_f64().unwrap_or(f64::NAN));
            serde_json::json!({ "name": name, "short": short })
        }
        "shortFirmName" => Value::from(short_firm_name(arg(args, 0).as_str().unwrap_or(""))),
        "stockFromParcels" => {
            let m = crate::state::PARCELS.with(|p| p.borrow().as_ref().map(stock_from_parcels));
            let Some(m) = m else { return Some(Err("no parcels loaded".into())) };
            serde_json::to_value(&m).map_err(|e| e.to_string()).ok()?
        }
        _ => return None,
    }))
}

/// A step on the state: what it returned (None when nothing), or Err when `name` is not one.
fn step(name: &str, s: &mut GameState, args: &[Value]) -> Result<Option<Value>, String> {
    match name {
        "restampOpeningHistory" => restamp_opening_history(&mut s.econ),
        "openingNews" => {
            let cash0 = arg(args, 0).as_f64().unwrap_or(f64::NAN);
            if truthy(Some(arg(args, 1))) {
                crate::state::PARCELS.with(|p| opening_news(s, cash0, p.borrow().as_ref()));
            } else {
                opening_news(s, cash0, None);
            }
        }
        _ => return Err(format!("no creation step {name} in Rust")),
    }
    Ok(None)
}

/// See the module's head.
pub fn creation_json(name: &str, args: &str, text: &str) -> Result<String, String> {
    let args: Vec<Value> = match serde_json::from_str::<Value>(args).map_err(|e| format!("args: {e}"))? { Value::Array(a) => a, Value::Null => Vec::new(), v => vec![v] };
    if text == "null" {
        let Some(r) = piece(name, &args) else { return Err(format!("no creation piece {name} in Rust")) };
        return Ok(format!("null\u{1}{}", r?));
    }
    let mut s: GameState = serde_json::from_str(text).map_err(|e| format!("typed: {e}"))?;
    let ret = step(name, &mut s, &args)?;
    let out = serde_json::to_string(&s).map_err(|e| format!("write: {e}"))?;
    Ok(format!("{out}\u{1}{}", ret.map_or("null".to_string(), |v| v.to_string())))
}
