//! THE PAPER (stories.ts `writePaper`): the stories the city's record tells across time, read from the deed
//! histories, the comps, the street's firms, the swans, the stations, the market's history and the player's exits.
//! A read: it draws nothing and writes nothing, and answers `{ stories, numbers, almanac }` as TypeScript builds it.
//!
//! `parcels` is the interface's table (the loaded one here). mix.ts districtLabelOf's memo is keyed on that table
//! and is a pure function of it, so it is recomputed, not carried.
use std::collections::{HashMap, HashSet};
use serde_json::{Map, Value};
use crate::fmath;
use crate::fmt::{number_to_string as ns, to_fixed, to_locale_string};
use crate::jsnum::{max, min, round};
use crate::month::demand::money;
use crate::month::econ::month_label;
use crate::month::firmops::js_sort_by;
use crate::month::tables::START_YEAR;
use crate::state::types::{GameState, ParcelRecord, PropertyEvent, PropertyEventKind as K, SupplyProjectStatus, TenantMoveKind};
use crate::state::JsMap;
use super::Outcome;

type Parcels = JsMap<ParcelRecord>;

/// The paper's arms; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    match name {
        "writePaper" => Some(Outcome { ret: Some(crate::month::lots::with_parcels(|p| write_paper(s, p))), ..Default::default() }),
        // (story, month): the story is the argument (the interface holds the paper)
        "storyRank" => {
            let st = super::arg(args, 0);
            let f = |k: &str| st.get(k).and_then(Value::as_f64).unwrap_or(f64::NAN);
            Some(Outcome { ret: Some(n(story_rank(f("score"), f("m"), super::num(args, 1)))), ..Default::default() })
        }
        _ => None,
    }
}

// ---------------------------------------------------------------- the words

fn n(x: f64) -> Value { serde_json::to_value(x).unwrap_or(Value::Null) }
fn yr(m: f64) -> f64 { START_YEAR + (m / 12.0).floor() }
fn yrs(m: f64) -> String { ns(yr(m)) }
fn ml(m: f64) -> String { month_label(m) }
/// A string that is there and not empty (JavaScript's truthy string).
fn has(p: &Option<String>) -> bool { p.as_deref().is_some_and(|x| !x.is_empty()) }
fn truthy(x: f64) -> bool { x != 0.0 && !x.is_nan() }
fn on(x: Option<f64>) -> bool { x.is_some_and(truthy) }
/// cap: the first letter upper-cased.
fn cap(s: &str) -> String {
    let mut c = s.chars();
    match c.next() { Some(f) => f.to_uppercase().collect::<String>() + c.as_str(), None => String::new() }
}
/// mid: a party in the middle of a sentence.
fn mid(p: &Option<String>, dflt: &str) -> String {
    if !has(p) { return dflt.into(); }
    let p = p.as_deref().unwrap();
    if p == "The city" { "the city".into() } else { p.into() }
}
/// named: a firm, a bank, the player, not the street's anonymous buyers.
fn named(p: &Option<String>) -> bool {
    let Some(p) = p.as_deref() else { return false };
    p.as_bytes().first().is_some_and(|c| c.is_ascii_uppercase()) && !p.starts_with("The courthouse") && !p.starts_with("A receiver")
}
fn span(months: f64) -> String {
    if months < 1.0 { return "the same month".into(); }
    if months < 24.0 { return format!("{} month{}", ns(months), if months == 1.0 { "" } else { "s" }); }
    format!("{} years", ns(round(months / 12.0)))
}
const WORDS: [&str; 13] = ["", "", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
fn count(x: f64) -> String { if x < WORDS.len() as f64 && x >= 2.0 { WORDS[x as usize].into() } else { ns(x) } }
fn an(w: &str) -> String {
    let lead = w.starts_with('8') || w.starts_with("11") || w.starts_with("18")
        || w.chars().next().is_some_and(|c| matches!(c.to_ascii_lowercase(), 'a' | 'e' | 'i' | 'o'));
    if lead { format!("an {w}") } else { format!("a {w}") }
}
fn pct(a: f64, b: f64) -> String { format!("{}%", ns(round((a / b - 1.0).abs() * 100.0))) }
fn dollar_pts(d: f64) -> f64 { max(0.0, fmath::log10(max(1.0, d.abs())) - 4.5) }
fn address_of(p: &Parcels, bbl: &str) -> String { p.get(bbl).map_or_else(|| format!("lot {bbl}"), |r| r.address.clone()) }
fn locale_round(x: f64) -> String { to_locale_string(round(x)) }
/// `s.replace(/^deed in lieu; /, with)`
fn lieu(s: &str, with: &str) -> String { match s.strip_prefix("deed in lieu; ") { Some(rest) => format!("{with}{rest}"), None => s.into() } }
/// `(p ?? "").split(" / ")[i]`
fn part(p: &str, i: usize) -> Option<&str> { p.split(" / ").nth(i) }

fn amt(e: &PropertyEvent) -> f64 { e.amount.map_or(f64::NAN, |v| v.0) }
fn amt0(e: &PropertyEvent) -> f64 { e.amount.map_or(0.0, |v| v.0) }
fn floors0(e: &PropertyEvent) -> f64 { e.floors.map_or(0.0, |v| v.0) }
fn party_or(e: &PropertyEvent, d: &str) -> String { e.party.clone().unwrap_or_else(|| d.into()) }
fn is_trade(e: &PropertyEvent) -> bool { e.kind == K::Trade }

/// buildingPhrase: "a 7-storey apartment building".
fn building_phrase(e: &PropertyEvent) -> String {
    let use_ = match e.r#use.as_deref() {
        Some("multifamily") => "apartment building", Some("office") => "office building", Some("retail") => "retail building",
        Some("industrial") => "industrial building", _ => "building",
    };
    if on(e.floors.map(|v| v.0)) { an(&format!("{}-storey {use_}", ns(e.floors.unwrap().0))) } else { format!("a new {use_}") }
}

fn beat_of(e: &PropertyEvent) -> Value {
    let (text, tone): (String, Option<&str>) = match e.kind {
        K::Trade => (format!("{} bought it{}{}", cap(&party_or(e, "a buyer")),
            if on(e.amount.map(|v| v.0)) { format!(" for {}", money(amt(e))) } else { String::new() },
            if e.outcome.as_deref() == Some("distress sale") { " — distressed" } else { "" }), None),
        K::BuildStart => (format!("{} broke ground on {}", cap(&party_or(e, "Someone")), building_phrase(e)), None),
        K::Delivered => (format!("{} opened", cap(&building_phrase(e))), Some("up")),
        K::Demolished => ("Knocked down".into(), Some("down")),
        K::Default => (if has(&e.outcome) { cap(e.outcome.as_deref().unwrap()) } else { "Lender took it back".into() }, Some("down")),
        K::MajorLease => (format!("{} signed for {}", cap(&party_or(e, "A tenant")),
            if on(e.sf.map(|v| v.0)) { format!("{} sf", locale_round(e.sf.unwrap().0)) } else { "a big block of space".into() }), None),
        K::Planning => (if has(&e.outcome) { cap(e.outcome.as_deref().unwrap()) } else { "The zoning changed".into() }, None),
        K::Converted => (if has(&e.outcome) { cap(e.outcome.as_deref().unwrap()) } else { "Conversion to a new use begun".into() }, Some("up")),
        K::TenantOut => (format!("{} left", cap(&party_or(e, "A tenant"))), Some("down")),
    };
    let mut o = Map::new();
    o.insert("m".into(), n(e.m.0));
    o.insert("text".into(), Value::String(text));
    if let Some(t) = tone { o.insert("tone".into(), Value::String(t.into())); }
    Value::Object(o)
}

struct Story {
    id: String, section: &'static str, kicker: String, head: String, body: String, m: f64, score: f64,
    bbl: Option<String>, mine: Option<bool>, beats: Option<Vec<Value>>,
}
impl Story {
    fn new(id: String, section: &'static str, kicker: impl Into<String>, head: String, body: String, m: f64, score: f64) -> Story {
        Story { id, section, kicker: kicker.into(), head, body, m, score, bbl: None, mine: None, beats: None }
    }
    fn bbl(mut self, b: &str) -> Story { self.bbl = Some(b.into()); self }
    fn mine(mut self, v: bool) -> Story { self.mine = Some(v); self }
    fn beats(mut self, b: Vec<Value>) -> Story { self.beats = Some(b); self }
    fn json(&self) -> Value {
        let mut o = Map::new();
        o.insert("id".into(), Value::String(self.id.clone()));
        o.insert("section".into(), Value::String(self.section.into()));
        if let Some(b) = &self.bbl { o.insert("bbl".into(), Value::String(b.clone())); }
        if let Some(v) = self.mine { o.insert("mine".into(), Value::Bool(v)); }
        o.insert("kicker".into(), Value::String(self.kicker.clone()));
        o.insert("head".into(), Value::String(self.head.clone()));
        o.insert("body".into(), Value::String(self.body.clone()));
        o.insert("m".into(), n(self.m));
        o.insert("score".into(), n(self.score));
        if let Some(b) = &self.beats { o.insert("beats".into(), Value::Array(b.clone())); }
        Value::Object(o)
    }
}

/// Every deed's history, oldest first, the comps the log never saw folded in: a JavaScript Map, in its order.
struct Hist { logs: Vec<(String, Vec<PropertyEvent>)>, at: HashMap<String, usize> }
impl Hist {
    fn get(&self, bbl: &str) -> &[PropertyEvent] { self.at.get(bbl).map_or(&[], |&i| &self.logs[i].1) }
}
fn histories(g: &GameState) -> Hist {
    let mut h = Hist { logs: Vec::new(), at: HashMap::new() };
    if let Some(pl) = &g.propertyLog {
        for (bbl, log) in &pl.0 {
            let l: Vec<PropertyEvent> = log.iter().filter(|e| e.kind != K::TenantOut).cloned().collect();
            match h.at.get(bbl) { Some(&i) => h.logs[i].1 = l, None => { h.at.insert(bbl.clone(), h.logs.len()); h.logs.push((bbl.clone(), l)); } }
        }
    }
    for c in g.comps.iter().flatten() {
        let i = match h.at.get(&c.bbl) { Some(&i) => i, None => { h.at.insert(c.bbl.clone(), h.logs.len()); h.logs.push((c.bbl.clone(), Vec::new())); h.logs.len() - 1 } };
        let log = &mut h.logs[i].1;
        if log.iter().any(|e| e.kind == K::Trade && e.m.0 == c.m.0 && e.amount.is_some_and(|a| a.0 == c.price.0)) { continue; }
        let outcome = if c.distress == Some(true) { "distress sale" } else if c.offMarket == Some(true) { "off-market" } else { "marketed" };
        log.push(PropertyEvent { m: c.m, kind: K::Trade, r#use: None, sf: None, floors: None, party: Some(c.buyer.clone()),
            otherParty: Some(c.seller.clone()), amount: Some(c.price), outcome: Some(outcome.into()) });
    }
    for (_, log) in h.logs.iter_mut() { js_sort_by(log, |a, b| a.m.0 - b.m.0); }
    h
}

// ---------------------------------------------------------------- the deeds

fn deed_stories(p: &Parcels, hist: &Hist, me: &str) -> Vec<Story> {
    let mut best: Vec<Story> = Vec::new();
    for (bbl, log) in &hist.logs {
        let addr = address_of(p, bbl);
        let mut cands: Vec<Story> = Vec::new();
        let beats: Vec<Value> = log.iter().map(beat_of).collect();
        let trades: Vec<usize> = (0..log.len()).filter(|&i| is_trade(&log[i]) && amt0(&log[i]) > 0.0).collect();
        let is_me = |x: &Option<String>| x.as_deref() == Some(me);
        let mine = log.iter().any(|e| is_me(&e.party) || is_me(&e.otherParty));

        for w in 1..trades.len() {
            let (ia, ib) = (trades[w - 1], trades[w]);
            let (a, b) = (&log[ia], &log[ib]);
            let between_bad = (0..log.len()).any(|j| j != ia && j != ib && log[j].m.0 >= a.m.0 && log[j].m.0 <= b.m.0
                && log[j].kind != K::Trade && log[j].kind != K::MajorLease);
            if between_bad { continue; }
            if named(&b.otherParty) && b.otherParty != a.party { continue; }
            let months = b.m.0 - a.m.0;
            let (aa, ba) = (amt(a), amt(b));
            let gain = ba - aa;
            let who = if is_me(&a.party) { "You".to_string() } else { cap(&party_or(a, "the buyer")) };
            if months <= 18.0 && ba >= aa * 1.5 && gain >= 1_500_000.0 {
                let distress = a.outcome.as_deref() == Some("distress sale");
                cands.push(Story::new(format!("flip:{bbl}:{}", ns(a.m.0)), "deeds", "The quick turn",
                    format!("{who} made {} on {addr} in {}", money(gain), span(months)),
                    format!("{who} paid {} for it in {}{}. In {} {} paid {} — {} more, with nothing built in between. {}",
                        money(aa), ml(a.m.0), if distress { ", out of somebody else's distress" } else { "" },
                        ml(b.m.0), party_or(b, "a buyer"), money(ba), pct(ba, aa),
                        if distress { "The best buying in this business comes off somebody else's bad year." } else { "Somebody saw something the seller did not." }),
                    b.m.0, 3.0 + dollar_pts(gain) + if months <= 12.0 { 1.0 } else { 0.0 } + if distress { 0.5 } else { 0.0 })
                    .bbl(bbl).mine(is_me(&a.party) || is_me(&b.party)).beats(beats.clone()));
            } else if aa >= 5_000_000.0 && ba <= aa * 0.6 && months <= 120.0 {
                cands.push(Story::new(format!("haircut:{bbl}:{}", ns(a.m.0)), "deeds", "The haircut",
                    format!("{who} lost {} on {addr}", pct(ba, aa)),
                    format!("Bought for {} in {}, sold for {} {} later{}. {} of value gone, and the building did not change.",
                        money(aa), ml(a.m.0), money(ba), span(months),
                        if b.outcome.as_deref() == Some("distress sale") { " in a distress sale" } else { "" }, money(-gain)),
                    b.m.0, 2.5 + dollar_pts(gain)).bbl(bbl).mine(is_me(&a.party)).beats(beats.clone()));
            }
        }

        // THE CURSE
        let defaults: Vec<&PropertyEvent> = log.iter().filter(|e| e.kind == K::Default).collect();
        if defaults.len() >= 2 {
            let last = defaults[defaults.len() - 1];
            let losers: Vec<String> = defaults.iter().map(|d| part(d.party.as_deref().unwrap_or(""), 0).unwrap_or("").to_string()).filter(|x| !x.is_empty()).collect();
            cands.push(Story::new(format!("curse:{bbl}"), "deeds", "The building nobody can keep",
                format!("Lenders have taken {addr} back {} times", count(defaults.len() as f64)),
                format!("{}{} — each one bought it believing it would work, and each one handed the keys to the lender. The last time was {}. Whatever is wrong with it, it is not the owner.",
                    losers.iter().take(3).cloned().collect::<Vec<_>>().join(", then "), if losers.len() > 3 { ", and more" } else { "" }, ml(last.m.0)),
                last.m.0, 2.0 + defaults.len() as f64 * 0.9 + trades.len() as f64 * 0.1).bbl(bbl).mine(mine).beats(beats.clone()));
        }

        // THE CRANE THAT STOPPED
        for start in log.iter().filter(|e| e.kind == K::BuildStart) {
            let lost = log.iter().find(|e| e.kind == K::Default && e.m.0 >= start.m.0 && e.m.0 - start.m.0 <= 60.0
                && !log.iter().any(|d| d.kind == K::Delivered && d.m.0 >= start.m.0 && d.m.0 <= e.m.0));
            let Some(lost) = lost else { continue };
            let after = log.iter().find(|e| e.kind == K::Delivered && e.m.0 > lost.m.0);
            cands.push(Story::new(format!("stall:{bbl}:{}", ns(start.m.0)), "deeds", "The crane that stopped",
                format!("{} broke ground on {addr} — and lost it before it opened", cap(&party_or(start, "A developer"))),
                format!("{}, started in {}. {} later: {}. {}", cap(&building_phrase(start)), ml(start.m.0), span(lost.m.0 - start.m.0),
                    lieu(lost.outcome.as_deref().unwrap_or("the lender took it"), "a deed in lieu, and "),
                    match after { Some(a) => format!("Somebody else finished it, and it opened in {}.", ml(a.m.0)), None => "The frame is still waiting for whoever is brave enough.".into() }),
                max(lost.m.0, after.map_or(0.0, |a| a.m.0)), 3.0 + floors0(start) * 0.08).bbl(bbl).mine(mine).beats(beats.clone()));
        }

        // A SECOND LIFE
        for conv in log.iter().filter(|e| e.kind == K::Converted) {
            let done = log.iter().find(|e| e.kind == K::Delivered && e.m.0 > conv.m.0);
            let from = match conv.r#use.as_deref() { Some("office") => "offices", Some("retail") => "shops", Some("industrial") => "a warehouse", Some("multifamily") => "apartments", _ => "what it was" };
            let sf = conv.sf.map(|v| v.0);
            cands.push(Story::new(format!("convert:{bbl}:{}", ns(conv.m.0)), "deeds", "A second life",
                format!("{addr} was {from}. {}", if done.is_some() { "It is something else now." } else { "Not for much longer." }),
                format!("{}{}. {}", cap(conv.outcome.as_deref().unwrap_or("Its owner is converting it")),
                    if on(sf) { format!(" — {} sf of {} that the market stopped paying for", locale_round(sf.unwrap()), if from == "what it was" { "space" } else { from }) } else { String::new() },
                    match done { Some(d) => format!("It reopened in {} as {}.", ml(d.m.0), building_phrase(d)), None => format!("Work began in {}; the shell stays, the use goes.", ml(conv.m.0)) }),
                done.map_or(conv.m.0, |d| d.m.0), 3.2 + sf.unwrap_or(0.0) / 100_000.0).bbl(bbl).mine(mine));
        }

        // THE SHORT LIFE
        for del in log.iter().filter(|e| e.kind == K::Delivered) {
            let Some(down) = log.iter().find(|e| e.kind == K::Demolished && e.m.0 > del.m.0) else { continue };
            let years = max(1.0, round((down.m.0 - del.m.0) / 12.0));
            cands.push(Story::new(format!("short:{bbl}:{}", ns(del.m.0)), "deeds", "Gone too soon",
                format!("{addr} stood for {} year{}", ns(years), if years == 1.0 { "" } else { "s" }),
                format!("{} opened in {} and was knocked down in {} to make way for something bigger. Somebody paid for every one of those floors.",
                    cap(&building_phrase(del)), ml(del.m.0), ml(down.m.0)),
                down.m.0, 2.0 + max(0.0, 20.0 - years) * 0.12).bbl(bbl).mine(mine).beats(beats.clone()));
        }

        if !cands.is_empty() {
            js_sort_by(&mut cands, |a, b| b.score - a.score);
            // best.set(bbl, …): one per deed, the Map's keys unique (each log is one bbl)
            best.push(cands.swap_remove(0));
        }
    }
    best
}

// --------------------------------------------------------- the player's book

fn your_stories(g: &GameState, p: &Parcels, hist: &Hist, me: &str) -> Vec<Story> {
    let mut out = Vec::new();
    let is_me = |x: &Option<String>| x.as_deref() == Some(me);
    let mut seen: HashSet<String> = HashSet::new();
    for x in g.exits.iter().rev() {
        if seen.contains(&x.bbl) || g.holdings.get(&x.bbl).is_some() || !(x.price.0 > 0.0) { continue; }
        seen.insert(x.bbl.clone());
        let price = x.price.0;
        let after: Vec<&PropertyEvent> = hist.get(&x.bbl).iter().filter(|e| e.m.0 > x.soldM.0).collect();
        let built = after.iter().find(|e| e.kind == K::Delivered).copied();
        let fell = after.iter().find(|e| e.kind == K::Default).copied();
        let trades: Vec<&PropertyEvent> = after.iter().filter(|e| is_trade(e) && amt0(e) > 0.0 && !is_me(&e.party)).copied().collect();
        let last = trades.last().copied();
        let addr = if x.address.is_empty() { address_of(p, &x.bbl) } else { x.address.clone() };
        let beats: Vec<Value> = hist.get(&x.bbl).iter().map(beat_of).collect();
        if let Some(built) = built {
            out.push(Story::new(format!("after-built:{}", x.bbl), "yours", "Where are they now",
                format!("The site you sold at {addr} is {} now", building_phrase(built)),
                format!("You let it go for {} in {}. {} opened {} on it in {}{}", money(price), ml(x.soldM.0), cap(&party_or(built, "The next owner")),
                    building_phrase(built), ml(built.m.0),
                    match last { Some(l) if l.m.0 > built.m.0 => format!(", and it has since traded for {}.", money(amt(l))), _ => ".".into() }),
                max(built.m.0, last.map_or(0.0, |l| l.m.0)), 3.5 + floors0(built) * 0.1).bbl(&x.bbl).mine(true).beats(beats));
        } else if let Some(l) = last.filter(|l| l.m.0 - x.soldM.0 <= 72.0 && amt(l) >= price * 1.6 && amt(l) - price >= 500_000.0) {
            out.push(Story::new(format!("got-away:{}", x.bbl), "yours", "The one that got away",
                format!("You sold {addr} for {}. It {} for {}.", money(price), if g.month.0 - l.m.0 <= 12.0 { "just went" } else { "has since gone" }, money(amt(l))),
                format!("{} to {}: {} more, {} after you were out. {} paid it{}.", ml(x.soldM.0), ml(l.m.0), pct(amt(l), price), span(l.m.0 - x.soldM.0),
                    cap(&party_or(l, "The buyer")),
                    if trades.len() > 1 { format!(" — the {} sales since yours all went the same way", trades.len()) } else { String::new() }),
                l.m.0, 3.0 + dollar_pts(amt(l) - price)).bbl(&x.bbl).mine(true).beats(beats));
        } else if fell.is_some() || last.is_some_and(|l| amt(l) <= price * 0.75) {
            let (head, body, when, score) = match fell {
                Some(f) => (format!("The buyer of {addr} lost it to the lender"),
                    format!("You were out in {} at {}. By {}: {}. Good timing, or good luck — either way, not your problem.", ml(x.soldM.0), money(price), ml(f.m.0),
                        lieu(f.outcome.as_deref().unwrap_or("the lender took title"), "a deed in lieu, and ")),
                    f.m.0, 3.0 + 0.8),
                None => {
                    let l = last.unwrap();
                    (format!("You sold {addr} for {}. Now it fetches {}.", money(price), money(amt(l))),
                        format!("{} lower, {} after you got out. Whatever you saw, you were right.", pct(amt(l), price), span(l.m.0 - x.soldM.0)),
                        l.m.0, 3.0 + dollar_pts(price - amt(l)))
                }
            };
            out.push(Story::new(format!("dodged:{}", x.bbl), "yours", "The bullet you dodged", head, body, when, score).bbl(&x.bbl).mine(true).beats(beats));
        }
    }

    // WHAT IS HAPPENING ON YOUR BLOCK
    let mut block_of: HashMap<String, Vec<&str>> = HashMap::new();
    for (bbl, rec) in &p.0 { block_of.entry(format!("{}|{}", rec.district, rec.block)).or_default().push(bbl); }
    let recent = g.month.0 - 24.0;
    let mut told: HashSet<String> = HashSet::new();
    for bbl in g.holdings.keys() {
        let Some(rec) = p.get(bbl) else { continue };
        let next: Vec<&str> = block_of.get(&format!("{}|{}", rec.district, rec.block)).map_or(Vec::new(), |v| v.iter().copied().filter(|b| *b != bbl && g.holdings.get(b).is_none()).collect());
        let mut best: Option<Story> = None;
        for nb in next {
            if told.contains(nb) { continue; }
            for e in hist.get(nb) {
                if e.m.0 < recent { continue; }
                let (there, yours) = (address_of(p, nb), address_of(p, bbl));
                let s = match e.kind {
                    K::BuildStart => Some(Story::new(format!("block-crane:{nb}:{}", ns(e.m.0)), "yours", "On your block",
                        format!("A crane is going up next to your {yours}"),
                        format!("{} broke ground on {} at {there} in {}{}. {}", cap(&party_or(e, "A developer")), building_phrase(e), ml(e.m.0),
                            if on(e.sf.map(|v| v.0)) { format!(" — {} sf", locale_round(e.sf.unwrap().0)) } else { String::new() },
                            if has(&e.r#use) && Some(rec.class.as_str()) == e.r#use.as_deref() { "Same use as yours: when it opens, it is competing for your tenants." } else { "A new building on the block tends to lift everything around it — or flood it." }),
                        e.m.0, 4.0 + floors0(e) * 0.05).bbl(nb).mine(true)),
                    K::Default => Some(Story::new(format!("block-default:{nb}:{}", ns(e.m.0)), "yours", "On your block",
                        format!("The lender took back {there}, on the same block as your {yours}"),
                        format!("{} in {}. A building in a lender's hands is priced to go — and whatever it sells for is the comp everyone will use on yours.",
                            lieu(e.outcome.as_deref().unwrap_or("The secured party took title"), "A deed in lieu: "), ml(e.m.0)),
                        e.m.0, 3.6).bbl(nb).mine(true)),
                    _ => None,
                };
                if let Some(s) = s {
                    if best.as_ref().is_none_or(|b| s.m > b.m || (s.m == b.m && s.score > b.score)) { best = Some(s); }
                }
            }
        }
        if let Some(b) = best { told.insert(b.bbl.clone().unwrap()); out.push(b); }
    }

    // WHAT YOUR BUILDING WAS BEFORE YOU
    for bbl in g.holdings.keys() {
        let log = hist.get(bbl);
        let my_buy = log.iter().rev().find(|e| is_trade(e) && is_me(&e.party));
        let before: Vec<&PropertyEvent> = log.iter().filter(|e| my_buy.is_none_or(|b| e.m.0 < b.m.0)).collect();
        let defaults: Vec<&&PropertyEvent> = before.iter().filter(|e| e.kind == K::Default).collect();
        let mut owners: Vec<&Option<String>> = Vec::new();
        for e in before.iter().filter(|e| is_trade(e)) { if !owners.contains(&&e.party) { owners.push(&e.party); } }
        if !defaults.is_empty() && owners.len() >= 2 {
            let d = defaults[defaults.len() - 1];
            let party = d.party.as_deref();
            out.push(Story::new(format!("past:{bbl}"), "yours", "Your building's past",
                format!("Before you, {} broke {}", address_of(p, bbl), if defaults.len() == 1 { "an owner".to_string() } else { format!("{} owners", count(defaults.len() as f64)) }),
                format!("{} owners before you. In {} it was {} handing the keys to {}. Whatever went wrong for them is worth knowing before it goes wrong for you.",
                    owners.len(), ml(d.m.0), part(party.unwrap_or("its owner"), 0).unwrap_or(""), part(party.unwrap_or(""), 1).unwrap_or("the lender")),
                d.m.0, 2.2 + defaults.len() as f64 * 0.5).bbl(bbl).mine(true).beats(log.iter().map(beat_of).collect()));
        }
    }
    out
}

// ---------------------------------------------------------------- the street

/// A JavaScript Map of counts, in insertion order.
#[derive(Default)]
struct Tally { keys: Vec<String>, at: HashMap<String, usize>, vals: Vec<(f64, f64, f64)> }
impl Tally {
    fn slot(&mut self, k: &str) -> &mut (f64, f64, f64) {
        let i = match self.at.get(k) { Some(&i) => i, None => { self.at.insert(k.into(), self.keys.len()); self.keys.push(k.into()); self.vals.push((0.0, 0.0, 0.0)); self.keys.len() - 1 } };
        &mut self.vals[i]
    }
    fn get(&self, k: &str) -> f64 { self.at.get(k).map_or(0.0, |&i| self.vals[i].0) }
}

fn street_stories(g: &GameState, hist: &Hist) -> Vec<Story> {
    let mut out = Vec::new();
    let month = g.month.0;
    let (mut bought, mut lost, mut recent) = (Tally::default(), Tally::default(), Tally::default());
    for (_, log) in &hist.logs {
        for e in log {
            if e.kind == K::Trade && has(&e.party) {
                let party = e.party.as_deref().unwrap();
                bought.slot(party).0 += 1.0;
                if e.m.0 > month - 24.0 && named(&e.party) {
                    let r = recent.slot(party);
                    r.0 += 1.0; r.2 += amt0(e);
                    if e.outcome.as_deref() == Some("distress sale") { r.1 += 1.0; }
                }
            }
            if e.kind == K::Default && has(&e.party) { lost.slot(part(e.party.as_deref().unwrap(), 0).unwrap_or("")).0 += 1.0; }
        }
    }

    // OBITUARIES
    for r in &g.rivals {
        let Some(failed) = r.failedM.map(|v| v.0) else { continue };
        if r.takenPrivateM.is_some() || has(&r.takenOverBy) || r.retiredM.is_some() || failed < month - 60.0 { continue; }
        let (nb, l) = (bought.get(&r.name), lost.get(&r.name));
        let born = r.bornM.0;
        let years = max(1.0, round((failed - born) / 12.0));
        let dist = r.distributed.map_or(0.0, |v| v.0);
        let tax = r.taxPaid.map_or(0.0, |v| v.0);
        let body = format!("{} year{} on the street. {}{}{}The buildings are somebody else's now.",
            ns(years), if years == 1.0 { "" } else { "s" },
            if truthy(nb) { format!("The deeds remember {} purchase{}{}. ", count(nb), if nb == 1.0 { "" } else { "s" }, if truthy(l) { format!(" and {} handed back to a lender", count(l)) } else { String::new() }) }
            else if truthy(l) { format!("{} buildings handed back to lenders. ", cap(&count(l))) } else { String::new() },
            if dist > 0.0 { format!("Over its life it sent {} home to its partners{}. ", money(dist), if tax > 0.0 { format!(" and {} to the tax man", money(tax)) } else { String::new() }) } else { String::new() },
            r.spawnedFrom.as_ref().map_or(String::new(), |sp| format!("It had spun out of {}. ", sp.firmName)));
        out.push(Story::new(format!("obit:{}", r.id), "street", "Obituary", format!("{}, {}–{}", r.name, yrs(born), yrs(failed)), body,
            failed, 2.4 + min(nb, 20.0) * 0.08 + l * 0.15));
    }

    // THE STUDENT AND THE TEACHER
    for r in &g.rivals {
        let Some(sp) = &r.spawnedFrom else { continue };
        if r.failedM.is_some() || (month - r.bornM.0 < 24.0 && r.bbls.len() < 3) { continue; }
        let parent = g.rivals.iter().find(|q| q.id == sp.firmId);
        let mine_n = r.bbls.len() as f64;
        let theirs = match parent { Some(q) if q.failedM.is_none() => q.bbls.len() as f64, _ => 0.0 };
        let passed = parent.is_none_or(|q| q.failedM.is_some()) || mine_n > theirs;
        let gone = parent.and_then(|q| q.failedM.map(|v| v.0));
        out.push(Story::new(format!("spinoff:{}", r.id), "street", if passed { "The student passed the teacher" } else { "Out on their own" },
            format!("{} spun out of {}", r.name, sp.firmName),
            format!("That was {}. Today {} holds {} building{}{}{}", ml(r.bornM.0), r.name, count(mine_n), if mine_n == 1.0 { "" } else { "s" },
                match gone { Some(f) => format!(", and {} is gone — wound up in {}.", sp.firmName, yrs(f)), None => format!("; {} holds {}.", sp.firmName, count(theirs)) },
                if passed { " The old shop is not saying much about it." } else { " It is early." }),
            r.bornM.0, 2.0 + if passed { 1.0 } else { 0.0 } + mine_n * 0.05));
    }

    // WHO IS BUYING
    let mut order: Vec<usize> = (0..recent.keys.len()).collect();
    js_sort_by(&mut order, |&a, &b| {
        let (x, y) = (recent.vals[a], recent.vals[b]);
        let d = y.0 - x.0;
        if truthy(d) { d } else { y.2 - x.2 }
    });
    if let Some(&t) = order.first() {
        let (cnt, distress, spend) = recent.vals[t];
        if cnt >= 8.0 {
            let name = &recent.keys[t];
            let mut last_m = f64::NEG_INFINITY;
            for (_, log) in &hist.logs { for e in log { if e.kind == K::Trade && e.party.as_deref() == Some(name.as_str()) { last_m = max(last_m, e.m.0); } } }
            out.push(Story::new(format!("buyer:{name}:{}", ns((month / 6.0).floor())), "street", "Who's buying",
                format!("{name} has bought {} buildings in two years", count(cnt)),
                format!("{} in all{}. No other name on the deeds comes close. Either they know something, or they are about to find something out.", money(spend),
                    if truthy(distress) { format!(", {} out of somebody's distress", if distress == cnt { "every one of them".to_string() } else { format!("{} of them", count(distress)) }) } else { String::new() }),
                last_m, 2.5 + min(cnt, 12.0) * 0.12 + distress / cnt));
        }
    }
    out
}

// --------------------------------------------------- the skyline and records

struct At<'a> { e: &'a PropertyEvent, bbl: &'a str }

fn skyline_stories(g: &GameState, p: &Parcels, hist: &Hist) -> (Vec<Story>, Vec<Value>) {
    let mut out = Vec::new();
    let month = g.month.0;
    let mut all: Vec<At> = Vec::new();
    for (bbl, log) in &hist.logs { for e in log { all.push(At { e, bbl }); } }
    js_sort_by(&mut all, |a, b| a.e.m.0 - b.e.m.0);

    // TALLEST IN THE CITY
    let (mut tallest, mut tallest_bbl) = (0.0, String::new());
    for (bbl, r) in &p.0 { if r.floors.0 > tallest { tallest = r.floors.0; tallest_bbl = bbl.clone(); } }
    let mut record: Option<(&At, f64, String)> = None;
    for a in &all {
        if a.e.kind == K::Delivered && floors0(a.e) > tallest {
            record = Some((a, tallest, tallest_bbl.clone()));
            tallest = a.e.floors.unwrap().0; tallest_bbl = a.bbl.into();
        }
    }
    if let Some((a, prev, prev_bbl)) = record {
        let f = a.e.floors.unwrap().0;
        out.push(Story::new(format!("tallest:{}:{}", a.bbl, ns(a.e.m.0)), "skyline", "New height record",
            format!("{} is the tallest building in the city", address_of(p, a.bbl)),
            format!("{} floors, opened {} by {}. The old record was {} floors, at {}. Nothing taller is under construction{}.",
                ns(f), ml(a.e.m.0), mid(&a.e.party, "its developer"), ns(prev), address_of(p, &prev_bbl),
                if any_taller(g, f) { " — except one job, which is" } else { "" }),
            a.e.m.0, 3.5 + (f - prev) * 0.2).bbl(a.bbl));
    }

    // THE OLDEST THING TO COME DOWN
    let yb = |b: &str| p.get(b).map(|r| r.yearBuilt.0);
    let downs: Vec<&At> = all.iter().filter(|a| a.e.kind == K::Demolished && yb(a.bbl).unwrap_or(0.0) > 1700.0
        && !hist.get(a.bbl).iter().any(|x| x.kind == K::Delivered && x.m.0 < a.e.m.0)).collect();
    if month >= 60.0 && downs.len() >= 3 {
        let mut oldest = downs[0];
        for &d in &downs[1..] { if yb(d.bbl).unwrap() < yb(oldest.bbl).unwrap() { oldest = d; } }
        let built = yb(oldest.bbl).unwrap();
        let y = yr(oldest.e.m.0);
        if y - built >= 60.0 {
            let landmarked = g.landmarks.as_ref().is_some_and(|l| l.get(oldest.bbl).is_some());
            out.push(Story::new(format!("oldest-down:{}", oldest.bbl), "skyline", "End of an era",
                format!("{} stood from {} to {}", address_of(p, oldest.bbl), ns(built), ns(y)),
                format!("{} years — the oldest of the {} buildings this city has knocked down since {}. {}", ns(y - built), count(downs.len() as f64), ns(START_YEAR),
                    if landmarked { "It had been landmarked, for all the good it did." } else { "Nobody landmarked it, and now nobody can." }),
                oldest.e.m.0, 2.0 + (y - built) * 0.01).bbl(oldest.bbl));
        }
    }

    // THE ALMANAC
    let mut almanac: Vec<Value> = Vec::new();
    let entry = |m: f64, text: String, bbl: Option<&str>| {
        let mut o = Map::new();
        o.insert("m".into(), n(m));
        if let Some(b) = bbl { o.insert("bbl".into(), Value::String(b.into())); }
        o.insert("text".into(), Value::String(text));
        Value::Object(o)
    };
    for sw in g.swanLog.iter().flatten() {
        let ago = month - sw.m.0;
        if ago > 0.0 && ago % 12.0 == 0.0 { almanac.push(entry(sw.m.0, format!("{} years ago this month: {}.", ns(round(ago / 12.0)), sw.title), None)); }
    }
    for sw in g.econ.blackSwans.iter().flatten() {
        let ago = month - sw.m.0;
        if ago > 0.0 && ago % 12.0 == 0.0 && has(&sw.title) {
            let b = sw.bbls.as_ref().and_then(|v| v.first()).filter(|b| !b.is_empty());
            almanac.push(entry(sw.m.0, format!("{} years ago this month: {}.", ns(round(ago / 12.0)), sw.title.as_deref().unwrap()), b.map(|s| s.as_str())));
        }
    }
    for y_ago in [5.0, 10.0, 20.0, 25.0, 30.0, 40.0, 50.0] {
        let m = month - y_ago * 12.0;
        let mut big: Vec<&At> = all.iter().filter(|a| a.e.m.0 == m && a.e.kind == K::Delivered).collect();
        js_sort_by(&mut big, |a, b| floors0(b.e) - floors0(a.e));
        let Some(big) = big.first() else { continue };
        let addr = address_of(p, big.bbl);
        let down = hist.get(big.bbl).iter().find(|x| x.m.0 > big.e.m.0 && x.kind == K::Demolished);
        almanac.push(entry(m, format!("{} years ago this month, {} opened at {addr}{}{}", cap(&count(y_ago)), building_phrase(big.e),
            if has(&big.e.party) { format!(", built by {}.", mid(&big.e.party, "its developer")) } else { ".".into() },
            match down { Some(d) => format!(" It came down in {}.", yrs(d.m.0)), None => " It is still standing.".into() }), Some(big.bbl)));
    }
    almanac.truncate(3);
    (out, almanac)
}

fn any_taller(g: &GameState, floors: f64) -> bool {
    g.developments.0.iter().any(|(_, d)| d.floors.0 > floors) || g.cityJobs.iter().flatten().any(|j| j.floors.0 > floors)
}

// ---------------------------------------------------------------- the places

fn metres(a: (f64, f64), b: (f64, f64)) -> f64 {
    let k = fmath::cos((a.1 * std::f64::consts::PI) / 180.0);
    fmath::hypot(&[(a.0 - b.0) * 111_320.0 * k, (a.1 - b.1) * 110_540.0])
}

/// mix.ts districtLabelOf: the first name a record gives the district, else its key.
fn district_label_of(p: &Parcels, key: &str) -> String {
    for (_, r) in &p.0 { if r.district == key && has(&r.districtName) { return r.districtName.clone().unwrap(); } }
    key.into()
}

fn place_stories(g: &GameState, p: &Parcels, hist: &Hist) -> Vec<Story> {
    let mut out = Vec::new();
    let month = g.month.0;
    let centroid = |b: &str| p.get(b).map(|r| (r.centroid.0 .0, r.centroid.1 .0));

    for line in g.lines.iter().flatten() {
        let site = line.siteBbl.clone().or_else(|| line.bbl.clone());
        let here = if has(&site) { centroid(site.as_deref().unwrap()) } else { None };
        let Some(here) = here else { continue };
        let ann = line.annM.0;
        let window = min(min(60.0, month - ann), ann);
        if window < 24.0 { continue; }
        let (mut tb, mut ta, mut bb, mut ba, mut cb, mut ca) = (0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
        for (bbl, log) in &hist.logs {
            let near = centroid(bbl).is_some_and(|c| metres(c, here) <= 250.0);
            for e in log {
                if e.kind != K::Trade && e.kind != K::BuildStart { continue; }
                let before = e.m.0 < ann && e.m.0 >= ann - window;
                let after = e.m.0 >= ann && e.m.0 < ann + window;
                if before { cb += 1.0; }
                if after { ca += 1.0; }
                if !near { continue; }
                if e.kind == K::Trade { if before { tb += 1.0; } if after { ta += 1.0; } } else { if before { bb += 1.0; } if after { ba += 1.0; } }
            }
        }
        if ta + ba < 3.0 || tb + bb < 1.0 || cb < 1.0 { continue; }
        let (local, city) = ((ta + ba) / (tb + bb), ca / cb);
        let kind = line.kind.as_ref().map_or("station", |k| k.as_str());
        let lift = round((local / city - 1.0) * 100.0);
        let pl = |x: f64| if x == 1.0 { "" } else { "s" };
        let name = &line.name;
        out.push(Story::new(format!("station:{}", line.id), "places", format!("What the {kind} did"),
            if lift >= 20.0 { format!("Near the {name} {kind}, deal-making is up {}% since it was announced", ns(round((local - 1.0) * 100.0))) }
            else { format!("The {name} {kind} has not moved its neighbourhood — yet") },
            format!("Announced {}{}. Within a few blocks, in the {} after: {} sale{} and {} groundbreaking{}, against {} and {} in the {} before. {}{}",
                ml(ann), if line.openM.0 <= month { format!(", open since {}", ml(line.openM.0)) } else { format!(", due {}", ml(line.openM.0)) },
                span(window), ns(ta), pl(ta), ns(ba), pl(ba), ns(tb), ns(bb), span(window),
                if (city - 1.0).abs() < 0.05 { "Across the whole city, activity was flat over the same years. ".to_string() }
                else { format!("Across the whole city, activity was {} {}% over the same years. ", if city > 1.0 { "up" } else { "down" }, ns(round((city - 1.0).abs() * 100.0))) },
                if lift >= 20.0 { "Money follows the public works.".to_string() } else if lift <= -20.0 { "If anything, the money went the other way.".to_string() } else { format!("So far, the {kind} is just a {kind}.") }),
            ann + window, 2.2 + min(2.5, lift.abs() / 60.0)).bbl(site.as_deref().unwrap()));
    }

    // THE NEIGHBOURHOOD WITH THE CRANES
    let mut starts = Tally::default();
    let mut total = 0.0;
    for (bbl, log) in &hist.logs {
        let Some(d) = p.get(bbl).map(|r| r.district.as_str()).filter(|d| !d.is_empty()) else { continue };
        for e in log { if e.kind == K::BuildStart && e.m.0 > month - 36.0 { starts.slot(d).0 += 1.0; total += 1.0; } }
    }
    let mut order: Vec<usize> = (0..starts.keys.len()).collect();
    js_sort_by(&mut order, |&a, &b| starts.vals[b].0 - starts.vals[a].0);
    if let Some(&h) = order.first() {
        let (d, c) = (&starts.keys[h], starts.vals[h].0);
        if c >= 3.0 && c / total >= 0.25 {
            let name = district_label_of(p, d);
            out.push(Story::new(format!("cranes:{d}:{}", ns((month / 12.0).floor())), "places", "Where the cranes are",
                format!("{name} has had {} of the city's {} groundbreakings in three years", count(c), ns(total)),
                format!("{}% of everything started in the city, in one neighbourhood. That is either the next great district or the next glut, and the leases will say which in about four years.", ns(round((c / total) * 100.0))),
                month, 2.2 + (c / total) * 2.0));
        }
    }

    // REZONINGS AND WHAT FOLLOWED
    for (d, z) in g.zoneLog.iter().flat_map(|z| z.0.iter()) {
        let zm = z.m.0;
        if month - zm < 24.0 { continue; }
        let win = min(month - zm, 60.0);
        let (mut before, mut after) = (0.0, 0.0);
        for (bbl, log) in &hist.logs {
            if p.get(bbl).map(|r| r.district.as_str()) != Some(d.as_str()) { continue; }
            for e in log {
                if e.kind != K::BuildStart { continue; }
                if e.m.0 < zm && e.m.0 >= zm - win { before += 1.0; }
                if e.m.0 >= zm && e.m.0 < zm + win { after += 1.0; }
            }
        }
        if before + after < 2.0 { continue; }
        let name = district_label_of(p, d);
        let up = z.dir.0 > 0.0;
        out.push(Story::new(format!("rezone:{d}:{}", ns(zm)), "places", if up { "After the upzoning" } else { "After the downzoning" },
            format!("{name} was {} in {}. Here is what happened next.", if up { "upzoned" } else { "downzoned" }, yrs(zm)),
            format!("{} building{} started in the {} after the vote, against {} in the {} before. {}", ns(after), if after == 1.0 { "" } else { "s" }, span(win), ns(before), span(win),
                if up { if after > before { "More envelope, more building — the rule worked the way the planners said." } else { "More envelope, and still nobody building. The constraint was never the zoning." } }
                else if after < before { "Less envelope, fewer cranes. The neighbourhood got what it voted for." } else { "Less envelope, and they built anyway — what was left still penciled." }),
            zm + win, 2.0 + (after - before).abs() * 0.25));
    }
    out
}

// ----------------------------------------------------------- by the numbers

#[derive(Clone, Copy, Default)]
struct Row { trades: f64, distress: f64, defaults: f64, starts: f64, opens: f64, downs: f64 }

fn numbers(g: &GameState, hist: &Hist) -> Vec<Value> {
    let month = g.month.0;
    let years = (month / 12.0).floor();
    if !(years >= 2.0) { return Vec::new(); }
    let yi = years as usize;
    let mut rows = vec![Row::default(); yi + 1];
    let cut = month - 12.0;
    for (_, log) in &hist.logs {
        for e in log {
            let i = if e.m.0 > cut { years } else { min(years - 1.0, (e.m.0 / 12.0).floor()) };
            if i < 0.0 || (e.m.0 > cut && e.m.0 > month) || i.is_nan() { continue; }
            let r = &mut rows[i as usize];
            match e.kind {
                K::Trade => { r.trades += 1.0; if e.outcome.as_deref() == Some("distress sale") { r.distress += 1.0; } }
                K::Default => r.defaults += 1.0,
                K::BuildStart => r.starts += 1.0,
                K::Delivered => r.opens += 1.0,
                K::Demolished => r.downs += 1.0,
                _ => {}
            }
        }
    }
    let past = &rows[..yi - 1];
    let now = rows[yi];
    let note = |v: f64, f: &dyn Fn(&Row) -> f64, fmt: &dyn Fn(f64) -> String, high: &str, low: &str| -> (String, bool) {
        let vals: Vec<f64> = past.iter().map(f).collect();
        if vals.is_empty() { return (String::new(), false); }
        let above: Vec<usize> = (0..vals.len()).filter(|&i| vals[i] >= v).collect();
        let below: Vec<usize> = (0..vals.len()).filter(|&i| vals[i] <= v).collect();
        if above.is_empty() && v > 0.0 { return (format!("{high} on record"), true); }
        if below.is_empty() { return (format!("{low} on record"), true); }
        let (la, lb) = (*above.last().expect("above") as f64, *below.last().unwrap() as f64);
        let avg = vals.iter().fold(0.0, |a, b| a + b) / vals.len() as f64;
        if la < years - 6.0 && v > avg { return (format!("{high} since {}", ns(START_YEAR + la)), true); }
        if lb < years - 6.0 && v < avg { return (format!("{low} since {}", ns(START_YEAR + lb)), true); }
        (format!("typical year: {}", fmt(avg)), false)
    };
    let ds = |r: &Row| if truthy(r.trades) { r.distress / r.trades } else { 0.0 };
    let nf = |x: f64| if x >= 10.0 { ns(round(x)) } else { let s = to_fixed(x, 1); s.strip_suffix(".0").map_or(s.clone(), String::from) };
    let pcf = |x: f64| format!("{}%", ns(round(x * 100.0)));
    let stat = |label: &str, value: String, (note, flag): (String, bool)| {
        let mut o = Map::new();
        o.insert("label".into(), Value::String(label.into()));
        o.insert("value".into(), Value::String(value));
        o.insert("note".into(), Value::String(note));
        if flag { o.insert("flag".into(), Value::Bool(true)); }
        Value::Object(o)
    };
    vec![
        stat("Distress share", pcf(ds(&now)), note(ds(&now), &ds, &pcf, "Highest", "Lowest")),
        stat("Lender takebacks", ns(now.defaults), note(now.defaults, &|r: &Row| r.defaults, &nf, "Most", "Fewest")),
        stat("Groundbreakings", ns(now.starts), note(now.starts, &|r: &Row| r.starts, &nf, "Most", "Fewest")),
        stat("Buildings opened", ns(now.opens), note(now.opens, &|r: &Row| r.opens, &nf, "Most", "Fewest")),
        stat("Knocked down", ns(now.downs), note(now.downs, &|r: &Row| r.downs, &nf, "Most", "Fewest")),
    ]
}

// ---------------------------------------------------------------- the market

const CLASSES: [&str; 4] = ["office", "retail", "multifamily", "industrial"];
fn noun(c: &str) -> &'static str { match c { "office" => "office", "retail" => "shop", "multifamily" => "apartment", _ => "warehouse" } }
fn plural(c: &str) -> &'static str { match c { "office" => "offices", "retail" => "shops", "multifamily" => "apartments", _ => "warehouses" } }
fn msf(sf: f64) -> String { if sf.abs() >= 1_000_000.0 { format!("{}M sf", to_fixed(sf / 1_000_000.0, 1)) } else { format!("{}k sf", locale_round(sf / 1000.0)) } }
fn pc(x: f64) -> String { format!("{}%", to_fixed(x * 100.0, 1)) }
fn at(m: &JsMap<crate::state::JsNum>, k: &str) -> f64 { m.get(k).map_or(f64::NAN, |v| v.0) }

fn shift_stories(g: &GameState) -> Vec<Story> {
    let h = &g.econ.history;
    let month = g.month.0;
    let win = if h.len() > 120 { 120 } else if h.len() > 60 { 60 } else { 0 };
    let mut out = Vec::new();
    if win == 0 { return out; }
    let (now, then) = (&h[h.len() - 1], &h[h.len() - 1 - win]);
    let (Some(o_now), Some(o_then), Some(s_now), Some(s_then)) = (&now.occupied, &then.occupied, &now.stock, &then.stock) else { return out };
    let years = win as f64 / 12.0;
    let jobs = match (now.jobs, then.jobs) { (Some(a), Some(b)) if truthy(a.0) && truthy(b.0) => a.0 / b.0, _ => 1.0 };
    for c in CLASSES {
        let (o0, o1) = (at(o_then, c), at(o_now, c));
        if !(o0 > 0.0) || !(o1 > 0.0) { continue; }
        let r = o1 / o0;
        if (r - 1.0).abs() < 0.1 || (r - jobs).abs() < 0.1 { continue; }
        let gap = round((r - jobs).abs() * 100.0);
        let up = r > 1.0;
        let st = at(s_now, c) / at(s_then, c);
        let vac0 = then.vac.as_ref().and_then(|v| v.get(c)).map(|v| v.0);
        let vac1 = now.vac.as_ref().and_then(|v| v.get(c)).map(|v| v.0);
        let pop = match (now.population, then.population) {
            (Some(a), Some(b)) if truthy(a.0) && truthy(b.0) => format!(" and its population {} {}%", if a.0 >= b.0 { "grew" } else { "shrank" }, ns(round((a.0 / b.0 - 1.0).abs() * 100.0))),
            _ => String::new(),
        };
        let pl = plural(c);
        out.push(Story::new(format!("shift:{c}:{}", ns((month / 12.0).floor())), "market", if up { "The long shift" } else { "The long retreat" },
            if up { format!("This city occupies {}% more {} space than it did {} years ago", ns(round((r - 1.0) * 100.0)), noun(c), count(years)) }
            else { format!("This city occupies {}% less {} space than it did {} years ago", ns(round((1.0 - r) * 100.0)), noun(c), count(years)) },
            format!("{} of {pl} had a tenant in {}; {} do now. Over the same years the city's jobs went {} {}%{pop}, so demand for {pl} {} the economy that pays for it by {} points. The stock {} {}% to meet it{}{}",
                msf(o0), yrs(then.q.0), msf(o1), if jobs >= 1.0 { "up" } else { "down" }, ns(round((jobs - 1.0).abs() * 100.0)),
                if r > jobs { "outran" } else { "fell behind" }, ns(gap), if st >= 1.0 { "grew" } else { "shrank" }, ns(round((st - 1.0).abs() * 100.0)),
                match (vac0, vac1) { (Some(a), Some(b)) => format!(", and vacancy went from {} to {}. ", pc(a), pc(b)), _ => ". ".into() },
                if r > jobs { format!("Whoever owns {pl} here has been riding a tide, not just the cycle.") } else { format!("Whoever owns {pl} here is standing in an outgoing tide.") }),
            month, 3.0 + min(2.5, (r - jobs).abs() * 8.0)));
    }
    for sw in g.swanLog.iter().flatten() {
        let ago = month - sw.m.0;
        if ago < 24.0 || ago > 120.0 { continue; }
        let glide = sw.glideM.0;
        out.push(Story::new(format!("swan-on:{}:{}", sw.key, ns(sw.m.0)), "market", format!("{} years on", cap(&count(round(ago / 12.0)))), sw.title.clone(),
            format!("It was announced in {}, and it was meant to take {} to land. {} The leases signed before it are the last ones still priced as if it had not happened.",
                ml(sw.m.0), span(glide), if ago >= glide { "It has landed.".to_string() } else { format!("It is {}% of the way there.", ns(round((ago / glide) * 100.0))) }),
            sw.m.0 + min(ago, glide), 3.0));
    }
    out
}

fn supply_stories(g: &GameState) -> Vec<Story> {
    let h = &g.econ.history;
    let month = g.month.0;
    let mut out = Vec::new();
    let Some(now) = h.last() else { return out };
    let (Some(stock_m), Some(occ_m)) = (&now.stock, &now.occupied) else { return out };
    if month < 24.0 { return out; }
    let horizon = 18.0;
    for c in CLASSES {
        let sf_of = |p: &crate::state::types::SupplyProject| p.sfByUse.get(c).map_or(0.0, |v| v.0);
        let rows: Vec<_> = g.econ.deliveryQueue.iter().flatten().filter(|p| p.status == SupplyProjectStatus::Active
            && p.deliverM.0 > month && p.deliverM.0 <= month + horizon && sf_of(p) > 0.0).collect();
        let coming = rows.iter().fold(0.0, |a, p| a + sf_of(p));
        let stock = at(stock_m, c);
        let vac_sf = max(0.0, stock - at(occ_m, c));
        let absorb = g.econ.absorb12.get(c).map_or(0.0, |v| v.0);
        if !(stock > 0.0) { continue; }
        let vac = vac_sf / stock;
        let after = max(0.0, vac_sf + coming - absorb * (horizon / 12.0)) / (stock + coming);
        let taken_up = absorb * (horizon / 12.0);
        let (nn, pl) = (noun(c), plural(c));
        if coming >= stock * 0.03 && after >= vac + 0.02 {
            let k = rows.len() as f64;
            out.push(Story::new(format!("glut:{c}:{}", ns((month / 6.0).floor())), "market", "Glut warning",
                format!("{} {nn} project{} open in the next {} months — into {} vacancy", cap(&count(k)), if k == 1.0 { "" } else { "s" }, ns(horizon), pc(vac)),
                format!("{} of new {pl} is due by {}. The city {} of {pl} in the last twelve months. If demand keeps that pace, vacancy is {} when the cranes come down, against {} today. Landlords with space to let will be competing with buildings that have never had a tenant.",
                    msf(coming), ml(month + horizon), if absorb >= 0.0 { format!("took up {}", msf(absorb)) } else { format!("gave back {}", msf(-absorb)) }, pc(after), pc(vac)),
                month, 3.5 + min(2.0, (after - vac) * 20.0)));
        } else if absorb > 0.0 && coming < taken_up * 0.5 && vac_sf + coming < taken_up {
            let months_left = (vac_sf + coming) / (absorb / 12.0);
            out.push(Story::new(format!("short:{c}:{}", ns((month / 6.0).floor())), "market", "Running out of room",
                format!("Only {} of the city's {pl} are empty, and almost nothing is coming", pc(vac)),
                format!("The city absorbed {} last year, and only {} opens in the next {} months. At that pace the empty space and everything coming are taken in {} months. Tenants will pay up or go without; whoever has space has the leverage.",
                    msf(absorb), msf(coming), ns(horizon), ns(max(1.0, round(months_left)))),
                month, 3.0 + min(2.0, ((taken_up - vac_sf - coming) / stock) * 30.0)));
        }
    }
    out
}

struct Seat { name: String, eq: f64, me: bool }

fn league_stories(g: &GameState, me: &str) -> Vec<Story> {
    let y = (g.month.0 / 12.0).floor();
    let mut out = Vec::new();
    if !(y >= 2.0) { return out; }
    let table = |yy: f64| -> Vec<Seat> {
        let mut rows = Vec::new();
        for r in &g.rivals {
            if let Some(e) = r.eqHist.iter().flatten().find(|p| p.0 .0 == yy) { rows.push(Seat { name: r.name.clone(), eq: e.1 .0, me: false }); }
        }
        let i = yy * 12.0;
        if i >= 0.0 && i.fract() == 0.0 && (i as usize) < g.nwHistory.len() { rows.push(Seat { name: me.into(), eq: g.nwHistory[i as usize].0, me: true }); }
        js_sort_by(&mut rows, |a, b| b.eq - a.eq);
        rows
    };
    let (cur, prev) = (table(y), table(y - 1.0));
    if cur.len() < 3 || prev.len() < 3 { return out; }
    let at = |rows: &[Seat], name: &str| rows.iter().position(|x| x.name == name).map_or(-1, |i| i as i64);
    let m = y * 12.0;

    // A NEW NUMBER ONE
    if cur[0].name != prev[0].name {
        let (lead, was) = (&cur[0], &prev[0]);
        let was_now = at(&cur, &was.name);
        let mut reign = 0;
        let mut yy = y - 1.0;
        while yy >= 1.0 && table(yy).first().is_some_and(|x| x.name == was.name) { reign += 1; yy -= 1.0; }
        let tail = if was_now < 0 { " and is gone from the table now.".to_string() } else {
            let w = &cur[was_now as usize];
            format!(" and {} {} now, at {}{}", if was.me { "are" } else { "is" }, ordinal_of(was_now + 1), money(w.eq),
                if w.eq < was.eq * 0.7 { format!(" — down {}% in a year.", ns(round((1.0 - w.eq / was.eq) * 100.0))) } else { ".".into() })
        };
        out.push(Story::new(format!("leader:{}:{}", lead.name, ns(y)), "street", "A new number one",
            if lead.me { "Your firm is now the biggest on the street".into() } else { format!("{} is now the biggest firm on the street", lead.name) },
            format!("{} of equity at the turn of {}. {} held the top spot for {}{tail}", money(lead.eq), ns(START_YEAR + y), if was.me { "You" } else { was.name.as_str() },
                if reign <= 1 { "a year".to_string() } else { format!("{reign} years") }),
            m, 4.5).mine(lead.me || was.me));
    }

    // YOU MOVED
    let (mi, pi) = (at(&cur, me), at(&prev, me));
    if mi >= 0 && pi >= 0 && mi != pi && (mi - pi).abs() >= 2 && !(mi == 0 && cur[0].name != prev[0].name) {
        let slice = |rows: &[Seat], a: i64, b: i64| -> Vec<String> { if a < b { rows[a as usize..(b as usize).min(rows.len())].iter().map(|x| x.name.clone()).collect() } else { Vec::new() } };
        let passed: Vec<String> = slice(&prev, mi, pi).into_iter().filter(|x| at(&cur, x) > mi).collect();
        let passed_by: Vec<String> = slice(&cur, if mi + 1 > pi { pi } else { 0 }, mi).into_iter().filter(|x| at(&prev, x) > pi).collect();
        let (mu, up) = (mi as usize, mi < pi);
        out.push(Story::new(format!("you-rank:{}", ns(y)), "street", if up { "Up the table" } else { "Down the table" },
            if up { format!("You climbed from {} to {} on the street", ordinal_of(pi + 1), ordinal_of(mi + 1)) } else { format!("You slipped from {} to {} on the street", ordinal_of(pi + 1), ordinal_of(mi + 1)) },
            if up { format!("In a year you passed {}. {}", list_of(&passed), if mi > 0 { format!("Next above you: {}, {} ahead.", cur[mu - 1].name, money(cur[mu - 1].eq - cur[mu].eq)) } else { "There is nobody above you.".into() }) }
            else { format!("{} went past you this year. {}", list_of(&passed_by), if mu >= 1 { format!("The gap to {} is {}.", cur[mu - 1].name, money(cur[mu - 1].eq - cur[mu].eq)) } else { String::new() }) },
            m, 4.0).mine(true));
    }

    // THE CLIMBER
    let back = table(max(1.0, y - 5.0));
    let mut best: Option<(String, i64, i64, f64, f64)> = None;
    for row in &cur {
        if row.me { continue; }
        let (i0, i1) = (at(&back, &row.name), at(&cur, &row.name));
        if i0 < 0 { continue; }
        if best.as_ref().is_none_or(|b| i0 - i1 > b.1 - b.2) { best = Some((row.name.clone(), i0, i1, back[i0 as usize].eq, row.eq)); }
    }
    if let Some((name, from, to, eq0, eq1)) = best {
        if from - to >= 5 && to < 10 {
            out.push(Story::new(format!("climber:{name}:{}", ns(y)), "street", "The climber",
                format!("{name} has gone from {} to {} in {} years", ordinal_of(from + 1), ordinal_of(to + 1), count(min(5.0, y - 1.0))),
                format!("Equity of {} then, {} now. No firm on the street has moved further up the table in that time. Whatever they are doing, the rest of the street is about to start copying it.", money(eq0), money(eq1)),
                m, 3.2 + (from - to) as f64 * 0.08));
        }
    }
    out
}

fn ordinal_of(n: i64) -> String {
    let s = if n % 100 >= 11 && n % 100 <= 13 { "th" } else if n % 10 == 1 { "st" } else if n % 10 == 2 { "nd" } else if n % 10 == 3 { "rd" } else { "th" };
    format!("{n}{s}")
}

fn list_of(names: &[String]) -> String {
    match names.len() {
        0 => "nobody in particular".into(),
        1 => names[0].clone(),
        2 | 3 => format!("{} and {}", names[..names.len() - 1].join(", "), names[names.len() - 1]),
        k => format!("{} and {} others", names[..2].join(", "), k - 2),
    }
}

fn bank_stories(g: &GameState) -> Vec<Story> {
    let mut out = Vec::new();
    let month = g.month.0;
    let fails = g.bankFails.as_deref().unwrap_or(&[]);
    for (i, f) in fails.iter().enumerate() {
        let fm = f.m.0;
        let last = f.reopenedM.map_or(month, |v| v.0);
        if month - fm > 120.0 || month - fm < 1.0 { continue; }
        let before = fails.iter().enumerate().filter(|(j, x)| *j != i && x.m.0 < fm && x.m.0 >= fm - 36.0).count() as i64;
        let sold = f.sold.map_or(0.0, |v| v.0);
        let face = f.soldFace.map(|v| v.0);
        let cents = if truthy(sold) && on(face) { round((100.0 * f.soldAsk.map_or(0.0, |v| v.0)) / face.unwrap()) } else { 0.0 };
        let what = match f.kind.as_str() { "conduit" => "conduit", "life" => "life company", _ => "bank" };
        let open = f.reopenedM.is_none();
        let yours = f.yours.0;
        out.push(Story::new(format!("bank:{}:{}", f.lender, ns(fm)), "market", if open { "After the bank" } else { "Back from the dead" },
            if open { format!("{} after {} went down, the receiver is still emptying the cabinet", span(month - fm), f.lender) }
            else { format!("{} is lending again, {} after it was closed", f.lender, span(f.reopenedM.unwrap().0 - fm)) },
            format!("The {what} was closed in {} holding {} of loans, {} of them not paying{}. {}{}{}",
                ml(fm), money(f.book.0), pc(f.delinq.0),
                if before > 0 { format!(" — the {} lender to fail here in three years", ordinal_of(before + 1)) } else { String::new() },
                if truthy(sold) { format!("Since then the receiver has put {} loan{} on the block, {} of face, asking {} cents on the dollar on average. ", count(sold), if sold == 1.0 { "" } else { "s" }, money(face.unwrap_or(0.0)), ns(cents)) }
                else { "The receiver has not had to sell a loan yet. ".into() },
                if yours > 0.0 { format!("It was lending you {} when it went. ", money(yours)) } else { String::new() },
                if open { "A receiver does not extend and does not haggle; every borrower it holds is refinancing somewhere else, or not at all." } else { "The bad paper stayed with the receiver. The name on the door is the same; the credit committee is not." }),
            last, 3.5 + if open { 0.8 } else { 0.0 } + dollar_pts(f.book.0) * 0.3 + if yours > 0.0 { 1.0 } else { 0.0 }).mine(yours > 0.0));
    }
    out
}

fn tenant_stories(g: &GameState, p: &Parcels) -> Vec<Story> {
    let mut out = Vec::new();
    let month = g.month.0;
    let all = g.tenantMoves.as_deref().unwrap_or(&[]);
    let moves: Vec<_> = all.iter().filter(|x| x.m.0 > month - 12.0 && x.sf.0 >= if x.kind == TenantMoveKind::Walk { 20_000.0 } else { 8_000.0 }).collect();
    let where_ = |x: &crate::state::types::TenantMove| if has(&x.bbl) { address_of(p, x.bbl.as_deref().unwrap()) } else { String::new() };
    let to = |x: &crate::state::types::TenantMove| if has(&x.to) { x.to.clone().unwrap() } else { String::new() };
    let line = |x: &crate::state::types::TenantMove| match x.kind {
        TenantMoveKind::Walk => format!("an anchor walked out on {} — about {}, {} points off its whole book ({})", x.who, msf(x.sf.0), ns(x.pts.map_or(0.0, |v| v.0)), ml(x.m.0)),
        TenantMoveKind::Leave => format!("{} left your {} — {}{} ({})", x.who, where_(x), msf(x.sf.0), if has(&x.to) { format!(", to {}", to(x)) } else { String::new() }, ml(x.m.0)),
        TenantMoveKind::Sign => format!("{} signed {} at your {} ({})", x.who, msf(x.sf.0), where_(x), ml(x.m.0)),
    };
    let mut big = moves.clone();
    js_sort_by(&mut big, |a, b| b.sf.0 - a.sf.0);
    big.truncate(3);
    if big.len() >= 2 && big[0].sf.0 >= 25_000.0 {
        let gone = moves.iter().filter(|x| x.kind != TenantMoveKind::Sign).fold(0.0, |a, x| a + x.sf.0);
        out.push(Story::new(format!("tenants:{}", ns((month / 3.0).floor())), "market", "Tenants on the move",
            format!("{}: the biggest tenant move of the last twelve months", msf(big[0].sf.0)),
            format!("{}. {}", cap(&big.iter().map(|x| line(x)).collect::<Vec<_>>().join("; ")),
                if gone > 0.0 { format!("{} went back on the market from big moves alone this year — every square foot of it competing with yours.", msf(gone)) } else { String::new() }),
            big[0].m.0, 3.0 + dollar_pts(big[0].sf.0 * 30.0) * 0.4));
    }
    for x in &moves {
        if x.kind == TenantMoveKind::Walk || !has(&x.bbl) { continue; }
        let b = x.bbl.as_deref().unwrap();
        if g.holdings.get(b).is_none() { continue; }
        if x.kind == TenantMoveKind::Leave && x.sf.0 >= 8000.0 {
            out.push(Story::new(format!("leave:{b}:{}", ns(x.m.0)), "yours", "Moving out",
                format!("{} has left your {}{}", x.who, where_(x), if has(&x.to) { format!(" for {}", to(x)) } else { String::new() }),
                format!("{} came back in {}. Space that has been somebody's for years does not let itself; the market it goes back into is the one in the paper today.", msf(x.sf.0), ml(x.m.0)),
                x.m.0, 3.4 + x.sf.0 / 50_000.0).bbl(b).mine(true));
        } else if x.kind == TenantMoveKind::Sign {
            let before = all.iter().filter(|y| y.kind == TenantMoveKind::Sign && y.m.0 < x.m.0 && y.sf.0 >= x.sf.0).count();
            out.push(Story::new(format!("sign:{b}:{}", ns(x.m.0)), "yours", "Signed",
                format!("{} took {} at your {}", x.who, msf(x.sf.0), where_(x)),
                if before > 0 { format!("A big lease, signed {}: a tenant that size is a building's whole year.", ml(x.m.0)) }
                else { format!("The biggest lease your firm has signed, in {}. A tenant that size is a building's whole decade.", ml(x.m.0)) },
                x.m.0, 3.0 + if before > 0 { 0.0 } else { 1.0 } + x.sf.0 / 60_000.0).bbl(b).mine(true));
        }
    }
    out
}

// ------------------------------------------------------------------- the lot

/// stories.ts storyRank: surprise, plus a bonus for being fresh that fades over about a year and a half.
pub fn story_rank(score: f64, m: f64, month: f64) -> f64 { score + 3.0 * fmath::exp(-max(0.0, month - m) / 18.0) }

/// stories.ts writePaper.
pub fn write_paper(g: &GameState, p: &Parcels) -> Value {
    let me = crate::month::privatecredit::firm_short(g);
    let hist = histories(g);
    let (sky, almanac) = skyline_stories(g, p, &hist);
    let mut stories: Vec<Story> = Vec::new();
    stories.extend(your_stories(g, p, &hist, &me));
    stories.extend(deed_stories(p, &hist, &me));
    stories.extend(street_stories(g, &hist));
    stories.extend(sky);
    stories.extend(place_stories(g, p, &hist));
    stories.extend(shift_stories(g));
    stories.extend(supply_stories(g));
    stories.extend(league_stories(g, &me));
    stories.extend(bank_stories(g));
    stories.extend(tenant_stories(g, p));
    for s in stories.iter_mut() { if s.mine == Some(true) && s.section == "deeds" { s.section = "yours"; } }
    let mut o = Map::new();
    o.insert("stories".into(), Value::Array(stories.iter().map(Story::json).collect()));
    o.insert("numbers".into(), Value::Array(numbers(g, &hist)));
    o.insert("almanac".into(), Value::Array(almanac));
    Value::Object(o)
}
