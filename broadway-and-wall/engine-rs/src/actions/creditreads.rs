//! The Lenders page's reads of lending as a whole: who is lending, since when and why not (month/creditnews.rs), the
//! best loan now against a year ago (month/bestloan.rs), your loans coming due and what each would renew at today
//! (month/balloon.rs balloon_ladder and facility.rs renewal_market, the loan a maturity signs), and a lender's limit for one borrower
//! (month/rivaldebt.rs name_limit, the limit your own quotes are held to).
use serde_json::{json, Map, Value};
use crate::jsnum::max;
use crate::state::types::*;
use crate::state::JsNum;
use crate::month::{balloon, bestloan, credit, creditnews, facility, lots, playerloans, rivaldebt, streetmonth};
use super::{num, text, Outcome};

fn ans(v: Value) -> Outcome { Outcome { ret: Some(v), ..Default::default() } }
fn n(x: f64) -> Value { serde_json::Number::from_f64(x).map_or(Value::Null, Value::Number) }

/// The reads this module answers; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    Some(match name {
        "lendingDesks" => ans(Value::Array(creditnews::standing(s).into_iter().map(|d| {
            let mut m = Map::new();
            m.insert("name".into(), json!(d.name)); m.insert("now".into(), json!(d.now));
            for (k, v) in [("since", d.since), ("backM", d.back)] { if let Some(v) = v { m.insert(k.into(), n(v)); } }
            if let Some(w) = d.why { m.insert("why".into(), json!(w)); }
            // open, and with less left than its smallest loan: "capital", "year" where it has lent all it may this year, or
            // "borrower" where its limit for you is what holds
            if d.now == "lending" || d.now == "less" {
                let mine: Vec<_> = crate::month::quote::products().filter(|p| p.lender == d.name && !p.mezz).collect();
                let least = mine.iter().fold(f64::INFINITY, |a, p| a.min(max(crate::month::tables::MIN_ACQ_LOAN, crate::month::quote::loan_min(s, p))));
                if let Some(p) = mine.first() {
                    let (_, room, _, held) = crate::month::playerquote::concentration_room_why(s, p, None, None);
                    let room = rivaldebt::reach_you(s, p.lender, room, None);
                    if let Some((k, _)) = held.filter(|_| room < least) { m.insert("short".into(), json!(k)); }
                }
            }
            Value::Object(m)
        }).collect())),
        // null: nothing but the building and your income limits what it lends you (its parent supplies the money)
        "nameLimit" => { let nm = text(args, 0); ans(s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == nm).map_or(Value::Null, |l| { let x = rivaldebt::name_limit(s, l); if x.is_finite() { n(x) } else { Value::Null } })) }
        // what it will lend you: that limit less what you owe it, or its own spare capital, whichever is less (null: a bank with
        // room that sells what it cannot keep, rivaldebt.rs reach)
        "lenderRoom" => { let nm = text(args, 0); ans(crate::month::quote::products().find(|p| p.lender == nm).map_or(Value::Null, |p| { let x = rivaldebt::reach_you(s, p.lender, crate::month::playerquote::concentration_room(s, &p, None).1, None); if x.is_finite() { n(x) } else { Value::Null } })) }
        "bestLoanCompare" => { let b = text(args, 0); ans(lots::with_parcels(|p| super::on_copy(s, |c| bestloan::compare(c, p, &b))).map_or(Value::Null, compare_json)) }
        "creditorsNext" => ans(lots::with_parcels(|p| super::on_copy(s, |c| json!(crate::month::insolvency::next_taken(c, p))))),
        "loansDue" => { let within = num(args, 0); ans(lots::with_parcels(|p| super::on_copy(s, |c| loans_due(c, p, within)))) }
        _ => return None,
    })
}

fn compare_json(c: bestloan::Compare) -> Value {
    let loan = |lender: &str, id: &str, amount: f64, rate: f64, value: f64, idx: f64, short: f64| {
        let floating = crate::month::quote::product_by_id(id).is_some_and(|p| p.floating);
        json!({ "id": id, "lender": lender, "amount": n(amount), "ratePct": n(rate), "ltv": n(if value > 0.0 { amount / value } else { 0.0 }), "floating": floating,
            "bench": n(if floating { short } else { idx }) })
    };
    let mut o = json!({ "bbl": c.bbl, "address": c.address, "reference": c.reference, "value": n(c.value), "noi": n(c.noi), "idx": n(c.idx), "netWorth": n(c.nw),
        "now": c.now.as_ref().map_or(Value::Null, |b| loan(b.lender, b.id, b.amount, b.rate, c.value, c.idx, c.short)) });
    let m = o.as_object_mut().unwrap();
    if let Some(b) = &c.now { m.insert("binding".into(), json!(b.binding)); }
    if let Some((k, q)) = &c.then {
        m.insert("then".into(), json!({ "m": n(k.m.0), "value": n(k.v.0), "noi": n(k.n.0), "idx": n(q.idx.0), "netWorth": n(q.nw.0),
            "loan": k.p.as_deref().and_then(crate::month::quote::product_by_id).map_or(Value::Null, |p| loan(p.lender, p.id, k.a.0, k.r.0, k.v.0, q.idx.0, q.short.0)) }));
        m.insert("by".into(), json!({ "rates": n(c.by[0]), "building": n(c.by[1]), "you": n(c.by[2]), "record": n(c.by[3]), "lenders": n(c.by[4]) }));
        m.insert("marks".into(), json!({ "now": c.marks[0], "then": c.marks[1] }));
    }
    o
}

/// The fall in value or income a renewal's cash is also read at, shown beside today's figure and deciding nothing. [S: between
/// the 11% and the 22% US commercial buildings lost from their 2022 peak to the end of 2023, RCA CPPI and Green Street CPPI]
const IF_FALLS: f64 = 0.15;
/// The rise in rates, points. [S: about what the ten-year Treasury rose from June to October 2023, 3.8% to 4.9%, FRED DGS10,
/// https://fred.stlouisfed.org/series/DGS10]
const IF_RATES: f64 = 1.0;
/// What a loan coming due would take from your cash if one thing moved and the rest stayed: the income (and the value with
/// it, which is that income at today's cap rate), the value alone, or the rates. By the ladder a maturity itself climbs.
/// `leases`: the leases that end by the day it is due are gone, as nobody has signed to stay: what drove most of the jumps. One at
/// $15K through every other fall stood at $258K once its two shops, let to five and three months short of the loan, were empty.
#[allow(clippy::too_many_arguments)]
fn renewal_ifs(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &crate::state::JsMap<ParcelRecord>, snap: &mut lots::TownSnap, h: &Holding, rec: &ParcelRecord, bal: f64, due_m: f64) -> Value {
    let mut pay = |s: &mut GameState, noi: f64, value: f64| {
        let mut c = balloon::debt_collateral(s, dv, p, snap, h, rec);
        (c.noi, c.value) = (c.noi * noi, c.value * value);
        if let Some(v) = c.stab.as_mut() { (v.noi_yr, v.value) = (v.noi_yr * noi, v.value * value); }
        let lad = balloon::ladder_on(s, dv, p, snap, h, rec, bal, c);
        if lad.principal >= bal { lad.fee } else { bal + lad.fee - lad.principal }
    };
    let kept = 1.0 - IF_FALLS;
    let (noi, value) = (pay(s, kept, kept), pay(s, 1.0, kept));
    // (the building is read before the rate moves, so this is the rate alone)
    let c = balloon::debt_collateral(s, dv, p, snap, h, rec);
    let (index, short) = (s.econ.indexRate, s.econ.shortIndex);
    s.econ.shortIndex = Some(JsNum(crate::month::pricing::short_index_of(&s.econ) + IF_RATES));
    s.econ.indexRate = JsNum(index.0 + IF_RATES);
    let lad = balloon::ladder_on(s, dv, p, snap, h, rec, bal, c);
    (s.econ.indexRate, s.econ.shortIndex) = (index, short);
    let rates = if lad.principal >= bal { lad.fee } else { bal + lad.fee - lad.principal };
    let mut gone = h.clone();
    gone.tenants.retain(|t| t.endM.0 > due_m || t.renewal.is_some() || t.next.is_some());
    let leases = if gone.tenants.len() == h.tenants.len() { Value::Null } else {
        let c = balloon::debt_collateral(s, dv, p, snap, &gone, rec);
        let lad = balloon::ladder_on(s, dv, p, snap, &gone, rec, bal, c);
        n(if lad.principal >= bal { lad.fee } else { bal + lad.fee - lad.principal })
    };
    json!({ "noi": n(noi), "value": n(value), "rates": n(rates), "leases": leases, "fall": IF_FALLS, "points": IF_RATES })
}

/// Your building loans and the portfolio facility due within so many months, soonest first, with the loan a maturity
/// today would sign. A mezzanine loan never renews: it is repaid from your cash or it defaults (playerloans.rs service_mezz).
fn loans_due(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, within: f64) -> Value {
    let by = s.month.0 + within;
    let mut snap = lots::TownSnap::new(s, p);
    let mut dv = streetmonth::DeskViews::new(p);
    let mut out: Vec<(f64, Value)> = Vec::new();
    let row = |bbl: &str, address: &str, l: String, bal: f64, rate: f64, floats: bool, due: f64, file: bool| json!({ "bbl": bbl, "floating": floats, "address": address, "lender": l, "balance": n(bal), "ratePct": n(rate), "dueM": n(due), "workout": file });
    let renewal = |lender: &str, (rate, floats, term): (f64, bool, f64), most: f64, fee: f64, covers: bool, pays: bool, short: f64|
        json!({ "lender": lender, "ratePct": n(rate), "floating": floats, "termM": n(term), "most": n(most), "fee": n(fee), "covers": covers, "feePaid": pays, "short": n(max(0.0, short)) });
    let floats = |l: &Loan| l.floating.unwrap_or(l.product == "float");
    let held: Vec<Holding> = s.holdings.0.iter().map(|(_, h)| h.clone()).collect();
    for h in held {
        let senior = h.loan.val().filter(|l| l.balance.0 > 0.0 && l.maturityM.0 <= by).cloned();
        let junior = h.mezz.as_ref().and_then(|m| m.val()).filter(|l| l.balance.0 > 0.0 && l.maturityM.0 <= by).cloned();
        if senior.is_none() && junior.is_none() { continue; }
        let Some(rec) = lots::resolve_rec(p, s, &mut snap, &h.bbl) else { continue };
        // one file a building, on the first loan or on the mezzanine
        let file = s.workouts.as_ref().and_then(|w| w.get(&h.bbl)).map(|w| w.junior == Some(true));
        if let Some(l) = senior {
            let bal = l.balance.0;
            let mut o = row(&h.bbl, &rec.address, playerloans::loan_lender(&l), bal, l.ratePct.0, floats(&l), l.maturityM.0, file == Some(false));
            if file != Some(false) {
                let lad = balloon::balloon_ladder(s, &mut dv, p, &mut snap, &h, &rec, bal);
                let covers = lad.principal >= bal;
                // (what your cash and credit line must find: the fee, and what the new loan leaves of the old one)
                let wire = if covers { lad.fee } else { bal + lad.fee - lad.principal };
                let pays = lad.principal >= bal + lad.fee || lad.write >= bal + lad.fee || credit::fundable_on(s, &mut dv, p, &mut snap, true, &h.bbl) >= wire;
                o["renew"] = if lad.principal > 0.0 { renewal(lad.product.lender, (lad.rate_pct, lad.product.floating, lad.product.term_m), lad.principal, lad.fee, covers, pays, if covers { 0.0 } else { wire }) } else { Value::Null };
                o["ifs"] = renewal_ifs(s, &mut dv, p, &mut snap, &h, &rec, bal, l.maturityM.0);
                if lad.write > bal { o["renew"]["cashOut"] = n(lad.write - bal); }
                // (a rate over the limit you set is left to you: it does not renew by itself)
                if let Some((jump, limit)) = balloon::over_roll_limit(s, &l, &lad) { o["overLimit"] = json!({ "jumpBp": n(jump), "limitBp": n(limit) }); }
                if !covers { if let Some((owed, worth)) = playerloans::over_worth(s, &mut dv, &rec, &h) { o["overWorth"] = json!({ "owed": n(owed), "worth": n(worth) }); } }
            }
            out.push((l.maturityM.0, o));
        }
        if let Some(l) = junior {
            let mut o = row(&h.bbl, &rec.address, playerloans::loan_lender(&l), l.balance.0, l.ratePct.0, floats(&l), l.maturityM.0, file == Some(true));
            o["mezzPaid"] = json!(credit::fundable_on(s, &mut dv, p, &mut snap, true, &h.bbl) >= l.balance.0);
            out.push((l.maturityM.0, o));
        }
    }
    if let Some(f) = s.facility.clone().filter(|f| f.balance.0 > 0.0 && f.maturityM.0 <= by) {
        let bal = f.balance.0;
        let mut o = row("", "Portfolio facility", f.lender.clone(), bal, f.ratePct.0, f.floating == Some(true), f.maturityM.0, f.accelM.is_some());
        if f.accelM.is_none() {
            let (best, _) = facility::renewal_market(s, &mut dv, p, &mut snap);
            o["renew"] = if let Some((q, rolled, wire)) = best.as_ref().filter(|b| b.0.base > 0.0) {
                let pays = *wire <= 0.0 || credit::fundable_now(s, &mut dv, p, &mut snap, true) >= *wire;
                let covers = q.base >= bal;
                renewal(q.lender, (q.rate_pct, q.floating, q.term_m), q.base, q.closing_fees(*rolled), covers, pays, if covers { 0.0 } else { *wire })
            } else { Value::Null };
            if let Some((jump, limit)) = best.as_ref().and_then(|b| facility::over_roll_limit(s, &b.0)) { o["overLimit"] = json!({ "jumpBp": n(jump), "limitBp": n(limit) }); }
        }
        out.push((f.maturityM.0, o));
    }
    out.sort_by(|a, b| a.0.total_cmp(&b.0));
    Value::Array(out.into_iter().map(|x| x.1).collect())
}
