//! loanbook.ts `cityLoanBook(s, parcels)` as the interface reads it (the bank profile, Markets' money strip and a
//! market's credit): every named loan in town, whole, each with its borrower, kind, deed, the collateral's class
//! and its name. lenders.rs and ledgerbook.rs keep their own reduced projections of the same walk for the month;
//! this one builds the full `BookLoan` and changes nothing.
use serde::Serialize;
use serde_json::{Map, Value};
use crate::month::lots::{self, TownSnap};
use crate::month::pricing::{line_lender, short_index_of};
use crate::month::rivaldebt;
use crate::month::tables as T;
use crate::state::types::*;
use crate::state::JsMap;
use super::Outcome;

fn n(x: f64) -> Value { serde_json::Number::from_f64(x).map_or(Value::Null, Value::Number) }
fn truthy(x: &Option<String>) -> bool { x.as_deref().is_some_and(|s| !s.is_empty()) }
fn jv(x: &impl Serialize) -> Value { serde_json::to_value(x).unwrap_or(Value::Null) }
/// a field of the source record as JSON hands it (absent stays absent; NaN is null)
fn field(src: &Value, k: &str) -> Option<Value> { src.get(k).cloned() }

struct Row(Map<String, Value>);
impl Row {
    fn new(holder: &str, borrower: &str, kind: &str, balance: f64, status: &str, cls: &str) -> Row {
        let mut m = Map::new();
        m.insert("holder".into(), Value::String(holder.into()));
        m.insert("borrower".into(), Value::String(borrower.into()));
        m.insert("kind".into(), Value::String(kind.into()));
        m.insert("balance".into(), n(balance));
        m.insert("status".into(), Value::String(status.into()));
        m.insert("cls".into(), Value::String(cls.into()));
        Row(m)
    }
    fn put(mut self, k: &str, v: Option<Value>) -> Row { if let Some(v) = v { self.0.insert(k.into(), v); } self }
    fn s(self, k: &str, v: Option<String>) -> Row { self.put(k, v.map(Value::String)) }
}

fn cls_of(klass: &str, product: Option<&str>) -> &'static str {
    if klass == "land" { "land" } else if product == Some("cordage") { "junior" } else { "income" }
}

/// loanbook.ts cityLoanBook(s, parcels)
pub fn city_loan_book(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> Value {
    let mut out: Vec<Row> = Vec::new();
    let mut klass_of = |bbl: &str| -> Option<String> {
        lots::resolve_rec(p, s, snap, bbl).map(|r| if r.class == AssetClass::Land { "land".to_string() } else { r.class.as_str().to_string() })
    };

    // yours
    for (_, h) in s.holdings.0.iter() {
        let w = s.workouts.as_ref().and_then(|ws| ws.get(&h.bbl));
        let loan = h.loan.val();
        if let Some(ln) = loan.filter(|ln| ln.balance.0 > 0.0) {
            let holder = ln.holder.clone().or_else(|| T::get(T::PRODUCT_LENDER, &ln.product).map(|x| x.to_string()));
            if let Some(holder) = holder.filter(|x| !x.is_empty()) {
                let defaulted = w.is_some_and(|w| w.stage.as_str() == "foreclosure" || w.cause.as_str() == "arrears") || ln.arrearsMs.map_or(0.0, |v| v.0) >= 1.0;
                let status = if defaulted { "default" } else if ln.sweep || w.is_some() { "watch" } else { "current" };
                let pr = ln.product.as_str();
                let cls = if pr == "land" || pr == "tideLand" { "land" } else if pr == "cordage" { "junior" } else { "income" };
                let src = jv(ln);
                out.push(Row::new(&holder, "player", "senior", rivaldebt::kept(ln.balance.0, ln.share), status, cls)
                    .put("owed", ln.share.map(|_| n(ln.balance.0))).s("bbl", Some(h.bbl.clone())).s("klass", klass_of(&h.bbl))
                    .put("ratePct", field(&src, "ratePct")).put("originM", field(&src, "originM"))
                    .s("name", Some("You".into())).put("maturityM", field(&src, "maturityM")));
            }
        }
        if let Some(mz) = h.mezz.as_ref().and_then(|m| m.val()).filter(|m| m.balance.0 > 0.0) {
            let status = if mz.arrearsMs.map_or(0.0, |v| v.0) >= 1.0 || (w.is_some() && loan.is_none()) { "default" } else if w.is_some() { "watch" } else { "current" };
            let src = jv(mz);
            out.push(Row::new(&mz.holder.clone().unwrap_or_else(|| "Cordage Debt Partners".into()), "player", "mezz", mz.balance.0, status, "junior")
                .s("bbl", Some(h.bbl.clone())).s("klass", klass_of(&h.bbl))
                .put("ratePct", field(&src, "ratePct")).s("name", Some("You".into())).put("maturityM", field(&src, "maturityM")));
        }
    }
    if let Some(fc) = s.facility.as_ref().filter(|f| f.balance.0 > 0.0) {
        let status = if fc.arrearsMs.map_or(0.0, |v| v.0) >= 1.0 { "default" } else if fc.sweep == Some(true) { "watch" } else { "current" };
        let src = jv(fc);
        out.push(Row::new(&fc.lender, "player", "facility", fc.balance.0, status, "income")
            .put("ratePct", field(&src, "ratePct")).s("name", Some("You".into())).put("maturityM", field(&src, "maturityM")));
    }
    for (_, d) in s.developments.0.iter() {
        if !(d.loanBalance.0 > 0.0) { continue; }
        let src = jv(d);
        out.push(Row::new(&d.lender.clone().unwrap_or_else(|| T::CONSTRUCTION_LENDER.into()), "player", "construction", rivaldebt::kept(d.loanBalance.0, d.share), "current", "construction")
            .put("owed", d.share.map(|_| n(d.loanBalance.0))).s("bbl", Some(d.bbl.clone())).s("klass", Some("construction".into()))
            .put("ratePct", field(&src, "ratePct")).s("name", Some("You".into())));
    }
    if let Some(line) = line_lender(s).map(|l| l.name.clone()).filter(|n| !n.is_empty()) {
        if s.loc.balance.0 > 0.0 { out.push(Row::new(&line, "player", "line", s.loc.balance.0, "current", "income").s("name", Some("You".into()))); }
    }

    // the street
    let firm_name = |id: &str| -> Option<String> { s.rivals.iter().rev().find(|r| r.id == id).map(|r| r.name.clone()) };
    if let Some(cl) = &s.cityLoans {
        for (_, x) in cl.0.iter() {
            if !(x.balance.0 > 0.0) || truthy(&x.heldBy) { continue; }
            let status = match x.status.as_str() { "workout" => "default", "watch" => "watch", _ => "current" };
            let src = jv(x);
            let rate = match (x.spread, &x.cap) { (Some(sp), Some(_)) => Some(n(short_index_of(&s.econ) + sp.0)), _ => field(&src, "ratePct") };
            out.push(Row::new(&x.lender, &x.obligorId, "senior", x.balance.0 * x.share.map_or(1.0, |v| v.0), status, cls_of(&x.klass, x.product.as_deref()))
                .s("bbl", Some(x.bbl.clone())).s("klass", Some(x.klass.clone())).put("ratePct", rate).put("originM", field(&src, "originM"))
                .s("name", firm_name(&x.obligorId)).put("maturityM", field(&src, "maturityM")));
        }
    }
    if let Some(sl) = &s.streetLoans {
        for (_, x) in sl.0.iter() {
            if !(x.balance.0 > 0.0) { continue; }
            let src = jv(x);
            out.push(Row::new(&x.lender, &format!("h:{}", x.holderId), "senior", x.balance.0 * x.share.map_or(1.0, |v| v.0), x.status.as_str(), cls_of(&x.klass, Some(&x.product)))
                .s("bbl", Some(x.bbl.clone())).s("klass", Some(x.klass.clone())).put("ratePct", field(&src, "ratePct")).put("originM", field(&src, "originM"))
                .s("name", Some(x.holder.clone())).put("maturityM", field(&src, "maturityM")));
        }
    }
    for (bbl, seller, lender, second, balance) in crate::month::portfolios::owed_till_sold(s) {
        let klass = klass_of(bbl);
        let cls = if second { "junior" } else { cls_of(klass.as_deref().unwrap_or(""), None) };
        out.push(Row::new(lender, "h:trust", if second { "mezz" } else { "senior" }, balance, "current", cls)
            .s("bbl", Some(bbl.to_string())).s("klass", klass).s("name", Some(seller.into())));
    }
    for r in &s.rivals {
        let lb = r.lineBal.map_or(0.0, |v| v.0);
        if r.failedM.is_some() || !(lb > 0.0) || !truthy(&r.lineBank) { continue; }
        let sm = r.stressMs.map_or(0.0, |v| v.0);
        let status = if sm >= 3.0 { "default" } else if sm > 0.0 { "watch" } else { "current" };
        out.push(Row::new(r.lineBank.as_deref().unwrap(), &r.id, "line", lb, status, "income").s("name", Some(r.name.clone())));
    }
    for j in s.cityJobs.as_deref().unwrap_or(&[]) {
        let src = jv(j);
        if !truthy(&j.firmId) {
            if let Some(m) = j.merchant.as_ref().filter(|m| truthy(&m.lender) && m.loan.0 > 0.0) {
                let who = src.get("builderId").and_then(|v| v.as_str()).map(|x| x.to_string()).unwrap_or_else(|| j.bbl.clone());
                out.push(Row::new(m.lender.as_deref().unwrap(), &format!("mb:{who}"), "construction", m.loan.0, if j.orphaned == Some(true) { "default" } else { "current" }, "construction")
                    .s("bbl", Some(j.bbl.clone())).s("klass", Some("construction".into())).s("name", Some("a merchant builder".into())));
                continue;
            }
        }
        let debt = j.debt.map_or(0.0, |v| v.0);
        if !truthy(&j.firmId) || !(debt > 0.0) { continue; }
        let firm = j.firmId.clone().unwrap();
        let status = if j.orphaned == Some(true) { "default" } else if j.repudiatedM.is_some() { "watch" } else { "current" };
        out.push(Row::new(&j.lender.clone().unwrap_or_else(|| T::CONSTRUCTION_LENDER.into()), &firm, "construction", rivaldebt::kept(debt, j.share), status, "construction")
            .s("bbl", Some(j.bbl.clone())).s("klass", Some("construction".into())).put("ratePct", field(&src, "ratePct")).s("name", firm_name(&firm)));
    }
    Value::Array(out.into_iter().map(|r| Value::Object(r.0)).collect())
}

/// The reads this module answers; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, _args: &[Value]) -> Option<Outcome> {
    Some(match name {
        "cityLoanBook" => {
            let v = lots::with_parcels(|p| { let mut snap = TownSnap::new(s, p); city_loan_book(s, p, &mut snap) });
            Outcome { ret: Some(v), ..Default::default() }
        }
        _ => return None,
    })
}
