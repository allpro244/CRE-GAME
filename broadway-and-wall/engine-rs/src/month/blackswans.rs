//! The black swans (blackswans.ts tickBlackSwans): the shocks from outside the
//! city. A wave of foreign capital, a credit panic, an oil embargo, a wave of
//! arrivals, the national swans (pandemic, war, a crisis abroad, a technology
//! boom, a trade war) and the anchor employers who choose the city, or leave it.
//! Every start is a draw on the "shock" stream; every tick after is arithmetic.

use crate::fmath;
use crate::fmt::{number_to_string, to_fixed, to_locale_string};
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::tables as T;
use super::why::{why, why_nation, why_once, Ev};
use super::{econ, lots, market, nation};

/// Off until they are redone (owner, 2026-12-22: "remove all Swans from the game, we will revamp them another day").
/// False brings them back as they were; `forceSwan*` still starts one, which the next month then winds down.
pub const BLACK_SWANS_OFF: bool = true;

const YEAR: f64 = 12.0;
const WAVE_HAZ: f64 = 1.0 / 200.0;
const PANIC_HAZ: f64 = 1.0 / 200.0;
const PANIC_PER_GAP: f64 = 15.0;
const EMBARGO_HAZ: f64 = 1.0 / 250.0;
const ARRIVALS_HAZ: f64 = 1.0 / 250.0;
const PANDEMIC_HAZ: f64 = 1.0 / 60.0;
const WAR_HAZ: f64 = 1.0 / 20.0;
const FOREIGN_HAZ: f64 = 1.0 / 12.0;
const TECH_HAZ: f64 = 1.0 / 25.0;
const TRADEWAR_HAZ: f64 = 1.0 / 20.0;
const OIL_CPI: f64 = 0.03;
const IMPORT_SHARE: f64 = 0.10;
const ARRIVALS_CORE: f64 = 0.5;
const ANCHOR_SHORTLIST_HAZ: f64 = 1.0 / 20.0;
const FINALISTS: usize = 5;
const COST_BETA: f64 = 8.0;
const PEER_SD: f64 = 0.10;
const MOVE_HURDLE: f64 = 0.25;
const PROP_TAX_OF_RENT: f64 = 0.16;

/// blackswans.ts ANCHOR_KIND: (sector, what, names).
const ANCHOR_KIND: [(&str, &str, [&str; 4]); 5] = [
    ("tech", "headquarters", ["Corvane Systems", "Halyard Software", "Brightwater Networks", "Meridale Data"]),
    ("medical", "research campus", ["St. Aldric Health", "Northfield Biologics", "Carrow Therapeutics", "Lindqvist Medical"]),
    ("finance", "operations headquarters", ["Ashcombe Trust", "Pellham Capital", "Garrick National Bank", "Ostrander Financial"]),
    ("insurance", "headquarters", ["Holloway Mutual", "Brennard Assurance", "Kestrel Life", "Thornbury Casualty"]),
    ("media", "studio campus", ["Vantage Pictures", "Larkspur Media", "Redfern Broadcasting", "Calloway Press"]),
];

fn shock(s: &mut GameState) -> f64 { nation::draw(s, "shock") }
fn year_of(s: &GameState) -> String { number_to_string(T::START_YEAR + (s.month.0 / 12.0).floor()) }
fn nums(kv: &[(&str, f64)]) -> JsMap<JsNum> { let mut m = JsMap::new(); for (k, v) in kv { m.set(k, JsNum(*v)); } m }
fn ev(k: &str, a: WhyEventA, t: String) -> Ev { let mut e = Ev::new(k, t); e.a = Some(a); e }
fn swan_row(s: &mut GameState, kind: &str, size: f64, title: String) {
    let m = s.month;
    s.econ.blackSwans.get_or_insert_with(Vec::new).push(EconBlackSwansItem {
        m, kind: EconBlackSwansItemKind::from_js(kind).unwrap(), size: JsNum(size), sf: JsNum(0.0), title: Some(title), bbls: None });
}
/// types.ts raiseAlert (a swan's)
fn raise_alert(s: &mut GameState, good: bool, bbl: Option<String>, why: Option<f64>, title: String, body: String, detail: String) {
    let id = s.nextAlertId.map_or(1.0, |v| v.0);
    s.nextAlertId = Some(JsNum(id + 1.0));
    let text = format!("{title}. {body}");
    let q = s.month;
    let w = why.filter(|w| *w != 0.0 && !w.is_nan());
    s.alerts.get_or_insert_with(Vec::new).push(Alert { id: JsNum(id), q, kind: AlertKind::Swan, tone: AlertTone::from_js(if good { "good" } else { "bad" }).unwrap(),
        title, body, detail: Some(detail), bbl, why: why.map(JsNum), stops: None });
    s.news.insert(0, NewsItem { q, kind: if good { NewsItemKind::Event } else { NewsItemKind::Warn }, text, bbl: None, why: w.map(JsNum), lease: None });
    let alerts = s.alerts.as_mut().unwrap();
    if alerts.len() > 8 { let k = alerts.len() - 8; alerts.drain(..k); }
}
fn news(s: &mut GameState, kind: &str, text: String, why: f64) { econ::push_news(s, kind, text, Some(why)); }

/// blackswans.ts tickBlackSwans
pub fn tick_black_swans(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    if BLACK_SWANS_OFF { wind_down(s); return; }
    tick_capital_wave(s);
    tick_panic(s);
    s.econ.bsJobPull = Some(JsNum(0.0));
    tick_legacy_campus(s);
    tick_anchors(s);
    s.econ.embargo = None;
    tick_arrivals(s);
    tick_nat_swans(s);
    if s.month.0 < YEAR { publish_nat_swans(s); return; }
    let live = |s: &GameState, k: NatSwanKind| s.econ.natSwans.iter().flatten().any(|x| x.kind == k);
    if s.econ.embargo.is_none() && shock(s) < EMBARGO_HAZ / 12.0 { start_embargo(s); }
    else if s.econ.arrivals.is_none() && shock(s) < ARRIVALS_HAZ / 12.0 { start_arrivals(s); }
    else if s.econ.capWave.is_none() && shock(s) < WAVE_HAZ / 12.0 { start_capital_wave(s); }
    else if s.econ.panic.is_none() && { let g = cred_gap(s); shock(s) < panic_hazard(g) / 12.0 } { start_panic(s); }
    else if !live(s, NatSwanKind::Pandemic) && shock(s) < PANDEMIC_HAZ / 12.0 { start_nat_swan(s, NatSwanKind::Pandemic, None); }
    else if !live(s, NatSwanKind::War) && shock(s) < WAR_HAZ / 12.0 { start_nat_swan(s, NatSwanKind::War, None); }
    else if !live(s, NatSwanKind::Foreign) && shock(s) < FOREIGN_HAZ / 12.0 { start_nat_swan(s, NatSwanKind::Foreign, None); }
    else if !live(s, NatSwanKind::Techboom) && shock(s) < TECH_HAZ / 12.0 { start_nat_swan(s, NatSwanKind::Techboom, None); }
    else if !live(s, NatSwanKind::Tradewar) && shock(s) < TRADEWAR_HAZ / 12.0 { start_nat_swan(s, NatSwanKind::Tradewar, None); }
    else { consider_anchor(s, p, false); }
    publish_nat_swans(s);
}

/// The swans are off (`BLACK_SWANS_OFF`): nothing starts, and what an older save had running ends without a card.
/// The hooks other files read are left neutral. An employer that already came stays as ordinary jobs. Foreign money's
/// hold on prices is the one thing let down slowly, over the wave's own 36 month fade, so no save's values jump.
fn wind_down(s: &mut GameState) {
    if let Some(l) = s.alerts.as_mut() { l.retain(|a| a.kind != AlertKind::Swan); }
    for a in s.econ.anchors.take().into_iter().flatten() {
        // one still to come, or on its way out, takes back what it put on the land round it
        if a.state != AnchorState::Here { move_pole(s, a.pole.0, a.jump.0); }
    }
    let e = &mut s.econ;
    e.bsJobPull = Some(JsNum(0.0));
    e.bsMigPull = Some(JsNum(0.0));
    e.arrivals = None; e.bsArrivals = None;
    e.embargo = None; e.panic = None; e.campus = None;
    if e.natSwans.is_some() || e.natSw.is_some() {
        e.natSwans = None; e.natSw = None; e.swanSec = None; e.swanSpace = None;
        // the trades' level was the running sum of what the national swans did to them, and nothing else writes it
        if let Some(x) = s.economy.as_mut() { x.swanInd = None; }
    }
    if let Some(w) = e.capWave.as_mut() {
        if w.phase != EconCapWavePhase::Fade {
            w.phase = EconCapWavePhase::Fade;
            w.leftM = JsNum(36.0); w.len = JsNum(36.0);
            w.from = JsNum(e.capitalWave.map_or(0.0, |v| v.0)); w.to = JsNum(0.0);
        }
        w.home = Some(true); // its funds stay as ordinary firms: nobody calls them home
    }
    tick_capital_wave(s);
}

/// blackswans.ts forceBlackSwan: one swan started now, whatever the dice say.
pub fn force_black_swan(s: &mut GameState, p: &JsMap<ParcelRecord>, kind: &str, sev: Option<f64>) {
    match kind {
        "embargo" => start_embargo(s),
        "arrivals" => start_arrivals(s),
        "wave" => start_capital_wave(s),
        "panic" => start_panic(s),
        "campus" | "anchor" => {
            let mut i = 0;
            while i < 200 && !s.econ.anchors.iter().flatten().any(|a| a.m0.0 == s.month.0) { consider_anchor(s, p, true); i += 1; }
        }
        k => start_nat_swan(s, NatSwanKind::from_js(k).unwrap(), sev),
    }
    publish_nat_swans(s);
}

fn cred_gap(s: &GameState) -> f64 { s.econ.nat.as_ref().and_then(|n| n.credGap).map_or(0.0, |v| v.0) }
fn panic_hazard(cred_gap: f64) -> f64 { PANIC_HAZ * fmath::exp(PANIC_PER_GAP * max(-0.15, min(0.25, cred_gap))) }

fn env(a: f64, rise: f64, hold: f64, tau: f64) -> f64 {
    if a < 0.0 { return 0.0; }
    if a < rise { return (a + 1.0) / rise; }
    if a < rise + hold { return 1.0; }
    fmath::exp(-(a - rise - hold) / tau)
}
fn sev_draw(s: &mut GameState) -> f64 { let u = shock(s); 0.25 + 0.75 * u * u }
fn nat_swan_end(x: &NatSwan) -> f64 {
    match x.kind {
        NatSwanKind::Pandemic => 6.0 + 18.0 + 4.0 * 24.0,
        NatSwanKind::War => 9.0 + x.len.0 + 4.0 * 18.0,
        NatSwanKind::Foreign => 3.0 + 9.0 + 4.0 * 18.0,
        NatSwanKind::Techboom => x.len.0 + x.bustM.map_or(0.0, |v| v.0) + 4.0 * 12.0,
        NatSwanKind::Tradewar => 6.0 + x.len.0 + 4.0 * 18.0,
    }
}

#[derive(Default, Clone, Copy)]
struct Hooks { c: f64, k: f64, f: f64, q: f64, g: f64, x: f64, sp: f64, oil: f64, p: f64, infl: f64 }
/// A sector map in insertion order, like a Partial<Record> built by `sec[k] = (sec[k] ?? 0) + d`.
#[derive(Default)]
struct Ord(Vec<(String, f64)>);
impl Ord {
    fn add(&mut self, k: &str, d: f64) { match self.0.iter_mut().find(|e| e.0 == k) { Some(e) => e.1 += d, None => self.0.push((k.to_string(), d)) } }
    fn get(&self, k: &str) -> Option<f64> { self.0.iter().find(|e| e.0 == k).map(|e| e.1) }
}

fn nat_swan_at(x: &NatSwan, a: f64, h: &mut Hooks, sec: &mut Ord, space: &mut Option<f64>) {
    let v = x.sev.0;
    let len = x.len.0;
    match x.kind {
        NatSwanKind::Pandemic => {
            let acute = 2.0 + round(4.0 * v);
            let e1 = env(a, 1.0, acute, 6.0);
            h.c -= 0.12 * v * e1;
            h.k -= 0.06 * v * e1;
            h.f -= 0.04 * v * env(a, 2.0, acute, 9.0);
            h.g += 0.03 * v * env(a, 1.0, acute + 6.0, 9.0);
            sec.add("food", -0.25 * v * env(a, 1.0, acute, 9.0));
            sec.add("apparel", -0.12 * v * env(a, 1.0, acute, 6.0));
            sec.add("medical", -0.08 * v * env(a, 1.0, 1.0, 4.0));
            sec.add("logistics", 0.08 * v * env(a, 3.0, 12.0, 18.0));
            sec.add("tech", 0.04 * v * env(a, 3.0, 12.0, 18.0));
            *space = Some(space.unwrap_or(1.0) * (1.0 - 0.07 * v * env(a, 6.0, 18.0, 24.0)));
        }
        NatSwanKind::War => {
            h.g += (0.006 + 0.016 * v * v) * env(a, 9.0, len, 18.0);
            h.oil += (0.25 + 0.6 * v) * env(a, 3.0, 4.0, 6.0);
            sec.add("tech", 0.05 * v * env(a, 12.0, len, 24.0));
            sec.add("logistics", 0.03 * v * env(a, 12.0, len, 24.0));
        }
        NatSwanKind::Foreign => {
            h.q += (0.04 + 0.12 * v) * env(a, 3.0, 9.0, 18.0);
            h.sp += (0.004 + 0.016 * v) * env(a, 1.0, 3.0, 6.0);
            let e2 = env(a, 2.0, 6.0, 12.0);
            sec.add("finance", -0.06 * v * e2);
            sec.add("insurance", -0.02 * v * e2);
            sec.add("logistics", -0.04 * v * e2);
            sec.add("apparel", -0.03 * v * e2);
            sec.add("food", -0.02 * v * e2);
        }
        NatSwanKind::Techboom => {
            let boom_up = min(a, len) / 12.0 * x.rate.map_or(0.08, |v| v.0);
            let bust = x.bust == Some(true);
            let bust_m = x.bustM.map_or(24.0, |v| v.0);
            let mut lvl = boom_up;
            if bust && a > len { lvl = boom_up - x.fall.map_or(0.0, |v| v.0) * min(1.0, (a - len) / max(1.0, bust_m)); }
            sec.add("tech", lvl);
            sec.add("media", 0.5 * lvl);
            sec.add("design", 0.4 * lvl);
            let boom_e = if a <= len { env(a, 12.0, len, 12.0) } else { fmath::exp(-(a - len) / 12.0) };
            h.k += 0.03 * v * boom_e;
            h.x += 0.02 * v * boom_e;
            if bust && a > len { h.k -= 0.04 * v * env(a - len, 6.0, bust_m, 12.0); }
        }
        NatSwanKind::Tradewar => {
            let e3 = env(a, 6.0, len, 18.0);
            h.p += IMPORT_SHARE * x.tariff.map_or(0.0, |v| v.0) * e3;
            h.x -= (0.02 + 0.04 * v) * e3;
            h.k -= 0.4 * (0.005 + 0.015 * v) * env(a, 3.0, len, 12.0);
            sec.add("apparel", -0.06 * v * e3);
            sec.add("food", -0.05 * v * e3);
            sec.add("logistics", -0.04 * v * e3);
        }
    }
}

fn tick_nat_swans(s: &mut GameState) {
    let list = match s.econ.natSwans.as_ref() { Some(l) if !l.is_empty() => l.clone(), _ => return };
    let mut gone = vec![false; list.len()];
    for (i, x) in list.iter().enumerate() {
        let a = s.month.0 - x.m0.0;
        if x.kind == NatSwanKind::Techboom && a == x.len.0 {
            let label = T::get(T::INDUSTRY_LABEL, "tech").unwrap();
            let bust = x.bust == Some(true);
            let mut e = ev(if bust { "swan.techbust" } else { "swan.techheld" }, WhyEventA::Nation,
                if bust { format!("{label} boom broke · orders to fall {} log points over {} months", number_to_string(round(x.fall.map_or(0.0, |v| v.0) * 100.0)), x.bustM.map_or("undefined".to_string(), |v| number_to_string(v.0))) }
                else { format!("{label} boom held · the trade keeps what it built") });
            e.name = Some(x.title.clone());
            e.n = Some(nums(&[("sev", x.sev.0), ("ratePerYr", x.rate.map_or(0.0, |v| v.0)), ("fall", x.fall.map_or(0.0, |v| v.0))]));
            let wn = why_nation(s);
            let id = why(s, e, &[x.why.map(|v| v.0), Some(wn)]);
            let lab = label.to_lowercase();
            news(s, if bust { "warn" } else { "info" }, if bust {
                format!("The {lab} boom has broken. The valuations went first; the layoffs are next, and the space the trade took on the way up is about to come back.")
            } else { format!("The {lab} boom has slowed to a walk without breaking. The trade keeps what it built.") }, id);
        }
        if a >= nat_swan_end(x) {
            gone[i] = true;
            let mut e = ev(&format!("swan.{}.over", x.kind.as_str()), WhyEventA::Nation, format!("{} is behind the country", x.title));
            e.name = Some(x.title.clone());
            let id = why(s, e, &[x.why.map(|v| v.0)]);
            let mut cs = x.title.chars();
            let cap = cs.next().map_or(String::new(), |c| c.to_uppercase().collect::<String>() + cs.as_str());
            news(s, "info", format!("{cap} is behind the country now; what it left is the ordinary business cycle's to work through."), id);
        }
    }
    let keep: Vec<NatSwan> = list.into_iter().enumerate().filter(|(i, _)| !gone[*i]).map(|(_, x)| x).collect();
    s.econ.natSwans = if keep.is_empty() { None } else { Some(keep) };
}

fn publish_nat_swans(s: &mut GameState) {
    let e = &mut s.econ;
    let list = e.natSwans.clone().unwrap_or_default();
    let prev_p = e.natSw.as_ref().map_or(0.0, |h| h.p.0);
    if list.is_empty() && e.natSw.is_none() && e.swanSec.is_none() && e.swanSpace.is_none() { return; }
    let mut h = Hooks::default();
    let (mut sec, mut was) = (Ord::default(), Ord::default());
    let mut space: Option<f64> = None;
    let mut scratch = Hooks::default();
    let mut nospace: Option<f64> = None;
    let m = s.month.0;
    for x in &list {
        nat_swan_at(x, m - x.m0.0, &mut h, &mut sec, &mut space);
        nat_swan_at(x, m - x.m0.0 - 1.0, &mut scratch, &mut was, &mut nospace);
    }
    h.p += OIL_CPI * h.oil;
    h.infl = 12.0 * (h.p - prev_p);
    let mut growth: JsMap<JsNum> = JsMap::new();
    let mut keys: Vec<String> = sec.0.iter().map(|e| e.0.clone()).collect();
    for (k, _) in &was.0 { if !keys.contains(k) { keys.push(k.clone()); } }
    for k in &keys {
        let d = sec.get(k).unwrap_or(0.0) - was.get(k).unwrap_or(0.0);
        if d != 0.0 { growth.set(k, JsNum(d)); }
    }
    if list.is_empty() && h.infl.abs() < 1e-12 {
        e.natSw = None; e.swanSec = None; e.swanSpace = None;
        return;
    }
    e.natSw = Some(NatSwanHooks { c: JsNum(h.c), k: JsNum(h.k), f: JsNum(h.f), q: JsNum(h.q), g: JsNum(h.g), x: JsNum(h.x), sp: JsNum(h.sp),
        oil: JsNum(h.oil), p: JsNum(h.p), infl: JsNum(h.infl) });
    e.swanSec = if growth.0.is_empty() { None } else { Some(growth) };
    e.swanSpace = space.map(|v| { let mut m = JsMap::new(); m.set("office", JsNum(v)); m });
}

fn start_nat_swan(s: &mut GameState, kind: NatSwanKind, sev_at: Option<f64>) {
    let yr = year_of(s);
    let v = match sev_at { Some(v) => v, None => sev_draw(s) };
    let mut x = NatSwan { kind, m0: s.month, sev: JsNum(v), len: JsNum(0.0), title: String::new(), why: None, rate: None, bust: None, fall: None, bustM: None, peak: None, tariff: None };
    let mut good = false;
    let (head, body, detail);
    let mut n: Vec<(&str, f64)> = vec![("sev", super::appr::js_num(&to_fixed(v, 2)))];
    match kind {
        NatSwanKind::Pandemic => {
            x.title = format!("the pandemic of {yr}");
            head = format!("The pandemic of {yr}");
            body = if v > 0.6 { "A new virus is in every city in the country. Restaurants, hotels and airlines are closing their doors, offices are emptying, and the economy is falling faster than anyone has seen." }
                else { "A new strain of influenza is moving through the country. Schools and offices are thinning out, restaurants and travel are quiet, and the economy is losing a step." }.to_string();
            detail = "Services and travel go first and come back last. Firms will hold their leases and put the space they are not using on the sublet market; it comes back as the episode passes, not overnight.".to_string();
            n.push(("consumption", -0.12 * v));
            n.push(("officeSpace", -0.07 * v));
        }
        NatSwanKind::War => {
            x.len = JsNum(round(24.0 + 72.0 * shock(s)));
            x.title = format!("the war of {yr}");
            head = format!("War, {yr}");
            let oil = 0.25 + 0.6 * v;
            body = format!("The country is at war. Defense orders are going out, the price of a barrel is up {}% on the supply scare, and Washington will be borrowing to pay for it.", number_to_string(round((fmath::exp(oil) - 1.0) * 100.0)));
            detail = "Wars are paid for with borrowed money and higher prices. When the war is big, the central bank is told, politely and then less politely, that this is not the moment to raise rates. That is how Korea and Vietnam became inflations.".to_string();
            let len = x.len.0;
            if let Some(nt) = s.econ.nat.as_mut() { if v > 0.8 { nt.pressureM = Some(JsNum(max(nt.pressureM.map_or(0.0, |v| v.0), min(len, round(9.0 + 9.0 * (v - 0.8) / 0.2))))); } }
            n.push(("defense", 0.006 + 0.016 * v * v));
            n.push(("oil", oil));
            n.push(("months", len));
        }
        NatSwanKind::Foreign => {
            x.title = format!("the foreign crisis of {yr}");
            head = format!("A crisis abroad, {yr}");
            body = "Banks and currencies are failing overseas. Money is running to the dollar, the world is buying less of what this country makes, and the margin lenders charge over the base rate has jumped overnight.".to_string();
            detail = "Exporters lose twice, to the slump abroad and to the dearer dollar. Lenders tighten while those margins are high, and anything that needs refinancing this year will cost more.".to_string();
            n.push(("dollar", 0.04 + 0.12 * v));
            n.push(("spread", 0.004 + 0.016 * v));
        }
        NatSwanKind::Techboom => {
            good = true;
            x.len = JsNum(round(36.0 + 24.0 * shock(s)));
            let rate = 0.03 + 0.05 * v;
            x.rate = Some(JsNum(rate));
            x.bust = Some(shock(s) < 0.6);
            let peak = rate * x.len.0 / 12.0;
            x.peak = Some(JsNum(peak));
            x.fall = Some(JsNum(peak * (0.6 + 0.5 * shock(s))));
            x.bustM = Some(JsNum(round(24.0 + 12.0 * shock(s))));
            x.title = format!("the technology boom of {yr}");
            head = format!("A technology boom, {yr}");
            body = format!("A new technology has the country's money behind it. Software and media firms are hiring about {}% a year faster than everyone else, and investment is pouring in.", number_to_string(round(rate * 100.0)));
            detail = "Booms like this have broken more often than they have held. Every landlord who underwrites this growth continuing is betting it is a 2010s and not a 2000.".to_string();
            n.push(("ratePerYr", rate));
            n.push(("months", x.len.0));
        }
        NatSwanKind::Tradewar => {
            x.len = JsNum(round(18.0 + 42.0 * shock(s)));
            let tariff = (0.03 + 0.12 * v) * (0.3 + 0.7 * v);
            x.tariff = Some(JsNum(tariff));
            x.title = format!("the trade war of {yr}");
            head = format!("Tariffs, {yr}");
            body = "Washington has put tariffs on a wide range of imports and the trading partners have answered in kind. Import prices are going up and the factories' and farms' export orders are being cancelled.".to_string();
            detail = "A tariff is a tax on the buyer: prices rise, and the factories, ports and warehouses that live off trade lose the orders the other side retaliated against. Investment waits for the outcome.".to_string();
            n.push(("tariff", tariff));
            n.push(("exports", -(0.02 + 0.04 * v)));
            n.push(("months", x.len.0));
        }
    }
    let mut e = ev(&format!("swan.{}", kind.as_str()), WhyEventA::Nation, format!("{head} · severity {}", to_fixed(v, 2)));
    e.name = Some(x.title.clone());
    e.n = Some(nums(&n));
    let wn = why_nation(s);
    let id = why(s, e, &[Some(wn)]);
    x.why = Some(JsNum(id));
    let title = x.title.clone();
    s.econ.natSwans.get_or_insert_with(Vec::new).push(x);
    swan_row(s, kind.as_str(), round(v * 100.0), title);
    raise_alert(s, good, None, Some(id), head, body, detail);
}

fn start_embargo(s: &mut GameState) {
    let yr = year_of(s);
    if s.econ.nat.is_some() {
        let a = shock(s);
        let b = shock(s);
        let n = s.econ.nat.as_mut().unwrap();
        n.shockM = JsNum(round(18.0 + 12.0 * a));
        n.shockSev = JsNum(0.055 + 0.03 * b);
        n.shockClusterM = Some(JsNum(max(n.shockClusterM.map_or(0.0, |v| v.0), 96.0)));
    }
    let sev = s.econ.nat.as_ref().map(|n| n.shockSev.0);
    let jump = fmath::exp(0.15 * 18.0 * sev.unwrap_or(0.07)) - 1.0;
    let _ = shock(s);
    let title = format!("the embargo of {yr}");
    swan_row(s, "embargo", round(jump * 100.0), title.clone());
    let sv = sev.unwrap_or(0.0);
    let mut e = ev("swan.embargo", WhyEventA::Nation, format!("Oil embargo · supply shock {} points of inflation", to_fixed(sv * 100.0, 1)));
    e.name = Some(title);
    e.n = Some(nums(&[("supplyShock", sv), ("materials", jump)]));
    let wn = why_nation(s);
    let id = why(s, e, &[Some(wn)]);
    raise_alert(s, false, None, Some(id), format!("The embargo of {yr}"),
        format!("The oil exporters have cut supply and the price of a barrel has tripled in a month. Every price in the country is about to follow it, and construction first: diesel, asphalt, steel and resin are all oil. Expect materials about {}% dearer within the year, on top of the inflation itself.", number_to_string(round(jump * 100.0))),
        "Every job in the ground is about to go over budget, and every pro forma written last year is wrong. The central bank will have to choose between the inflation and the jobs, and in 1974 it chose both, badly.".to_string());
}

fn tick_arrivals(s: &mut GameState) {
    let e = &mut s.econ;
    let Some(x) = e.arrivals.as_mut() else { e.bsMigPull = Some(JsNum(0.0)); e.bsArrivals = None; return };
    if x.leftM.0 > 0.0 {
        let monthly = x.monthly;
        x.leftM = JsNum(x.leftM.0 - 1.0);
        e.bsMigPull = Some(monthly);
        e.bsArrivals = Some(EconBsArrivals { monthly, island: JsNum(ARRIVALS_CORE) });
    } else { e.bsMigPull = Some(JsNum(0.0)); e.arrivals = None; e.bsArrivals = None; }
}

fn start_arrivals(s: &mut GameState) {
    let yr = year_of(s);
    let size = 0.03 + 0.05 * shock(s);
    let months = round(6.0 + 18.0 * shock(s));
    s.econ.arrivals = Some(EconArrivals { leftM: JsNum(months), monthly: JsNum(fmath::pow(1.0 + size, 1.0 / months) - 1.0) });
    let people = round(s.econ.population.map_or(0.0, |v| v.0) * size / 1000.0) * 1000.0;
    let title = format!("the arrivals of {yr}");
    swan_row(s, "arrivals", round(size * 1000.0), title.clone());
    let pp = to_locale_string(people);
    let share = to_fixed(size * 100.0, 0);
    let mut e = ev("swan.arrivals", WhyEventA::Nation, format!("{pp} newcomers over {} months · {share}% of the town", number_to_string(months)));
    e.name = Some(title);
    e.n = Some(nums(&[("people", people), ("share", size), ("months", months)]));
    let wn = why_nation(s);
    let id = why(s, e, &[Some(wn)]);
    raise_alert(s, true, None, Some(id), format!("The arrivals of {yr}"),
        format!("A political upheaval abroad has opened a door that was shut for a generation, and this city is where the boats and the planes are landing. About {pp} people ({share}% of the town) are coming over the next {} months, and they need somewhere to live the week they arrive.", number_to_string(months)),
        "They will not wait for a flat to come empty: families are doubling up already. Whoever owns apartments is about to find out what a housing shortage looks like from the right side, and the builders are about to find out how long it takes to catch up.".to_string());
}

fn tick_capital_wave(s: &mut GameState) {
    let Some(mut w) = s.econ.capWave.clone() else { return };
    w.leftM = JsNum(w.leftM.0 - 1.0);
    let cw = w.to.0 + (w.from.0 - w.to.0) * max(0.0, w.leftM.0) / max(1.0, w.len.0);
    s.econ.capitalWave = Some(JsNum(cw));
    s.econ.capWave = Some(w.clone());
    if w.leftM.0 > 0.0 { return; }
    let next = |s: &mut GameState, phase: &str, len: f64, to: f64| {
        let mut n = w.clone();
        n.phase = EconCapWavePhase::from_js(phase).unwrap();
        n.leftM = JsNum(len); n.len = JsNum(len);
        n.from = JsNum(s.econ.capitalWave.map_or(0.0, |v| v.0));
        n.to = JsNum(to);
        s.econ.capWave = Some(n);
    };
    match w.phase {
        EconCapWavePhase::In => { let l = round(12.0 + 12.0 * shock(s)); next(s, "hold", l, w.to.0); }
        EconCapWavePhase::Hold => {
            let l = round(12.0 + 12.0 * shock(s));
            let to = 0.3 + 0.3 * shock(s);
            next(s, "out", l, to);
            let mut e = ev("swan.wave.out", WhyEventA::Nation, "Foreign buyers called home · their funds are selling".to_string());
            e.n = Some(nums(&[("capPts", s.econ.capWave.as_ref().map_or(0.0, |c| c.to.0))]));
            let wn = why_nation(s);
            let id = why(s, e, &[Some(wn)]);
            news(s, "warn", "The foreign buyers have been called home, and their funds are selling. The bids that set every price in town for five years are about to be offers, and nobody local will pay what they paid.".to_string(), id);
        }
        EconCapWavePhase::Out => next(s, "fade", 36.0, 0.0),
        EconCapWavePhase::Fade => { s.econ.capWave = None; s.econ.capitalWave = Some(JsNum(0.0)); }
    }
}

fn start_capital_wave(s: &mut GameState) {
    let depth = -(0.8 + 0.7 * shock(s));
    let share = 0.03 + 0.07 * (-depth - 0.8) / 0.7;
    let from = s.econ.capitalWave.map_or(0.0, |v| v.0);
    s.econ.capWave = Some(EconCapWave { phase: EconCapWavePhase::In, leftM: JsNum(36.0), len: JsNum(36.0), from: JsNum(from), to: JsNum(depth),
        share: Some(JsNum(share)), money: None, raised: None, home: None });
    swan_row(s, "wave", round(-depth * 100.0), "foreign capital found the city".to_string());
    let mut e = ev("swan.wave", WhyEventA::Nation, format!("Foreign capital arriving · funds raised abroad to buy here, about {}% of what the city's firms own", number_to_string(round(share * 100.0))));
    e.n = Some(nums(&[("capPts", depth), ("share", super::appr::js_num(&to_fixed(share, 3)))]));
    let wn = why_nation(s);
    let id = why(s, e, &[Some(wn)]);
    raise_alert(s, true, None, Some(id), "Foreign capital has found the city".to_string(),
        "Buyers from abroad are raising funds to buy here, and they will accept yields nobody local will: trophy towers first, then everything. Over the next three years their bids, not the town's, will set the price of whatever they want.".to_string(),
        "It has happened before and it ended the same way every time: the money goes home at once, and the prices it set go with it. Selling into it is the trade; buying into it is the risk.".to_string());
}

fn tick_panic(s: &mut GameState) {
    let Some(p) = s.econ.panic.as_mut() else { return };
    if p.leftM.0 > 0.0 { p.leftM = JsNum(p.leftM.0 - 1.0); return; }
    p.force = JsNum(p.force.0 * 0.87);
    if p.force.0 < 0.04 {
        s.econ.panic = None;
        let id = why(s, ev("swan.panic.over", WhyEventA::Bank, "The panic is over · lenders taking calls again".to_string()), &[]);
        news(s, "event", "The panic is over. Nobody announced it; short-term business loans simply started being renewed again, and the lenders started taking calls.".to_string(), id);
    }
}

fn start_panic(s: &mut GameState) {
    let yr = year_of(s);
    let live: Vec<(String, f64, f64)> = s.lenders.iter().flatten()
        .filter(|l| l.failedM.is_none() && matches!(l.kind.as_str(), "bank" | "life") && l.capital.0 > 0.0)
        .map(|l| (l.name.clone(), l.book.0, l.capital.0)).collect();
    let (mut name, mut loss) = (String::new(), 0.0);
    if !live.is_empty() {
        let tot = live.iter().fold(0.0, |a, l| a + max(1.0, l.1));
        let mut u = shock(s) * tot;
        let mut hit = &live[0];
        for l in &live { u -= max(1.0, l.1); if u <= 0.0 { hit = l; break; } }
        loss = hit.2 * (0.5 + 0.8 * shock(s));
        super::rivaldebt::charge_lender_loss(s, &hit.0, loss, Some(super::rivaldebt::Who {
            borrower: "loans outside this city".to_string(), id: None, bbl: None, cls: LossClass::Income, how: Some("panic".to_string()), why: None }));
        name = hit.0.clone();
    }
    let left = round(4.0 + 8.0 * shock(s));
    s.econ.panic = Some(EconPanic { leftM: JsNum(left), force: JsNum(1.0) });
    swan_row(s, "panic", 1.0, format!("the Panic of {yr}"));
    let cg = cred_gap(s);
    let odds = panic_hazard(cg) / PANIC_HAZ;
    let who = if name.is_empty() { "A trust company".to_string() } else { name.clone() };
    let mut e = ev("swan.panic", WhyEventA::Bank, format!("{who} took losses far from town · private credit {} points over trend, crisis odds x{}", to_fixed(cg * 100.0, 1), to_fixed(odds, 1)));
    if !name.is_empty() { e.aid = Some(name.clone()); e.name = Some(name.clone()); }
    e.n = Some(nums(&[("loss", round(loss)), ("credGap", cg), ("odds", odds)]));
    let wn = why_nation(s);
    let id = why(s, e, &[Some(wn)]);
    let lead = if name.is_empty() { "A trust company has failed on losses nobody here knew about, and ".to_string() }
        else { format!("{name} has disclosed losses far from this city, on loans nobody here knew it had, and ") };
    raise_alert(s, false, None, Some(id), format!("The Panic of {yr}"),
        lead + "by the afternoon nobody would lend to anybody. Term sheets are being pulled mid-closing, lines of credit are being cut, and the bond market has stopped quoting.",
        "It is not the cycle; it is the window slamming in the middle of whatever the cycle was doing. Panics like this one have tipped the economy into recession more often than not. Anything that has to be refinanced in the next year is now the problem.".to_string());
}

/// blackswans.ts anchorCost: (total, wage, rent, tax).
fn anchor_cost(e: &mut Econ) -> (f64, f64, f64, f64) {
    let loc = market::location_cost(e);
    let wi = e.wageIdx.map_or(1.0, |v| v.0);
    let wage = T::WAGE_SHARE * fmath::log(wi / max(1e-6, e.natWageIdx.map_or(wi, |v| v.0)));
    let mut tax = 0.0;
    if let Some(g) = e.gov.as_ref() {
        tax += T::WAGE_SHARE * fmath::log(1.0 + (g.policy.wageRate.0 - g.policy0.wageRate.0));
        tax += (1.0 - T::WAGE_SHARE) * fmath::log(1.0 + PROP_TAX_OF_RENT * (g.policy.propRate.0 / max(1e-6, g.policy0.propRate.0) - 1.0));
    }
    (loc + tax, wage, loc - wage, tax)
}

fn why_city_cost(s: &mut GameState) -> f64 {
    let c = anchor_cost(&mut s.econ);
    let pct = |x: f64| format!("{}{}%", if x >= 0.0 { "+" } else { "" }, to_fixed(x * 100.0, 1));
    let key = format!("citycost:{}", number_to_string(s.month.0));
    why_once(s, &key, |_| {
        let mut e = ev("city.cost", WhyEventA::City, format!("What the city costs an employer against the nation · pay {} · rent {} · taxes {}", pct(c.1), pct(c.2), pct(c.3)));
        e.n = Some(nums(&[("total", c.0), ("wage", c.1), ("rent", c.2), ("tax", c.3)]));
        e
    }, |s| vec![Some(why_nation(s))])
}

fn consider_anchor(s: &mut GameState, p: &JsMap<ParcelRecord>, forced: bool) {
    let npoles = s.poles.as_ref().map_or(0, |v| v.len());
    if npoles < 2 { return; }
    if s.econ.anchors.iter().flatten().any(|a| a.state == AnchorState::Coming) { return; }
    if !forced && shock(s) >= ANCHOR_SHORTLIST_HAZ / 12.0 { return; }
    let c = anchor_cost(&mut s.econ).0;
    let mut others = 0.0;
    for _ in 1..FINALISTS {
        let a = shock(s);
        let b = shock(s);
        let z = (-2.0 * fmath::log(max(1e-9, a))).sqrt() * fmath::cos(2.0 * std::f64::consts::PI * b);
        others += fmath::exp(-COST_BETA * PEER_SD * z);
    }
    let mine = fmath::exp(-COST_BETA * c);
    let pr = mine / (mine + others);
    let kind = &ANCHOR_KIND[(shock(s) * ANCHOR_KIND.len() as f64).floor() as usize];
    let name = kind.2[(shock(s) * kind.2.len() as f64).floor() as usize].to_string();
    let won = shock(s) < pr;
    let cost_why = why_city_cost(s);
    if !won {
        if forced { return; }
        let mut e = ev("anchor.passed", WhyEventA::Firm, format!("{name} shortlisted the city for its {} and chose elsewhere · odds were {}%", kind.1, to_fixed(pr * 100.0, 0)));
        e.name = Some(name.clone());
        e.n = Some(nums(&[("odds", pr), ("cost", c)]));
        let id = why(s, e, &[Some(cost_why)]);
        news(s, "info", format!("{name} had the city on its shortlist for a new {} and has chosen another. The site consultants' read: {}.", kind.1,
            if c > 0.02 { "too dear" } else { "close, but not the cheapest" }), id);
        return;
    }
    let mut order: Vec<(usize, f64)> = s.poles.as_ref().unwrap().iter().enumerate().map(|(i, pl)| (i, pl.level.0)).collect();
    order.sort_by(|a, b| { let d = a.1 - b.1; if d < 0.0 { std::cmp::Ordering::Less } else if d > 0.0 { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal } });
    let pick = order[(shock(s) * max(1.0, order.len() as f64 - 1.0)).floor() as usize].0;
    let jump = 8.0 + 6.0 * shock(s);
    let pole_name = {
        let pole = &mut s.poles.as_mut().unwrap()[pick];
        pole.level = JsNum(min(16.0, pole.level.0 + jump));
        pole.name.clone()
    };
    let gain = 0.01 + 0.015 * shock(s);
    let (mut best, mut ba) = (String::new(), -1.0);
    for (b, r) in p.0.iter() {
        if r.block != pole_name { continue; }
        let la = if r.lotArea.0.is_nan() { 0.0 } else { r.lotArea.0 };
        if la > ba { ba = la; best = b.clone(); }
    }
    let addr = if best.is_empty() { String::new() } else {
        let mut snap = lots::TownSnap::new(s, p);
        lots::resolve_rec(p, s, &mut snap, &best).map_or(String::new(), |r| r.address)
    };
    let seq = s.econ.anchorSeq.map_or(0.0, |v| v.0) + 1.0;
    s.econ.anchorSeq = Some(JsNum(seq));
    let break_m = s.month.0 + round(6.0 + 12.0 * shock(s));
    let platform = s.econ.gov.as_ref().map(|g| g.mayor.platform.as_str().to_string());
    let mut a = Anchor { id: JsNum(seq), name: name.clone(), sector: Sector::from_js(kind.0).unwrap(), pole: JsNum(pick as f64), state: AnchorState::Coming, m0: s.month,
        gain: JsNum(gain), jump: JsNum(jump), leftM: JsNum(48.0), pullM: JsNum(fmath::pow(1.0 + gain, 1.0 / 48.0) - 1.0), costAt: JsNum(c),
        breakM: Some(JsNum(break_m)), reviewM: None, platformAt: platform, bbl: if best.is_empty() { None } else { Some(best.clone()) }, why: None };
    let mut e = ev("anchor.chose", WhyEventA::Firm, format!("{name} chose the city for its {} · {}% more jobs · won on cost, odds {}%", kind.1, to_fixed(gain * 100.0, 1), to_fixed(pr * 100.0, 0)));
    e.name = Some(name.clone());
    if !best.is_empty() { e.bbl = Some(best.clone()); }
    e.n = Some(nums(&[("odds", pr), ("cost", c), ("gain", gain), ("jump", jump)]));
    let id = why(s, e, &[Some(cost_why)]);
    a.why = Some(JsNum(id));
    s.econ.anchors.get_or_insert_with(Vec::new).push(a);
    swan_row(s, "anchor", round(gain * 1000.0), format!("{name} picked the city"));
    let at = if addr.is_empty() { String::new() } else { format!(", on a campus by {addr}") };
    raise_alert(s, true, if best.is_empty() { None } else { Some(best) }, Some(id), "A big employer has picked the city".to_string(),
        format!("{name} is bringing its {} here{at}, after a search that had {FINALISTS} cities on the list. About {}% more jobs in the city over four years, and the blocks around the site are being re-priced this morning.", kind.1, to_fixed(gain * 100.0, 1)),
        "It chose on cost: pay, rent and taxes against the other finalists. The deal is not built yet: if the city's costs rise or City Hall turns on the package before the groundbreaking, it can still go elsewhere.".to_string());
}

fn walk(x: f64) -> f64 { 1.0 / (1.0 + fmath::exp(COST_BETA * (MOVE_HURDLE - x))) }
fn anchor_mut(s: &mut GameState, id: f64) -> Option<&mut Anchor> { s.econ.anchors.as_mut()?.iter_mut().find(|a| a.id.0 == id) }
fn drop_anchor(s: &mut GameState, id: f64) { if let Some(l) = s.econ.anchors.as_mut() { l.retain(|a| a.id.0 != id); } }
fn move_pole(s: &mut GameState, pole: f64, jump: f64) {
    if let Some(pl) = s.poles.as_mut().and_then(|v| v.get_mut(pole as usize)) { pl.level = JsNum(max(-16.0, pl.level.0 - jump)); }
}

fn tick_anchors(s: &mut GameState) {
    let list = match s.econ.anchors.as_ref() { Some(l) if !l.is_empty() => l.clone(), _ => return };
    for a0 in &list {
        let id = a0.id.0;
        let Some(mut a) = s.econ.anchors.as_ref().and_then(|l| l.iter().find(|x| x.id.0 == id)).cloned() else { continue };
        let bbl = a.bbl.clone();
        if a.state == AnchorState::Coming {
            if s.month.0 < a.breakM.map_or(s.month.0, |v| v.0) { continue; }
            let c = anchor_cost(&mut s.econ).0;
            let (turned, board) = match s.econ.gov.as_ref() {
                Some(g) => (a.platformAt.is_some() && g.mayor.platform == Platform::Populist && a.platformAt.as_deref() != Some("populist"), g.control.val().is_some()),
                None => (false, false),
            };
            let p_walk = if board { 1.0 } else { min(1.0, walk(c - a.costAt.0) + if turned { 0.4 } else { 0.0 }) };
            if shock(s) < p_walk {
                move_pole(s, a.pole.0, a.jump.0);
                drop_anchor(s, id);
                let reason = if board { "the city under a control board".to_string() } else if turned { "City Hall turned against the package".to_string() }
                    else { format!("the city's costs moved {}% since it chose", to_fixed((c - a.costAt.0) * 100.0, 1)) };
                let mut e = ev("anchor.walked", WhyEventA::Firm, format!("{} walked before the groundbreaking · {reason}", a.name));
                e.name = Some(a.name.clone());
                e.bbl = bbl.clone();
                e.n = Some(nums(&[("costMove", c - a.costAt.0), ("odds", p_walk)]));
                let cw = why_city_cost(s);
                let wid = why(s, e, &[Some(cw), a.why.map(|v| v.0)]);
                swan_row(s, "anchor", -1.0, format!("{} walked away", a.name));
                let because = if board { "The city is under a control board and cannot deliver the package it offered." }
                    else if turned { "The council fight over the subsidies went public, the new administration ran against the deal, and the company has picked another city." }
                    else { "It chose on cost, and another finalist has now made a better offer." };
                raise_alert(s, false, bbl.clone(), Some(wid), "The campus is not coming".to_string(),
                    format!("{} has pulled out before the groundbreaking. {because}", a.name),
                    "Land prices around the site rose on the promise and have to come back down without it. Whoever bought ground there since is holding the bag.".to_string());
                continue;
            }
            a.state = AnchorState::Here;
            a.reviewM = Some(JsNum(s.month.0 + 120.0 + (60.0 * shock(s)).floor()));
            *anchor_mut(s, id).unwrap() = a.clone();
            let mut e = ev("anchor.broke", WhyEventA::Firm, format!("{} broke ground", a.name));
            e.name = Some(a.name.clone());
            e.bbl = bbl.clone();
            let wid = why(s, e, &[a.why.map(|v| v.0)]);
            news(s, "event", format!("{} has broken ground on its campus. The hiring starts now.", a.name), wid);
        }
        if a.state == AnchorState::Here {
            if a.leftM.0 > 0.0 {
                s.econ.bsJobPull = Some(JsNum(s.econ.bsJobPull.map_or(0.0, |v| v.0) + a.pullM.0));
                a.leftM = JsNum(a.leftM.0 - 1.0);
                *anchor_mut(s, id).unwrap() = a.clone();
            }
            if s.month.0 < a.reviewM.map_or(f64::INFINITY, |v| v.0) { continue; }
            let c = anchor_cost(&mut s.econ).0;
            let p_leave = walk(c - a.costAt.0);
            if shock(s) < p_leave {
                a.state = AnchorState::Leaving;
                a.leftM = JsNum(24.0);
                a.pullM = JsNum(fmath::pow(1.0 + a.gain.0, -1.0 / 24.0) - 1.0);
                *anchor_mut(s, id).unwrap() = a.clone();
                let mut e = ev("anchor.leaving", WhyEventA::Firm, format!("{} is leaving at lease end · the city {}% {} than when it came", a.name,
                    to_fixed(((c - a.costAt.0) * 100.0).abs(), 1), if c >= a.costAt.0 { "dearer" } else { "cheaper" }));
                e.name = Some(a.name.clone());
                e.bbl = bbl.clone();
                e.n = Some(nums(&[("costMove", c - a.costAt.0), ("odds", p_leave), ("gain", a.gain.0)]));
                let cw = why_city_cost(s);
                let wid = why(s, e, &[Some(cw), a.why.map(|v| v.0)]);
                swan_row(s, "anchor", -round(a.gain.0 * 1000.0), format!("{} left the city", a.name));
                raise_alert(s, false, bbl.clone(), Some(wid), format!("{} is leaving", a.name),
                    format!("{}'s lease is up and it is not renewing: it has found a city where its people and its space cost less. About {}% of the city's jobs will go over the next two years.", a.name, to_fixed(a.gain.0 * 100.0, 1)),
                    "Big employers choose a city on what it costs and leave on the same arithmetic. The suppliers, the lawyers and the lunch places it brought go with it.".to_string());
            } else {
                a.reviewM = Some(JsNum(s.month.0 + 120.0 + (60.0 * shock(s)).floor()));
                a.costAt = JsNum(c);
                *anchor_mut(s, id).unwrap() = a.clone();
            }
            continue;
        }
        if a.state == AnchorState::Leaving {
            if a.leftM.0 > 0.0 {
                s.econ.bsJobPull = Some(JsNum(s.econ.bsJobPull.map_or(0.0, |v| v.0) + a.pullM.0));
                a.leftM = JsNum(a.leftM.0 - 1.0);
                *anchor_mut(s, id).unwrap() = a;
                continue;
            }
            move_pole(s, a.pole.0, a.jump.0);
            drop_anchor(s, id);
        }
    }
    if s.econ.anchors.as_ref().is_some_and(|l| l.is_empty()) { s.econ.anchors = None; }
}

fn tick_legacy_campus(s: &mut GameState) {
    let e = &mut s.econ;
    let Some(c) = e.campus.as_mut() else { return };
    if c.walkM.is_some() || c.leftM.0 <= 0.0 { e.campus = None; return; }
    let pull = c.pullM.0;
    c.leftM = JsNum(c.leftM.0 - 1.0);
    e.bsJobPull = Some(JsNum(e.bsJobPull.map_or(0.0, |v| v.0) + pull));
}
