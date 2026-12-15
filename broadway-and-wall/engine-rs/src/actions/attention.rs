//! THE DOCKET (sim.ts `attentionItems`): what the principal has to look at this month, as the interface reads it
//! (Inbox, Next due, the clock's stops). Read only: each item `{ key, label, lastM?, soft?, critical? }` in
//! TypeScript's order, the ones that take something of yours first. The parcel table is always given (the
//! interface passes it), so the reads that need it run.
//!
//! The items' fields are read off each element as JSON (`v`), as the TypeScript reads its objects; the walk over
//! the state follows the typed containers, so the order is the state's.
use serde_json::{json, Map, Value};
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::JsMap;
use crate::month::{credit, lots, streetmonth};
use crate::month::demand::money;
use crate::month::econ::month_label;
use crate::fmt::{number_to_string as n2s, to_fixed};

/// debt.ts BALLOON_NOTICE_M; facility.ts FACILITY_CURE_M; sim.ts TYPICAL_LTV; credit.ts LOC_CASH_RESERVE; fund.ts
/// FUND_BORROW_CAP, FUND_LP_REVIEW_M; credit.ts LOC_SPREAD (the runway's line at index + 4)
const BALLOON_NOTICE_M: f64 = 12.0;
const FACILITY_CURE_M: f64 = 12.0;
const TYPICAL_LTV: f64 = 0.65;
const LOC_CASH_RESERVE: f64 = 250_000.0;
const FUND_BORROW_CAP: f64 = 0.15;
const FUND_LP_REVIEW_M: f64 = 12.0;

fn jv<T: serde::Serialize>(x: &T) -> Value { serde_json::to_value(x).unwrap_or(Value::Null) }
/// a number field as JavaScript reads it: None for undefined (absent or null)
fn num(v: &Value, k: &str) -> Option<f64> { v.get(k).and_then(|x| x.as_f64()) }
fn text(v: &Value, k: &str) -> Option<String> { v.get(k).and_then(|x| x.as_str()).map(str::to_string) }
/// JavaScript truthiness of a field
fn truthy(v: &Value, k: &str) -> bool {
    match v.get(k) { None | Some(Value::Null) => false, Some(Value::Bool(b)) => *b, Some(Value::Number(n)) => n.as_f64().is_some_and(|x| x != 0.0 && !x.is_nan()),
        Some(Value::String(s)) => !s.is_empty(), Some(_) => true }
}
/// an id as a template literal prints it, a string or a number
fn id_of(v: &Value, k: &str) -> String {
    match v.get(k) { Some(Value::String(x)) => x.clone(), Some(Value::Number(n)) => n.as_f64().map(n2s).unwrap_or_default(), Some(Value::Bool(b)) => b.to_string(), _ => "undefined".into() }
}
fn plural(n: f64) -> &'static str { if n == 1.0 { "" } else { "s" } }

struct Item { key: String, label: String, last_m: Option<f64>, soft: Option<bool>, critical: bool }
impl Item {
    fn new(key: String, label: String) -> Item { Item { key, label, last_m: None, soft: None, critical: false } }
    fn last(mut self, m: f64) -> Item { self.last_m = Some(m); self }
    fn soft(mut self, b: bool) -> Item { self.soft = Some(b); self }
    fn crit(mut self, b: bool) -> Item { self.critical = b; self }
    fn json(&self) -> Value {
        let mut m = Map::new();
        if self.critical { m.insert("critical".into(), json!(true)); }
        if let Some(b) = self.soft { m.insert("soft".into(), json!(b)); }
        m.insert("key".into(), json!(self.key));
        m.insert("label".into(), json!(self.label));
        if let Some(l) = self.last_m { m.insert("lastM".into(), serde_json::Number::from_f64(l).map_or(Value::Null, Value::Number)); }
        Value::Object(m)
    }
}

/// sim.ts attentionItems(s, parcels)
pub fn attention_items(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap) -> Value {
    let mut out: Vec<Item> = Vec::new();
    let month = s.month.0;
    let addr = |s: &GameState, snap: &mut lots::TownSnap, bbl: &str| -> String {
        lots::resolve_rec(p, s, snap, bbl).map(|r| r.address.clone()).filter(|a| !a.is_empty()).unwrap_or_else(|| bbl.to_string())
    };
    let m1 = |v: f64| format!("${}M", to_fixed(v / 1e6, 1));
    // a bank failed with your money in it
    for r in s.receivership.clone().unwrap_or_default() {
        let r = jv(&r);
        let Some(seized) = num(&r, "seizedM") else { continue };
        if month - seized > 1.0 { continue; }
        let (amount, lost) = (num(&r, "amount").unwrap_or(f64::NAN), num(&r, "lost").unwrap_or(0.0));
        let from = text(&r, "from").unwrap_or_default();
        out.push(Item::new(format!("bank-seized:{from}:{}", n2s(seized)), format!("{from} has failed: {} over the insurance limit is frozen. The receiver expects to return {} by {}; {} is lost",
            m1(amount + lost), m1(amount), month_label(num(&r, "payM").unwrap_or(f64::NAN)), m1(lost))).crit(true));
    }
    // letters the owner still answers
    for l in s.lois.clone() {
        let h = s.holdings.get(&l.bbl);
        let lv = jv(&l);
        let needs = if h.is_some_and(|h| h.groundLeased == Some(true)) { false } else {
            let auto = if text(&lv, "kind").as_deref() == Some("prelease") { crate::month::devlease::prelease_on_auto(s, &l.bbl) } else { h.is_some_and(|h| h.autoLease == Some(true)) };
            if auto { truthy(&lv, "referred") } else { true }
        };
        if !needs { continue; }
        let by = month_label(l.expiresM.0 - 1.0);
        let label = match text(&lv, "kind").as_deref() {
            Some("expansion") => format!("{} wants to expand — answer by {by}", l.name),
            Some("renewal") => format!("Renewal from {} — answer by {by}", l.name),
            Some("prelease") => format!("Pre-lease offer from {} (building under construction) — answer by {by}", l.name),
            _ => format!("LOI from {} — answer by {by}", l.name),
        };
        out.push(Item::new(format!("loi:{}", id_of(&lv, "id")), label).last(l.expiresM.0 - 1.0));
    }
    for a in s.asks.clone().unwrap_or_default() {
        let a = jv(&a);
        let bbl = text(&a, "bbl").unwrap_or_default();
        if s.holdings.get(&bbl).is_some_and(|h| h.groundLeased == Some(true)) { continue; }
        let exp = num(&a, "expiresM").unwrap_or(f64::NAN);
        let name = text(&a, "name").unwrap_or_default();
        let label = if text(&a, "kind").as_deref() == Some("giveback") { format!("{name} wants to hand space back — answer by {}", month_label(exp - 1.0)) }
            else { format!("{name} is asking for rent relief — answer by {}", month_label(exp - 1.0)) };
        out.push(Item::new(format!("tenant-ask:{}", id_of(&a, "id")), label).soft(true).last(exp - 1.0));
    }
    let watch: Vec<String> = s.watch.clone().unwrap_or_default();
    let listings = s.listings.clone();
    for li in &listings {
        if !watch.contains(&li.bbl) { continue; }
        let v = jv(li);
        let a = addr(s, snap, &li.bbl);
        let label = if text(&v, "reason").as_deref() == Some("receiver") {
            format!("★ {a} listed — bank-owned at {}{}", money(li.ask.0), text(&v, "receiverFor").filter(|x| !x.is_empty()).map_or(String::new(), |r| format!(" ({r})")))
        } else { format!("★ {a} listed") };
        out.push(Item::new(format!("watch:{}:{}", li.bbl, n2s(li.listedM.0)), label));
    }
    let fund = s.fund.as_ref().and_then(|f| f.val()).cloned();
    if let Some(f) = fund.as_ref().filter(|f| f.settled != Some(true)) {
        // the fund's window closing with money unspent
        if month <= f.investEndM.0 {
            let left = f.investEndM.0 - month;
            let idle = max(0.0, f.cash.0) + max(0.0, f.uncalled.0);
            if [12.0, 6.0, 3.0, 1.0].contains(&left) && f.size.0 > 0.0 && idle > 0.25 * f.size.0 {
                out.push(Item::new(format!("fund-idle:{}:{}", n2s(f.raisedM.0), n2s(left)),
                    format!("Your fund has {} ({}%) not yet invested — {} month{} left in its investment period", money(idle), n2s(round((idle / f.size.0) * 100.0)), n2s(left), plural(left)))
                    .soft(left != 6.0).last(f.investEndM.0));
            }
        }
        // the LPs' vote at their next review
        let fl = |k: &str| f.flows.as_ref().and_then(|m| m.get(k)).map_or(0.0, |v| v.0);
        let deployed = max(0.0, -fl("purchase") - fl("build") + f.deedInvested.map_or(0.0, |v| v.0));
        let elapsed = month - f.raisedM.0;
        let next_review = f.raisedM.0 + FUND_LP_REVIEW_M * ((max(0.0, elapsed) / FUND_LP_REVIEW_M).floor() + 1.0);
        let left = next_review - month;
        if left > 0.0 && left <= 3.0 && crate::month::fund::lp_would_end_period(f, next_review) {
            let period = max(1.0, f.investEndM.0 - f.raisedM.0);
            let behind = (next_review - f.raisedM.0) - period * deployed / max(1.0, f.size.0);
            out.push(Item::new(format!("fund-review:{}:{}", n2s(f.raisedM.0), n2s(next_review)),
                format!("Your LPs review the fund in {}: {} of {} invested, {} months behind an even pace by then — they will end its investment period unless it buys",
                    month_label(next_review), money(deployed), money(f.size.0), n2s(round(behind)))).last(next_review - 1.0));
        }
        // the GP advance against the LPA's cap
        let adv = f.gpAdvance.map_or(0.0, |v| v.0);
        if adv > 0.0 {
            let cap = round(FUND_BORROW_CAP * f.size.0);
            let room = max(0.0, cap - adv);
            let mut pmt = 0.0;
            for (_, h) in &s.holdings.0 {
                let sh = if h.fundOwned == Some(true) { 1.0 } else { crate::month::fund::co_share_on(s, h) };
                if sh > 0.0 { pmt += sh * (h.loan.val().map_or(0.0, |l| l.monthlyPmt.0) + h.mezz.as_ref().and_then(|m| m.val()).map_or(0.0, |m| m.monthlyPmt.0)); }
            }
            out.push(Item::new(format!("fund-advance:{}", n2s(f.raisedM.0)), format!("Your fund owes you {} in GP advances of the {} its LPA allows — {}", money(adv), money(cap),
                if room >= pmt { format!("{} of room left; past it the fund defaults and its LPs take the buildings", money(room)) }
                else { format!("less than a month of its debt service ({}) left; sell a fund building or the fund defaults", money(pmt)) })).soft(room >= pmt));
        }
    }
    // a bank has put a building out
    for li in &listings {
        let v = jv(li);
        if text(&v, "reason").as_deref() != Some("receiver") || li.listedM.0 != month || s.holdings.get(&li.bbl).is_some() || watch.contains(&li.bbl) { continue; }
        let mark = num(&v, "mark").unwrap_or(0.0);
        let off = if mark > 0.0 { round((1.0 - li.ask.0 / mark) * 100.0) } else { 0.0 };
        let a = addr(s, snap, &li.bbl);
        out.push(Item::new(format!("reo:{}:{}", li.bbl, n2s(li.listedM.0)), format!("Bank-owned: {a} for sale at {}{}{}", money(li.ask.0),
            if off >= 3.0 { format!(", {}% under the mark", n2s(off)) } else { String::new() },
            text(&v, "receiverFor").filter(|x| !x.is_empty()).map_or(String::new(), |r| format!(" ({r})")))).soft(true));
    }
    // your building is finished
    let holdings: Vec<Holding> = s.holdings.0.iter().map(|(_, h)| h.clone()).collect();
    for h in &holdings {
        if h.deliveredM.is_none_or(|d| d.0 != month) || s.merged.as_ref().is_some_and(|m| m.get(&h.bbl).is_some()) { continue; }
        let b = s.built.get(&h.bbl).map(jv);
        let a = addr(s, snap, &h.bbl);
        out.push(Item::new(format!("delivered:{}:{}", h.bbl, n2s(month)), format!("{a} delivered{}. Time to lease it up",
            b.map_or(String::new(), |b| format!(" — {}k sf, {} floors", n2s(round(num(&b, "bldgArea").unwrap_or(f64::NAN) / 1000.0)), n2s(num(&b, "floors").unwrap_or(f64::NAN)))))));
    }
    if let Some(ps) = s.portfolioSale.as_ref() {
        let v = jv(ps);
        for b in v.get("bids").and_then(|x| x.as_array()).cloned().unwrap_or_default() {
            let name = text(&b, "name").unwrap_or_default();
            out.push(Item::new(format!("portfolio-bid:{name}:{}", n2s(num(&b, "price").unwrap_or(f64::NAN))), format!("{name} bid on your portfolio")));
        }
    }
    // a window you could not use is not a decision
    let mut purse: Option<f64> = None;
    let never = s.brokerStops.as_ref().is_some_and(|b| jv(b).as_str() == Some("never"));
    let mut can_close = |s: &mut GameState, dv: &mut streetmonth::DeskViews, snap: &mut lots::TownSnap, ask: f64, bbl: &str| -> bool {
        if never { return false; }
        if !in_buy_box(s, dv, p, snap, bbl, ask) { return false; }
        let have = *purse.get_or_insert_with(|| credit::fundable_now(s, dv, p, snap, true));
        have >= ask * (1.0 - TYPICAL_LTV) + ask * 0.02
    };
    let approaches: Vec<(String, Approach)> = s.approaches.0.iter().map(|(k, a)| (k.clone(), a.clone())).collect();
    for (bbl, a) in &approaches {
        let ask = a.ask.map(|v| v.0);
        if a.inbound == Some(true) && !a.refused && ask.is_some_and(|x| x != 0.0 && !x.is_nan()) && can_close(s, dv, snap, ask.unwrap(), bbl) {
            let last = crate::month::brokercalls::approach_last_m(a);
            let left = last - month;
            if left <= 1.0 {
                out.push(Item::new(format!("broker:{bbl}:{}", n2s(a.q.0)), if left <= 0.0 { "A broker's off-market file is lapsing this month".to_string() }
                    else { format!("A broker's off-market file lapses in {} month{}", n2s(left), plural(left)) }).last(last));
            }
        }
    }
    for li in &listings {
        let v = jv(li);
        let Some(until) = num(&v, "earlyUntilM") else { continue };
        if month >= until { continue; }
        let left = until - month;
        if left > 2.0 || !can_close(s, dv, snap, li.ask.0, &li.bbl) { continue; }
        let via = text(&v, "via").unwrap_or_default();
        let shop = s.brokerRel.as_ref().and_then(|m| m.get(&via)).map(jv).and_then(|b| text(&b, "name")).unwrap_or_else(|| "A house broker".into());
        out.push(Item::new(format!("early-look:{}:{}", li.bbl, n2s(li.listedM.0)), if left <= 1.0 { format!("{shop}'s first look lapses this month") }
            else { format!("{shop}'s first look lapses in {} months", n2s(left)) }).last(until - 1.0));
    }
    let mut swept: Vec<String> = Vec::new();
    let lois = s.lois.clone();
    for h in &holdings {
        let hv = jv(h);
        let a = addr(s, snap, &h.bbl);
        let sale = hv.get("sale").cloned().unwrap_or(Value::Null);
        let offer = sale.get("offer").cloned().filter(|o| !o.is_null());
        if let Some(o) = offer.as_ref() {
            let price = num(o, "price").unwrap_or(f64::NAN);
            let exp = num(o, "expiresM").unwrap_or(f64::NAN);
            if truthy(o, "contract") && !truthy(o, "held") {
                out.push(Item::new(format!("contract-close:{}:{}", h.bbl, n2s(price)), format!("{a} under contract at {} — closes {}", money(price), month_label(exp))).soft(true));
            } else { out.push(Item::new(format!("offer:{}:{}", h.bbl, n2s(price)), format!("Offer in hand — good until {}", month_label(exp))).last(exp)); }
        }
        if let Some(bids) = sale.get("bids").and_then(|b| b.as_array()).filter(|b| !b.is_empty()) {
            let top = &bids[0];
            let (tn, tp) = (text(top, "name").unwrap_or_default(), num(top, "price").unwrap_or(f64::NAN));
            let nb = bids.len() as f64;
            out.push(Item::new(format!("sale-bids:{}:{tn}:{}:{}", h.bbl, n2s(tp), n2s(nb)), format!("{} bid{} on {a} — best {tn}", n2s(nb), plural(nb))));
        }
        if h.groundLeased != Some(true) {
            for t in &h.tenants {
                let tv = jv(t);
                let non = num(&tv, "nonRenewM");
                if non == Some(month) {
                    out.push(Item::new(format!("nonrenew:{}:{}:{}:{}", h.bbl, t.name, n2s(t.startM.0), n2s(month)),
                        format!("{} will leave {a} in six months — {}", t.name, text(&tv, "nonRenewWhy").unwrap_or_else(|| "renewal declined".into()))).soft(true));
                }
                let mo_left = t.endM.0 - month;
                if mo_left > 0.0 && mo_left <= 6.0 && non.is_none() {
                    let covered = lois.iter().any(|l| {
                        if l.bbl != h.bbl { return false; }
                        let lv = jv(l);
                        text(&lv, "kind").as_deref() == Some("renewal") && num(&lv, "tenantIdx").is_some_and(|i| h.tenants.get(i as usize).is_some_and(|x| x.name == t.name))
                    });
                    if !covered {
                        let it = Item::new(format!("lease-roll:{}:{}:{}", h.bbl, t.name, n2s(t.endM.0)), format!("{} lease ends {} — {} month{}", t.name, month_label(t.endM.0), n2s(mo_left), plural(mo_left)));
                        out.push(if h.autoLease == Some(true) { it.soft(true) } else { it });
                    }
                }
            }
            if num(&hv, "planCutM") == Some(month) {
                let since = num(&hv, "planCutSinceM").unwrap_or(month);
                out.push(Item::new(format!("capital-plan:{}:{}", h.bbl, n2s(since)), format!("{a} capital plan could not be funded — no cash and no room on the line, so condition will deteriorate")));
            }
        }
        if let Some(loan) = h.loan.val().filter(|l| l.maturityM.0 - month <= BALLOON_NOTICE_M && l.maturityM.0 > month) {
            let mo = loan.maturityM.0 - month;
            let rec = lots::resolve_rec(p, s, snap, &h.bbl);
            let in_file = s.workouts.as_ref().is_some_and(|w| w.get(&h.bbl).is_some());
            let roll = match (rec, in_file) {
                (Some(rec), false) => {
                    let lad = crate::month::balloon::balloon_ladder(s, dv, p, snap, h, &rec, loan.balance.0);
                    let clears = lad.principal >= loan.balance.0 && (lad.principal >= loan.balance.0 + lad.fee || credit::fundable_now(s, dv, p, snap, true) >= lad.fee);
                    Some((lad.product.lender, lad.principal, lad.rate_pct, clears))
                }
                _ => None,
            };
            let due = format!("{a}: balloon due {} — {} month{}", month_label(loan.maturityM.0), n2s(mo), plural(mo));
            let band = if mo > 6.0 { "far" } else { "near" };
            let max_jump = s.debtPolicy.as_ref().map(jv).and_then(|d| num(&d, "rollMaxJumpBp"));
            let clears = roll.is_some_and(|r| r.3);
            let jump = if clears { round((roll.unwrap().2 - loan.ratePct.0) * 100.0) } else { 0.0 };
            if let (true, Some(mj)) = (clears, max_jump.filter(|mj| jump > *mj)) {
                let r = roll.unwrap();
                out.push(Item::new(format!("balloon:{}:{band}:jump", h.bbl), format!("{due}. It would renew with {} at ~{}% — {}bp over today's coupon, past your {}bp limit", r.0, to_fixed(r.2, 2), n2s(jump), n2s(mj))));
            } else if clears {
                let r = roll.unwrap();
                out.push(Item::new(format!("balloon:{}:{band}:rolls", h.bbl), format!("{due}. Renews on its own with {} at ~{}% unless you refinance or sell", r.0, to_fixed(r.2, 2))).soft(true));
            } else {
                out.push(Item::new(format!("balloon:{}:{band}:gap", h.bbl), match roll {
                    Some(r) => format!("{due}. Today's market renews {} of {} — act before it comes due", money(r.1), money(loan.balance.0)),
                    None => due,
                }).crit(mo <= 6.0));
            }
        }
        if h.loan.val().is_some_and(|l| l.sweep) { swept.push(h.bbl.clone()); }
        if let Some(l) = h.loan.val() {
            let ms = l.arrearsMs.map_or(0.0, |v| v.0);
            if ms > 0.0 {
                out.push(Item::new(format!("arrears:{}:{}", h.bbl, n2s(ms)), format!("{a} has missed {} payment{} — {} files at three", n2s(ms), plural(ms), crate::month::playerloans::loan_lender(l))).crit(true));
            }
        }
        let mezz = h.mezz.as_ref().and_then(|m| m.val()).filter(|m| m.balance.0 > 0.0);
        if let (Some(m), false) = (mezz, s.workouts.as_ref().is_some_and(|w| w.get(&h.bbl).is_some())) {
            let holder = m.holder.clone().unwrap_or_else(|| "Cordage Debt Partners".into());
            let ms = m.arrearsMs.map_or(0.0, |v| v.0);
            if ms > 0.0 {
                out.push(Item::new(format!("mezz-arrears:{}:{}", h.bbl, n2s(ms)), format!("{a} mezz has missed {} coupon{} — {holder} files at three", n2s(ms), plural(ms))).crit(true));
            }
            let mo = m.maturityM.0 - month;
            if mo > 0.0 && mo <= 12.0 {
                let covered = credit::fundable_now(s, dv, p, snap, true) >= m.balance.0;
                out.push(Item::new(format!("mezz-balloon:{}:{}", h.bbl, if covered { "paid" } else { "short" }),
                    format!("{a}: mezz balloon due {} — {} to {holder}{}", month_label(m.maturityM.0), money(m.balance.0), if covered { ", retired from cash" } else { " and you cannot clear it today" }))
                    .soft(covered).last(m.maturityM.0));
            }
        }
        if let Some(d) = hv.get("wentDark").filter(|d| num(d, "q") == Some(month)) {
            out.push(Item::new(format!("tenant-dark:{}:{}", h.bbl, n2s(month)), format!("{} filed and went dark at {a} — {}k sf, {}% of the building, back mid-lease",
                text(d, "name").unwrap_or_default(), n2s(round(num(d, "sf").unwrap_or(f64::NAN) / 1000.0)), n2s(round(num(d, "share").unwrap_or(f64::NAN) * 100.0)))).soft(true));
        }
        if let Some(l) = h.loan.val().filter(|l| l.renewedM.is_some_and(|r| r.0 == month)) {
            out.push(Item::new(format!("renewed:{}:{}", h.bbl, n2s(month)), format!("{a} balloon renewed with {} at {}% — matures {}",
                crate::month::playerloans::loan_lender(l), to_fixed(l.ratePct.0, 2), month_label(l.maturityM.0))).soft(true));
        }
    }
    if !swept.is_empty() {
        swept.sort();
        let breach = |b: &str| s.holdings.get(b).and_then(|h| h.loan.val()).and_then(|l| l.breachMs).map_or(0.0, |v| v.0);
        let mut newest = swept[0].clone();
        for b in &swept[1..] { if breach(b) < breach(&newest) { newest = b.clone(); } }
        let label = if swept.len() == 1 { format!("{}: covenant breach — cash flow swept", addr(s, snap, &swept[0])) } else {
            let names: Vec<String> = swept.iter().take(4).map(|b| addr(s, snap, b)).collect();
            format!("{} buildings in covenant breach, cash flow swept: {}{}", swept.len(), names.join(", "), if swept.len() > 4 { format!(" and {} more", swept.len() - 4) } else { String::new() })
        };
        out.push(Item::new(format!("sweep:{newest}"), label));
    }
    if let Some(f) = s.facility.clone() {
        let mo = f.maturityM.0 - month;
        if mo <= 12.0 && mo > 0.0 {
            out.push(Item::new(format!("facility-balloon:{}", if mo > 6.0 { "far" } else { "near" }), format!("{} facility due {} — {} month{}", f.lender, month_label(f.maturityM.0), n2s(mo), plural(mo))).crit(mo <= 6.0));
        }
        if f.sweep == Some(true) || f.breachedSince.is_some() {
            out.push(Item::new("facility-sweep".into(), format!("{} facility covenant breach — every building's cash flow swept into principal", f.lender)));
        }
        let ms = f.arrearsMs.map_or(0.0, |v| v.0);
        if ms > 0.0 {
            out.push(Item::new(format!("facility-arrears:{}", n2s(ms)), format!("{} facility payment short {} month{} — {} buildings pledged", f.lender, n2s(ms), plural(ms), f.bbls.len())).crit(true));
        }
        let bal = format!("${}M", to_fixed(f.balance.0 / 1e6, 1));
        if let Some(nm) = f.noticedM {
            let left = max(0.0, FACILITY_CURE_M - (month - nm.0));
            out.push(Item::new(format!("facility-called:{}", n2s(nm.0)), format!("{} has called the facility's maturity — {} month{} to refinance or pay down {bal} before a receiver takes all {} buildings",
                f.lender, n2s(left), plural(left), f.bbls.len())).crit(true));
        }
        if let Some(am) = f.accelM {
            let left = max(0.0, 3.0 - (month - am.0));
            out.push(Item::new(format!("facility-accel:{}", n2s(am.0)), if left <= 0.0 { format!("{} has accelerated — the receiver is selling all {} buildings now", f.lender, f.bbls.len()) }
                else { format!("{} has accelerated the facility — a receiver sells all {} buildings in {} month{} unless {bal} is repaid or another desk refinances it", f.lender, f.bbls.len(), n2s(left), plural(left)) }).crit(true));
        }
        if f.renewedM.is_some_and(|r| r.0 == month) {
            out.push(Item::new(format!("facility-renewed:{}", n2s(month)), format!("{} renewed the facility at {}% — matures {}", f.lender, to_fixed(f.ratePct.0, 2), month_label(f.maturityM.0))));
        }
    }
    let devs: Vec<Value> = s.developments.0.iter().map(|(_, d)| jv(d)).collect();
    for d in &devs {
        let n = num(d, "lastCapitalCall").unwrap_or(0.0);
        if num(d, "lastCapitalCallM") != Some(month) || !(n > 0.0) { continue; }
        let bbl = text(d, "bbl").unwrap_or_default();
        let a = addr(s, snap, &bbl);
        out.push(Item::new(format!("capital-call:{bbl}:{}", n2s(month)), format!("{a} construction capital call — {} drawn down",
            if n >= 1_000_000.0 { format!("${}M", to_fixed(n / 1_000_000.0, 2)) } else { format!("${}K", n2s(round(n / 1000.0))) })));
    }
    let wos: Vec<Workout> = s.workouts.as_ref().map(|w| w.0.iter().map(|(_, x)| x.clone()).collect()).unwrap_or_default();
    for w in &wos {
        let wv = jv(w);
        let left = max(0.0, num(&wv, "saleM").unwrap_or(w.decideM.0) - month);
        let servicing = w.servicing == Some(true);
        let fc = w.stage == WorkoutStage::Foreclosure;
        let a = addr(s, snap, &w.bbl);
        out.push(Item::new(format!("workout:{}:{}{}", w.bbl, w.stage.as_str(), if servicing { ":paying" } else { "" }),
            if fc { format!("FORECLOSURE — {} has filed on {a}; it is sold at auction in {} month{}", w.lender, n2s(left), plural(left)) }
            else if servicing { format!("{a}: keeping it current, {} months paid", n2s(num(&wv, "servicedMs").unwrap_or(0.0))) }
            else { format!("DEFAULT — {} wants {}K on {a} or files in {} month{}", w.lender, n2s(round(w.cure.0 / 1000.0)), n2s(left), plural(left)) })
            .crit(fc || !servicing));
    }
    let talks: Vec<Value> = s.talks.as_ref().map(|t| t.0.iter().map(|(_, x)| jv(x)).collect()).unwrap_or_default();
    for t in &talks {
        let opened = num(t, "openedM").unwrap_or(month);
        let idle_m = max(0.0, month - opened);
        let idle = if idle_m <= 0.0 { "opened this month".to_string() } else if idle_m == 1.0 { "1 month on the table".to_string() } else { format!("{} months on the table", n2s(idle_m)) };
        let bbl = text(t, "bbl").unwrap_or_default();
        let a = addr(s, snap, &bbl);
        let their = num(t, "theirPrice").unwrap_or(f64::NAN);
        if truthy(t, "agreed") {
            out.push(Item::new(format!("contract:{bbl}"), format!("{a}: under contract at {} — fund it by {} ({idle})", money(num(t, "agreedPrice").unwrap_or(their)),
                month_label(num(t, "closeByM").unwrap_or(month + 1.0) - 1.0))));
        } else {
            out.push(Item::new(format!("talks:{bbl}:{}", n2s(their)), format!("{a}: {} is at {}{} · {idle}", text(t, "sellerName").unwrap_or_default(), money(their), if truthy(t, "final") { " — their final word" } else { "" })));
        }
    }
    for ex in s.exchanges.clone() {
        let v = jv(&ex);
        let dl = num(&v, "deadlineM").unwrap_or(f64::NAN);
        if dl - month > 2.0 { continue; }
        let what = text(&v, "what").unwrap_or_default();
        let need = max(0.0, num(&v, "minPrice").unwrap_or(f64::NAN) - num(&v, "replaced").unwrap_or(0.0));
        out.push(Item::new(format!("exchange:{}:{what}", n2s(dl)), format!("1031 clock{}: buy {} by {} or {} of tax is due", if what.is_empty() { String::new() } else { format!(" ({what})") },
            money(need), month_label(dl), money(crate::month::monthclose::exchange_tax_at_risk(&ex)))));
    }
    for o in s.noteOffers.clone().unwrap_or_default() {
        out.push(Item::new(format!("note:{}", o.id), format!("{} is selling the {} loan — {} cents", o.lender, o.address, to_fixed(100.0 * o.askPct.0, 0))).last(o.expiresM.0 - 1.0));
    }
    for a in s.privateAsks.clone().unwrap_or_default() {
        out.push(Item::new(format!("private-ask:{}", a.id), format!("{} wants {}% private money on {} — answer by {}", a.rivalName, to_fixed(a.ratePct.0, 1), a.address, month_label(a.expiresM.0))).last(a.expiresM.0 - 1.0));
    }
    for q in s.privateBorrowQuotes.clone().unwrap_or_default() {
        out.push(Item::new(format!("private-borrow:{}", q.id), format!("{} will lend on {} at {}% — answer by {}", q.lenderName, q.address, to_fixed(q.ratePct.0, 1), month_label(q.expiresM.0))).last(q.expiresM.0 - 1.0));
    }
    for pl in s.portfolios.clone().unwrap_or_default() {
        let v = jv(&pl);
        if truthy(&v, "player") { continue; }
        let who = text(&v, "sellerLender").unwrap_or_else(|| "A seller".into());
        let (gross, ask) = (num(&v, "gross").unwrap_or(f64::NAN), num(&v, "ask").unwrap_or(f64::NAN));
        let disc = if gross > 0.0 { to_fixed((1.0 - ask / gross) * 100.0, 0) } else { "0".into() };
        let nb = v.get("bbls").and_then(|b| b.as_array()).map_or(0, |b| b.len());
        out.push(Item::new(format!("street-book:{}", id_of(&v, "id")), if truthy(&v, "reo") {
            format!("{who} has {nb} buildings in receivership at ${}M ({disc}% back) — Marketplace", to_fixed(ask / 1e6, 1))
        } else { format!("{nb}-building package at ${}M on Marketplace", to_fixed(ask / 1e6, 1)) }));
    }
    if let Some(o) = s.takePrivate.as_ref().map(jv).and_then(|t| t.get("offer").cloned()).filter(|o| !o.is_null()) {
        let exp = num(&o, "expiresM").unwrap_or(f64::NAN);
        if month <= exp {
            out.push(Item::new(format!("take-private:{}:{}", id_of(&o, "firmId"), n2s(num(&o, "m").unwrap_or(f64::NAN))),
                format!("{} board wants to sell you the company — about ${}M, answer by {}", crate::month::takeprivate::poss(&text(&o, "name").unwrap_or_default()),
                    to_fixed(num(&o, "ask").unwrap_or(f64::NAN) / 1e6, 1), month_label(exp))).last(exp));
        }
    }
    for n in s.notes.clone().unwrap_or_default() {
        if n.perf == NotePerf::Nonperforming && n.filedM.is_none() {
            if let Some(told) = n.toldM { out.push(Item::new(format!("npl:{}:{}", n.id, n2s(told.0)), format!("{} has stopped paying on {}", n.obligor, n.address))); }
        }
    }
    if s.locOverMs.map_or(0.0, |v| v.0) > 0.0 { out.push(Item::new("line-over".into(), "Credit line is over-advanced — the lender requires a paydown".into())); }
    let parked_on_line = max(0.0, min(s.loc.parked.map_or(0.0, |v| v.0), s.loc.balance.0));
    if s.cash.0 < 0.0 {
        let ms = s.insolventMs.0;
        out.push(Item::new("cash".into(), if ms > 0.0 { format!("Cash is negative — insolvency month {} of 6 before lender seizure", n2s(ms)) } else { "Cash is negative — the insolvency clock has started".into() }).crit(true));
    } else {
        let mut monthly = 0.0;
        for h in &holdings {
            if credit::fund_purse(s, Some(h)) { continue; }
            monthly += h.loan.val().map_or(0.0, |l| l.monthlyPmt.0) + h.mezz.as_ref().and_then(|m| m.val()).map_or(0.0, |m| m.monthlyPmt.0);
        }
        monthly += s.facility.as_ref().map_or(0.0, |f| f.monthlyPmt.0) + (s.loc.balance.0 * (s.econ.indexRate.0 + 4.0)) / 100.0 / 12.0;
        let parked = min(parked_on_line, credit::loc_available(s, dv, p, snap));
        if monthly > 0.0 && s.cash.0 + parked < monthly * 3.0 {
            out.push(Item::new("cash-runway".into(), if parked > 0.0 { "Cash and the cash parked on the line cover less than three months of debt service".into() } else { "Cash covers less than three months of debt service".into() }));
        }
    }
    {
        let (mut committed, mut vehicle) = (0.0, 0.0);
        for l in &lois {
            let h = s.holdings.get(&l.bbl);
            let c = crate::month::signing::loi_signing_cash(l);
            if crate::month::signing::vehicle_signs(s, h) { vehicle += c; } else { committed += max(0.0, c - crate::month::signing::lease_up_room(h)); }
        }
        if vehicle > 0.0 && crate::month::signing::vehicle_purse(s) - vehicle < crate::month::fund::fund_reserve(s) {
            out.push(Item::new("ti-book-fund".into(), format!("Open lease signing costs {} on the fund's buildings would breach the fund's reserve", money(vehicle))));
        }
        let parked_cash = min(parked_on_line, credit::loc_available(s, dv, p, snap));
        let reserve = max(LOC_CASH_RESERVE, round(6.0 * crate::month::loc::monthly_debt_service(s)));
        if committed > 0.0 && s.cash.0 + parked_cash - committed < reserve {
            let n = if committed >= 1_000_000.0 { format!("${}M", to_fixed(committed / 1_000_000.0, 2)) } else { format!("${}K", n2s(round(committed / 1000.0))) };
            out.push(Item::new("ti-book".into(), format!("Open lease signing costs {n} would breach the cash reserve")).soft(true));
        }
    }
    if s.gameOver.val().is_some() { out.push(Item::new("over".into(), "The run is over".into())); }
    let (crit, rest): (Vec<Item>, Vec<Item>) = out.into_iter().partition(|i| i.critical);
    Value::Array(crit.iter().chain(rest.iter()).map(Item::json).collect())
}

/// buybox.ts inBuyBox: true where no box is set
fn in_buy_box(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str, ask: f64) -> bool {
    let Some(b) = s.buyBox.as_ref().map(jv) else { return true };
    let uses: Vec<String> = b.get("uses").and_then(|u| u.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect()).unwrap_or_default();
    let min_cap = num(&b, "minCap").unwrap_or(0.0);
    let max_ask = num(&b, "maxAsk").unwrap_or(0.0);
    let land = truthy(&b, "land");
    if !(!uses.is_empty() || min_cap > 0.0 || max_ask > 0.0 || land) { return true; }
    let _ = dv;
    let Some(rec) = lots::resolve_rec(p, s, snap, bbl) else { return false };
    if max_ask > 0.0 && ask > max_ask { return false; }
    if rec.class == AssetClass::Land { return land && land_pencils(s, &rec, ask); }
    if land && uses.is_empty() && !(min_cap > 0.0) { return false; }
    if !uses.is_empty() && !uses.iter().any(|u| u == rec.class.as_str()) { return false; }
    if min_cap > 0.0 {
        if !(rec.bldgArea.0 > 0.0) || !(ask > 0.0) { return false; }
        let cap = (in_place_noi(s, &rec, bbl, ask) / ask) * 100.0;
        if !(cap >= min_cap) { return false; }
    }
    true
}
/// buybox.ts landPencils(...).pencils: the ask a foot, with closing, inside what a builder's best scheme pays
fn land_pencils(s: &GameState, rec: &ParcelRecord, ask: f64) -> bool {
    if !(rec.lotArea.0 > 0.0) || !(ask > 0.0) { return false; }
    let Some(mk) = crate::month::land::market_of(&s.econ) else { return false };
    let Some(kr) = crate::month::land::rec_of(rec, &s.econ) else { return false };
    let builder = crate::land::residual_core(&kr, &crate::land::Ctx::new(&mk)).best_psf.unwrap_or(0.0);
    builder > 0.0 && (ask / rec.lotArea.0) * (1.0 + 0.02) <= builder
}
/// value.ts inPlace(rec, s, bbl, price).noi: the owner's roll, the disclosed roll, or the class's income
fn in_place_noi(s: &GameState, rec: &ParcelRecord, bbl: &str, price: f64) -> f64 {
    use crate::month::{dealview, holding};
    let e = &s.econ;
    let own = if dealview::hidden_from_street(s, bbl, false) { None } else { s.holdings.get(bbl) };
    if let Some(o) = own {
        if o.groundLeased == Some(true) { return credit::owned_holding_noi_yr_from_rec(s, rec, o); }
        return holding::contract_noi_yr(rec, e, &holding::HoldView::of(o), s.month.0);
    }
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { return dealview::noi_after_tax_yr(rec, e, "standard", price); }
    match holding::disclosure_for(s, bbl) {
        Some(d) => { let h = holding::as_if_owned(s, bbl, price, &d, rec); holding::contract_noi_yr(rec, e, &h, s.month.0) }
        None => dealview::noi_after_tax_yr(rec, e, holding::initial_condition(rec), price),
    }
}
