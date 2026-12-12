//! why.ts: the cause ledger. It records; it never decides.
use crate::fmt::to_fixed;
use crate::state::types::{GameState, WhyEvent, WhyEventA, WhyLedger};
use crate::state::{JsMap, JsNum};

pub const WHY_KEEP_MONTHS: f64 = 120.0;
pub const WHY_MAX: f64 = 4000.0;

/// What `why` is handed: an event without its id (and its month, if absent the state's).
pub struct Ev {
    pub k: String,
    pub a: Option<WhyEventA>,
    pub aid: Option<String>,
    pub name: Option<String>,
    pub bbl: Option<String>,
    pub n: Option<JsMap<JsNum>>,
    pub t: String,
    pub m: Option<f64>,
}
impl Ev {
    pub fn new(k: &str, t: String) -> Ev { Ev { k: k.into(), a: None, aid: None, name: None, bbl: None, n: None, t, m: None } }
}

fn ledger(s: &mut GameState) -> &mut WhyLedger {
    s.why.get_or_insert_with(|| WhyLedger { next: JsNum(1.0), ev: Vec::new(), key: JsMap::new() })
}

/// why (why.ts): writes one event and returns its id. Causes may be ids or absent (dropped).
pub fn why(s: &mut GameState, e: Ev, causes: &[Option<f64>]) -> f64 {
    let month = s.month.0;
    let l = ledger(s);
    let id = l.next.0;
    l.next = JsNum(id + 1.0);
    let c: Vec<JsNum> = causes.iter().filter_map(|x| *x).filter(|x| *x > 0.0).map(JsNum).collect();
    let ev = WhyEvent {
        id: JsNum(id), m: JsNum(e.m.unwrap_or(month)), k: e.k, a: e.a, aid: e.aid, name: e.name, bbl: e.bbl, n: e.n, t: e.t,
        c: if c.is_empty() { None } else { Some(c) },
    };
    l.ev.push(ev);
    if l.ev.len() as f64 > WHY_MAX * 1.1 { trim_why(s); }
    id
}

/// whyOnce (why.ts): an event made at most once per key.
pub fn why_once(s: &mut GameState, key: &str, make: impl FnOnce(&GameState) -> Ev, causes: impl FnOnce(&mut GameState) -> Vec<Option<f64>>) -> f64 {
    {
        let l = ledger(s);
        if let Some(hit) = l.key.get(key).map(|h| h.0) {
            // `if (hit && L.ev.length && hit >= L.ev[0].id)`
            if hit != 0.0 && !hit.is_nan() && !l.ev.is_empty() && hit >= l.ev[0].id.0 { return hit; }
        }
    }
    let ev = make(s);
    let c = causes(s);
    let id = why(s, ev, &c);
    ledger(s).key.set(key, JsNum(id));
    id
}

/// trimWhy (why.ts): drops what is older than the window or over the cap; forgets keys that point at nothing.
pub fn trim_why(s: &mut GameState) {
    let month = s.month.0;
    let Some(l) = s.why.as_mut() else { return };
    let cut = month - WHY_KEEP_MONTHS;
    let mut i = 0;
    while i < l.ev.len() && (l.ev[i].m.0 < cut || (l.ev.len() - i) as f64 > WHY_MAX) { i += 1; }
    if i > 0 { l.ev.drain(..i); }
    let lo = if l.ev.is_empty() { l.next.0 } else { l.ev[0].id.0 };
    l.key.0.retain(|(_, v)| !(v.0 < lo));
}

/// `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`
pub fn pct(x: f64) -> String { format!("{}{}%", if x >= 0.0 { "+" } else { "" }, to_fixed(x * 100.0, 1)) }

/// whyNation (why.ts): the nation's month.
pub fn why_nation(s: &mut GameState) -> f64 {
    let key = format!("nation:{}", crate::fmt::number_to_string(s.month.0));
    why_once(s, &key, |s| {
        let n = s.econ.nat.as_ref();
        let gap = n.and_then(|n| n.gap).map_or(0.0, |v| v.0);
        let unemp = n.map_or(0.0, |n| n.unemp.0);
        let policy = n.map_or(0.0, |n| n.policy.0);
        let infl = n.map_or(0.0, |n| n.infl.0);
        let mut m = JsMap::new();
        m.set("gap", JsNum(gap)); m.set("unemp", JsNum(unemp)); m.set("policy", JsNum(policy)); m.set("infl", JsNum(infl));
        let mut e = Ev::new("nation.month", format!("National economy · output gap {} · unemployment {}% · policy rate {}%", pct(gap), to_fixed(unemp * 100.0, 1), to_fixed(policy, 2)));
        e.a = Some(WhyEventA::Nation);
        e.n = Some(m);
        e
    }, |_| Vec::new())
}
