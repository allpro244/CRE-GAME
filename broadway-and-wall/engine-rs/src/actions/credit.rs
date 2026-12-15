//! THE MONEY SCREENS' SMALL READS: the line, the facility's pool, the desks' pricing and condition, the sponsor's
//! record and the private book, answered as TypeScript answers them and nothing moved (credit.ts fundableNow,
//! lineCovenant, lineLender; facility.ts allocatedAmount, pledged, releaseCost; pricing.ts appetiteAdvance,
//! costFloor, lossClassOf; amortize.ts recastPayment; privateCredit.ts privateBookFace; workout.ts deskCondition;
//! sponsor.ts sponsorStanding; loanbook.ts cityLoanBook). An object TypeScript is handed (a lender, a desk's prices, a loan) is asked here by
//! its place in the state: a lender by name, a desk's prices by its key in econ.deskPx, a loan by its deed.

use serde_json::{json, Value};
use crate::jsnum::min;
use crate::month::{credit, lots, pricing, streetmonth::DeskViews, tables as T};
use crate::state::types::GameState;
use super::Outcome;

fn arg_str(a: &[Value], i: usize) -> &str { a.get(i).and_then(Value::as_str).unwrap_or("") }
fn arg_num(a: &[Value], i: usize) -> f64 { a.get(i).and_then(Value::as_f64).unwrap_or(f64::NAN) }

/// A read with the town's views: the parcel table, the desks' views and the lots resolved.
fn with_town<R>(s: &mut GameState, f: impl FnOnce(&mut GameState, &mut DeskViews, &crate::state::JsMap<crate::state::types::ParcelRecord>, &mut lots::TownSnap) -> R) -> R {
    lots::with_parcels(|p| {
        let mut dv = DeskViews::new(p);
        let mut snap = lots::TownSnap::new(s, p);
        f(s, &mut dv, p, &mut snap)
    })
}

/// loanbook.ts cityLoanBook: every loan in town as its desk holds it — yours (each deed's senior and mezz, the
/// facility, the construction loans, the line), the firms' mortgages on the record, the private owners', the firms'
/// lines and the street's construction paper. Read off each record's own JSON, field by field as TypeScript reads
/// it, the maps walked in the state's own order.
fn city_loan_book(s: &GameState, p: &crate::state::JsMap<crate::state::types::ParcelRecord>) -> Value {
    let st = serde_json::to_value(s).unwrap();
    let g = |v: &Value, k: &str| -> Option<Value> { v.get(k).filter(|x| !x.is_null()).cloned() };
    let n = |v: &Value, k: &str| -> Option<f64> { v.get(k).and_then(Value::as_f64) };
    let n0 = |v: &Value, k: &str| -> f64 { v.get(k).and_then(Value::as_f64).unwrap_or(0.0) };
    let sx = |v: &Value, k: &str| -> Option<String> { v.get(k).and_then(Value::as_str).map(String::from) };
    let truthy = |v: Option<&Value>| match v { None | Some(Value::Null) | Some(Value::Bool(false)) => false, Some(Value::Number(x)) => x.as_f64().is_some_and(|f| f != 0.0 && !f.is_nan()), Some(Value::String(x)) => !x.is_empty(), _ => true };
    let mut snap = lots::TownSnap::new(s, p);
    let mut klass_of = |bbl: &str| -> Option<String> { lots::resolve_rec(p, s, &mut snap, bbl).map(|r| r.class.as_str().to_string()) };
    let mut out: Vec<Value> = Vec::new();
    let mut push = |pairs: Vec<(&str, Option<Value>)>| {
        let mut o = serde_json::Map::new();
        for (k, v) in pairs { if let Some(v) = v { o.insert(k.into(), v); } }
        out.push(Value::Object(o));
    };
    let some = |x: Value| Some(x);
    let empty = serde_json::Map::new();
    let obj = |v: Option<&Value>| v.and_then(Value::as_object).cloned().unwrap_or_else(|| empty.clone());
    // --- yours
    let workouts = obj(st.get("workouts"));
    for h in s.holdings.0.iter().map(|(_, h)| serde_json::to_value(h).unwrap()) {
        let bbl = sx(&h, "bbl").unwrap_or_default();
        let w = workouts.get(&bbl).filter(|x| !x.is_null()).cloned();
        if let Some(loan) = g(&h, "loan").filter(|l| n0(l, "balance") > 0.0) {
            let holder = sx(&loan, "holder").or_else(|| sx(&loan, "product").and_then(|id| crate::month::quote::product_by_id(&id)).map(|pr| pr.lender.to_string()));
            if let Some(holder) = holder {
                let defaulted = w.as_ref().is_some_and(|w| sx(w, "stage").as_deref() == Some("foreclosure") || sx(w, "cause").as_deref() == Some("arrears")) || n0(&loan, "arrearsMs") >= 1.0;
                let status = if defaulted { "default" } else if truthy(loan.get("sweep")) || w.is_some() { "watch" } else { "current" };
                let prod = sx(&loan, "product").unwrap_or_default();
                let cls = if prod == "land" || prod == "tideLand" { "land" } else if prod == "cordage" { "junior" } else { "income" };
                push(vec![("holder", some(json!(holder))), ("borrower", some(json!("player"))), ("kind", some(json!("senior"))), ("balance", g(&loan, "balance")),
                    ("status", some(json!(status))), ("bbl", some(json!(bbl))), ("klass", klass_of(&bbl).map(|k| json!(k))), ("cls", some(json!(cls))),
                    ("ratePct", g(&loan, "ratePct")), ("originM", g(&loan, "originM")), ("name", some(json!("You"))), ("maturityM", g(&loan, "maturityM"))]);
            }
        }
        if let Some(mz) = g(&h, "mezz").filter(|l| n0(l, "balance") > 0.0) {
            let has_loan = g(&h, "loan").is_some();
            let status = if n0(&mz, "arrearsMs") >= 1.0 || (w.is_some() && !has_loan) { "default" } else if w.is_some() { "watch" } else { "current" };
            push(vec![("holder", some(json!(sx(&mz, "holder").unwrap_or_else(|| "Cordage Debt Partners".into())))), ("borrower", some(json!("player"))), ("kind", some(json!("mezz"))),
                ("balance", g(&mz, "balance")), ("status", some(json!(status))), ("bbl", some(json!(bbl))), ("klass", klass_of(&bbl).map(|k| json!(k))), ("cls", some(json!("junior"))),
                ("ratePct", g(&mz, "ratePct")), ("name", some(json!("You"))), ("maturityM", g(&mz, "maturityM"))]);
        }
    }
    if let Some(f) = g(&st, "facility").filter(|f| n0(f, "balance") > 0.0) {
        let status = if n0(&f, "arrearsMs") >= 1.0 { "default" } else if truthy(f.get("sweep")) { "watch" } else { "current" };
        push(vec![("holder", g(&f, "lender")), ("borrower", some(json!("player"))), ("kind", some(json!("facility"))), ("balance", g(&f, "balance")),
            ("status", some(json!(status))), ("cls", some(json!("income"))), ("ratePct", g(&f, "ratePct")), ("name", some(json!("You"))), ("maturityM", g(&f, "maturityM"))]);
    }
    for d in s.developments.0.iter().map(|(_, d)| serde_json::to_value(d).unwrap()) {
        if !(n0(&d, "loanBalance") > 0.0) { continue; }
        push(vec![("holder", some(json!(sx(&d, "lender").unwrap_or_else(|| T::CONSTRUCTION_LENDER.into())))), ("borrower", some(json!("player"))), ("kind", some(json!("construction"))),
            ("balance", g(&d, "loanBalance")), ("status", some(json!("current"))), ("bbl", g(&d, "bbl")), ("klass", some(json!("construction"))), ("cls", some(json!("construction"))),
            ("ratePct", g(&d, "ratePct")), ("name", some(json!("You")))]);
    }
    if let Some(line) = pricing::line_lender(s).map(|l| l.name.clone()) {
        if s.loc.balance.0 > 0.0 { push(vec![("holder", some(json!(line))), ("borrower", some(json!("player"))), ("kind", some(json!("line"))), ("balance", some(json!(s.loc.balance.0))),
            ("status", some(json!("current"))), ("cls", some(json!("income"))), ("name", some(json!("You")))]); }
    }
    // --- the street
    let firm_name = |id: &str| s.rivals.iter().rev().find(|r| r.id == id).map(|r| json!(r.name));
    for x in s.cityLoans.as_ref().map_or_else(Vec::new, |m| m.0.iter().map(|(_, x)| serde_json::to_value(x).unwrap()).collect()) {
        if !(n0(&x, "balance") > 0.0) || truthy(x.get("heldBy")) { continue; }
        let status = match sx(&x, "status").as_deref() { Some("workout") => "default", Some("watch") => "watch", _ => "current" };
        let kl = sx(&x, "klass");
        let cls = if kl.as_deref() == Some("land") { "land" } else if sx(&x, "product").as_deref() == Some("cordage") { "junior" } else { "income" };
        let rate = match (n(&x, "spread"), truthy(x.get("cap"))) { (Some(sp), true) => Some(json!(crate::month::economy::short_index_of(&s.econ) + sp)), _ => g(&x, "ratePct") };
        let ob = sx(&x, "obligorId").unwrap_or_default();
        push(vec![("holder", g(&x, "lender")), ("borrower", some(json!(ob))), ("kind", some(json!("senior"))), ("balance", some(json!(n0(&x, "balance") * n(&x, "share").unwrap_or(1.0)))),
            ("status", some(json!(status))), ("bbl", g(&x, "bbl")), ("klass", g(&x, "klass")), ("cls", some(json!(cls))), ("ratePct", rate), ("originM", g(&x, "originM")),
            ("name", firm_name(&ob)), ("maturityM", g(&x, "maturityM"))]);
    }
    for x in s.streetLoans.as_ref().map_or_else(Vec::new, |m| m.0.iter().map(|(_, x)| serde_json::to_value(x).unwrap()).collect()) {
        if !(n0(&x, "balance") > 0.0) { continue; }
        let kl = sx(&x, "klass");
        let cls = if kl.as_deref() == Some("land") { "land" } else if sx(&x, "product").as_deref() == Some("cordage") { "junior" } else { "income" };
        push(vec![("holder", g(&x, "lender")), ("borrower", some(json!(format!("h:{}", sx(&x, "holderId").unwrap_or_default())))), ("kind", some(json!("senior"))),
            ("balance", some(json!(n0(&x, "balance") * n(&x, "share").unwrap_or(1.0)))), ("status", g(&x, "status")), ("bbl", g(&x, "bbl")), ("klass", g(&x, "klass")),
            ("cls", some(json!(cls))), ("ratePct", g(&x, "ratePct")), ("originM", g(&x, "originM")), ("name", g(&x, "holder")), ("maturityM", g(&x, "maturityM"))]);
    }
    for r in &s.rivals {
        let bal = r.lineBal.map_or(0.0, |v| v.0);
        let Some(bank) = r.lineBank.as_ref().filter(|b| !b.is_empty()) else { continue };
        if r.failedM.is_some() || !(bal > 0.0) { continue; }
        let sm = r.stressMs.map_or(0.0, |v| v.0);
        push(vec![("holder", some(json!(bank))), ("borrower", some(json!(r.id))), ("kind", some(json!("line"))), ("balance", some(json!(bal))),
            ("status", some(json!(if sm >= 3.0 { "default" } else if sm > 0.0 { "watch" } else { "current" }))), ("cls", some(json!("income"))), ("name", some(json!(r.name)))]);
    }
    for j in st.get("cityJobs").and_then(Value::as_array).cloned().unwrap_or_default() {
        let firm = sx(&j, "firmId").filter(|x| !x.is_empty());
        let merchant = g(&j, "merchant");
        if firm.is_none() {
            if let Some(mc) = merchant.filter(|m| truthy(m.get("lender")) && n0(m, "loan") > 0.0) {
                let who = sx(&j, "builderId").or_else(|| sx(&j, "bbl")).unwrap_or_default();
                push(vec![("holder", g(&mc, "lender")), ("borrower", some(json!(format!("mb:{who}")))), ("kind", some(json!("construction"))), ("balance", g(&mc, "loan")),
                    ("status", some(json!(if truthy(j.get("orphaned")) { "default" } else { "current" }))), ("bbl", g(&j, "bbl")), ("klass", some(json!("construction"))),
                    ("cls", some(json!("construction"))), ("name", some(json!("a merchant builder")))]);
                continue;
            }
        }
        let Some(fid) = firm else { continue };
        if !(n0(&j, "debt") > 0.0) { continue; }
        let status = if truthy(j.get("orphaned")) { "default" } else if g(&j, "repudiatedM").is_some() { "watch" } else { "current" };
        push(vec![("holder", some(json!(sx(&j, "lender").unwrap_or_else(|| T::CONSTRUCTION_LENDER.into())))), ("borrower", some(json!(fid))), ("kind", some(json!("construction"))),
            ("balance", some(json!(n0(&j, "debt")))), ("status", some(json!(status))), ("bbl", g(&j, "bbl")), ("klass", some(json!("construction"))), ("cls", some(json!("construction"))),
            ("ratePct", g(&j, "ratePct")), ("name", firm_name(&fid))]);
    }
    Value::Array(out)
}

fn read(name: &str, s: &mut GameState, a: &[Value]) -> Option<Value> {
    Some(match name {
        // fundableNow(s, parcels, { allowLoc }) — the line counts unless told not to
        "fundableNow" => { let allow = a.first().and_then(|o| o.get("allowLoc")).and_then(Value::as_bool).unwrap_or(true);
            json!(with_town(s, |s, dv, p, snap| credit::fundable_now(s, dv, p, snap, allow))) }
        "lineCovenant" => {
            let z = with_town(s, |s, dv, p, snap| credit::line_sizing(s, dv, p, snap));
            let total = z.debt + s.loc.balance.0;
            json!({
                "gav": z.gav, "debt": z.debt, "lev": credit::LOC_LTV, "cut": z.cut, "limit": z.limit, "binding": z.binding,
                "sizes": z.sizes.map(|(room, serviceable, floor, floor_share)| json!({ "room": room, "serviceable": serviceable, "floor": floor, "floorShare": floor_share })),
                // JSON has no Infinity: TypeScript's reads as null on the way out, as here
                "leverage": if z.gav > 0.0 { json!(total / z.gav) } else if total > 0.0 { Value::Null } else { json!(0.0) },
            })
        }
        "lineLender" => match pricing::line_lender(s) { Some(l) => serde_json::to_value(l).unwrap(), None => Value::Null },
        "allocatedAmount" => { let b = arg_str(a, 0).to_string(); json!(with_town(s, |s, dv, p, snap| crate::month::refi::allocated_amount(s, dv, p, snap, &b))) }
        "releaseCost" => { let b = arg_str(a, 0).to_string(); json!(with_town(s, |s, dv, p, snap| crate::month::refi::release_cost(s, dv, p, snap, &b))) }
        "pledged" => json!(s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|b| b == arg_str(a, 0)))),
        "appetiteAdvance" => json!(min(1.02, 0.55 + 0.45 * arg_num(a, 0))),
        // costFloor(px, cls, el?): the desk's prices by its key in econ.deskPx
        "costFloor" => match s.econ.deskPx.as_ref().and_then(|m| m.get(arg_str(a, 0))) {
            Some(px) => json!(pricing::cost_floor(px, arg_str(a, 1), a.get(2).and_then(Value::as_f64))),
            None => Value::Null,
        },
        // lossClassOf(p): p as { id, mezz?, bridge? }
        "lossClassOf" => {
            let p = a.first().cloned().unwrap_or(Value::Null);
            let id = p.get("id").and_then(Value::as_str).unwrap_or("");
            let truthy = |k: &str| p.get(k).is_some_and(|v| !matches!(v, Value::Null | Value::Bool(false)) && v.as_f64() != Some(0.0) && v.as_str() != Some(""));
            json!(if id == "land" || id == "tideLand" { "land" } else if truthy("mezz") || truthy("bridge") || id == "cordage" || id == "private" { "junior" } else { "income" })
        }
        // recastPayment(loan, month): the deed's loan, worked on a copy (the screens recast a what-if)
        "recastPayment" => match s.holdings.get(arg_str(a, 0)).and_then(|h| h.loan.val()).cloned() {
            Some(mut l) => json!(crate::month::signing::recast_payment(&mut l, arg_num(a, 1))),
            None => Value::Null,
        },
        "cityLoanBook" => lots::with_parcels(|p| city_loan_book(s, p)),
        "privateBookFace" => json!(crate::month::privatecredit::private_book_face(s)),
        // deskCondition(l): the lender by name
        "deskCondition" => match s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == arg_str(a, 0)) {
            Some(l) => { let (healthy, stretched) = crate::month::workout::desk_condition(l); json!({ "healthy": healthy, "stretched": stretched }) }
            None => Value::Null,
        },
        "sponsorStanding" => {
            let st = pricing::sponsor_standing(s);
            let m = st.mark;
            let label = if m < 0.25 { "clean" } else if m < 0.8 { "a mark on the record" } else if m < 1.6 { "watch-listed" } else if m < 3.0 { "shut out of institutional money" } else { "untouchable" };
            json!({ "mark": m, "spreadAdd": st.spread_add, "advanceCut": st.advance_cut, "institutional": st.institutional, "label": label })
        }
        _ => return None,
    })
}

/// The reads here, as an action answers: the value, nothing moved.
pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    read(name, s, a).map(|v| Outcome { ret: Some(v), ..Outcome::ok() })
}
