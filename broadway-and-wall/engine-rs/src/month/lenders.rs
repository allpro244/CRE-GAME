//! The banks' month: lenders.ts `tickLenders` with what it calls —
//! `tickReceivership`, `recountYours` over loanbook.ts `cityLoanBook` and
//! `deskTotals`, `tickDeposits`, `bankFunding`, `trackLosses`,
//! `expectedLoss`, `maybeRaiseInsurance`, `repudiateCommitments`,
//! types.ts `raiseAlert`, `priceDesks`, and debt.ts `windowOpen` /
//! `underwritingStandards`. `seizeDeposits` changes nothing while a firm's
//! operating account sits inside the insurance limit (cashSplit: nothing
//! exposed), so it has no port; `mleg` writes only the money audit's probe.
//! A state with no lenders (initLenders) is not ported: every state the
//! game makes has them.
use super::rivaldebt;
use crate::fmt::{number_to_string, to_fixed};
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::{Alert, BankFailure, Deposits, Econ, Facility, GameState, GameStateLoanTapeItem, Lender, LenderIncPrevYr, LenderIncome, LenderKind, LenderTypeBookEntry, NewsItem, NewsItemKind, WhyEventA};
use crate::state::{JsMap, JsNum};
use super::demand::money;
use super::fund::log_books;
use super::market::nat_unemp_rise12;
use super::nation::draw;
use super::pricing::{desk_pricing, line_lender, short_index_of, CLASSES};
use super::tables as T;
use super::why::{why, Ev};

fn oo(x: Option<JsNum>, d: f64) -> f64 { x.map_or(d, |v| v.0) }
fn truthy(x: &Option<String>) -> bool { x.as_deref().is_some_and(|s| !s.is_empty()) }
fn news(s: &mut GameState, kind: NewsItemKind, text: String, why: Option<f64>) {
    let q = s.month;
    s.news.insert(0, NewsItem { q, kind, text, bbl: None, why: why.map(JsNum), lease: None });
}
fn usd_short(n: f64) -> String { if n >= 1e6 { money(n) } else { format!("${}k", number_to_string(round(n / 1000.0))) } }
fn rrange(s: &mut GameState, a: f64, b: f64) -> f64 { a + (b - a) * draw(s, "lenders") }
fn nmap(kv: &[(&str, f64)]) -> JsMap<JsNum> { JsMap::of(kv.iter().map(|(k, v)| (k.to_string(), JsNum(*v))).collect()) }

fn cap_ratio_target(name: &str) -> f64 { T::get(T::LENDER_CAPITAL_RATIO, name).unwrap_or(0.1) }
fn wholesale_of(name: &str) -> f64 { T::get(T::LENDER_WHOLESALE, name).unwrap_or(0.5) }
fn parent_of(name: &str) -> Option<&'static str> { T::get(T::LENDER_PARENT, name) }
pub fn capital_ratio(l: &Lender) -> f64 { if l.book.0 > 0.0 { l.capital.0 / l.book.0 } else { 1.0 } }
fn capital_floor(name: &str, kind: &str, price_level: f64) -> f64 {
    if parent_of(name).is_some() || kind != "bank" { return 0.0; }
    T::DE_NOVO_CAPITAL * T::BANK_CRE_SHARE * price_level
}
/// What a bank pays its owners this month, out of what it holds past `buffer`: up to BANK_PAYOUT of what it has earned so
/// far this year, less what it has paid. A year's dividends may not pass that year's profit and what it kept of the two
/// before (12 USC 60), which binds after a loss. The rest stays in the bank and is what it grows on.
/// https://www.law.cornell.edu/uscode/text/12/60
fn bank_dividend(l: &Lender, buffer: f64) -> f64 {
    let earned = l.netIncomeYr.0;
    let kept = l.incPrevYr.as_ref().map_or(0.0, |p| p.netIncome.0 - p.dividends.0) + oo(l.keptPrev2, 0.0);
    round(max(0.0, min(l.capital.0 - buffer, min(T::BANK_PAYOUT * earned, earned + kept) - oo(l.divYr, 0.0))))
}
/// lenderAppetite: a desk this town does not have reads 1; one in receivership 0.
pub fn lender_appetite(s: &GameState, name: &str) -> f64 {
    match s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == name) {
        None => 1.0,
        Some(l) if l.failedM.is_some() => 0.0,
        Some(l) => l.appetite.0,
    }
}
/// What a bank loses this year on the loans that are not on property, over a normal year's, in points of them: more with
/// unemployment and with its rise, less in a good year (BANK_OTHER_LOSS_U).
fn other_losses_pct(e: &Econ) -> f64 {
    let Some(n) = e.nat.as_ref() else { return 0.0 };
    100.0 * (T::BANK_OTHER_LOSS_U * (n.unemp.0 - T::SPREAD_U_MEAN) + T::BANK_OTHER_LOSS_RISE * nat_unemp_rise12(e))
}
pub fn nat_win(s: &GameState) -> f64 {
    match s.econ.nat.as_ref().and_then(|n| n.creditNat) { Some(v) => v.0, None => s.econ.creditIdx.0 }
}
fn clamp_signed(x: f64) -> f64 { max(-1.0, min(1.0, x)) }
/// debt.ts underwritingStandards: the credit window against its trailing mean, the desks' balance sheets, the outlook.
pub fn underwriting_standards(s: &GameState) -> f64 {
    let e = &s.econ;
    let ci = e.creditIdx.0;
    let window = clamp_signed((ci - oo(e.creditIdxMean, 1.0)) / 0.22);
    let app = oo(s.bankApp, 0.9);
    let balance = clamp_signed((app - 0.75) / 0.25);
    let rise = nat_unemp_rise12(e);
    let outlook = clamp_signed(if rise > 0.0 { -rise / 0.01 } else { -rise / 0.02 });
    clamp_signed(0.45 * window + 0.25 * balance + 0.30 * outlook)
}

// ── the loan book (loanbook.ts) ─────────────────────────────────────────

#[derive(PartialEq, Clone, Copy)]
enum St { Current, Watch, Default }
pub(super) struct BookLoan { pub(super) holder: String, player: bool, senior: bool, pub(super) balance: f64, status: St, cls: &'static str, rate: Option<f64>, pub(super) origin_m: Option<f64>,
    /// not paid as agreed: a payment missed, past its date unpaid, or called (your loans only)
    pub(super) late: bool }
#[derive(Default)]
pub struct Cls { bal: f64, def: f64, watch: f64, n: f64 }
#[derive(Default)]
pub struct Totals { named: f64, defaulted: f64, watch: f64, yours: f64, by_cls: Vec<(&'static str, Cls)>, coupon_yr: f64, rated: f64, orig: f64 }
fn st_of(x: &str) -> St { match x { "default" => St::Default, "watch" => St::Watch, _ => St::Current } }
fn cls_of(klass: &str, product: Option<&str>) -> &'static str {
    if klass == "land" { "land" } else if product == Some("cordage") { "junior" } else { "income" }
}

/// A loan across several buildings that is past its date, in default, or whose whole balance its lender has asked for.
pub(super) fn pool_past_date(f: &Facility) -> bool { f.accelM.is_some() || f.noticedM.is_some() || f.defaultM.is_some() }
/// What you owe a lender today, every kind of loan together.
pub fn owed_by_you(s: &GameState, lender: &str) -> f64 { your_loans(s).iter().filter(|x| x.holder == lender).fold(0.0, |a, x| a + x.balance) }
/// The part of it the lender could not sell to other banks: your credit line, the portfolio loan, and loans in trouble.
pub(super) fn stuck_with_you(s: &GameState, lender: &str) -> f64 {
    your_loans(s).iter().filter(|x| x.holder == lender && (x.status != St::Current || !(x.senior || x.cls == "construction"))).fold(0.0, |a, x| a + x.balance)
}
/// What it has promised you on buildings going up and not yet paid out, its own part of it.
pub(super) fn promised_to_you(s: &GameState, lender: &str) -> f64 {
    s.developments.0.iter().filter(|(_, d)| d.repudiatedM.is_none() && rivaldebt::builds_with(d) == lender).fold(0.0, |a, (_, d)| a + rivaldebt::kept(max(0.0, d.commitment.0 - d.loanBalance.0), d.share))
}
pub(super) fn your_loans(s: &GameState) -> Vec<BookLoan> {
    let mut out = your_other_loans(s);
    if s.loc.balance.0 > 0.0 {
        if let Some(holder) = line_lender(s).map(|l| l.name.clone()).filter(|n| !n.is_empty()) {
            out.push(BookLoan { holder, player: true, senior: false, balance: s.loc.balance.0, status: St::Current, cls: "income", rate: None, origin_m: None, late: false });
        }
    }
    out
}
/// Every loan of yours but the credit line.
pub(super) fn your_other_loans(s: &GameState) -> Vec<BookLoan> {
    let mut out = Vec::new();
    let mut push = |holder: String, player: bool, senior: bool, balance: f64, status: St, cls: &'static str, rate: Option<f64>, origin_m: Option<f64>, late: bool| {
        out.push(BookLoan { holder, player, senior, balance, status, cls, rate, origin_m, late: late || status == St::Default });
    };
    for (_, h) in s.holdings.0.iter() {
        let w = s.workouts.as_ref().and_then(|ws| ws.get(&h.bbl));
        let loan = h.loan.val();
        if let Some(ln) = loan.filter(|ln| ln.balance.0 > 0.0) {
            let holder = ln.holder.clone().or_else(|| T::get(T::PRODUCT_LENDER, &ln.product).map(|x| x.to_string()));
            if let Some(holder) = holder.filter(|x| !x.is_empty()) {
                let defaulted = w.is_some_and(|w| w.stage.as_str() == "foreclosure" || w.cause.as_str() == "arrears") || oo(ln.arrearsMs, 0.0) >= 1.0;
                let status = if defaulted { St::Default } else if ln.sweep || w.is_some() { St::Watch } else { St::Current };
                let p = ln.product.as_str();
                let cls = if p == "land" || p == "tideLand" { "land" } else if p == "cordage" { "junior" } else { "income" };
                push(holder, true, true, rivaldebt::kept(ln.balance.0, ln.share), status, cls, Some(ln.ratePct.0), Some(ln.originM.0), w.is_some_and(|w| w.cause.as_str() == "balloon"));
            }
        }
        if let Some(mz) = h.mezz.as_ref().and_then(|m| m.val()).filter(|m| m.balance.0 > 0.0) {
            let status = if oo(mz.arrearsMs, 0.0) >= 1.0 || (w.is_some() && loan.is_none()) { St::Default } else if w.is_some() { St::Watch } else { St::Current };
            push(mz.holder.clone().unwrap_or_else(|| "Cordage Debt Partners".into()), true, false, mz.balance.0, status, "junior", Some(mz.ratePct.0), Some(mz.originM.0), false);
        }
    }
    if let Some(f) = s.facility.as_ref().filter(|f| f.balance.0 > 0.0) {
        let status = if oo(f.arrearsMs, 0.0) >= 1.0 { St::Default } else if f.sweep == Some(true) { St::Watch } else { St::Current };
        push(f.lender.clone(), true, false, f.balance.0, status, "income", Some(f.ratePct.0), Some(f.originM.0), pool_past_date(f));
    }
    for (_, d) in s.developments.0.iter() {
        if !(d.loanBalance.0 > 0.0) { continue; }
        push(rivaldebt::builds_with(d).into(), true, false, rivaldebt::kept(d.loanBalance.0, d.share), St::Current, "construction", Some(d.ratePct.0), None, false);
    }
    out
}
fn city_loan_book(s: &GameState) -> Vec<BookLoan> {
    let mut out = your_loans(s);
    let cl = T::CONSTRUCTION_LENDER;
    let mut push = |holder: String, player: bool, senior: bool, balance: f64, status: St, cls: &'static str, rate: Option<f64>, origin_m: Option<f64>| {
        out.push(BookLoan { holder, player, senior, balance, status, cls, rate, origin_m, late: false });
    };
    if let Some(cls) = &s.cityLoans {
        for (_, x) in cls.0.iter() {
            if !(x.balance.0 > 0.0) || truthy(&x.heldBy) { continue; }
            let status = match x.status.as_str() { "workout" => St::Default, "watch" => St::Watch, _ => St::Current };
            let rate = match (x.spread, &x.cap) { (Some(sp), Some(_)) => short_index_of(&s.econ) + sp.0, _ => x.ratePct.0 };
            push(x.lender.clone(), false, true, x.balance.0 * oo(x.share, 1.0), status, cls_of(&x.klass, x.product.as_deref()), Some(rate), Some(x.originM.0));
        }
    }
    if let Some(sl) = &s.streetLoans {
        for (_, x) in sl.0.iter() {
            if !(x.balance.0 > 0.0) { continue; }
            push(x.lender.clone(), false, true, x.balance.0 * oo(x.share, 1.0), st_of(x.status.as_str()), cls_of(&x.klass, Some(&x.product)), Some(x.ratePct.0), Some(x.originM.0));
        }
    }
    for (_, _, lender, second, balance) in super::portfolios::owed_till_sold(s) {
        push(lender.to_string(), false, !second, balance, St::Current, if second { "junior" } else { "income" }, None, None);
    }
    for r in &s.rivals {
        if r.failedM.is_some() || !(oo(r.lineBal, 0.0) > 0.0) || !truthy(&r.lineBank) { continue; }
        let sm = oo(r.stressMs, 0.0);
        let status = if sm >= 3.0 { St::Default } else if sm > 0.0 { St::Watch } else { St::Current };
        push(r.lineBank.clone().unwrap(), false, false, r.lineBal.unwrap().0, status, "income", None, None);
    }
    for j in s.cityJobs.as_deref().unwrap_or(&[]) {
        if !truthy(&j.firmId) {
            if let Some(m) = j.merchant.as_ref().filter(|m| truthy(&m.lender) && m.loan.0 > 0.0) {
                let status = if j.orphaned == Some(true) { St::Default } else { St::Current };
                push(m.lender.clone().unwrap(), false, false, m.loan.0, status, "construction", None, None);
                continue;
            }
        }
        if !truthy(&j.firmId) || !(oo(j.debt, 0.0) > 0.0) { continue; }
        let status = if j.orphaned == Some(true) { St::Default } else if j.repudiatedM.is_some() { St::Watch } else { St::Current };
        push(j.lender.clone().unwrap_or_else(|| cl.into()), false, false, rivaldebt::kept(oo(j.debt, 0.0), j.share), status, "construction", j.ratePct.map(|r| r.0), None);
    }
    out
}

fn desk_totals(book: &[BookLoan], orig_m: f64) -> Vec<(String, Totals)> {
    let mut by: Vec<(String, Totals)> = Vec::new();
    for x in book {
        let i = match by.iter().position(|(k, _)| *k == x.holder) { Some(i) => i, None => { by.push((x.holder.clone(), Totals::default())); by.len() - 1 } };
        let t = &mut by[i].1;
        t.named += x.balance;
        if x.status == St::Default { t.defaulted += x.balance; } else if x.status == St::Watch { t.watch += x.balance; }
        if x.player { t.yours += x.balance; }
        let j = match t.by_cls.iter().position(|(k, _)| *k == x.cls) { Some(j) => j, None => { t.by_cls.push((x.cls, Cls::default())); t.by_cls.len() - 1 } };
        let c = &mut t.by_cls[j].1;
        c.bal += x.balance; c.n += 1.0;
        if x.status == St::Default { c.def += x.balance; } else if x.status == St::Watch { c.watch += x.balance; }
        if x.status != St::Default {
            if let Some(r) = x.rate.filter(|r| r.is_finite()) { t.coupon_yr += x.balance * r / 100.0; t.rated += x.balance; }
        }
        if x.origin_m == Some(orig_m) && x.senior { t.orig += x.balance; }
    }
    by
}

// ── the receiver, the deposits, the losses ──────────────────────────────

/// tickReceivership: the receiver pays out the claims that are due.
fn tick_receivership(s: &mut GameState) {
    let month = s.month.0;
    let due: Vec<_> = match &s.receivership { Some(r) if !r.is_empty() => r.iter().filter(|r| month >= r.payM.0).cloned().collect(), _ => return };
    if due.is_empty() { return; }
    for r in &due {
        s.cash = JsNum(s.cash.0 + r.amount.0);
        log_books(s, if r.seizedM.is_some() { "sold" } else { "interest" }, r.amount.0);
        news(s, NewsItemKind::Deal, format!("Failed bank recovery · {} · {} returned to you.", r.from, usd_short(r.amount.0)), None);
    }
    if let Some(r) = &mut s.receivership { r.retain(|r| month < r.payM.0); }
}

fn posted_base(policy: f64) -> f64 { max(0.05, 0.6 * policy - 0.15) }
fn fundable(l: &Lender) -> f64 { max(0.0, l.book.0 - max(0.0, l.capital.0)) }
fn core_need(l: &Lender) -> f64 { fundable(l) * (1.0 - wholesale_of(&l.name)) / T::DEPOSIT_LDR }
fn dep_rate(l: &Lender) -> f64 { l.dep.as_ref().unwrap().rate.unwrap().0 }

/// tickDeposits: the town's deposits follow the banks' lending and move between banks on rate and safety.
fn tick_deposits(s: &mut GameState, panic: f64) {
    let policy = match s.econ.nat.as_ref() { Some(n) => n.policy.0, None => max(0.05, short_index_of(&s.econ) - 0.15) };
    let ls = s.lenders.as_mut().unwrap();
    let banks: Vec<usize> = (0..ls.len()).filter(|&i| ls[i].kind.as_str() == "bank" && ls[i].failedM.is_none()).collect();
    if banks.is_empty() { return; }
    for &i in &banks {
        let l = &mut ls[i];
        if l.dep.as_ref().is_some_and(|d| d.rate.is_some()) { continue; }
        let d = core_need(l);
        let un = T::get(T::LENDER_UNINSURED, &l.name).unwrap_or(0.35);
        l.dep = Some(Deposits { total: JsNum(round(d)), uninsuredShare: JsNum(un), rate: Some(JsNum(fixed(posted_base(policy), 3))), wholesale: None, liquid: None, flowYr: None, hist: None });
    }
    let tot: f64 = banks.iter().fold(0.0, |a, &i| a + ls[i].dep.as_ref().unwrap().total.0);
    let rbar = if tot > 0.0 { banks.iter().fold(0.0, |a, &i| a + ls[i].dep.as_ref().unwrap().total.0 * dep_rate(&ls[i])) / tot } else { posted_base(policy) };
    let usual_gap = policy - posted_base(policy);
    let drain = crate::fmath::exp(-0.04 * max(0.0, (policy - rbar) - usual_gap));
    let need = banks.iter().fold(0.0, |a, &i| a + core_need(&ls[i]));
    let tnext = tot + (need * drain - tot) / 12.0;
    let mut nsum = 0.0;
    for &i in &banks { nsum += core_need(&ls[i]); }
    let nb = banks.len() as f64;
    let mut safety = Vec::new();
    let mut want = Vec::new();
    let mut wsum = 0.0;
    for &i in &banks {
        let l = &ls[i];
        let weak = max(0.0, min(1.0, 1.0 - capital_ratio(l) / max(0.01, cap_ratio_target(&l.name))));
        let fear = 1.5 * weak + if panic > 0.0 { panic * (0.35 + weak) * 0.5 } else { 0.0 };
        let sf = max(0.15, 1.0 - l.dep.as_ref().unwrap().uninsuredShare.0 * fear);
        safety.push(sf);
        let w = (if nsum > 0.0 { core_need(l) / nsum } else { 1.0 / nb }) * crate::fmath::exp(T::RATE_PULL * (dep_rate(l) - rbar)) * sf;
        want.push(w); wsum += w;
    }
    let mut share = Vec::new();
    let mut ssum = 0.0;
    for (j, &i) in banks.iter().enumerate() {
        let l = &ls[i];
        let cur = if tot > 0.0 { l.dep.as_ref().unwrap().total.0 / tot } else { 1.0 / nb };
        let tgt = if wsum > 0.0 { want[j] / wsum } else { cur };
        let speed = if tgt < cur { T::STICKY + 0.25 * (1.0 - safety[j]) } else { T::STICKY };
        let sh = max(0.0, cur + speed * (tgt - cur));
        share.push(sh); ssum += sh;
    }
    for (j, &i) in banks.iter().enumerate() {
        let f = fundable(&ls[i]);
        let below = capital_ratio(&ls[i]) < cap_ratio_target(&ls[i].name) * 0.8;
        let kw = wholesale_of(&ls[i].name);
        let d = ls[i].dep.as_mut().unwrap();
        let dd = round(tnext * if ssum > 0.0 { share[j] / ssum } else { 0.0 });
        let mut hist = d.hist.take().unwrap_or_default();
        hist.push(JsNum(dd));
        if hist.len() > 13 { hist.drain(..hist.len() - 13); }
        if hist.len() >= 13 && hist[0].0 > 0.0 { d.flowYr = Some(JsNum(fixed(dd / hist[0].0 - 1.0, 4))); }
        d.hist = Some(hist);
        d.total = JsNum(dd);
        let wh = round(max(0.0, f + T::LIQ_TARGET * dd - dd));
        d.wholesale = Some(JsNum(wh));
        let liq = round(dd + wh - f);
        d.liquid = Some(JsNum(liq));
        let lean = if f > 0.0 { wh / f - kw } else { 0.0 };
        let idle = if dd > 0.0 { max(0.0, liq / dd - 0.2) } else { 0.0 };
        let mut adj = max(-0.5, min(1.25, 1.5 * lean - 2.0 * idle));
        if below { adj = min(adj, (rbar - posted_base(policy)) + 0.75); }
        let tgt = max(0.05, posted_base(policy) + adj);
        let r = d.rate.unwrap().0;
        d.rate = Some(JsNum(fixed(r + (if tgt > r { 0.15 } else { 0.3 }) * (tgt - r), 3)));
    }
}

/// What Treasury bills pay a bank.
fn bills_rate(e: &Econ) -> f64 { max(0.0, e.nat.as_ref().map_or(short_index_of(e), |n| n.policy.0) - T::BILL_FUNDS_GAP_PCT) }
/// bankFunding: a bank's all-in cost of funds, % of its book a year, and the share of the book borrowed.
fn bank_funding(s: &GameState, l: &Lender) -> Option<(f64, f64)> {
    let d = l.dep.as_ref()?;
    let rate = d.rate?.0;
    if l.kind.as_str() != "bank" || !(l.book.0 > 0.0) { return None; }
    let e = &s.econ;
    let short = short_index_of(e);
    let bills = bills_rate(e);
    let ws = T::WHOLESALE_SPREAD + 1.5 * max(0.0, 1.0 - e.nat.as_ref().and_then(|n| n.creditNat).map_or(1.0, |v| v.0));
    let (w, liq) = (oo(d.wholesale, 0.0), oo(d.liquid, 0.0));
    let annual = d.total.0 * rate + w * (short + ws) - liq * bills;
    Some((annual / l.book.0, w / l.book.0))
}

/// trackLosses: this month's losses and balances into the desk's 36-month experience.
fn track_losses(l: &mut Lender, named: &Totals) {
    let mut loss_ew = l.lossEw.take().unwrap_or(JsMap::new());
    let mut bal_ew = l.balEw.take().unwrap_or(JsMap::new());
    // the same two over a year: what every lender in town reads of the others' losses (pricing::losses_ahead)
    let (mut loss_yr, mut bal_yr) = (l.lossYr.take().unwrap_or(JsMap::new()), l.balYr.take().unwrap_or(JsMap::new()));
    for c in CLASSES {
        let bal = named.by_cls.iter().find(|(k, _)| *k == c).map_or(0.0, |(_, x)| x.bal);
        if bal_ew.get(c).is_none() { bal_ew.set(c, JsNum(bal)); loss_ew.set(c, JsNum(bal * T::get(T::PRIOR_EL, c).unwrap() / 100.0)); }
        let b = bal_ew.get(c).unwrap().0;
        bal_ew.set(c, JsNum(b + (bal - b) / 36.0));
        // a recovery on an earlier month's loss is income, not a month of negative losses to price off
        let lm = max(0.0, l.lossM.as_ref().and_then(|m| m.get(c)).map_or(0.0, |v| v.0));
        let le = loss_ew.get(c).map_or(f64::NAN, |v| v.0);
        loss_ew.set(c, JsNum(le + ((lm * 12.0) - le) / 36.0));
        // (a save from before these were kept starts at the industry's usual year)
        let (ly, by) = (loss_yr.get(c).map_or(bal * T::get(T::PRIOR_EL, c).unwrap() / 100.0, |v| v.0), bal_yr.get(c).map_or(bal, |v| v.0));
        loss_yr.set(c, JsNum(ly + ((lm * 12.0) - ly) / 12.0));
        bal_yr.set(c, JsNum(by + (bal - by) / 12.0));
    }
    l.lossYr = Some(loss_yr);
    l.balYr = Some(bal_yr);
    l.lossEw = Some(loss_ew);
    l.balEw = Some(bal_ew);
    l.lossM = Some(JsMap::new());
}
/// expectedLoss: the desk's own experience on a class, by its credibility, and the industry's rate.
fn expected_loss(l: &Lender, c: &str) -> f64 {
    let prior = T::get(T::PRIOR_EL, c).unwrap();
    let ew = |m: &Option<JsMap<JsNum>>, k: &str| m.as_ref().and_then(|m| m.get(k)).map_or(0.0, |v| v.0);
    let b = ew(&l.balEw, c);
    let own = if b > 1.0 { 100.0 * ew(&l.lossEw, c) / b } else { prior };
    let mut tot = 0.0;
    for k in CLASSES { tot += ew(&l.balEw, k); }
    let w = (2.0 / 3.0) * (b / max(1.0, b + 0.1 * tot));
    (1.0 - w) * prior + w * own
}

pub(crate) fn insured_limit(s: &GameState) -> f64 { 100_000.0 * oo(s.depositCover, 1.0) * s.econ.costIdx.0 }
/// maybeRaiseInsurance: the first bank to fail in a national recession, or beside another failure, raises the limit for good.
fn maybe_raise_insurance(s: &mut GameState, i: usize) {
    let ls = s.lenders.as_deref().unwrap();
    if oo(s.depositCover, 1.0) > 1.0 || ls[i].kind.as_str() != "bank" { return; }
    let systemic = s.econ.nat.as_ref().and_then(|n| n.recM).map_or(0.0, |v| v.0) > 0.0
        || ls.iter().enumerate().any(|(j, x)| j != i && x.failedM.is_some());
    if !systemic { return; }
    s.depositCover = Some(JsNum(2.5));
    let lim = insured_limit(s);
    news(s, NewsItemKind::Info, format!("Deposit insurance limit raised permanently to {} per depositor, per bank, 2.5x the old limit, after a bank failure.", usd_short(lim)), None);
}

/// repudiateCommitments: the receiver funds no further draws on the failed desk's construction loans.
fn repudiate_commitments(s: &mut GameState, name: &str) {
    let (mut jobs, mut exposed, mut mine) = (0.0, 0.0, 0.0);
    let month = s.month.0;
    let n = s.developments.0.len();
    for i in 0..n {
        let d = &s.developments.0[i].1;
        let desk = d.lender.as_deref().unwrap_or(T::CONSTRUCTION_LENDER);
        if desk != name || d.repudiatedM.is_some() { continue; }
        let room = max(0.0, d.commitment.0 - d.drawn.0);
        if room <= 0.0 { continue; }
        let rep = month + round(rrange(s, 3.0, 9.0));
        let d = &mut s.developments.0[i].1;
        d.repudiatedM = Some(JsNum(month));
        d.replaceM = Some(JsNum(rep));
        jobs += 1.0;
        exposed += room;
        if s.holdings.get(&s.developments.0[i].1.bbl).is_some() { mine += 1.0; }
    }
    let mut street = 0.0;
    let nj = s.cityJobs.as_ref().map_or(0, |v| v.len());
    for i in 0..nj {
        let j = &s.cityJobs.as_ref().unwrap()[i];
        if !truthy(&j.firmId) || j.orphaned == Some(true) || j.repudiatedM.is_some() { continue; }
        if j.lender.as_deref().unwrap_or(T::CONSTRUCTION_LENDER) != name { continue; }
        let rep = month + round(rrange(s, 3.0, 9.0));
        let j = &mut s.cityJobs.as_mut().unwrap()[i];
        j.repudiatedM = Some(JsNum(month));
        j.replaceM = Some(JsNum(rep));
        street += 1.0;
    }
    let pl = |n: f64| if n > 1.0 { "s" } else { "" };
    if street > 0.0 {
        news(s, NewsItemKind::Info, format!("{} has stopped funding construction loans on {} project{}. No further draws.", name, number_to_string(street), pl(street)), None);
    }
    if jobs == 0.0 { return; }
    let text = if mine > 0.0 {
        format!("Construction funding stopped on your project{}. {} had {} undrawn on {} project{} in the city, {} yours. The receiver will fund no further draws. Your drawn balance is still owed, and interest now comes from your cash, not the reserve. You fund the work until another lender takes over, 3 months out at the earliest.",
            pl(mine), name, usd_short(exposed), number_to_string(jobs), pl(jobs), number_to_string(mine))
    } else {
        format!("{} of undrawn construction loans canceled at failed lender {}. {} project{} lost funding.", usd_short(exposed), name, number_to_string(jobs), pl(jobs))
    };
    news(s, if mine > 0.0 { NewsItemKind::Warn } else { NewsItemKind::Info }, text, None);
}

/// types.ts raiseAlert, for a bank: the card, and the same line in the paper.
fn raise_bank_alert(s: &mut GameState, stops: bool, title: String, body: String, detail: String) {
    let id = oo(s.nextAlertId, 1.0);
    s.nextAlertId = Some(JsNum(id + 1.0));
    let q = s.month;
    let text = format!("{title}. {body}");
    let alerts = s.alerts.get_or_insert_with(Vec::new);
    alerts.push(Alert { id: JsNum(id), q, kind: serde_json::from_value(serde_json::json!("bank")).unwrap(), tone: serde_json::from_value(serde_json::json!("bad")).unwrap(), title, body, detail: Some(detail), bbl: None, why: None, stops: Some(stops) });
    news(s, NewsItemKind::Warn, text, None);
    let a = s.alerts.as_mut().unwrap();
    if a.len() > 8 { let k = a.len() - 8; a.drain(..k); }
}

fn bank_ev(k: &str, l: &Lender, n: JsMap<JsNum>, t: String) -> Ev {
    Ev { k: k.into(), a: Some(WhyEventA::Bank), aid: Some(l.id.clone()), name: Some(l.name.clone()), bbl: None, n: Some(n), t, m: None }
}
fn pct1(x: f64) -> String { to_fixed(x * 100.0, 1) }

// ── the month ───────────────────────────────────────────────────────────

/// What a national lender keeps for the loans on the buildings you have agreed to buy, until you close or the seller has the deposit.
pub(super) fn asked_by_you(s: &GameState, lender: &str) -> f64 {
    s.talks.iter().flat_map(|t| &t.0).filter(|(_, t)| t.agreed == Some(true)).filter_map(|(_, t)| t.asks.as_ref()?.get(lender)).fold(0.0, |a, v| a + v.0)
}
/// What each lender has promised on buildings going up, added up afresh, with what it has to do with you; what it has lent
/// since (rivaldebt.rs `lead`) is in its book now.
fn strike_promises(s: &mut GameState) {
    let now: Vec<(f64, f64, f64)> = s.lenders.iter().flatten().map(|l| (rivaldebt::promised_by(s, &l.name), owed_by_you(s, &l.name) + promised_to_you(s, &l.name), asked_by_you(s, &l.name))).collect();
    for (l, (v, you, asked)) in s.lenders.iter_mut().flatten().zip(now) {
        (l.promised, l.youAt, l.wrote) = ((v > 0.0).then(|| JsNum(round(v))), Some(JsNum(you + asked)), (asked > 0.0).then_some(JsNum(asked)));
    }
}
/// What each lender has lent and promised now over what it had when its month was struck, whoever to: its loans are added up
/// again wherever others are about to borrow. Between two counts what is signed and repaid moves it (rivaldebt.rs `moved`).
pub fn recount(s: &mut GameState) {
    let desks = desk_totals(&city_loan_book(s), 0.0);
    let now: Vec<(f64, f64)> = s.lenders.iter().flatten().map(|l| {
        let (named, yours) = desks.iter().find(|(k, _)| *k == l.name).map_or((0.0, 0.0), |(_, t)| (t.named, t.yours));
        let asked = asked_by_you(s, &l.name);
        (named + rivaldebt::promised_by(s, &l.name) + asked, yours + promised_to_you(s, &l.name) + asked)
    }).collect();
    for (l, (out, you)) in s.lenders.iter_mut().flatten().zip(now) {
        if l.namedOnly != Some(true) || l.failedM.is_some() { continue; }
        (l.wrote, l.youAt) = (Some(JsNum(round(out - l.book.0 - oo(l.promised, 0.0)))).filter(|v| v.0 != 0.0), Some(JsNum(you)));
    }
}
/// tickLenders: one month of being a bank, for every desk in town.
pub fn tick_lenders(s: &mut GameState) {
    let month = s.month.0;
    {
        let st = underwriting_standards(s);
        let conduit_ok = lender_appetite(s, T::CONDUIT_PRODUCT_LENDER) >= 0.12 && nat_win(s) >= 0.6;
        let window_shut = !conduit_ok;
        let was = s.econ.debtShut == Some(true);
        let shut = if was { window_shut && st <= -0.15 } else { window_shut && st <= -0.5 };
        // its news is the standards' own (creditnews.rs band_month), told the month they cross
        s.econ.debtShut = Some(shut);
    }
    tick_receivership(s);
    assert!(s.lenders.as_ref().is_some_and(|l| !l.is_empty()), "tickLenders: a state with no lenders (initLenders) is not ported");
    // recountYours
    let desks = desk_totals(&city_loan_book(s), month - 1.0);
    for l in s.lenders.as_mut().unwrap().iter_mut() { l.yours = JsNum(round(desks.iter().find(|(k, _)| *k == l.name).map_or(0.0, |(_, t)| t.yours))); }
    strike_promises(s);
    // the tape of new lending
    {
        let by = JsMap::of(desks.iter().filter(|(_, t)| t.orig > 0.0).map(|(k, t)| (k.clone(), JsNum(round(t.orig)))).collect());
        let cmp = s.loanCompete.take();
        let tape = s.loanTape.get_or_insert_with(Vec::new);
        tape.push(GameStateLoanTapeItem { m: JsNum(month - 1.0), by, cmp });
        if tape.len() > 12 { let k = tape.len() - 12; tape.drain(..k); }
    }
    // contagion
    let mut panic = 0.0;
    {
        let ls = s.lenders.as_deref().unwrap();
        let down: Vec<&Lender> = ls.iter().filter(|l| l.failedM.is_some()).collect();
        if !down.is_empty() {
            let newest = down.iter().fold(f64::NEG_INFINITY, |a, l| max(a, l.failedM.unwrap().0));
            let since = max(0.0, month - newest);
            panic = max(0.25, crate::fmath::exp(-since / 9.0)) * min(1.6, 0.75 + 0.45 * down.len() as f64);
        }
        panic = max(panic, s.econ.panic.as_ref().map_or(0.0, |p| p.force.0));
    }
    tick_deposits(s, panic);
    let price_level = super::room::price_level(&s.econ);
    let n = s.lenders.as_ref().unwrap().len();
    let mut opened = false;
    for i in 0..n {
        let mut l = s.lenders.as_ref().unwrap()[i].clone();
        let t = desks.iter().find(|(k, _)| *k == l.name).map(|(_, t)| t);
        let opening = l.namedOnly != Some(true);
        lender_month(s, &mut l, i, t, panic, price_level, month);
        let (name, set) = (l.name.clone(), opening && l.namedOnly == Some(true));
        s.lenders.as_mut().unwrap()[i] = l;
        if set {
            rivaldebt::opening_shares(s, &name);
            let kept = desk_totals(&city_loan_book(s), month - 1.0).into_iter().find(|(k, _)| *k == name).map_or((0.0, 0.0), |(_, t)| (t.named, t.yours));
            let l = &mut s.lenders.as_mut().unwrap()[i];
            (l.book, l.namedBook, l.yours) = (JsNum(round(kept.0)), Some(JsNum(round(kept.0))), JsNum(round(kept.1)));
            opened = true;
        }
    }
    if opened { strike_promises(s); }
    if month % 3.0 == 0.0 {
        for l in s.lenders.as_mut().unwrap().iter_mut() {
            let cr = fixed(capital_ratio(l), 4);
            let h = l.capHist.get_or_insert_with(Vec::new);
            h.push(JsNum(cr));
            if h.len() > 200 { h.remove(0); }
        }
    }
    super::aptcap::month(s);
    price_desks(s);
    credit_window(s);
    super::devdesk::strike(s);
    super::creditnews::month(s);
}

fn lender_month(s: &mut GameState, l: &mut Lender, i: usize, desk: Option<&Totals>, panic: f64, price_level: f64, month: f64) {
    // (a save from before the agency had a kind of its own keeps it with the insurers)
    if T::get(T::LENDER_KIND, &l.name) == Some("agency") { l.kind = LenderKind::Agency; }
    let kind = l.kind.as_str();
    l.namedBook = Some(JsNum(round(desk.map_or(0.0, |t| t.named))));
    l.namedDefault = Some(JsNum(round(desk.map_or(0.0, |t| t.defaulted))));
    if l.failedM.is_some() && l.namedOnly == Some(true) { l.book = l.namedBook.unwrap(); }
    if let Some(fm) = l.failedM {
        if month - fm.0 >= oo(l.reopenM, 18.0) {
            let cr = cap_ratio_target(&l.name);
            if let Some(d) = &mut l.dep { d.total = JsNum(round(d.total.0 * 0.55)); }
            l.book = JsNum(desk.map_or(0.0, |t| t.named));
            l.capital = JsNum(round(max(l.book.0 * cr, capital_floor(&l.name, kind, price_level)) * 1.15));
            l.delinquent = JsNum(desk.map_or(0.0, |t| t.defaulted) / max(1.0, l.book.0));
            l.appetite = JsNum(0.75);
            l.chargeOffsYr = JsNum(0.0); l.netIncomeYr = JsNum(0.0);
            if let Some(rec) = s.bankFails.as_mut().and_then(|b| b.iter_mut().rev().find(|b| b.lender == l.name && b.reopenedM.is_none())) { rec.reopenedM = Some(JsNum(month)); }
            l.failedM = None; l.reopenM = None;
            l.lossM = Some(JsMap::new());
            news(s, NewsItemKind::Info, format!("{} is lending again under new ownership, with lower volume and tighter terms. Its bad loans stayed with the receiver.", l.name), None);
        }
        l.lossM = Some(JsMap::new());
        return;
    }
    let target = cap_ratio_target(&l.name);
    let kw = wholesale_of(&l.name);
    let zero = Totals::default();
    let named = desk.unwrap_or(&zero);
    let e = &s.econ;
    if l.namedOnly != Some(true) && s.streetLoans.is_some() {
        let before = l.book.0;
        let after = named.named;
        let floor = capital_floor(&l.name, kind, price_level);
        if before > 0.0 { l.capital = JsNum(round(max(floor, l.capital.0 * after / before))); }
        if let Some(d) = l.dep.as_mut().filter(|_| before > 0.0) {
            let f = max(after, 1.0) / before;
            d.total = JsNum(round(d.total.0 * f));
            if let Some(w) = d.wholesale { d.wholesale = Some(JsNum(round(w.0 * f))); }
            if let Some(q) = d.liquid { d.liquid = Some(JsNum(round(q.0 * f))); }
            if let Some(h) = &mut d.hist { for x in h.iter_mut() { *x = JsNum(round(x.0 * f)); } }
        }
        l.anonBook = None; l.anonDelinq = None;
        l.namedOnly = Some(true);
    }
    l.book = JsNum(round(named.named));
    let spread = T::get(T::BOOK_SPREAD, kind).unwrap_or(1.9);
    let idx = e.indexRate.0;
    let performing = max(0.0, l.book.0 - named.defaulted);
    let unrated = max(0.0, performing - named.rated);
    let interest_yr = named.coupon_yr + unrated * (idx + spread) / 100.0;
    l.bookYield = Some(JsNum(fixed(if performing > 0.0 { (interest_yr / performing) * 100.0 } else { oo(l.bookYield, idx + spread) }, 4)));
    let interest = interest_yr / 12.0;
    let base_fund = match kind { "bank" => max(0.0, idx - 2.2), "life" => max(0.0, idx - 0.3), "conduit" => idx + 0.3,
        "agency" => idx + super::pricing::agency_bond_spread(super::pricing::corp_spread_new(e)), _ => short_index_of(e) + super::pricing::fund_line_spread(e) };
    let hl = e.history.len();
    let then = if hl >= 13 { e.history[hl - 13].indexRate.0 } else { idx };
    let hot = max(0.0, idx - then - 0.6);
    let nw = nat_win(s);
    let conduit_open = kind == "conduit" && nw >= 0.6;
    // (sold on as they are made, its loans pay the bond buyers all of their rate but the lender's own part)
    let passed_on = conduit_open || kind == "agency";
    let fund_target = if passed_on { oo(l.bookYield, idx + spread) - T::get(T::NORMAL_NIM, kind).unwrap_or(1.6) } else { base_fund + hot * kw };
    if l.fundCost.is_none() { l.fundCost = Some(JsNum(base_fund)); }
    let bf = bank_funding(s, l);
    let fc = l.fundCost.unwrap().0;
    l.fundCost = Some(JsNum(if let Some((cost, _)) = bf { fixed(cost, 4) }
        else if passed_on { fixed(fund_target, 4) }
        else if kind == "life" { fixed(fc + 0.008 * (fund_target - fc), 4) }
        // (a fund's lines float with the short rate, as its loans do: pricing.rs charges for them that way)
        else if kind == "fund" { fixed(base_fund, 4) }
        else { fixed(fc + (if fund_target > fc { 0.22 } else { 0.07 }) * (fund_target - fc), 4) }));
    let weak = max(0.0, min(1.5, 1.0 - capital_ratio(l) / max(0.01, target)));
    l.panicBps = Some(JsNum(if panic > 0.0 { fixed(1.5 * panic * bf.map_or(kw, |b| b.1) * (0.35 + weak), 3) } else { 0.0 }));
    let all_in = max(0.0, l.fundCost.unwrap().0 + oo(l.panicBps, 0.0));
    // a bank's capital past its loans is in Treasury bills, and earns what they pay
    let idle = if kind == "bank" { max(0.0, l.capital.0 - l.book.0) } else { 0.0 };
    let funding = (l.book.0 * all_in - idle * bills_rate(e)) / 100.0 / 12.0;
    l.delinquent = JsNum(min(1.0, named.defaulted / max(1.0, l.book.0)));
    l.typeBook = Some(JsMap::of(named.by_cls.iter().map(|(k, c)| (k.to_string(), LenderTypeBookEntry { bal: JsNum(c.bal), def: JsNum(c.def), watch: JsNum(c.watch), n: JsNum(c.n) })).collect()));
    // The month's losses less its recoveries, at the share of them that moved this capital when they were booked
    // (charge_lender_loss: a bank's CRE slice bears BANK_CRE_SHARE of each). Taking the whole loss here and adding the
    // whole loss back below handed a bank the other 73% of it.
    let booked = l.lossM.as_ref().map_or(0.0, |m| m.0.iter().fold(0.0, |a, (_, v)| a + v.0));
    let losses = if l.kind == LenderKind::Bank { booked * T::BANK_CRE_SHARE } else { booked };
    track_losses(l, named);
    let fund_all = fundable(l);
    let core_sh = if kind == "bank" && fund_all > 0.0 { max(0.0, min(1.0, (fund_all - l.dep.as_ref().and_then(|d| d.wholesale).map_or(0.0, |v| v.0)) / fund_all)) } else { 1.0 };
    let opex_of = |k: &str| T::get(T::LENDER_OPEX_PCT, k).unwrap_or(0.0);
    let opex_pct = if kind == "bank" {
        let lend = T::get(T::LENDING_OPEX_PCT, "bank").unwrap_or(0.0);
        lend + (opex_of("bank") - lend) * core_sh
    } else { opex_of(kind) };
    let opex = (l.book.0 * opex_pct) / 100.0 / 12.0;
    let tax = T::get(T::LENDER_TAX_RATE, kind).unwrap_or(0.0);
    // A bank's capital here is its property loans' share of the whole bank's, so the rest of the bank's losses fall on it
    // too: what they come to over a normal year's (their own rates pay for those), on the book the share stands for.
    let others = if kind == "bank" { l.book.0 * (1.0 - T::BANK_CRE_SHARE) * other_losses_pct(&s.econ) / 100.0 / 12.0 } else { 0.0 };
    let pre = interest - funding - losses - others - opex;
    let net = round(pre * (1.0 - tax));
    {
        let y = l.incYr.get_or_insert(LenderIncome { interest: JsNum(0.0), funding: JsNum(0.0), losses: JsNum(0.0), others: None, opex: JsNum(0.0), tax: JsNum(0.0), writeOffs: None });
        y.interest = JsNum(y.interest.0 + round(interest)); y.funding = JsNum(y.funding.0 + round(funding));
        y.losses = JsNum(y.losses.0 + round(losses)); y.opex = JsNum(y.opex.0 + round(opex));
        y.tax = JsNum(y.tax.0 + round(pre - net));
        if kind == "bank" { y.others = Some(JsNum(oo(y.others, 0.0) + round(others))); }
    }
    l.netIncomeYr = JsNum(l.netIncomeYr.0 + net);
    l.capital = JsNum(round(l.capital.0 + net + losses));
    if kind == "conduit" && conduit_open && l.capital.0 < l.book.0 * target {
        let c = l.capital.0;
        l.capital = JsNum(round(c + (l.book.0 * target - max(c, 0.0)) / 12.0 + max(0.0, -c) / 12.0));
    }
    // what the desk earns on its capital against its parent's cost of equity (lenders.ts earns, step 6)
    let nim = oo(l.bookYield, idx + spread) - max(0.0, oo(l.fundCost, 0.0) + oo(l.panicBps, 0.0));
    let coe = (idx + T::get(T::EQUITY_BETA, kind).unwrap_or(0.5) * T::EQUITY_PREMIUM_PTS) / 100.0;
    // (a debt fund is held to what it charges for: its partners' return past its lines, its points at closing counted)
    let (eq_charge, points) = if kind == "fund" { super::pricing::fund_partners(super::pricing::fund_line_spread(&s.econ) + oo(l.panicBps, 0.0), "cordage") }
        else { (100.0 * coe * target / max(0.5, 1.0 - tax), 0.0) };
    let margin = nim + points;
    // (the agency is refilled whatever it earns, and lends on: the Treasury has stood behind the two that exist since
    // September 2008, and they made 86% of apartment loans in 2009 https://www.gao.gov/assets/650/649237.txt)
    let agency = kind == "agency";
    let earns = agency || margin >= opex_of(kind) + expected_loss(l, "income") + eq_charge;
    let mut funded = false;
    let par = parent_of(&l.name);
    let parent_open = par.is_some() && (if kind == "conduit" { conduit_open } else if kind == "life" || agency { true } else { nw >= 0.6 });
    // (what a national lender has promised, on buildings going up and on the ones you have agreed to buy, takes its capital as
    // a loan does)
    let asked = asked_by_you(s, &l.name);
    let out = max(0.0, l.book.0) + if par.is_some() { oo(l.promised, 0.0) + asked } else { 0.0 };
    let under = par.is_some() && kind != "conduit" && l.capital.0 < target * out && earns;
    if parent_open && (oo(l.parentCall, 0.0) > 0.0 || asked > 0.0 || under) {
        let want = (target * (out + oo(l.parentCall, 0.0)) - l.capital.0).ceil();
        if want > 0.0 {
            l.capital = JsNum(l.capital.0 + want);
            l.parentYr = Some(JsNum(oo(l.parentYr, 0.0) + want));
            funded = true;
        }
    }
    l.parentCall = Some(JsNum(0.0));
    let buffer = max(out * target, capital_floor(&l.name, kind, price_level)) * 1.15;
    if l.capital.0 > buffer && !funded {
        // a lender with a parent holds a share of its parent's capital, and what it does not lend goes back
        let div = if par.is_some() { round((l.capital.0 - buffer) * 0.08) } else { bank_dividend(l, buffer) };
        l.capital = JsNum(l.capital.0 - div);
        l.divYr = Some(JsNum(oo(l.divYr, 0.0) + div));
    }
    let cr = capital_ratio(l);
    let raw = cr / max(0.01, target);
    let break_even = opex_of(kind) + expected_loss(l, "income") + eq_charge;
    let nim_fac = if agency { 1.0 } else { max(0.25, min(1.0, margin / max(0.1, break_even))) };
    let stressed = if l.book.0 > 0.0 { (named.defaulted + 0.5 * named.watch) / l.book.0 } else { 0.0 };
    let watch_fac = max(0.4, min(1.0, 1.0 - 4.0 * max(0.0, stressed - 0.03)));
    let flow = if kind == "bank" { l.dep.as_ref().and_then(|d| d.flowYr).map_or(0.0, |v| v.0) } else { 0.0 };
    let liq_fac = max(0.5, min(1.0, 1.0 + 2.0 * min(0.0, flow + 0.05)));
    // capital rations below target and is neutral above it; no cap (lenders.ts, step 6)
    let cap_fac = max(0.0, min(1.0, (raw - 0.55) / 0.45));
    l.appetite = JsNum(cap_fac * nim_fac * watch_fac * liq_fac * (if kind == "conduit" { max(0.25, min(1.0, nw)) } else { 1.0 }));
    {
        use super::creditnews::Brake;
        let share = |x: f64| if l.book.0 > 0.0 { x / l.book.0 } else { 0.0 };
        let bonds = if kind == "conduit" { max(0.25, min(1.0, nw)) } else { 1.0 };
        super::creditnews::held_back(s, l, &[(cap_fac, Brake::Capital(raw)), (nim_fac, Brake::Margin(margin, break_even, expected_loss(l, "income"))), (watch_fac, Brake::Late(share(named.defaulted), share(named.watch))),
            (liq_fac, Brake::Savers(flow)), (bonds, Brake::Bonds(nw))]);
    }

    if month % 12.0 == 0.0 && month > 0.0 {
        if let Some(y) = &l.incYr {
            l.keptPrev2 = l.incPrevYr.as_ref().map(|p| JsNum(p.netIncome.0 - p.dividends.0));
            l.incPrevYr = Some(LenderIncPrevYr { interest: y.interest, funding: y.funding, losses: y.losses, others: y.others, opex: y.opex, tax: y.tax, writeOffs: y.writeOffs, netIncome: l.netIncomeYr, dividends: JsNum(oo(l.divYr, 0.0)), chargeOffs: l.chargeOffsYr });
        }
        l.incYr = Some(LenderIncome { interest: JsNum(0.0), funding: JsNum(0.0), losses: JsNum(0.0), others: None, opex: JsNum(0.0), tax: JsNum(0.0), writeOffs: None });
        l.chargeOffsYr = JsNum(0.0); l.netIncomeYr = JsNum(0.0); l.divYr = Some(JsNum(0.0)); l.parentYr = Some(JsNum(0.0));
    }

    let mut closes = false;
    if kind == "bank" {
        if cr <= 0.02 { if l.criticalM.is_none() { l.criticalM = Some(JsNum(month)); } } else { l.criticalM = None; }
        closes = l.capital.0 <= 0.0 || l.criticalM.is_some_and(|c| month - c.0 >= 3.0);
    } else if kind == "life" { closes = cr < target * 0.175; }
    else if kind != "conduit" && !agency { closes = l.capital.0 <= 0.0; }
    if closes && par.is_some() && l.book.0 <= 0.0 && l.capital.0 >= 0.0 { closes = false; }
    if closes {
        l.criticalM = None;
        // bankOf: the first live non-conduit desk, or the one the player named
        let was_ours = {
            let ls = s.lenders.as_deref().unwrap();
            let live: Vec<&Lender> = ls.iter().filter(|x| x.failedM.is_none() && x.kind.as_str() != "conduit").collect();
            live.iter().find(|x| s.bankId.as_deref() == Some(x.id.as_str())).or(live.first()).is_some_and(|b| b.id == l.id)
        };
        l.failedM = Some(JsNum(month));
        maybe_raise_insurance(s, i);
        l.reopenM = Some(JsNum(if kind == "bank" { round(rrange(s, 1.0, 3.0)) } else { round(rrange(s, 24.0, 48.0)) }));
        l.receiverUntilM = Some(JsNum(month + round(rrange(s, 12.0, 30.0))));
        l.appetite = JsNum(0.0);
        if was_ours && kind == "bank" && l.capital.0 > 0.0 {
            news(s, NewsItemKind::Info, format!("{} failed and was acquired the same weekend. All deposits transferred, insured and uninsured. No loss to your account.", l.name), None);
        }
        let z = JsNum(0.0);
        let yr = l.incYr.clone().unwrap_or(LenderIncome { interest: z, funding: z, losses: z, others: None, opex: z, tax: z, writeOffs: None });
        let pv = l.incPrevYr.clone();
        let nii = (yr.interest.0 - yr.funding.0) + pv.as_ref().map_or(0.0, |p| p.interest.0 - p.funding.0);
        let loss_all = yr.losses.0 + oo(yr.others, 0.0) + pv.as_ref().map_or(0.0, |p| p.losses.0 + oo(p.others, 0.0)) + oo(yr.writeOffs, 0.0) + pv.as_ref().and_then(|p| p.writeOffs).map_or(0.0, |v| v.0);
        let opex_all = yr.opex.0 + pv.as_ref().map_or(0.0, |p| p.opex.0);
        let delinq = l.delinquent.0;
        let cvt = cr / max(0.01, target);
        let n = nmap(&[("capVsTarget", fixed(cvt, 3)), ("book", round(l.book.0)), ("delinquent", fixed(delinq, 4)),
            ("margin", round(nii)), ("losses", round(loss_all)), ("opex", round(opex_all)),
            ("nim", fixed(oo(l.bookYield, 0.0) - oo(l.fundCost, 0.0) - oo(l.panicBps, 0.0), 3)), ("panicBps", oo(l.panicBps, 0.0)),
            ("depositFlowYr", fixed(l.dep.as_ref().and_then(|d| d.flowYr).map_or(0.0, |v| v.0), 3)), ("dividendsYr", oo(l.divYr, 0.0))]);
        let t = format!("{} closed at {}x its capital target · since last January: margin {}, losses {}, operating costs {} · {}% of loans delinquent",
            l.name, to_fixed(cvt, 2), usd_short(nii), usd_short(loss_all), usd_short(opex_all), pct1(delinq));
        let causes = [l.lossWhy.map(|v| v.0), l.pitchWhy.map(|v| v.0)];
        let fail_why = why(s, bank_ev("bank.failed", l, n, t), &causes);
        let bf = s.bankFails.get_or_insert_with(Vec::new);
        bf.push(BankFailure { lender: l.name.clone(), kind: kind.into(), m: JsNum(month), book: JsNum(round(l.book.0)), delinq: JsNum(fixed(delinq, 4)), yours: JsNum(round(l.yours.0)), why: Some(JsNum(fail_why)), reopenedM: None, sold: None, soldFace: None, soldAsk: None });
        if bf.len() > 60 { bf.remove(0); }
        repudiate_commitments(s, &l.name);
        let body = match kind {
            "bank" => "Regulators closed the bank Friday and the deposit insurer sold it to an acquirer over the weekend. Branches open Monday under new owners, with new lending expected in 1 to 3 months. The receiver keeps the bad loans and will sell them over the next 1 to 2 years. Undrawn construction loans are canceled, and projects drawing on them need a new lender.",
            "life" => "The insurance commissioner has placed the company in rehabilitation. No new loans for years. A receiver now holds its loans and will not extend or negotiate.",
            _ => "The fund has exhausted its committed capital and is winding down. No new loans or extensions until a new fund is raised. Its loans will be sold.",
        };
        let detail = if l.yours.0 > 0.0 {
            format!("It held {} of your debt. {}% of its loans were delinquent.", usd_short(l.yours.0), pct1(delinq))
        } else {
            format!("{}% of its loans were delinquent. Capital target {}%.", pct1(delinq), to_fixed(target * 100.0, 1))
        };
        raise_bank_alert(s, l.yours.0 > 0.0 || was_ours, format!("{} has been closed", l.name), body.into(), detail);
    }
}

/// priceDesks: every desk's price parts, who is winning the town's lending, and a desk's price move said why.
fn price_desks(s: &mut GameState) {
    let mut won: Vec<(String, f64)> = Vec::new();
    let mut tot = 0.0;
    for t in s.loanTape.as_deref().unwrap_or(&[]) {
        for (k, v) in t.by.0.iter() {
            match won.iter_mut().find(|(x, _)| x == k) { Some(w) => w.1 += v.0, None => won.push((k.clone(), v.0)) }
            tot += v.0;
        }
    }
    let ls = s.lenders.as_deref().unwrap_or(&[]);
    let px: Vec<_> = ls.iter().map(|l| desk_pricing(s, l)).collect();
    let n = ls.len();
    let mut out = JsMap::new();
    for (i, p) in px.into_iter().enumerate() {
        let l = &mut s.lenders.as_mut().unwrap()[i];
        if l.failedM.is_none() {
            l.wonShare = if tot > 0.0 { Some(JsNum(fixed(won.iter().find(|(k, _)| *k == l.name).map_or(0.0, |w| w.1) / tot, 4))) } else { None };
        }
        l.px = Some(p.clone());
        out.set(&l.name.clone(), p);
    }
    for i in 0..n {
        let l = s.lenders.as_ref().unwrap()[i].clone();
        if l.failedM.is_some() { continue; }
        let q = l.px.as_ref().unwrap();
        let loss = q.dEl.get("income").map_or(0.0, |v| v.0);
        let fund = q.dFund.0;
        let pitch = fund + loss;
        let Some(noted) = l.pitchNoted else { s.lenders.as_mut().unwrap()[i].pitchNoted = Some(JsNum(fixed(pitch, 3))); continue; };
        let d = pitch - noted.0;
        if d.abs() < 0.25 { continue; }
        let top = if loss.abs() > fund.abs() { "loan losses" } else { "funding costs" };
        let sg = |x: f64| if x >= 0.0 { "+" } else { "" };
        let n = nmap(&[("delta", fixed(d, 2)), ("fund", fund), ("loss", loss), ("won", oo(l.wonShare, 0.0))]);
        let t = format!("{} {} its loan rates by {} points · funding {}{} · losses {}{}", l.name, if d > 0.0 { "raises" } else { "cuts" }, to_fixed(d.abs(), 2), sg(fund), to_fixed(fund, 2), sg(loss), to_fixed(loss, 2));
        let causes = [if loss.abs() > 0.05 { l.lossWhy.map(|v| v.0) } else { None }];
        let id = why(s, bank_ev(if d > 0.0 { "bank.widen" } else { "bank.sharpen" }, &l, n, t), &causes);
        news(s, NewsItemKind::Info, format!("{} {} loan rates by {} points. Largest factor in its pricing: {}.", l.name, if d > 0.0 { "raises" } else { "cuts" }, to_fixed(d.abs(), 2), top), Some(id));
        let lm = &mut s.lenders.as_mut().unwrap()[i];
        lm.pitchNoted = Some(JsNum(fixed(pitch, 3)));
        lm.pitchWhy = Some(JsNum(id));
    }
    s.econ.deskPx = Some(out);
}

/// The credit window is what the banks want to lend: capital-weighted appetite, read off their books.
fn credit_window(s: &mut GameState) {
    let ls = s.lenders.as_deref().unwrap_or(&[]);
    let (mut w, mut a) = (0.0, 0.0);
    let held = |l: &Lender| if l.failedM.is_some() { cap_ratio_target(&l.name) * max(0.0, l.book.0) } else { max(0.0, l.capital.0) };
    for l in ls {
        let cap = held(l);
        w += cap;
        a += cap * if l.failedM.is_some() { 0.0 } else { l.appetite.0 };
    }
    let sys_app = if w > 0.0 { a / w } else { 0.0 };
    s.bankApp = Some(JsNum(fixed(sys_app, 3)));
    let want = T::CREDIT_SHUT + (1.0 - T::CREDIT_SHUT) * max(0.0, sys_app);
    let ci = s.econ.creditIdx.0;
    let next = ci + (if want < ci { 0.16 } else { 0.055 }) * (want - ci);
    s.econ.creditIdx = JsNum(next);
    let noted = oo(s.creditNoted, next);
    if next < noted - 0.05 || next > noted + 0.08 {
        let tight = next < noted;
        let mut culprits: Vec<(usize, f64)> = ls.iter().enumerate().map(|(i, l)| (i, held(l) * (1.0 - min(1.0, if l.failedM.is_some() { 0.0 } else { l.appetite.0 })))).collect();
        culprits.sort_by(|x, y| { let c = y.1 - x.1; if c > 0.0 { std::cmp::Ordering::Greater } else if c < 0.0 { std::cmp::Ordering::Less } else { std::cmp::Ordering::Equal } });
        culprits.truncate(2);
        culprits.retain(|x| x.1 > 0.0);
        let mut causes = Vec::new();
        for &(i, _) in &culprits {
            let l = s.lenders.as_ref().unwrap()[i].clone();
            let tgt = max(0.01, cap_ratio_target(&l.name));
            let cvt = capital_ratio(&l) / tgt;
            let n = nmap(&[("appetite", fixed(l.appetite.0, 2)), ("capVsTarget", fixed(cvt, 2)), ("delinquent", fixed(l.delinquent.0, 3)), ("chargeOffsYr", round(l.chargeOffsYr.0)), ("depositFlowYr", fixed(l.dep.as_ref().and_then(|d| d.flowYr).map_or(0.0, |v| v.0), 3))]);
            let t = if l.failedM.is_some() { format!("{} is in receivership and lends nothing", l.name) } else {
                format!("{} appetite {} · capital {}x its target · {}% of loans delinquent{}", l.name, to_fixed(l.appetite.0, 2), to_fixed(cvt, 2), pct1(l.delinquent.0),
                    if l.chargeOffsYr.0 > 0.0 { format!(" · {} charged off this year", usd_short(l.chargeOffsYr.0)) } else { String::new() })
            };
            let causes_l = [l.lossWhy.map(|v| v.0), l.pitchWhy.map(|v| v.0)];
            causes.push(Some(why(s, bank_ev("bank.appetite", &l, n, t), &causes_l)));
        }
        let n = nmap(&[("creditIdx", fixed(next, 3)), ("was", fixed(noted, 3)), ("bankApp", oo(s.bankApp, 0.0))]);
        let t = format!("Credit window {} to {} (from {}) · lender appetite {}", if tight { "tightens" } else { "eases" }, to_fixed(next, 2), to_fixed(noted, 2), to_fixed(sys_app, 2));
        let ev = Ev { k: (if tight { "credit.tighten" } else { "credit.ease" }).into(), a: Some(WhyEventA::Bank), aid: None, name: None, bbl: None, n: Some(n), t, m: None };
        why(s, ev, &causes);
        s.creditNoted = Some(JsNum(fixed(next, 3)));
    } else if s.creditNoted.is_none() { s.creditNoted = Some(JsNum(fixed(next, 3))); }
}
