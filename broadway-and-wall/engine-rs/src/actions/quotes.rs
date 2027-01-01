//! The debt desks' read-only quotes the screens call (phase 4): each returns the object TypeScript returns, and
//! leaves the state as it was. The refinance card (debt.ts `refiQuotes`, every sheet's quote with its words and
//! why it is or is not on offer) and its advice line (`deskAdvice`).
use serde_json::{json, Map, Value};
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::JsMap;
use crate::month::{balloon, credit, liquid, lots, networth, playerquote as pq, quote as qt, refi, streetmonth};
use crate::month::demand::money;
use crate::month::tables as T;

fn fx(x: f64, d: u32) -> String { crate::fmt::to_fixed(x, d) }
fn card(id: &str) -> Map<String, Value> {
    let raw = T::PRODUCT_CARD.iter().find(|x| x.0 == id).map_or("{}", |x| x.1);
    serde_json::from_str::<Value>(raw).ok().and_then(|v| v.as_object().cloned()).unwrap_or_default()
}
fn put(m: &mut Map<String, Value>, k: &str, v: Value) { m.insert(k.to_string(), v); }
fn put_opt(m: &mut Map<String, Value>, k: &str, v: Option<Value>) { if let Some(v) = v { m.insert(k.to_string(), v); } }
/// a number as JSON would print it (NaN and infinities as null)
fn n(x: f64) -> Value { serde_json::Number::from_f64(x).map_or(Value::Null, Value::Number) }

/// debt.ts refiQuotes: {quotes, value, payoff}
pub fn refi_quotes(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str) -> Value {
    let empty = || json!({ "quotes": [], "value": 0, "payoff": 0 });
    let Some(h) = s.holdings.get(bbl).cloned() else { return empty() };
    let Some(rec) = lots::resolve_rec(p, s, snap, bbl) else { return empty() };
    let coll = balloon::debt_collateral(s, dv, p, snap, &h, &rec);
    let (hair, hair_why) = balloon::collateral_haircut_why(&h.tenants, s.month.0, &s.econ, &rec);
    let (value, noi, dirt) = (coll.value, coll.noi, coll.vacant_dirt);
    let release = refi::release(s, dv, p, snap, bbl);
    let nw = networth::net_worth(s, dv, p, snap);
    let cond = Some(h.condition.as_str());
    let klass = Some(coll.quote_class.as_str());
    let spec = rec.buildSpec.map(|v| v.0);
    let read = qt::Reading { condition: cond, cheap: balloon::cheap(&rec), kept: hair };
    let held = credit::fundable_on(s, dv, p, snap, true, bbl);
    let owed = crate::month::playerloans::owed_on(s, &h);
    let old = owed.as_ref().map(|o| (o.0.as_str(), o.1, o.2));
    let mut quotes = Vec::new();
    for pr in qt::products() {
        let basis = match coll.cost_cap { Some(cap) if qt::loss_class_of(&pr) != "junior" => min(coll.value, cap), _ => coll.value };
        let raw = pq::quote_over(s, &pr, basis, noi, klass, coll.stab, cond, Some(nw), Some(coll.value), old);
        // (under the least it lends, it lends nothing)
        let sheet_pct = raw.rate_pct;
        let sized = Some(round(raw.principal * hair)).filter(|x| *x >= balloon::least_loan(s, &pr)).unwrap_or(0.0);
        let purse = Some(refi::purse(s, &h, release.map_or(0.0, |r| r.total()), held, &pr, sized, f64::INFINITY));
        let (principal, cash_short) = liquid::writes(&s.econ, &pr, sized, sheet_pct, purse);
        let principal = if principal >= balloon::least_loan(s, &pr) { principal } else { 0.0 };
        let mut rate = sheet_pct;
        if principal > 0.0 { rate = crate::month::buy::player_rate(s, &pr, sheet_pct, principal, basis, noi, read, klass, coll.stab, Some(nw), purse, Some(coll.value), old).0; }
        let noop = if principal > 0.0 { refi::no_op_refi_why(s, &h, release.is_some(), &pr, principal, rate) } else { None };
        let amortises = pr.amort_years > 0.0 && pr.io_m < pr.term_m;
        let ds_io = principal * rate / 100.0;
        let ds = if amortises { qt::monthly_payment(max(1.0, principal), rate, pr.amort_years) * 12.0 } else { ds_io };
        let hold_capped = raw.hold_capped == Some(true);
        let guar = raw.guarantor_constrained == Some(true);
        let stab_c = raw.stab_constrained == Some(true);
        let model_c = raw.model_constrained == Some(true);
        let binding = if principal < sized { "cash left after closing" } else { crate::month::bestloan::binding_word(&raw) };
        let binding_why = {
            let mut parts: Vec<String> = Vec::new();
            let on_advance = !hold_capped && !stab_c && !raw.dy_constrained && !raw.dscr_constrained && !guar;
            if guar { if let Some(w) = raw.guarantor_why.as_ref().filter(|w| !w.is_empty()) { parts.push(w.clone()); } }
            if model_c && !guar && !hold_capped {
                parts.push(format!("{} risk model sizes to {}% LTV on this income, under its {}% limit and {}x DSCR test",
                    crate::month::takeprivate::poss(&pr.lender), crate::fmt::number_to_string(round((if value > 0.0 { principal / value } else { 0.0 }) * 100.0)),
                    crate::fmt::number_to_string(round((pr.max_ltv - 0.03) * 100.0)), fx(pr.min_dscr, 2)));
            }
            if on_advance { if let Some(w) = raw.advance_why.as_ref().filter(|w| !w.is_empty()) { parts.push(w.clone()); } }
            if hair < 0.995 && raw.principal > 0.0 {
                parts.push(format!("{}% less{}", crate::fmt::number_to_string(round((1.0 - hair) * 100.0)),
                    hair_why.as_ref().filter(|w| !w.is_empty()).map_or(" for the in-place leases".into(), |w| format!(" because {w}"))));
            }
            if parts.is_empty() { None } else { Some(parts.join("; ")) }
        };
        let closed = pq::closed_why(s, &pr);
        let open = closed.is_none();
        let window = qt::window_open(s, &pr);
        let cond_ok = read.taken(&pr);
        let available = if !open || !window { false } else if !cond_ok { false } else if pr.mezz || noop.is_some() { false }
            else if !qt::on_income(&pr) { dirt } else { !dirt && principal > 0.0 };
        // what the lender lends on comes first: nothing the owner does to this building changes it
        let kinds = !pr.classes.is_empty() && !klass.is_some_and(|k| pr.classes.split(',').any(|c| c == k));
        let why: Option<String> = if pr.mezz { Some("Subordinate to your first mortgage. Place it under Mezzanine loan.".into()) }
        else if !qt::on_income(&pr) && !dirt { Some(if h.groundLeased == Some(true) { "Lends on vacant land only. This site is ground leased." } else { "Lends on vacant land only." }.into()) }
        else if qt::on_income(&pr) && dirt { Some("Lends on income property only. Vacant land needs a land loan.".into()) }
        else if kinds { Some(format!("Lends on {} only.", pr.classes.split(',').map(pq::kind_word).collect::<Vec<_>>().join(", "))) }
        else if !open { closed }
        else if !window { Some("The CMBS market is shut. No new loans until it reopens.".into()) }
        else if !cond_ok { Some(if pq::build_tier(spec.unwrap_or(0.5)) == "value" { "Does not lend on value-grade construction, whatever its age." } else { "Declined on condition. Renovate first." }.into()) }
        else if let Some(w) = noop.clone() { Some(w) }
        else if let (true, Some(c)) = (principal == 0.0 && raw.room_capped, raw.conc_why.as_ref().filter(|c| !c.is_empty())) { Some(format!("{c}.")) }
        else if principal == 0.0 && raw.none_why == Some("income") && !dirt { Some("NOI does not support a loan.".into()) }
        else if cash_short > 0.0 { Some(liquid::words(&pr, cash_short)) }
        else if pr.min_loan != 0.0 && principal == 0.0 && !dirt {
            let lm = qt::loan_min(s, &pr);
            Some(format!("Loan sizes below {} ${}M minimum.", crate::month::takeprivate::poss(&pr.lender), fx(lm / 1e6, if lm >= 1e6 { 1 } else { 2 })))
        } else if hold_capped {
            Some(format!("{} lends up to ${}M on one building.",
                pr.lender, fx(pq::hold_max_of(s, &pr).unwrap_or(0.0) / 1e6, 0)))
        } else if let Some(c) = raw.conc_why.as_ref().filter(|c| !c.is_empty()) { Some(format!("{c}.")) }
        else if let (Some(w), true) = (hair_why.as_ref().filter(|w| !w.is_empty()), hair < 0.95) { Some(format!("The loan is {}% smaller because {w}.", fx((1.0 - hair) * 100.0, 0))) }
        else if let Some(r) = release {
            Some(if r.unwind { format!("Pledged to your portfolio facility, which needs at least 2 buildings. Closing repays the whole facility ({}) and releases both.", money(r.total())) }
                else { format!("Pledged to your portfolio facility. Release price {}, paid at closing.", money(r.total())) })
        } else { None };
        let c = card(pr.id);
        let g = |k: &str| c.get(k).cloned();
        let mut m = Map::new();
        put(&mut m, "id", json!(pr.id));
        put_opt(&mut m, "label", g("label"));
        put_opt(&mut m, "blurb", g("blurb"));
        put(&mut m, "ratePct", n(rate));
        put(&mut m, "sheetPct", n(sheet_pct));
        put(&mut m, "maxProceeds", n(principal));
        put(&mut m, "ltvAtMax", n(if value > 0.0 { principal / value } else { 0.0 }));
        put(&mut m, "dscrAtMax", n(if ds > 0.0 { noi / ds } else { 0.0 }));
        put(&mut m, "dscrIoAtMax", n(if ds_io > 0.0 { noi / ds_io } else { 0.0 }));
        let over = qt::over_usual(s, &pr, rate, principal, basis, klass);
        put(&mut m, "allInPct", n(crate::month::buy::all_in_of(s, pr.id, rate, &over)));
        put(&mut m, "over", over_json(s, pr.id, &over));
        put(&mut m, "lender", json!(pr.lender));
        put_opt(&mut m, "bridge", g("bridge"));
        put(&mut m, "debtYieldAtMax", n(if principal > 0.0 { noi / principal } else { 0.0 }));
        put_opt(&mut m, "maxLTV", g("maxLTV"));
        put_opt(&mut m, "ltvMaintenance", g("ltvMaintenance"));
        put(&mut m, "advanceLtv", n(raw.stated_ltv.unwrap_or_else(|| pq::stated_ltv(s, &pr, None, None, qt::LossAt::default(), 1.0))));
        put_opt(&mut m, "sheetWhy", raw.sheet_why.clone().map(Value::String));
        put(&mut m, "noiUw", n(noi));
        put_opt(&mut m, "minDSCR", g("minDSCR"));
        let (keeps, test_m) = crate::month::balloon::coverage_kept(s, &pr, cond, principal, rate, noi);
        put(&mut m, "keepsDSCR", n(keeps));
        // (what it asks of a smaller loan: shared/debt.ts coverageKept)
        put(&mut m, "agreedDSCR", n(crate::month::balloon::coverage_kept(s, &pr, cond, 0.0, rate, noi).0));
        put_opt(&mut m, "testM", test_m.map(|x| n(x.0)));
        put(&mut m, "binding", json!(binding));
        put_opt(&mut m, "bindingWhy", binding_why.map(Value::String));
        put_opt(&mut m, "advanceWhy", raw.advance_why.clone().map(Value::String));
        put(&mut m, "advanceToday", n(if value > 0.0 { principal / value } else { 0.0 }));
        put(&mut m, "haircut", n(hair));
        for k in ["ioM", "termM", "amortYears", "points", "recourse", "prepay", "prepayM", "kicker", "floating"] { put_opt(&mut m, k, g(k)); }
        put(&mut m, "capShare", n(crate::month::ratecap::hedge(&s.econ, &pr)));
        put(&mut m, "available", json!(available));
        put_opt(&mut m, "why", why.map(Value::String));
        quotes.push(Value::Object(m));
    }
    let payoff = h.loan.val().map_or(0.0, |l| l.balance.0) + h.mezz.as_ref().and_then(|m| m.val()).map_or(0.0, |m| m.balance.0) + release.map_or(0.0, |r| r.total());
    json!({ "quotes": quotes, "value": n(value), "payoff": n(payoff) })
}

/// What a loan costs a year besides its rate, part by part, in points.
pub fn over_json(s: &GameState, product: &str, o: &qt::Over) -> Value {
    json!({ "fees": n(o.fees), "principal": n(o.principal), "guarantee": n(o.guarantee), "floating": n(crate::month::buy::floating_for(s, product)) })
}

/// debt.ts deskAdvice: the cheapest permanent desk that reaches `need`, and what the bridge's extra money costs.
pub fn desk_advice(quotes: &[Value], need: f64, stabilised: bool) -> Option<String> {
    let f = |q: &Value, k: &str| q.get(k).and_then(|v| v.as_f64()).unwrap_or(f64::NAN);
    let st = |q: &Value, k: &str| q.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
    let bridge = |q: &Value| q.get("bridge").and_then(|v| v.as_bool()).unwrap_or(false);
    let live: Vec<&Value> = quotes.iter().filter(|q| q.get("available").and_then(|v| v.as_bool()).unwrap_or(false) && f(q, "maxProceeds") > 0.0).collect();
    if live.is_empty() { return None; }
    let mut perm: Vec<&Value> = live.iter().copied().filter(|q| !bridge(q)).collect();
    crate::month::firmops::js_sort_by(&mut perm, |a, b| f(a, "allInPct") - f(b, "allInPct"));
    let reach = perm.iter().copied().find(|q| f(q, "maxProceeds") >= need);
    let mut by_most = live.clone();
    crate::month::firmops::js_sort_by(&mut by_most, |a, b| f(b, "maxProceeds") - f(a, "maxProceeds"));
    let most = by_most[0];
    let mut parts: Vec<String> = Vec::new();
    if let Some(r) = reach { parts.push(format!("Cheapest loan that {}: {} at {}% all-in.", if need > 0.0 { "repays the old one" } else { "you can get" }, st(r, "lender"), fx(f(r, "allInPct"), 2))); }
    else if let Some(p0) = perm.first() { parts.push(format!("No permanent loan {}. The cheapest is {} at {}% all-in.", if need > 0.0 { "is large enough to repay the old one" } else { "is on offer" }, st(p0, "lender"), fx(f(p0, "allInPct"), 2))); }
    if let Some(r) = reach {
        if bridge(most) && stabilised && st(most, "id") != st(r, "id") {
            let extra = f(most, "maxProceeds") - f(r, "maxProceeds");
            let term = qt::product_by_id(&st(most, "id")).map_or(36.0, |p| p.term_m);
            parts.push(format!("{} offers {} more, but it is a bridge loan: {} points a year more on the full balance, balloon in {} yr.",
                st(most, "lender"), pq::usd_m(extra), fx(f(most, "allInPct") - f(r, "allInPct"), 2), crate::fmt::number_to_string(round(term / 12.0))));
        }
    }
    if parts.is_empty() { None } else { Some(parts.join(" ")) }
}

/// facility.ts facilityQuotes: every facility desk's card on a pool, best net to you first.
pub fn facility_quotes(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbls: &[String]) -> Value {
    use crate::month::facility as fy;
    let qs = crate::month::poolquote::facility_quotes(s, dv, p, snap, bbls);
    Value::Array(qs.into_iter().map(|q| {
        let at_pmt = fy::facility_pmt(q.base, q.rate_pct, q.io_m, q.amort_years);
        let at_ds = at_pmt * 12.0;
        let ql = &q.quality;
        let mut m = Map::new();
        put(&mut m, "lender", json!(q.lender));
        put(&mut m, "label", json!(q.label));
        put(&mut m, "productId", json!(q.product_id));
        put(&mut m, "ratePct", n(q.rate_pct));
        put(&mut m, "base", n(q.base));
        put(&mut m, "binding", json!(q.binding));
        put(&mut m, "floating", json!(q.floating));
        put(&mut m, "bench", json!(if q.floating { "short" } else { "long" }));
        put(&mut m, "spread", n(q.spread));
        put(&mut m, "recourse", json!(q.recourse));
        put(&mut m, "maxLTV", n(q.max_ltv));
        put(&mut m, "minDSCR", n(q.min_dscr));
        put(&mut m, "needDSCR", n(q.need));
        put_opt(&mut m, "testM", q.test_m.map(n));
        put(&mut m, "trap", json!(q.trap));
        put(&mut m, "testsLtv", json!(q.ltv_tested));
        put(&mut m, "prepay", json!(q.prepay));
        put(&mut m, "prepayM", n(q.prepay_m));
        put(&mut m, "feeShare", n(q.fee_share()));
        put(&mut m, "amortYears", n(q.amort_years));
        put(&mut m, "termM", n(q.term_m));
        put(&mut m, "ioM", n(q.io_m));
        put(&mut m, "points", n(q.points));
        put(&mut m, "allInPct", n(crate::month::buy::all_in_of(s, q.product_id, q.rate_pct, &q.over)));
        put(&mut m, "over", over_json(s, q.product_id, &q.over));
        put(&mut m, "monthlyPmtAtBase", n(at_pmt));
        put(&mut m, "dscrAtBase", n(if at_ds > 0.0 { q.noi / at_ds } else { 0.0 }));
        put(&mut m, "payoff", n(q.payoff));
        put(&mut m, "penalties", n(q.penalties));
        put(&mut m, "fees", n(q.fees));
        put(&mut m, "netToYou", n(q.net_to_you));
        put(&mut m, "quality", json!({ "hhiValue": n(ql.hhi_value), "classes": ql.classes, "value": n(ql.value), "noi": n(ql.noi), "why": ql.why }));
        put(&mut m, "available", json!(q.available));
        put_opt(&mut m, "why", q.why.map(Value::String));
        Value::Object(m)
    }).collect())
}

/// facility.ts facilityStatus: the line at the top of the facility page.
pub fn facility_status(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap) -> String {
    let Some(f) = s.facility.clone() else { return String::new() };
    let (_, _, dscr, ltv) = crate::month::facility::facility_metrics(s, dv, p, snap);
    use crate::month::{econ::month_label, facility as fy};
    let month = s.month.0;
    if let Some(sale) = fy::sale_month(&f) {
        return format!("Foreclosure filed. All pledged buildings are sold {} unless you {}", month_label(sale),
            if f.accelWhy == Some(crate::state::types::FacilityAccelWhy::Arrears) { format!("pay the {} in arrears", money(fy::behind(&f))) } else { "repay or refinance".into() });
    }
    if let Some(d) = f.defaultM { return format!("In default: pay the {} in arrears by {} or the lender forecloses. Cash sweep on", money(fy::behind(&f)), month_label(max(month + 1.0, d.0 + fy::NOTICE_M))); }
    if let Some(nm) = f.noticedM { return format!("Past maturity: refinance or repay by {}. Cash sweep on", month_label(nm.0 + fy::HOLDOVER_M)); }
    if f.breachedSince.is_some() { return "Covenant breach: cash sweep on every building until the covenants are met".into(); }
    if f.maturityM.0 - month <= 24.0 { return format!("Matures {}", crate::month::econ::month_label(f.maturityM.0)); }
    format!("DSCR {}x, LTV {}%", fx(dscr.unwrap_or(0.0), 2), fx(ltv.unwrap_or(0.0) * 100.0, 0))
}

/// Why a deed cannot go in the pool today, or None. A building being rebuilt is its construction lender's until it opens.
pub fn pledge_bar(s: &GameState, rec: &ParcelRecord, h: &Holding) -> Option<String> {
    if let Some(why) = super::consent_for(s, Some(h), super::Consent::Pledge) { return Some(why); }
    if s.developments.get(&h.bbl).is_some() { return Some("Under construction. It can be pledged once it opens.".into()); }
    let gl_income = h.groundLeased == Some(true) && s.groundLeases.as_ref().and_then(|g| g.get(&h.bbl)).map_or(0.0, |g| g.rentYr.0) > 0.0;
    if !gl_income && (rec.class == AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan())) { return Some("Vacant land. A portfolio loan needs income.".into()); }
    if s.workouts.as_ref().is_some_and(|w| w.get(&h.bbl).is_some()) { return Some("Its loan is in workout. Settle that first.".into()); }
    if let Some(why) = crate::month::sales::under_contract(s, &h.bbl) { return Some(why); }
    if h.groundRentOut.is_some() { return Some("You sold the land under it. Buy the land back first.".into()); }
    None
}

/// facility.ts pledgeable: the deeds a pool can take today (owned, standing, no file, not under contract to a buyer, nobody's
/// consent, the land yours), the most valuable first.
pub fn pledgeable(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap) -> Value {
    let hs: Vec<Holding> = s.holdings.0.iter().map(|(_, h)| h.clone()).collect();
    let mut out: Vec<(f64, Value)> = Vec::new();
    for h in hs {
        let Some(rec) = lots::resolve_rec(p, s, snap, &h.bbl) else { continue };
        if pledge_bar(s, &rec, &h).is_some() { continue; }
        let value = credit::owned_holding_value(s, dv, p, snap, &h);
        let loan = h.loan.val().map_or(0.0, |l| l.balance.0);
        out.push((value, json!({ "bbl": h.bbl, "rec": rec, "h": h, "value": n(value), "loan": n(loan) })));
    }
    crate::month::firmops::js_sort_by(&mut out, |a, b| b.0 - a.0);
    Value::Array(out.into_iter().map(|x| x.1).collect())
}
