//! THE HOLDERS' LIVES IN THE MONTH (holderEvents.ts `tickHolderLives`): the register's deaths, divorces, retirements
//! and day-one estates on their founded dates, applied by the law the holding is in, and the dated sums the holders
//! owe paid as they fall due (`payNeeds`). Each is the TypeScript function of the same name, line for line, its
//! operations in the same order. This first slice: the month's index of events (`deathsAt`), `payNeeds`.
use crate::state::types::{GameState, Holder, ParcelRecord, SellerKind};
use crate::state::{JsMap, JsNum};
use super::{holderlife as hl, owners};

/// One event due this month on the register: the holder, and the principal (>= 0) or the kind (-1 an estate's
/// distribution, -2 its bill, -5 a divorce, -10 - j a manager's retirement).
pub struct Due { pub h: Holder, pub i: i64 }

/// holderEvents.ts deathsAt: every event on the register due in month `m`, in the register's order.
pub fn deaths_at(s: &GameState, p: &JsMap<ParcelRecord>, m: f64) -> Vec<Due> {
    let reg = owners::register(s, p);
    let mut out: Vec<Due> = Vec::new();
    for h in &reg {
        if h.kind == SellerKind::Institution || h.kind == SellerKind::Lender { continue; }
        let l = hl::lives_of(s, h);
        let mut put = |at: f64, i: i64| if at == m { out.push(Due { h: h.clone(), i }); };
        for (i, q) in l.principals.iter().enumerate() { if q.diedM.0 > l.anchor_m { put(q.diedM.0, i as i64); } }
        if let Some(dm) = hl::divorce_m_of(s, h, &l) { if dm > l.anchor_m { put(dm, -5); } }
        if hl::self_managed(s, h) {
            for j in hl::managers(&l) {
                let rm = hl::retire_m_of(s, h, &l, j);
                if rm > l.anchor_m && rm < l.principals[j].diedM.0 { put(rm, -10 - j as i64); }
            }
        }
        if l.form.as_str() == "estate" {
            if let Some((_, _, tax_due, dist)) = l.estate {
                if dist > l.anchor_m { put(dist, -1); }
                if tax_due > l.anchor_m + 1.0 { put(l.anchor_m + 1.0, -2); }
            }
        }
    }
    out
}

// ---------------------------------------------------------------- records

use crate::jsnum::{max, min, round};
use crate::state::types::{AssetClass, DatedNeed, HolderLifeState, LifePerson};
use super::{lots, value, land};
use super::holderlife::Lives;
use super::tables as T;

/// A deed the month's events put on the market (holderEvents.ts HolderEventListing).
#[derive(Clone, Debug)]
pub struct Ev { pub bbl: String, pub reason: &'static str, pub distress: bool }

fn life_state<'a>(s: &'a mut GameState, id: &str) -> &'a mut HolderLifeState {
    let all = s.holderLife.get_or_insert_with(JsMap::new);
    if all.get(id).is_none() { all.set(id, serde_json::from_value(serde_json::json!({ "gen": 0 })).expect("life state")); }
    all.get_mut(id).unwrap()
}
fn apply_once(st: &mut HolderLifeState, ev: &str) -> bool {
    let a = st.applied.get_or_insert_with(Vec::new);
    if a.iter().any(|x| x == ev) { return false; }
    a.push(ev.to_string());
    true
}
fn alive_at(p: &LifePerson, m: f64) -> bool { p.bornM.0 <= m && p.diedM.0 > m }
fn snap_rec(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str) -> Option<ParcelRecord> { let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, bbl) }

/// holderEvents.ts bookIndex: the holder's deeds, off the register's last read where there is one.
pub fn book_of(s: &GameState, p: &JsMap<ParcelRecord>, id: &str) -> Vec<String> {
    match s.streetDeedHolder.as_ref() {
        None => { let mut sn = lots::TownSnap::new(s, p); super::holderfloor::holdings_of(s, p, &mut sn, id) }
        Some(seen) => seen.0.iter().filter(|(_, v)| v.as_str() == id).map(|(b, _)| b.clone()).filter(|b| s.holdings.get(b).is_none()).collect(),
    }
}

/// holderEvents.ts deedValueNow: the register's last appraisal, else today's at the street's grade.
pub fn deed_value_now(s: &GameState, rec: &ParcelRecord, bbl: &str) -> f64 {
    if let Some(v) = s.streetDeedValue.as_ref().and_then(|d| d.get(bbl)) { return v.0; }
    let mk = land::market_of(&s.econ);
    let lp = value::LandPx::new(&s.econ, mk.as_ref());
    value::asset_value(&lp, rec, &s.econ, super::flats::grade_of(s, rec), None)
}

/// holderEvents.ts stepUp: `share` of the holder's basis in each deed takes the deed's value at the death.
pub fn step_up(s: &mut GameState, p: &JsMap<ParcelRecord>, h: &Holder, book: &[String], share: f64) -> f64 {
    let mut n = 0.0;
    let mut out: Vec<(String, crate::state::types::SteppedBasis)> = Vec::new();
    {
        let mk = land::market_of(&s.econ);
        let lp = value::LandPx::new(&s.econ, mk.as_ref());
        let mut sn = lots::TownSnap::new(s, p);
        for bbl in book {
            let Some(rec) = lots::resolve_rec(p, s, &mut sn, bbl) else { continue };
            let v = deed_value_now(s, &rec, bbl);
            if !(v > 0.0) { continue; }
            let prior = super::holdertax::holder_basis(s, &lp, &rec, bbl, h.since.0, Some(&h.id), v);
            let w = min(1.0, max(0.0, share));
            out.push((bbl.clone(), crate::state::types::SteppedBasis { m: s.month, B: JsNum(round(w * v + (1.0 - w) * prior.b)), Dc: JsNum(round((1.0 - w) * prior.d)) }));
            n += 1.0;
        }
    }
    let st = life_state(s, &h.id);
    let o = st.stepped.get_or_insert_with(JsMap::new);
    for (b, v) in out { o.set(&b, v); }
    n
}

/// holderEvents.ts navOf: the deeds' values less the notes, and the account.
fn nav_of(s: &GameState, p: &JsMap<ParcelRecord>, id: &str, book: &[String]) -> (f64, f64, f64) {
    let (mut v, mut d) = (0.0, 0.0);
    let mut sn = lots::TownSnap::new(s, p);
    for bbl in book {
        if let Some(rec) = lots::resolve_rec(p, s, &mut sn, bbl) { v += deed_value_now(s, &rec, bbl); }
        d += s.streetLoans.as_ref().and_then(|l| l.get(bbl)).map_or(0.0, |x| x.balance.0);
    }
    (v, d, max(0.0, s.holderCash.as_ref().and_then(|c| c.get(id)).map_or(0.0, |v| v.0)))
}

/// holderEvents.ts monthlyNet: what the book clears in a month after its debt service.
fn monthly_net(s: &GameState, id: &str) -> f64 {
    let mut svc = 0.0;
    for (_, x) in s.streetLoans.iter().flat_map(|l| l.0.iter()) {
        if x.holderId != id { continue; }
        let (i, a) = super::streetloans::street_debt_service(s, x);
        svc += i + a;
    }
    s.holderCfads.as_ref().and_then(|c| c.get(id)).map_or(0.0, |c| c.cfads.0) / 12.0 - svc
}

/// holderEvents.ts keepOf: the holder's own keep on a deed (holderKeepPlan's value).
fn keep_of(s: &GameState, h: &Holder, rec: &ParcelRecord, view: &super::dealview::DealView, bbl: &str) -> Option<f64> {
    super::listings::holder_keep_plan(s, h, rec, view, bbl).map(|p| p.value)
}

/// The least-cost order of a book's deeds: what a sale gives up of keeping each ((K − S)/S), least first.
fn sale_order(s: &GameState, p: &JsMap<ParcelRecord>, h: &Holder, deeds: &[String], c: f64) -> Vec<(String, f64, f64, f64)> {
    let mk = land::market_of(&s.econ);
    let lp = value::LandPx::new(&s.econ, mk.as_ref());
    let mut out: Vec<(String, f64, f64, f64)> = deeds.iter().map(|bbl| {
        let rec = snap_rec(s, p, bbl);
        let vd = rec.as_ref().map_or(0.0, |r| deed_value_now(s, r, bbl));
        let sv = vd * (1.0 - c);
        let built = rec.as_ref().is_some_and(|r| r.class != AssetClass::Land && r.bldgArea.0 > 0.0);
        let hv = if built { super::holderfloor::holder_view(s, &lp, rec.as_ref().unwrap(), bbl, Some(&h.id)) } else { None };
        let k = match (&hv, &rec) { (Some((view, _)), Some(r)) => keep_of(s, h, r, view, bbl).unwrap_or(sv), _ => sv };
        (bbl.clone(), sv, k, s.streetLoans.as_ref().and_then(|l| l.get(bbl)).map_or(0.0, |x| x.balance.0))
    }).collect();
    super::firmops::js_sort_by(&mut out, |a, b| (a.2 - a.1) / max(1.0, a.1) - (b.2 - b.1) / max(1.0, b.1));
    out
}

/// holderEvents.ts payNeeds: the dated sums each holder owes, paid from its account as they fall due.
pub fn pay_needs(s: &mut GameState) {
    let month = s.month.0;
    let ids: Vec<String> = s.holderLife.iter().flat_map(|l| l.keys()).map(String::from).collect();
    for id in ids {
        let needs = match s.holderLife.as_ref().unwrap().get(&id).and_then(|st| st.needs.clone()) { Some(n) if !n.is_empty() => n, _ => continue };
        let mut keep: Vec<DatedNeed> = Vec::new();
        for n in needs {
            if n.dueM.0 > month { keep.push(n); continue; }
            let interest = n.usd.0 * n.ratePct.0 / 100.0 * max(0.0, month - n.sinceM.0) / 12.0;
            let have = max(0.0, s.holderCash.as_ref().and_then(|c| c.get(&id)).map_or(0.0, |v| v.0));
            let pay = min(have, n.usd.0 + interest);
            if pay > 0.0 { s.holderCash.get_or_insert_with(JsMap::new).set(&id, JsNum(round(have - pay))); }
            let left = n.usd.0 + interest - pay;
            if left < 1.0 { continue; }
            let still = match s.streetDeedHolder.as_ref() { Some(d) => d.0.iter().any(|(_, v)| *v == id), None => true };
            if still { let mut m = n.clone(); m.usd = JsNum(round(left)); m.sinceM = JsNum(month); keep.push(m); }
        }
        s.holderLife.as_mut().unwrap().get_mut(&id).unwrap().needs = Some(keep);
    }
}

// ---------------------------------------------------------------- estates

/// A bill the holder owes from today, at no interest, paid from its account by `pay_needs`.
pub(super) fn owes(s: &mut GameState, id: &str, usd: f64, what: crate::state::types::DatedNeedWhat, to: &str) {
    if !(usd > 0.0) { return; }
    let month = s.month.0;
    let n = need(month, usd, 0.0, month, what.as_str(), to);
    life_state(s, id).needs.get_or_insert_with(Vec::new).push(n);
}

fn need(due: f64, usd: f64, rate: f64, since: f64, what: &str, to: &str) -> DatedNeed {
    let mut n: DatedNeed = serde_json::from_value(serde_json::json!({ "dueM": 0, "usd": 0, "ratePct": 0, "sinceM": 0, "what": what, "to": to })).expect("need");
    n.dueM = JsNum(due); n.usd = JsNum(usd); n.ratePct = JsNum(rate); n.sinceM = JsNum(since);
    n
}
fn news(s: &mut GameState, text: String) {
    s.news.insert(0, crate::state::types::NewsItem { q: s.month, kind: crate::state::types::NewsItemKind::Event, text, bbl: None, why: None, lease: None });
}
fn sale_cost_rate(s: &GameState) -> f64 { super::firmplans::street_sale_cost(1_000_000.0, s) / 1_000_000.0 }

/// holderEvents.ts levyEstate: the estate's tax and commission, and how they are paid (the account, a Graegin loan
/// against the book, then the least-cost sales). Returns the deeds sold to pay it.
fn levy_estate(s: &mut GameState, p: &JsMap<ParcelRecord>, h: &Holder, book: &[String], died_m: f64, tax_due_m: f64, dist_m: f64, share: f64) -> Vec<Ev> {
    let (v, d, cash) = nav_of(s, p, &h.id, book);
    let ge = max(0.0, share * (v - d + cash));
    let dsue = life_state(s, &h.id).dsue.map_or(0.0, |x| x.0);
    let avail = cash + max(0.0, tax_due_m - s.month.0) * max(0.0, monthly_net(s, &h.id));
    let c = sale_cost_rate(s);
    let (mut deduct, mut borrowed, mut tried) = (0.0, 0.0, false);
    let mut sold: Vec<(String, f64, f64)> = Vec::new();
    let mut order: Option<Vec<(String, f64, f64, f64)>> = None;
    let mut law = super::holdertax::estate_tax_on(ge, died_m, s, dsue, 0.0);
    let mut comm = super::holdertax::scpa_commission(cash, died_m, s);
    let mut pass = 0;
    while pass < 3 {
        let proceeds = sold.iter().fold(0.0, |a, x| a + x.1);
        law = super::holdertax::estate_tax_on(ge, died_m, s, dsue, deduct);
        comm = super::holdertax::scpa_commission(cash + proceeds, died_m, s);
        let mut short = law.total + comm - avail - borrowed - sold.iter().fold(0.0, |a, x| a + max(0.0, x.1 - x.2));
        if short <= 0.0 { break; }
        if !tried {
            tried = true;
            let hm = hl::holder_mind(s, h);
            let mut sn = lots::TownSnap::new(s, p);
            let rate = s.econ.indexRate.0 + hm.premium_pp;
            let (raised, rate_pct) = super::listings::holder_borrow(s, p, &mut sn, &h.id, book, short, rate, hm.ltv_target);
            if raised > 0.0 {
                borrowed = raised;
                deduct = raised * rate_pct / 100.0 * max(0.0, dist_m - s.month.0) / 12.0;
                continue;   // pass-- and continue: the same pass again
            }
        }
        if order.is_none() {
            let left: Vec<String> = book.iter().filter(|b| !sold.iter().any(|x| &x.0 == *b)).cloned().collect();
            order = Some(sale_order(s, p, h, &left, c));
        }
        let o = order.as_mut().unwrap();
        while short > 0.0 && !o.is_empty() {
            let x = o.remove(0);
            short -= max(0.0, x.1 - x.3);
            sold.push((x.0, x.1, x.3));
        }
        if o.is_empty() { break; }
        pass += 1;
    }
    let total = law.total;
    let on_time = min(total, max(0.0, avail + borrowed));
    let rate_pct = super::holdertax::underpayment_rate_pct(s);
    let month = s.month.0;
    let extended_m = if total - on_time > 0.0 { Some(tax_due_m + T::ESTATE_EXTENSION_M) } else { None };
    {
        let st = life_state(s, &h.id);
        let needs = st.needs.get_or_insert_with(Vec::new);
        if on_time > 0.0 { needs.push(need(tax_due_m, round(on_time), rate_pct, tax_due_m, "estateTax", "the treasury")); }
        if let Some(e) = extended_m { needs.push(need(e, round(total - on_time), rate_pct, tax_due_m, "estateTax", "the treasury")); }
        if comm > 0.0 { needs.push(need(max(month, dist_m), round(comm), 0.0, dist_m, "commission", "the executors")); }
    }
    if let Some(cf) = s.holderCfads.as_mut().and_then(|c| c.get_mut(&h.id)) { cf.cap = JsNum(cf.cap.0 + round(total + comm)); }
    let mut levy: crate::state::types::HolderLifeStateLevy = serde_json::from_value(serde_json::json!({ "m": 0, "taxUsd": 0, "nyUsd": 0, "commissionUsd": 0, "borrowed": 0, "sold": 0 })).unwrap();
    levy.m = s.month; levy.taxUsd = JsNum(total); levy.nyUsd = JsNum(law.ny); levy.commissionUsd = JsNum(comm); levy.borrowed = JsNum(round(borrowed)); levy.sold = JsNum(sold.len() as f64);
    levy.extendedM = extended_m.map(JsNum);
    life_state(s, &h.id).levy = Some(levy);
    if total > 0.0 || !sold.is_empty() {
        let m = super::demand::money(total);
        let mut t = format!("{}: the executors put the estate's tax at {m}", h.name);
        if borrowed > 0.0 { t += ", borrow against the buildings"; }
        if !sold.is_empty() { t += &format!(" and sell {} to pay it", if sold.len() == 1 { "one building".to_string() } else { format!("{} buildings", sold.len()) }); }
        t += ".";
        news(s, t);
    }
    sold.into_iter().map(|x| Ev { bbl: x.0, reason: "estate", distress: false }).collect()
}

/// holderEvents.ts openEstate: the estate's clock from the last death, and its bill.
fn open_estate(s: &mut GameState, p: &JsMap<ParcelRecord>, h: &Holder, book: &[String], died_m: f64, reason: &str) -> Vec<Ev> {
    let (letters, tax_due) = (died_m + hl::LETTERS_M, died_m + hl::ESTATE_DUE_M);
    let dist = max(letters + hl::CREDITORS_M, tax_due);
    let est: crate::state::types::HolderLifeStateEstate = {
        let mut e: crate::state::types::HolderLifeStateEstate = serde_json::from_value(serde_json::json!({ "diedM": 0, "lettersM": 0, "taxDueM": 0, "distM": 0, "reason": reason })).unwrap();
        e.diedM = JsNum(died_m); e.lettersM = JsNum(letters); e.taxDueM = JsNum(tax_due); e.distM = JsNum(dist);
        e
    };
    let st = life_state(s, &h.id);
    st.estate = Some(est);
    let share = if reason == "trust" { 1.0 - st.trust.as_ref().map_or(0.0, |t| t.bShare.0) } else { 1.0 };
    levy_estate(s, p, h, book, died_m, tax_due, dist, share)
}

/// holderEvents.ts bypassShare: a day-one trust's B share, the first decedent's exclusion over the estate then.
fn bypass_share(s: &GameState, p: &JsMap<ParcelRecord>, h: &Holder, book: &[String], first_died_m: f64) -> f64 {
    let (v, d, cash) = nav_of(s, p, &h.id, book);
    let ge = max(1.0, v - d + cash);
    min(1.0, super::holdertax::estate_tax_law(super::holdertax::year_of_month(first_died_m), s).0 / ge)
}

// ---------------------------------------------------------------- distribution

/// holderEvents.ts SFO_MIN_USD and SFO_YEAR: a single-family office's minimum book, in 2019 dollars.
const SFO_MIN_USD: f64 = 100e6;
const SFO_YEAR: f64 = 2019.0;

/// A new generation takes the book (distribute's turnOver).
fn turn_over(s: &mut GameState, h: &Holder, gen: f64, people: &[LifePerson], form: &str) {
    let month = s.month.0;
    let heirs = if people.is_empty() { Vec::new() } else { hl::found_heirs(s, &h.id, gen, month, &people[0]) };
    let st = life_state(s, &h.id);
    st.r#gen = JsNum(gen);
    st.left = None;
    st.people = Some(people.iter().enumerate().map(|(j, q)| { let mut q = q.clone(); q.role = serde_json::from_value(serde_json::json!(if j == 0 { "head" } else { "partner" })).unwrap(); q }).collect());
    st.heirs = Some(heirs);
    st.anchorM = Some(JsNum(month));
    st.form = Some(serde_json::from_value(serde_json::json!(form)).unwrap());
}

/// holderEvents.ts distribute: the estate distributes in kind; heirs who would keep the book buy out those who would
/// not, else the executors sell. Returns the deeds that go to market.
fn distribute(s: &mut GameState, p: &JsMap<ParcelRecord>, h: &Holder, book: &[String], reason: &'static str) -> Vec<Ev> {
    let month = s.month.0;
    let gen0 = { let st = life_state(s, &h.id); if let Some(e) = st.estate.as_mut() { e.doneM = Some(JsNum(month)); } st.r#gen.0 };
    let l = hl::lives_of(s, h);
    let heirs: Vec<LifePerson> = l.heirs.iter().filter(|q| alive_at(q, month)).cloned().collect();
    let c = sale_cost_rate(s);
    let gen = gen0 + 1.0;
    let ltv = T::get(T::CAPITAL_LTV, "private_operator").unwrap();
    let plans: Vec<&str> = T::get(T::CAPITAL_PLANS, "private_operator").unwrap().iter().copied().filter(|x| matches!(*x, "hold" | "lease_up_hold" | "lease_up_sell" | "reposition")).collect();
    let minds: Vec<(String, f64, f64)> = (0..heirs.len()).map(|j| {
        let hid = format!("{}:g{}:{j}", h.id, crate::fmt::number_to_string(gen));
        let pp = hl::holder_premium_pp(s, &hid, "private_operator");
        let lt = round((ltv[0] + (ltv[2] - ltv[0]) * super::mind::founding(s, &format!("hmind:{hid}"), "ltv")) * 100.0) / 100.0;
        (hid, pp, lt)
    }).collect();
    let mk = land::market_of(&s.econ);
    // each deed: (bbl, V, S, debt, K per heir)
    let deeds: Vec<(String, f64, f64, f64, Vec<f64>)> = {
        let lp = value::LandPx::new(&s.econ, mk.as_ref());
        book.iter().map(|bbl| {
            let rec = snap_rec(s, p, bbl);
            let v = rec.as_ref().map_or(0.0, |r| deed_value_now(s, r, bbl));
            let sv = v * (1.0 - c);
            let debt = s.streetLoans.as_ref().and_then(|x| x.get(bbl)).map_or(0.0, |x| x.balance.0);
            let built = rec.as_ref().is_some_and(|r| r.class != AssetClass::Land && r.bldgArea.0 > 0.0);
            let hv = if built { super::holderfloor::holder_view(s, &lp, rec.as_ref().unwrap(), bbl, Some(&h.id)) } else { None };
            let k = minds.iter().map(|(hid, pp, lt)| match (&hv, &rec) {
                (Some((view, _)), Some(r)) => heir_plan_value(s, hid, *pp, *lt, ltv[2], &plans, r, view).unwrap_or(sv),
                _ => sv,
            }).collect();
            (bbl.clone(), v, sv, debt, k)
        }).collect()
    };
    let stot = deeds.iter().fold(0.0, |a, d| a + d.2);
    let keep: Vec<bool> = (0..minds.len()).map(|j| deeds.iter().fold(0.0, |a, d| a + d.4[j]) >= stot).collect();
    let keepers: Vec<usize> = (0..heirs.len()).filter(|&j| keep[j]).collect();
    let form = match h.kind { SellerKind::Estate => "settled", SellerKind::Developer => "developer", _ => "family" };
    let list_all = |s: &mut GameState, why: &'static str| -> Vec<Ev> {
        s.holderExit.get_or_insert_with(JsMap::new).set(&h.id, JsNum(month));
        book.iter().map(|b| Ev { bbl: b.clone(), reason: why, distress: why != "trust" }).collect()
    };
    if keepers.is_empty() {
        turn_over(s, h, gen, &heirs, form);
        let who = if reason == "trust" { "trustees" } else { "executors" };
        let why = if heirs.is_empty() { "there are no close heirs to keep" } else { "none of the heirs wants to keep" };
        let what = if book.len() == 1 { "the building".to_string() } else { format!("the {} buildings", book.len()) };
        news(s, format!("{}: the {who} are selling — {why} {what}.", h.name));
        return list_all(s, reason);
    }
    let (n, k) = (heirs.len() as f64, keepers.len() as f64);
    let v = deeds.iter().fold(0.0, |a, d| a + d.1);
    let dd = deeds.iter().fold(0.0, |a, d| a + d.3);
    let cash = max(0.0, s.holderCash.as_ref().and_then(|c| c.get(&h.id)).map_or(0.0, |v| v.0));
    let owed = max(0.0, (n - k) / n * (v - dd + cash));
    let from_cash = min(cash, owed);
    if from_cash > 0.0 { s.holderCash.as_mut().unwrap().set(&h.id, JsNum(round(cash - from_cash))); }
    let gap = owed - from_cash;
    let lead = &minds[keepers[0]];
    let capacity = max(0.0, lead.2 * v - dd);
    let mut out: Vec<Ev> = Vec::new();
    if gap > capacity {
        let best = |d: &(String, f64, f64, f64, Vec<f64>)| keepers.iter().fold(f64::NEG_INFINITY, |a, &j| max(a, d.4[j]));
        let mut order: Vec<&(String, f64, f64, f64, Vec<f64>)> = deeds.iter().collect();
        super::firmops::js_sort_by(&mut order, |a, b| (best(a) - a.2) / max(1.0, a.2) - (best(b) - b.2) / max(1.0, b.2));
        let mut net = 0.0;
        for d in order {
            if net >= gap { break; }
            out.push(Ev { bbl: d.0.clone(), reason: "buyout", distress: false });
            net += max(0.0, d.2 - d.3);
        }
        if net < gap || out.len() == book.len() {
            turn_over(s, h, gen, &heirs, form);
            news(s, format!("{}: the heirs cannot buy each other out, and the book goes to a partition sale.", h.name));
            return list_all(s, "estate");
        }
        life_state(s, &h.id).needs.get_or_insert_with(Vec::new).push(need(month, round(gap), 0.0, month, "buyout", "co-heirs"));
        if let Some(cf) = s.holderCfads.as_mut().and_then(|c| c.get_mut(&h.id)) { cf.cap = JsNum(cf.cap.0 + round(gap)); }
    }
    let kp: Vec<LifePerson> = keepers.iter().map(|&j| heirs[j].clone()).collect();
    turn_over(s, h, gen, &kp, form);
    let kept: Vec<String> = book.iter().filter(|b| !out.iter().any(|o| &o.bbl == *b)).cloned().collect();
    let kept_nav = deeds.iter().filter(|d| kept.contains(&d.0)).fold(0.0, |a, d| a + d.1 - d.3) + max(0.0, s.holderCash.as_ref().and_then(|c| c.get(&h.id)).map_or(0.0, |v| v.0));
    let firm = if kept_nav >= super::firmbills::statutory_dollars(SFO_MIN_USD, SFO_YEAR, s) { super::heirfirm::seat_heir_firm(s, p, h, &kept) } else { None };
    let who = if keepers.len() == 1 { "one heir keeps".to_string() } else { format!("{} heirs keep", keepers.len()) };
    let text = match firm {
        Some(name) => format!("{} settled: {who} {} as {name}, a new competitor.", h.name, if kept.len() == 1 { "the building".to_string() } else { format!("{} buildings", kept.len()) }),
        None => {
            let mut t = format!("{} settled: {who} the book", h.name);
            if n > k {
                let sib = (n - k) as usize;
                t += &format!(", buying out {sib} {}", if sib == 1 { "sibling" } else { "siblings" });
                if !out.is_empty() { t += &format!(" with the sale of {}", if out.len() == 1 { "one building".to_string() } else { format!("{} buildings", out.len()) }); }
            }
            t + "."
        }
    };
    news(s, text);
    out
}

/// plans.ts holderPlanValues(...)[0]?.value for an heir's mind (a private operator's row, its own founded premium and leverage).
fn heir_plan_value(s: &GameState, hid: &str, pp: f64, lt: f64, lmax: f64, plans: &[&str], rec: &ParcelRecord, view: &super::dealview::DealView) -> Option<f64> {
    let basis = T::CAPITAL_BASIS.iter().find(|(k, _)| *k == "private_operator").map(|(_, b)| *b).unwrap();
    let j = serde_json::json!({
        "id": format!("holder:{hid}"), "name": hid, "cash": 0, "debt": 0, "bbls": [], "targetLtv": 0, "bornM": 0, "quirks": [],
        "mind": { "v": 1, "capital": "private_operator", "basis": basis, "premiumPp": JsNum(pp), "ltvTarget": JsNum(lt), "ltvMax": JsNum(lmax),
            "holdYears": null, "horizon": { "kind": "indefinite" }, "build": "none",
            "box": { "classes": null, "land": "never", "plans": plans, "worn": true },
            "edge": { "buildCost": 1, "leaseMonths": 1, "leaseRent": 1 }, "outlook": { "optimism": 0, "extrapolation": 0 }, "people": [], "foundedM": 0 },
    });
    let r: crate::state::types::Rival = serde_json::from_value(j).expect("heir as a firm");
    super::firmplans::plan_values(s, &r, rec, Some(view), &super::firmplans::PlanOpts { owner: true, ..Default::default() }, false, None).into_iter().next().map(|p| p.value)
}

// ---------------------------------------------------------------- partnerships, divorces, retirements

/// holderEvents.ts LEGAL_RATE_PCT and RETIRE_PAYOUT_M.
const LEGAL_RATE_PCT: f64 = 9.0;
const RETIRE_PAYOUT_M: f64 = 12.0;

/// holderEvents.ts fundingRatePct: the cheapest desk's coupon on the book's biggest deed.
fn funding_rate_pct(s: &GameState, p: &JsMap<ParcelRecord>, book: &[String]) -> f64 {
    let mut best: Option<(f64, ParcelRecord)> = None;
    for bbl in book {
        let Some(rec) = snap_rec(s, p, bbl) else { continue };
        if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { continue; }
        let v = deed_value_now(s, &rec, bbl);
        if best.as_ref().is_none_or(|b| v > b.0) { best = Some((v, rec)); }
    }
    let Some((v, rec)) = best else { return f64::INFINITY };
    let g = super::flats::grade_of(s, &rec);
    let q = super::quote::desk_quotes(s, v, super::dealview::noi_after_tax_yr(&rec, &s.econ, g, v), Some(rec.class.as_str()), None, Some(g));
    q.first().map_or(f64::INFINITY, |x| x.rate_pct)
}

/// holderEvents.ts fundBuyout: a buyout owed on a date, funded by the payers' borrowing, the account, then the
/// least-cost sales; nothing short of the whole book winds it up.
#[allow(clippy::too_many_arguments)]
fn fund_buyout(s: &mut GameState, p: &JsMap<ParcelRecord>, h: &Holder, book: &[String], payout: f64, rate_pct: f64, due_m: f64, to: &str,
    reason: &'static str, nav: (f64, f64, f64)) -> (Vec<Ev>, bool) {
    let (v, d, cash) = nav;
    let c = sale_cost_rate(s);
    let row = T::get(T::CAPITAL_LTV, "private_operator").unwrap();
    let ltv = row[0] + (row[2] - row[0]) * super::mind::founding(s, &format!("hmind:{}", h.id), "ltv");
    let capacity = max(0.0, ltv * v - d);
    let owed = payout - min(payout, capacity);
    let mut out: Vec<Ev> = Vec::new();
    if owed > 0.0 {
        let month = s.month.0;
        life_state(s, &h.id).needs.get_or_insert_with(Vec::new).push(need(due_m, round(owed), rate_pct, month, "buyout", to));
        if let Some(cf) = s.holderCfads.as_mut().and_then(|c| c.get_mut(&h.id)) { cf.cap = JsNum(cf.cap.0 + round(owed)); }
        let gap = owed - cash;
        if gap > 0.0 {
            let deeds = sale_order(s, p, h, book, c);
            let mut net = 0.0;
            for x in &deeds {
                if net >= gap { break; }
                out.push(Ev { bbl: x.0.clone(), reason, distress: false });
                net += max(0.0, x.1 - x.3);
            }
            if net < gap || out.len() == book.len() {
                s.holderExit.get_or_insert_with(JsMap::new).set(&h.id, JsNum(month));
                let why = if reason == "buyout" { "windup" } else { reason };
                return (book.iter().map(|b| Ev { bbl: b.clone(), reason: why, distress: true }).collect(), true);
            }
        }
    }
    (out, false)
}

/// holderEvents.ts partnerLeaves: a general partner dies or retires; the rest buy its share out under §73.
fn partner_leaves(s: &mut GameState, p: &JsMap<ParcelRecord>, h: &Holder, book: &[String], q: &LifePerson, others: &[LifePerson], death: bool) -> Vec<Ev> {
    let month = s.month.0;
    { let st = life_state(s, &h.id); st.dissolvedM = Some(JsNum(month)); st.reviewM = Some(JsNum(month)); }
    if death {
        step_up(s, p, h, book, 1.0 / (others.len() as f64 + 1.0));
        if others.is_empty() { return open_estate(s, p, h, book, q.diedM.0, "estate"); }
    }
    let (v, d, cash) = nav_of(s, p, &h.id, book);
    let w = 1.0 / (others.len() as f64 + 1.0);
    let payout = max(0.0, w * (v - d + cash));
    let cfads = s.holderCfads.as_ref().and_then(|c| c.get(&h.id)).map_or(0.0, |c| c.cfads.0);
    let profit = 100.0 * max(0.0, cfads) / max(1.0, v - d + cash);
    let rate = max(LEGAL_RATE_PCT, profit);
    let fund = funding_rate_pct(s, p, book);
    let due = if fund < LEGAL_RATE_PCT { month } else if death { q.diedM.0 + hl::ESTATE_DUE_M } else { month + RETIRE_PAYOUT_M };
    let payee = if death { "a late partner's estate" } else { "a retiring partner" };
    let (out, wound) = fund_buyout(s, p, h, book, payout, rate, due, payee, "buyout", (v, d, cash));
    if wound {
        news(s, format!("{} is being wound up: a partner has {} and the others cannot pay {} out of anything short of the whole book.", h.name,
            if death { "died" } else { "retired" }, if death { "the estate" } else { "the share" }));
        return out;
    }
    if others.len() == 1 {
        let g1 = life_state(s, &h.id).r#gen.0 + 1.0;
        let heirs = hl::found_heirs(s, &h.id, g1, month, &others[0]);
        let st = life_state(s, &h.id);
        st.r#gen = JsNum(st.r#gen.0 + 1.0);
        st.left = None;
        let mut head = others[0].clone();
        head.role = serde_json::from_value(serde_json::json!("head")).unwrap();
        st.people = Some(vec![head]);
        st.heirs = Some(heirs);
        st.anchorM = Some(JsNum(month));
        st.form = Some(serde_json::from_value(serde_json::json!("family")).unwrap());
    }
    let mut t = format!("{}: a partner has {}", h.name, if death { "died, and the survivors are buying the estate out" } else { "retired, and the others are buying the share out" });
    if !out.is_empty() { t += &format!(" — {} to market to pay for it", if out.len() == 1 { "one building goes".to_string() } else { format!("{} buildings go", out.len()) }); }
    news(s, t + ".");
    out
}

/// holderEvents.ts divorces: the head keeps the book and buys the spouse's half of its equity out.
fn divorces(s: &mut GameState, p: &JsMap<ParcelRecord>, h: &Holder, book: &[String], l: &Lives) -> Vec<Ev> {
    let month = s.month.0;
    let hi = l.principals.iter().position(|q| q.role.as_str() == "head");
    let si = l.principals.iter().position(|q| q.role.as_str() == "spouse");
    let (Some(hi), Some(si)) = (hi, si) else { return Vec::new() };
    if !alive_at(&l.principals[hi], month) || !alive_at(&l.principals[si], month) { return Vec::new(); }
    {
        let st = life_state(s, &h.id);
        if !apply_once(st, &format!("v{}", crate::fmt::number_to_string(l.gen))) { return Vec::new(); }
        st.left.get_or_insert_with(Vec::new).push(JsNum(si as f64));
        st.reviewM = Some(JsNum(month));
        st.reviewWhy = Some(serde_json::from_value(serde_json::json!("divorce")).unwrap());
    }
    let nav = nav_of(s, p, &h.id, book);
    let payout = max(0.0, 0.5 * (nav.0 - nav.1 + nav.2));
    let (out, wound) = fund_buyout(s, p, h, book, payout, LEGAL_RATE_PCT, month, "a former spouse", "divorce", nav);
    life_state(s, &h.id).divorce = Some(serde_json::from_value(serde_json::json!({ "m": month, "how": if out.is_empty() { "buyout" } else { "sale" } })).unwrap());
    let t = if wound { format!("{}: a divorce settlement cannot be paid out of anything short of the whole book, and it is all going to market.", h.name) } else {
        let mut t = format!("{}: a divorce, and the family is buying the spouse's half out", h.name);
        if !out.is_empty() { t += &format!(" — {} to market to pay for it", if out.len() == 1 { "one building goes".to_string() } else { format!("{} buildings go", out.len()) }); }
        t + "."
    };
    news(s, t);
    out
}

/// holderEvents.ts retires: a managing owner retires; a partner is bought out, and when the last manager stops the
/// holder hires one and reviews its book.
fn retires(s: &mut GameState, p: &JsMap<ParcelRecord>, h: &Holder, book: &[String], l: &Lives, j: usize) -> Vec<Ev> {
    let month = s.month.0;
    let Some(q) = l.principals.get(j).cloned() else { return Vec::new() };
    if !alive_at(&q, month) { return Vec::new(); }
    let left: Vec<usize> = life_state(s, &h.id).left.iter().flatten().map(|x| x.0 as usize).collect();
    {
        let st = life_state(s, &h.id);
        if left.contains(&j) || !apply_once(st, &format!("r{}:{j}", crate::fmt::number_to_string(l.gen))) { return Vec::new(); }
    }
    let working: Vec<usize> = hl::managers(l).into_iter().filter(|&k| k != j && !left.contains(&k) && alive_at(&l.principals[k], month) && hl::retire_m_of(s, h, l, k) > month).collect();
    if l.form.as_str() == "general_partnership" {
        let in_it: Vec<LifePerson> = l.principals.iter().enumerate().filter(|(k, x)| *k != j && !left.contains(k) && alive_at(x, month)).map(|(_, x)| x.clone()).collect();
        if !in_it.is_empty() {
            life_state(s, &h.id).left.get_or_insert_with(Vec::new).push(JsNum(j as f64));
            let out = partner_leaves(s, p, h, book, &q, &in_it, false);
            if working.is_empty() { let st = life_state(s, &h.id); st.retiredM = Some(JsNum(month)); st.reviewWhy = Some(serde_json::from_value(serde_json::json!("retire")).unwrap()); }
            return out;
        }
    }
    if !working.is_empty() { return Vec::new(); }
    {
        let st = life_state(s, &h.id);
        st.retiredM = Some(JsNum(month));
        st.reviewM = Some(JsNum(month));
        st.reviewWhy = Some(serde_json::from_value(serde_json::json!("retire")).unwrap());
    }
    news(s, format!("{} has retired from running its buildings and hired a manager; its book is under review.", h.name));
    Vec::new()
}

// ---------------------------------------------------------------- the month

/// holderEvents.ts tickHolderLives: the month's events on the register, applied by the law the holding is in, and
/// the dated sums paid. Returns the deeds the events put on the market.
pub fn tick_holder_lives(s: &mut GameState, p: &JsMap<ParcelRecord>) -> Vec<Ev> {
    let mut out: Vec<Ev> = Vec::new();
    let month = s.month.0;
    let deaths = deaths_at(s, p, month);
    let mut dist: Vec<(Holder, &'static str)> = Vec::new();
    {
        let ids: Vec<(String, &'static str)> = s.holderLife.iter().flat_map(|l| l.0.iter())
            .filter_map(|(id, st)| st.estate.as_ref().filter(|e| e.doneM.is_none() && e.distM.0 <= month).map(|e| (id.clone(), if e.reason.as_str() == "trust" { "trust" } else { "estate" })))
            .collect();
        if !ids.is_empty() {
            let reg = owners::register(s, p);
            for (id, why) in ids { if let Some(h) = reg.iter().find(|x| x.id == id) { dist.push((h.clone(), why)); } }
        }
    }
    if deaths.is_empty() && dist.is_empty() { pay_needs(s); return out; }
    for Due { h, i } in deaths {
        let l = hl::lives_of(s, &h);
        let book = book_of(s, p, &h.id);
        if book.is_empty() { continue; }
        let gen = crate::fmt::number_to_string(l.gen);
        if i == -2 {
            let st = life_state(s, &h.id);   // (lifeState first: the record is opened whether or not there is a bill)
            let ok = l.estate.is_some() && apply_once(st, &format!("levy{gen}"));
            if ok { let (died, _, tax_due, dist_m) = l.estate.unwrap(); out.extend(levy_estate(s, p, &h, &book, died, tax_due, dist_m, 1.0)); }
            continue;
        }
        if i <= -10 { out.extend(retires(s, p, &h, &book, &l, (-10 - i) as usize)); continue; }
        if i == -5 { out.extend(divorces(s, p, &h, &book, &l)); continue; }
        if i < 0 {
            if apply_once(life_state(s, &h.id), &format!("dist{gen}")) { out.extend(distribute(s, p, &h, &book, "estate")); }
            continue;
        }
        let Some(q) = l.principals.get(i as usize).cloned() else { continue };
        if !apply_once(life_state(s, &h.id), &format!("d{gen}:{i}")) { continue; }
        let left: Vec<usize> = life_state(s, &h.id).left.iter().flatten().map(|x| x.0 as usize).collect();
        if left.contains(&(i as usize)) { continue; }
        let others: Vec<LifePerson> = l.principals.iter().enumerate().filter(|(j, x)| *j != i as usize && !left.contains(j) && alive_at(x, month)).map(|(_, x)| x.clone()).collect();
        let role = q.role.as_str();
        let form = l.form.as_str();
        if (form == "family" || form == "developer") && (role == "head" || role == "spouse") && others.iter().any(|x| matches!(x.role.as_str(), "head" | "spouse")) {
            step_up(s, p, &h, &book, 0.5);
            let excl = round(super::holdertax::estate_tax_law(super::holdertax::year_of_month(month), s).0);
            let st = life_state(s, &h.id);
            st.dsue = Some(JsNum(excl));
            st.reviewM = Some(JsNum(month));
            continue;
        }
        if form == "llc" {
            step_up(s, p, &h, &book, 1.0 / max(1.0, l.principals.len() as f64));
            life_state(s, &h.id).reviewM = Some(JsNum(month));
            if others.is_empty() { out.extend(open_estate(s, p, &h, &book, q.diedM.0, "estate")); }
            continue;
        }
        if form == "trust" && role == "spouse" {
            let b = bypass_share(s, p, &h, &book, l.principals.first().map_or(month, |x| x.diedM.0));
            life_state(s, &h.id).trust = Some(crate::state::types::HolderLifeStateTrust { bShare: JsNum(b) });
            step_up(s, p, &h, &book, 1.0 - b);
            out.extend(open_estate(s, p, &h, &book, q.diedM.0, "trust"));
            continue;
        }
        if form == "general_partnership" { out.extend(partner_leaves(s, p, &h, &book, &q, &others, true)); continue; }
        if (form == "family" || form == "developer" || form == "settled") && others.is_empty() {
            step_up(s, p, &h, &book, 1.0);
            out.extend(open_estate(s, p, &h, &book, q.diedM.0, "estate"));
            continue;
        }
    }
    for (h, reason) in dist {
        let book = book_of(s, p, &h.id);
        if book.is_empty() { life_state(s, &h.id).estate.as_mut().unwrap().doneM = Some(JsNum(month)); continue; }
        out.extend(distribute(s, p, &h, &book, reason));
    }
    pay_needs(s);
    out
}
