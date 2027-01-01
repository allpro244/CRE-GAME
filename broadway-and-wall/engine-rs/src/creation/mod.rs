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
use crate::month::tables as T;
use crate::state::types::{AssetClass, Econ, GameState, NewsItem, NewsItemKind, ParcelRecord};
use crate::state::{JsMap, JsNum};
use serde_json::{Map, Value};

pub mod econ;
pub mod lenders_open;
pub mod composition;
pub mod rivals_open;
pub mod surveys_open;
pub mod demand_open;
pub mod inherit;
pub mod load;
pub mod first;
pub mod dealt;
pub mod street_open;
pub mod pipeline_open;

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

/// market.ts stockFromParcels: the rentable feet standing in each class. A class with next to none is counted as 150,000 sf,
/// only so that nothing divides by nothing. Each was lifted to 7.8% of the town at the least, a share with no source that no
/// shipped town is under; it gave Manhattan, whose sheds are about 1.3% of its floor space, five times the sheds it has.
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
    let mut m = JsMap::new();
    for (i, k) in BUILT_CLASSES.iter().enumerate() { m.set(k, JsNum(crate::jsnum::max(150_000.0, round(out[i])))); }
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
        None => "Many lots are vacant".to_string(),
        Some(p) if p >= 60.0 => format!("{}% of lots are vacant", number_to_string(p)),
        Some(p) if p >= 30.0 => format!("{}% of lots are vacant", number_to_string(p)),
        Some(p) => format!("{}% of lots are vacant", number_to_string(p)),
    };
    let size = s.citySize.as_deref();
    let size_label = match size { Some("hamlet") => "a hamlet", Some("town") => "a town", Some("metro") => "a metropolis", Some("giant") => "a great city", Some("world") => "a world city", Some("island") => "Manhattan", _ => "the city" };
    let cash = to_fixed(cash0 / 1e6, 2);
    let cash = cash.strip_suffix(".00").unwrap_or(&cash).to_string();
    let tail = match size {
        Some("hamlet" | "town") => "Small market, one firm can move it.",
        Some("metro" | "giant" | "world") => "Competitors and banks are sized to the city.",
        Some("island") => "Competitors and banks are sized to the existing buildings.",
        _ => "Competitors and banks are sized to the existing buildings.",
    };
    let text = format!("{}: starting capital ${cash}M in {size_label}, 100-year horizon. {how_empty}. {tail}",
        crate::month::econ::month_label(0.0));
    s.news.push(NewsItem { q: JsNum(0.0), kind: NewsItemKind::Info, text, bbl: None, why: None, lease: None });
    let text = format!("Base rate {}%. Credit availability {}%.", to_fixed(s.econ.indexRate.0, 2), number_to_string(round(s.econ.creditIdx.0 * 100.0)));
    s.news.push(NewsItem { q: JsNum(0.0), kind: NewsItemKind::Info, text, bbl: None, why: None, lease: None });
}

// ── the opening state ───────────────────────────────────────────────────

/// sim.ts newGame up to its economy: the state literal, the setup's flags and initEcon. `setup_in` is what the
/// start page sent (None: no setup asked for). The state is written as JSON text in newGame's own key order and read typed: a JsMap keeps the
/// order it is read in, and later steps walk it in that order.
pub fn open_game(seed: f64, cash0: f64, setup_in: Option<&Value>, where_: Option<&Value>, parcels: Option<&JsMap<ParcelRecord>>) -> Result<GameState, String> {
    use econ::{num, obj};
    let setup = setup_in.map(normalize_setup);
    let sandbox = setup.as_ref().is_some_and(|s| s.get("sandbox") == Some(&Value::Bool(true)));
    let cash0 = if sandbox { T::SANDBOX_CASH } else { cash0 };
    let city = parcels.map_or_else(|| { let mut m = JsMap::new(); for k in BUILT_CLASSES { m.set(k, JsNum(T::get(T::CITY_STOCK, k).unwrap())); } m }, stock_from_parcels);
    let dens = econ::density_price_scales(parcels.map_or(T::REF_CITY_FAR, econ::city_floor_intensity));
    let (name, short) = generate_firm_name(seed);
    let e = || "{}".to_string();
    let a = || "[]".to_string();
    let text = obj(&[
        ("v", num(40.0)), ("seed", num(seed)), ("holderIds", num(T::HOLDER_IDS_V)), ("rng", num(seed)), ("streams", econ::streams_text(seed)),
        ("month", num(0.0)), ("cash", num(cash0)), ("econ", econ::econ_literal(&city, &dens)),
        ("holdings", e()), ("listings", a()), ("lois", a()), ("nextLoiId", num(1.0)), ("approaches", e()), ("developments", e()),
        ("built", e()), ("cityBuilt", a()), ("landAdj", e()), ("blockD", e()), ("blockA", e()), ("blockE", e()),
        ("lines", a()), ("sponsor", "{\"events\":[]}".into()), ("rivals", a()), ("lenders", lenders_open::init_lenders_text(parcels.map(|_| &city), 1.0)),
        ("firm", obj(&[("name", Value::from(name).to_string()), ("short", Value::from(short).to_string()), ("foundedM", num(0.0)), ("epithets", a())])),
        ("delivered", num(0.0)), ("workouts", e()), ("lenderFiles", e()), ("notes", a()), ("noteOffers", a()), ("nextNoteId", num(1.0)), ("rivalNotes", a()),
        ("totalLots", num(parcels.map_or(0, |p| p.len()) as f64)),
        ("builtAtStart", num(parcels.map_or(0, |p| p.0.iter().filter(|(_, r)| r.class != AssetClass::Land).count()) as f64)),
        ("exchanges", a()), ("taxesPaid", num(0.0)), ("loc", "{\"balance\":0,\"drawnTotal\":0,\"interestPaid\":0}".into()), ("books", a()),
        ("nwHistory", format!("[{}]", num(cash0))), ("exits", a()), ("milestones", e()), ("news", a()), ("gameOver", "null".into()),
        ("insolventMs", num(0.0)), ("underwaterMs", num(0.0)),
    ]);
    let mut s: GameState = serde_json::from_str(&text).map_err(|e| format!("open: {e}"))?;
    fn enm<T: serde::de::DeserializeOwned>(v: &str) -> Result<T, String> { serde_json::from_str(&Value::from(v).to_string()).map_err(|e| e.to_string()) }
    if let Some(st) = &setup { s.setup = Some(serde_json::from_value(st.clone()).map_err(|e| format!("setup: {e}"))?); }
    if let Some(w) = where_ {
        if let Some(Value::String(c)) = w.get("citySize").filter(|v| truthy(Some(v))) { s.citySize = Some(c.clone()); }
        if let Some(c) = w.get("cityLots").filter(|v| truthy(Some(v))).and_then(Value::as_f64) { s.cityLots = Some(JsNum(c)); }
    }
    let sget = |k: &str| setup.as_ref().and_then(|s| s.get(k));
    if let Some(Value::String(n)) = sget("firmName") {
        let f = s.firm.as_mut().unwrap();
        f.name = n.clone();
        f.short = short_firm_name(n);
    }
    if let Some(Value::String(x)) = sget("clock") { if x == "everything" || x == "opportunities" { s.clockStops = Some(enm(x)?); } }
    if sget("brokerStops").and_then(Value::as_str) == Some("never") { s.brokerStops = Some(enm("never")?); }
    if sget("poolEntry") != Some(&Value::Bool(false)) { s.poolEntry = Some(true); }
    if sget("rivalReputation") != Some(&Value::Bool(false)) { s.rivalReputation = Some(true); }
    if sget("rivalDealTerms") != Some(&Value::Bool(false)) { s.rivalDealTerms = Some(true); }
    s.builderFirms = Some(true);
    econ::init_econ(&mut s, parcels);
    // every building and lot is priced from here on at the tax its town's own budget asks for
    crate::month::citygov::opening_rate(&mut s);
    Ok(s)
}

// ── the entry ───────────────────────────────────────────────────────────

fn arg(args: &[Value], i: usize) -> &Value { args.get(i).unwrap_or(&Value::Null) }

/// A pure piece: its answer, or None when `name` is not one.
/// sim.ts newGame, whole: the opening state (openGame), then each of its steps in order with what newGame hands it.
/// `with_parcels`: the town's table is the one loaded (state::PARCELS); none, a game with no parcels.
pub fn new_game(seed: f64, cash0: f64, setup: Option<&Value>, where_: Option<&Value>, with_parcels: bool) -> Result<GameState, String> {
    let mut s = if with_parcels {
        crate::state::PARCELS.with(|p| open_game(seed, cash0, setup, where_, p.borrow().as_ref()))?
    } else { open_game(seed, cash0, setup, where_, None)? };
    let norm = setup.map(normalize_setup);
    let sandbox = norm.as_ref().is_some_and(|n| n.get("sandbox").and_then(Value::as_bool) == Some(true));
    let inherit = with_parcels && norm.as_ref().is_some_and(|n| n.get("inherit").and_then(Value::as_f64).is_some_and(|v| v != 0.0));
    let cash = if sandbox { T::SANDBOX_CASH } else { cash0 };
    let wp = Value::Bool(with_parcels);
    let steps: [(&str, Vec<Value>); 13] = [
        ("initLenders", vec![wp.clone()]), ("publishOpeningPrices", vec![]), ("initRivals", vec![wp.clone()]), ("ensureMinds", vec![]),
        ("ensureHolderLives", vec![]), ("openingCapSurvey", vec![wp.clone()]), ("openingLandSurvey", vec![wp.clone()]), ("reconcileDemand", vec![wp.clone()]),
        ("settleOpeningRates", vec![]), ("restrikeOpeningBooks", vec![wp.clone()]), ("restampOpeningHistory", vec![]),
        ("inheritPortfolio", vec![Value::Bool(inherit)]), ("openingNews", vec![Value::from(cash), wp]),
    ];
    for (name, args) in steps { step(name, &mut s, &args)?; }
    if with_parcels { crate::month::lots::with_parcels(|p| crate::month::nwwhy::start(&mut s, p)); }
    Ok(s)
}
/// sim.ts firstListings, whole, on the state newGame made and the town's table (state::PARCELS): each of its steps
/// in order. (Its copy of the state is the caller's: Rust's state is its own.) No step raises, fells or redraws a
/// lot, so the town is read once for all of them (heldviews::standing).
pub fn first_listings(s: &mut GameState) -> Result<(), String> {
    crate::month::heldviews::standing(|| first_listings_steps(s))
}
fn first_listings_steps(s: &mut GameState) -> Result<(), String> {
    let dealing = dealt::Dealing::start();
    crate::month::devfeas::refresh_parking(s);
    for name in ["migrateHolderIds", "registerMix", "playerSpace", "syncStreetRolls", "growOpeningHouseholds", "openCityHall", "openingReadings", "restampOpeningHistory", "seedOpeningPipeline",
        "openingLandSurveyRead", "noteFirmLive0", "markOpeningBooks", "ensureTeams", "openingFirmReviews", "refreshListingsOpening"] {
        dealing.step(name);
        step(name, s, &[])?;
    }
    // the prices the town opens at, which the months then move from
    crate::month::lots::with_parcels(|p| crate::month::apprmonth::tick_land_kept(s, p));
    crate::month::lots::with_parcels(|p| crate::month::demand::note_opening(s, p));
    // the opening's appraisals stand for its January's
    crate::month::lots::with_parcels(|p| crate::month::cityappr::keep(s, p, true));
    Ok(())
}

fn piece(name: &str, args: &[Value]) -> Option<Result<Value, String>> {
    Some(Ok(match name {
        "normalizeSetup" => normalize_setup(arg(args, 0)),
        // Setup has no held game yet. Use the same opening table as in-game reads.
        "competitorOpeningTable" => crate::actions::opening::table(
            arg(args, 0).as_str().unwrap_or(""), arg(args, 1).as_str(), arg(args, 2).as_str(),
        ),
        "generateFirmName" => {
            let (name, short) = generate_firm_name(arg(args, 0).as_f64().unwrap_or(f64::NAN));
            serde_json::json!({ "name": name, "short": short })
        }
        "shortFirmName" => Value::from(short_firm_name(arg(args, 0).as_str().unwrap_or(""))),
        // the whole of newGame (args as openGame's): the state as text
        "newGame" => {
            let some = |v: &Value| if v.is_null() { None } else { Some(v.clone()) };
            let (setup, where_) = (some(arg(args, 2)), some(arg(args, 3)));
            let r = new_game(arg(args, 0).as_f64().unwrap_or(f64::NAN), arg(args, 1).as_f64().unwrap_or(f64::NAN), setup.as_ref(), where_.as_ref(), truthy(Some(arg(args, 4))));
            match r { Ok(s) => Value::from(serde_json::to_string(&s).map_err(|e| e.to_string()).ok()?), Err(e) => return Some(Err(e)) }
        }
        "openGame" => {
            let some = |v: &Value| if v.is_null() { None } else { Some(v.clone()) };
            let (setup, where_) = (some(arg(args, 2)), some(arg(args, 3)));
            let seed = arg(args, 0).as_f64().unwrap_or(f64::NAN);
            let cash0 = arg(args, 1).as_f64().unwrap_or(f64::NAN);
            let r = if truthy(Some(arg(args, 4))) {
                crate::state::PARCELS.with(|p| open_game(seed, cash0, setup.as_ref(), where_.as_ref(), p.borrow().as_ref()))
            } else {
                open_game(seed, cash0, setup.as_ref(), where_.as_ref(), None)
            };
            // the state as text (its maps in their order), carried as a string
            match r { Ok(s) => Value::from(serde_json::to_string(&s).map_err(|e| e.to_string()).ok()?), Err(e) => return Some(Err(e)) }
        }
        // the parcel table's JSON (a string), normalized
        "normalizeParcels" => match load::normalize_parcels(arg(args, 0).as_str().unwrap_or("")) { Ok(x) => Value::from(x), Err(e) => return Some(Err(e)) },
        // market.ts openingPriceLevel(seed): the town's price level at the opening (the setup screen's draw)
        "openingPriceLevel" => Value::from(econ::opening_price_level(arg(args, 0).as_f64().unwrap_or(f64::NAN))),
        // the opening economy for a run seed on the loaded table (platWorker.ts townPrices: market.ts initEcon), as text
        "openingEcon" => {
            let seed = arg(args, 0).as_f64().unwrap_or(f64::NAN);
            let r = crate::state::PARCELS.with(|p| open_game(seed, 0.0, None, None, p.borrow().as_ref()));
            match r { Ok(s) => Value::from(serde_json::to_string(&s.econ).map_err(|e| e.to_string()).ok()?), Err(e) => return Some(Err(e)) }
        }
        // a reader: the parcel table as Rust holds it, with the lots its months cut (nativeMonth.ts adoptCuts)
        "parcelsDump" => {
            let t = crate::state::PARCELS.with(|p| p.borrow().as_ref().map(serde_json::to_string));
            match t { Some(Ok(t)) => Value::from(t), Some(Err(e)) => return Some(Err(e.to_string())), None => return Some(Err("no parcels loaded".into())) }
        }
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
        // the banks sized in this town's own dollars (args: [hasParcels])
        "initLenders" => if truthy(Some(arg(args, 0))) {
            let stock = crate::state::PARCELS.with(|p| p.borrow().as_ref().map(stock_from_parcels)).ok_or("no parcels loaded")?;
            let pl = s.econ.priceLevel.map_or(1.0, |v| v.0);
            s.lenders = Some(lenders_open::init_lenders(Some(&stock), pl));
        },
        "publishOpeningPrices" => lenders_open::publish_opening_prices(s),
        "initRivals" => if truthy(Some(arg(args, 0))) {
            let p = crate::state::PARCELS.with(|p| p.borrow().clone()).ok_or("no parcels loaded")?;
            rivals_open::init_rivals(s, &p);
        },
        "ensureMinds" => crate::month::team::ensure_minds(s),
        // holderLife.ts ensureHolderLives: every holder's people known alive from today
        "ensureHolderLives" => if s.lifeAnchorM.is_none() { s.lifeAnchorM = Some(s.month); },
        // the family's buildings and the first net worth (newGame: parcels and setup.inherit)
        "inheritPortfolio" => if truthy(Some(arg(args, 0))) {
            let p = crate::state::PARCELS.with(|p| p.borrow().clone()).ok_or("no parcels loaded")?;
            inherit::inherit(s, &p);
        },
        // the load path: the recorded splits' lots back into the parcel table; returns the lots added
        "restoreCuts" => return Ok(Some(Value::from(load::restore_cuts(s)))),
        // firstListings' steps
        "migrateHolderIds" => first::migrate_holder_ids(s)?,
        "playerSpace" => if s.econ.playerNow.is_none() {
            let p = crate::state::PARCELS.with(|p| p.borrow().clone()).ok_or("no parcels loaded")?;
            crate::month::opening::player_space(s, &p);
        },
        // the street's rolls synced on the town's lots (and, on a town with none, its opening street grown)
        "syncStreetRolls" => {
            let p = crate::state::PARCELS.with(|p| p.borrow().clone()).ok_or("no parcels loaded")?;
            let keys: Vec<String> = p.keys().map(String::from).collect();
            crate::month::street::sync_street_rolls(s, &p, &keys);
        }
        // one grown month of the opening street (args: [ref by COMM (null: none), housed])
        "openingStreetRolls" | "openingStreetFlats" => {
            let p = crate::state::PARCELS.with(|p| p.borrow().clone()).ok_or("no parcels loaded")?;
            let r = arg(args, 0);
            let refs = [r.get("office").and_then(Value::as_f64), r.get("retail").and_then(Value::as_f64), r.get("industrial").and_then(Value::as_f64)];
            let housed = arg(args, 1).as_f64().unwrap_or(f64::NAN);
            crate::month::streetmonth::with_opening(refs, || if name == "openingStreetRolls" {
                crate::month::streetmonth::tick_street_rolls(s, &p)
            } else {
                crate::month::flats::tick_street_flats(s, &p, Some(housed))
            });
        }
        // a save this version wrote, read back (save.ts migrateSaveState's path for it)
        "loadSave" => load::load_save(s)?,
        "registerMix" => if s.registerMix.is_none() {
            let p = crate::state::PARCELS.with(|p| p.borrow().clone()).ok_or("no parcels loaded")?;
            s.registerMix = Some(first::register_mix(s, &p));
        },
        "growOpeningHouseholds" => {
            let p = crate::state::PARCELS.with(|p| p.borrow().clone()).ok_or("no parcels loaded")?;
            crate::month::heldviews::standing(|| first::grow_opening_households(s, &p));
        }
        // City Hall opens on the people and the work the register has just counted
        "openCityHall" => {
            // (the count just taken is this month's: without it the taxes were set against the whole region's jobs)
            if let Some(c) = s.economy.as_mut().and_then(|e| e.cur.as_mut()) { c.m = s.month; }
            crate::month::economy::economy_to_engine(s);
            crate::month::tenant::restate_opening_books(s);
            crate::month::citygov::open_city_hall(s);
        }
        "openingReadings" => {
            let p = crate::state::PARCELS.with(|p| p.borrow().clone()).ok_or("no parcels loaded")?;
            crate::month::heldviews::standing(|| first::opening_readings(s, &p));
        },
        // the land survey again, on what the town now reads: it is the one the first prices stand on
        "openingLandSurveyRead" => {
            let lots = crate::state::PARCELS.with(|p| p.borrow().as_ref().map_or(0, |p| p.len()));
            first::opening_building_market(s, lots);
            step("openingLandSurvey", s, &[Value::Bool(true)])?;
        },
        "seedOpeningPipeline" => {
            crate::month::lots::with_parcels(|p| {
                let keys: Vec<String> = p.keys().map(String::from).collect();
                crate::month::heldviews::standing(|| pipeline_open::seed_opening_pipeline(s, p, &keys));
            });
        }
        "openingFirmReviews" => {
            crate::month::lots::with_parcels(|p| crate::month::heldviews::standing(|| first::opening_firm_reviews(s, p)));
        }
        // (on the loaded table itself: what a lane keeps of the town, its buildings counted, is kept for that one, and a
        // copy of it was counted again for every building asked who holds it)
        "refreshListingsOpening" => crate::month::lots::with_parcels(|p| crate::month::listings::refresh_listings_opening(s, p)),
        // the whole of firstListings on this state
        "firstListings" => first_listings(s)?,
        "noteFirmLive0" => first::note_firm_live0(s),
        "markOpeningBooks" => {
            let p = crate::state::PARCELS.with(|p| p.borrow().clone()).ok_or("no parcels loaded")?;
            crate::month::heldviews::standing(|| first::mark_opening_books(s, &p));
        }
        "ensureTeams" => crate::month::team::ensure_teams(s),
        "settleOpeningRates" => rivals_open::settle_opening_rates(s),
        "restrikeOpeningBooks" => if truthy(Some(arg(args, 0))) {
            let p = crate::state::PARCELS.with(|p| p.borrow().clone()).ok_or("no parcels loaded")?;
            rivals_open::restrike_opening_books(s, &p);
        },
        "reconcileDemand" => if truthy(Some(arg(args, 0))) {
            let p = crate::state::PARCELS.with(|p| p.borrow().clone()).ok_or("no parcels loaded")?;
            demand_open::reconcile_demand(s, &p);
        },
        "openingCapSurvey" | "openingLandSurvey" => if truthy(Some(arg(args, 0))) {
            let p = crate::state::PARCELS.with(|p| p.borrow().clone()).ok_or("no parcels loaded")?;
            if name == "openingCapSurvey" { surveys_open::opening_cap_survey(s, &p) } else {
                surveys_open::opening_land_survey(s, &p);
                crate::month::apprmonth::tick_land_comps(s, &p);
            }
        },
        // a reader: initRivals' deal before any firm exists (rivals.ts openingProbe.last)
        "openingDeal" => {
            let d = crate::state::PARCELS.with(|p| p.borrow().as_ref().map(|p| rivals_open::opening_deal(s, p))).ok_or("no parcels loaded")?;
            return Ok(Some(rivals_open::deal_value(&d)));
        }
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
    // on the state this lane holds, which stays held: a save's lots cut again (restoreCuts), with no state sent for it
    if text == "held" {
        let ret = crate::month::with_held(|s| step(name, s, &args));
        crate::actions::drop_copy();
        crate::month::heldviews::new_hold();
        return Ok(format!("null\u{1}{}", ret?.map_or("null".to_string(), |v| v.to_string())));
    }
    let mut s: GameState = serde_json::from_str(text).map_err(|e| format!("typed: {e}"))?;
    let ret = step(name, &mut s, &args)?;
    let out = serde_json::to_string(&s).map_err(|e| format!("write: {e}"))?;
    Ok(format!("{out}\u{1}{}", ret.map_or("null".to_string(), |v| v.to_string())))
}
