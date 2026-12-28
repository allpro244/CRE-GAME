//! WHY NET WORTH MOVED. Each month's change in the player's net worth, split by cause and by building, in whole dollars
//! that add up to it.
//!
//! `portfolio_mark` says what each deed is worth to the player as a month closes, and the ledger (fund.rs log_books)
//! names every dollar that moves. A deed's part of the change is the money it paid or took, and what its place in the
//! mark went up or down by. So nothing here is judged or shared out: a cause is the sum of its own entries.
//!
//! The record reads the game and moves none of it. It opens with a new game (`start`), or with the first month of a save
//! made before it (`ask`); a state with no mark keeps none, and its months are what they were.
use serde_json::{json, Value};
use crate::jsnum::round;
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::monthclose::{self, Term};

/// The causes, in a row's order. The first `ON_DEEDS` are a building's; the firm's own line has them all.
/// "deposits", a purchase deposit lost, came last (it was in the overhead): a row that has none leaves it out.
pub const CAUSES: [&str; 12] = ["rent", "leasing", "values", "loans", "building", "deals", "partners", "taxes", "overhead", "lending", "fund", "deposits"];
const ON_DEEDS: usize = PARTNERS + 1;
const RENT: usize = 0; const LEASING: usize = 1; const VALUES: usize = 2; const LOANS: usize = 3; const BUILDING: usize = 4; const DEALS: usize = 5;
const PARTNERS: usize = 6; const TAXES: usize = 7; const OVERHEAD: usize = 8; const LENDING: usize = 9; const FUND: usize = 10; const DEPOSITS: usize = 11;
/// What January's appraisal says of a building's change of value (Holding.yrWhy), after a deed's causes in its line: a part
/// of `values`, not added again.
pub const OF_VALUES: [&str; 4] = ["market", "leases", "condition", "paid"];
const DEED_N: usize = ON_DEEDS + OF_VALUES.len();
/// The first month the month's books still hold (fund.rs log_books_inner keeps so many): the months here, and what the
/// standing orders did, go back as far and no further. Every year is kept.
pub(super) fn books_from(s: &GameState) -> f64 { s.booksMonthly.as_ref().and_then(|b| b.first()).map_or(f64::NEG_INFINITY, |b| b.m.0) }

/// What a deed is to the player at a mark: its value, its loans, the money sunk in a job on it past the job's loan, the
/// leasing commissions owed on it, the player's part of all that, the month it was bought (none: not held), and the live
/// fund's share of one it owns with the player, whose money is the fund's and in no flow of the player's.
/// `cut`: how far a signed sale holds the value under the appraisal (credit.rs carried_value).
#[derive(Clone, Copy, Default)]
struct Pos { value: f64, debt: f64, job: f64, owed: f64, yours: f64, bought: Option<f64>, building: bool, co: f64, cut: f64 }
impl Pos {
    fn write(&self) -> Vec<JsNum> {
        let mut v = [self.value, self.debt, self.job, self.owed, self.yours, self.bought.unwrap_or(f64::NAN), if self.building { 1.0 } else { 0.0 }].map(JsNum).to_vec();
        if self.co > 0.0 || self.cut > 0.0 { v.push(JsNum(self.co)); }
        if self.cut > 0.0 { v.push(JsNum(self.cut)); }
        v
    }
    fn read(v: &[JsNum]) -> Pos {
        let at = |i: usize| v.get(i).map_or(0.0, |x| x.0);
        Pos { value: at(0), debt: at(1), job: at(2), owed: at(3), yours: at(4), bought: Some(at(5)).filter(|x| x.is_finite()), building: at(6) == 1.0, co: at(7), cut: at(8) }
    }
    fn add(&mut self, o: &Pos) {
        self.value += o.value; self.debt += o.debt; self.job += o.job; self.owed += o.owed; self.yours += o.yours;
        self.bought = self.bought.or(o.bought); self.building |= o.building; self.co = self.co.max(o.co); self.cut += o.cut;
    }
}

/// The ledger's lines, in a flow's order: which way each moves the player's cash.
const FLOWS: [(&str, usize, f64); 15] = [("noi", 0, 1.0), ("debtSvc", 1, -1.0), ("leasing", 2, -1.0), ("capex", 2, -1.0), ("dev", 3, -1.0), ("taxes", 4, -1.0), ("bought", 5, -1.0),
    ("sold", 6, 1.0), ("ga", 7, -1.0), ("interest", 8, 1.0), ("borrowed", 9, 1.0), ("lpCalled", 10, 1.0), ("lpDistributed", 10, -1.0), ("fees", 11, 1.0), ("deposit", DEPOSIT, -1.0)];
const DEPOSIT: usize = 12;
const FLOW_N: usize = DEPOSIT + 1;

/// A booked line, as the ledger takes it (`bbl` "": the firm's own).
pub(super) fn flow(s: &mut GameState, bbl: &str, key: &str, amt: f64) {
    if amt == 0.0 || !amt.is_finite() { return; }
    let Some(mark) = s.nwMark.as_mut() else { return };
    // investors' calls and payouts on the firm's books are a fund's: its own account moves, not the player's
    if bbl.is_empty() && key.starts_with("lp") { return; }
    let Some(&(_, i, sign)) = FLOWS.iter().find(|f| f.0 == key) else { return };
    if mark.flow.get(bbl).is_none() { mark.flow.set(bbl, vec![JsNum(0.0); DEPOSIT]); }
    let f = mark.flow.get_mut(bbl).unwrap();
    if f.len() <= i { f.resize(i + 1, JsNum(0.0)); }
    f[i] = JsNum(f[i].0 + sign * amt);
}

/// The mark and what is in it: net worth, gross assets, each deed's place, and the firm's facility and lending.
struct Now { nw: f64, gav: f64, deeds: JsMap<Pos>, facility: f64, lent: f64 }
fn look(s: &mut GameState, p: &JsMap<ParcelRecord>) -> Now {
    let (mut deeds, mut lent) = (JsMap::<Pos>::new(), 0.0_f64);
    let mut put = |bbl: &str, x: Pos| match deeds.get_mut(bbl) { Some(d) => d.add(&x), None => deeds.set(bbl, x) };
    for x in s.leasingPayables.as_deref().unwrap_or(&[]) { put(&x.bbl, Pos { owed: x.amount.0, yours: -x.amount.0, ..Pos::default() }); }
    let live = super::fund::live(s);
    let (nw, gav) = monthclose::portfolio_mark_seen(s, p, &mut |t| match t {
        Term::Deed(h, value, cut, debt, yours) => put(&h.bbl, Pos { value, cut, debt, yours, bought: Some(h.boughtM.0), co: super::fund::co_share(h, live), ..Pos::default() }),
        Term::Job(bbl, job, yours) => put(bbl, Pos { job, yours, building: true, ..Pos::default() }),
        Term::Lent(x) => lent += x,
        Term::Fund(_) => {}
    });
    // a lot joined to a site is the site from then on, in the month it joins as well
    Now { nw, gav, deeds: by_site(s, deeds), facility: s.facility.as_ref().map_or(0.0, |f| f.balance.0), lent }
}
fn site<'a>(s: &'a GameState, bbl: &'a str) -> &'a str { s.merged.as_ref().and_then(|m| m.get(bbl)).map_or(bbl, |x| x.as_str()) }
fn by_site(s: &GameState, deeds: JsMap<Pos>) -> JsMap<Pos> {
    if s.merged.as_ref().is_none_or(|m| m.len() == 0) { return deeds; }
    let mut out = JsMap::<Pos>::new();
    // (the site before its lots: the month it was bought is its own)
    for joined in [false, true] {
        for (b, x) in deeds.0.iter() {
            let on = site(s, b);
            if (on != b.as_str()) != joined { continue; }
            match out.get_mut(on) { Some(d) => d.add(x), None => out.set(on, *x) }
        }
    }
    out
}
fn write_mark(s: &mut GameState, now: &Now) {
    let mut deeds = JsMap::new();
    for (b, x) in now.deeds.0.iter() { deeds.set(b, x.write()); }
    s.nwMark = Some(NwMark { m: Some(s.month), nw: JsNum(now.nw), deeds, firm: vec![JsNum(now.facility), JsNum(now.lent)], flow: JsMap::new() });
}

/// A new game's record opens on its first day.
pub fn start(s: &mut GameState, p: &JsMap<ParcelRecord>) { let now = look(s, p); write_mark(s, &now); }
/// A save with no record is to have one: it opens as the save's next month closes.
pub fn ask(s: &mut GameState) {
    if s.nwMark.is_none() { s.nwMark = Some(NwMark { m: None, nw: JsNum(0.0), deeds: JsMap::new(), firm: Vec::new(), flow: JsMap::new() }); }
}

/// The change since the mark, by cause, not yet in whole dollars: the firm's own line, and each deed's.
fn split(s: &GameState, mark: &NwMark, now: &Now) -> ([f64; CAUSES.len()], JsMap<[f64; ON_DEEDS]>) {
    let since = mark.m.map_or(0.0, |m| m.0);
    let mut was = JsMap::<Pos>::new();
    for (b, v) in mark.deeds.0.iter() { was.set(b, Pos::read(v)); }
    let was = by_site(s, was);
    let mut flows = JsMap::<[f64; FLOW_N]>::new();
    for (b, v) in mark.flow.0.iter() {
        let on = if b.is_empty() { "" } else { site(s, b) };
        if flows.get(on).is_none() { flows.set(on, [0.0; FLOW_N]); }
        let f = flows.get_mut(on).unwrap();
        for (i, x) in v.iter().enumerate().take(FLOW_N) { f[i] += x.0; }
    }
    let mut keys: Vec<&str> = was.keys().collect();
    for k in now.deeds.keys().chain(flows.keys()) { if !k.is_empty() && !keys.contains(&k) { keys.push(k); } }
    let mut deeds = JsMap::new();
    let mut named = 0.0;
    for b in keys {
        let (a, z) = (was.get(b).copied().unwrap_or_default(), now.deeds.get(b).copied().unwrap_or_default());
        let f = flows.get(b).copied().unwrap_or_default();
        let mut c = [0.0; ON_DEEDS];
        c[RENT] = f[0] + f[8] + f[7];
        c[LEASING] = f[2] - (z.owed - a.owed);
        c[LOANS] = f[1];
        let (dv, dd, dj) = (z.value - a.value, z.debt - a.debt, z.job - a.job);
        let money = f[5] + f[6];
        // A deed bought or sold since the mark is one deal: its price, its loan and what the mark had it at. One that came or
        // went with no deal, a lot cut out of another, is a change of value.
        let sold = s.exits.iter().any(|e| e.soldM.0 >= since && site(s, &e.bbl) == b);
        let came = z.bought.is_some() && a.bought.is_none() && z.bought.is_some_and(|m| m >= since);
        let went = a.bought.is_some() && z.bought.is_none() && (sold || money != 0.0);
        if came || went || (a.bought.is_some() && z.bought.is_some() && a.bought != z.bought) {
            // (one bought and appraised by the same close: what the appraiser made of the price is a change of value, as it
            // is in any later month)
            let first = s.holdings.get(b).filter(|h| came && h.yrApprV.is_some()).map_or(0.0, |h| z.value - super::credit::cost_paid(h));
            c[VALUES] = first;
            // (the fund paid, or took, its share of the money of one it owns with you: at the whole building's figures it is in)
            let co = if came { z.co } else if went { a.co } else { 0.0 };
            c[DEALS] = (money + f[3] + f[9]) / (1.0 - co) + dv - first - dd + dj;
        } else if a.building || z.building {
            // a job's money, its loan and what it is worth on the day it opens are one thing: what building made or cost
            c[BUILDING] = f[3] + f[9] + dv - dd + dj;
            c[DEALS] = money;
        } else {
            // (what a signed sale holds it under the appraisal by is the sale's, in the month it is signed, and back if the buyer goes)
            let cut = z.cut - a.cut;
            c[VALUES] = dv + cut;
            // (of a deed the fund owns with you, the money you paid on the loan is your share of it, and so is what it fell by: a
            // paydown the fund made most of was a gain of yours, "Interest and loan fees +$193,032")
            c[LOANS] += f[9] - dd * (1.0 - a.co.min(z.co));
            c[BUILDING] = f[3] + dj;
            c[DEALS] = money - cut;
        }
        // what the player's own place and purse moved by, less all of it at the whole building's figures: the partners' part
        let yours = z.yours - a.yours + f.iter().sum::<f64>();
        c[PARTNERS] = yours - c.iter().sum::<f64>();
        if c[PARTNERS].abs() < 0.005 { c[PARTNERS] = 0.0; }
        named += yours;
        if c.iter().any(|x| x.abs() >= 0.5) { deeds.set(b, c); }
    }
    let f = flows.get("").copied().unwrap_or_default();
    let mut firm = [0.0; CAUSES.len()];
    firm[DEPOSITS] = f[DEPOSIT];
    // the facility's loan falls by what is paid on it, and by what a building sold out of it pays (booked against the sales)
    let owed = now.facility - mark.firm.first().map_or(0.0, |x| x.0);
    let release = if owed < 0.0 && f[6] < 0.0 { f[6] } else { 0.0 };
    firm[LOANS] = f[1] + f[9] + release - owed;
    firm[TAXES] = f[4];
    firm[OVERHEAD] = f[7] + f[11] + f[0] + f[2] + f[3];
    firm[LENDING] = f[8] + f[5] + f[6] - release + now.lent - mark.firm.get(1).map_or(0.0, |x| x.0);
    // a fund's place in the mark, what it paid the player and what the player put in it: no line of the firm's ledger has them
    firm[FUND] = now.nw - mark.nw.0 - named - firm.iter().sum::<f64>();
    (firm, deeds)
}

/// `split` in whole dollars that add up to nw1 less nw0. What rounding leaves, cents on the loans, goes on the firm's loans.
/// `closing`: the month is closing on this row, and in January its appraisals are the year's.
fn row(s: &GameState, mark: &NwMark, now: &Now, closing: bool) -> NwRow {
    let (firm, deeds) = split(s, mark, now);
    let (nw0, nw1) = (round(mark.nw.0), round(now.nw));
    let mut out = JsMap::new();
    let mut sum = 0.0;
    for (b, c) in deeds.0.iter() {
        let mut v = c.map(|x| JsNum(round(x) + 0.0)).to_vec();
        sum += v.iter().map(|x| x.0).sum::<f64>();
        let year = (s.month.0 / 12.0).floor();
        let struck = s.holdings.get(b).filter(|h| closing && s.month.0 % 12.0 == 0.0 && v[VALUES].0 != 0.0 && h.yrApprM.is_none() && h.yrApprY.is_some_and(|y| y.0 == year));
        if let Some(w) = struck.and_then(|h| h.yrWhy.as_ref()) { v.extend([w.market, w.income, w.condition, w.paid]); }
        while v.last().is_some_and(|x| x.0 == 0.0) { v.pop(); }
        if !v.is_empty() { out.set(b, v); }
    }
    let mut f = firm.map(|x| round(x) + 0.0);
    f[LOANS] += nw1 - nw0 - sum - f.iter().sum::<f64>();
    let mut firm = f.map(JsNum).to_vec();
    if f[DEPOSITS] == 0.0 { firm.truncate(DEPOSITS); }
    NwRow { from: mark.m.unwrap_or(s.month), to: s.month, nw0: JsNum(nw0), nw1: JsNum(nw1), firm, deeds: out }
}
fn gather(to: &mut NwRow, x: &NwRow) {
    to.to = x.to;
    to.nw1 = x.nw1;
    if to.firm.len() < x.firm.len() { to.firm.resize(x.firm.len(), JsNum(0.0)); }
    for (a, b) in to.firm.iter_mut().zip(&x.firm) { a.0 += b.0; }
    for (b, v) in x.deeds.0.iter() {
        match to.deeds.get_mut(b) {
            Some(d) => { if d.len() < v.len() { d.resize(v.len(), JsNum(0.0)); } for (a, b) in d.iter_mut().zip(v) { a.0 += b.0; } }
            None => to.deeds.set(b, v.clone()),
        }
    }
}

/// The month closes: its row, the year's with it, and the mark the next is read against. The mark's net worth and gross
/// assets, which are the same whether a record is kept or not.
pub(super) fn close_month(s: &mut GameState, p: &JsMap<ParcelRecord>) -> (f64, f64) {
    if s.nwMark.is_none() { return monthclose::portfolio_mark(s, p); }
    let now = look(s, p);
    let mark = s.nwMark.take().unwrap();
    if mark.m.is_some() {
        let r = row(s, &mark, &now, true);
        let yr = |m: f64| (m / 12.0).floor();
        let years = s.nwYears.get_or_insert_with(Vec::new);
        match years.last_mut().filter(|y| yr(y.to.0) == yr(r.to.0)) { Some(y) => gather(y, &r), None => years.push(r.clone()) }
        let kept = books_from(s);
        let months = s.nwMonths.get_or_insert_with(Vec::new);
        months.push(r);
        months.retain(|x| x.to.0 >= kept);
    }
    write_mark(s, &now);
    (now.nw, now.gav)
}

/// Net worth from the close of month `from` to that of `to`, by cause and by building; `to` at or past today's month goes on
/// to this minute. Null where the record does not reach back so far, or its months are kept only by the year.
pub fn read(s: &mut GameState, p: &JsMap<ParcelRecord>, from: f64, to: f64) -> Value {
    let Some(mark) = s.nwMark.clone().filter(|m| m.m.is_some()) else { return Value::Null };
    let struck = mark.m.unwrap().0;
    let (years, months) = (s.nwYears.as_deref().unwrap_or(&[]), s.nwMonths.as_deref().unwrap_or(&[]));
    let first = years.first().map_or(struck, |y| y.from.0);
    let mut at = if from < first { first } else { from };
    let since = at;
    let mut sum: Option<NwRow> = None;
    let mut take = |r: &NwRow| match sum.as_mut() { Some(t) => gather(t, r), None => sum = Some(r.clone()) };
    while at < to && at < struck {
        let Some(r) = years.iter().chain(months).find(|r| r.from.0 == at && r.to.0 <= to) else { return Value::Null };
        take(r);
        at = r.to.0;
    }
    let live = to >= struck;
    if live { let now = look(s, p); take(&row(s, &mark, &now, false)); }
    let Some(r) = sum else { return Value::Null };
    let mut snap = super::lots::TownSnap::new(s, p);
    let deeds: Vec<Value> = r.deeds.0.iter().map(|(b, v)| {
        let address = super::lots::resolve_rec(p, s, &mut snap, b).map(|x| x.address)
            .or_else(|| s.exits.iter().rev().find(|e| e.bbl == *b).map(|e| e.address.clone())).unwrap_or_else(|| b.clone());
        let mut v = v.clone();
        v.resize(DEED_N, JsNum(0.0));
        json!({ "bbl": b, "address": address, "held": s.holdings.get(b).is_some(), "by": v[..ON_DEEDS], "of": v[ON_DEEDS..], "sum": JsNum(v[..ON_DEEDS].iter().map(|x| x.0).sum()) })
    }).collect();
    let all = |i: usize| r.deeds.0.iter().map(|(_, v)| v.get(i).map_or(0.0, |x| x.0)).sum::<f64>();
    let by: Vec<JsNum> = (0..CAUSES.len()).map(|i| JsNum(r.firm.get(i).map_or(0.0, |x| x.0) + if i < ON_DEEDS { all(i) } else { 0.0 })).collect();
    let of: Vec<JsNum> = (ON_DEEDS..DEED_N).map(|i| JsNum(all(i))).collect();
    json!({ "from": since, "to": if live { s.month.0 } else { r.to.0 }, "nw0": r.nw0, "nw1": r.nw1, "by": by, "of": of, "firm": r.firm, "deeds": deeds })
}
