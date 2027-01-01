//! A firm's loan book on the city's record (rivalDebt.ts): the desks' room for
//! a borrower (deskRoom, deskWithRoom, debt.ts nameLimit), who writes a loan
//! (pickDesk on shopLoan: every open sheet's coupon to this borrower, its
//! record priced, held to the runner-up's term sheet), a mortgage written
//! (originateRow: one first mortgage a deed, syndicated past the desk's room,
//! floaters capped at the table) and renewed (renewRow), what a loan costs at
//! the table (streetLoanCost, originationCost), the corporate line (drawLine,
//! addToLine), paying debt down (payDown), a deed leaving with its loan
//! (dropDeed), what a sale retires (saleRelief), and the firm's debt re-summed
//! (syncDebt).
use crate::jsnum::{fixed, imul, max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::{firmbills, pricing, quote, ratecap, room};
use super::quote::Product;
use super::tables as T;

/// rivalDebt.ts hash01: a deterministic 0..1 from a string (FNV-1a).
pub fn hash01(s: &str) -> f64 {
    let mut h: i32 = 2166136261u32 as i32;
    for c in s.encode_utf16() { h ^= c as i32; h = imul(h, 16777619); }
    ((h as u32) % 100000) as f64 / 100000.0
}

/// syncDebt: the firm's debt, its rows, its line and its jobs' loans.
pub fn sync_debt(s: &mut GameState, i: usize) {
    let id = s.rivals[i].id.clone();
    let mut term = 0.0;
    for x in firmbills::rows_of(s, &id) { term += x.balance.0; }
    let jd = super::rivalbook::job_debt_of(s, &id);
    let r = &mut s.rivals[i];
    r.debt = JsNum(round(term + r.lineBal.map_or(0.0, |v| v.0) + jd));
}

/// debt.ts noteLoanClosed: a loan closed, on the borrower's record (made if absent) and the town's.
pub fn note_loan_closed(s: &mut GameState, rec: Option<CreditRecord>, term_m: f64) -> CreditRecord {
    let mut r = rec.unwrap_or(CreditRecord { loans: JsNum(0.0), defaults: JsNum(0.0) });
    r.loans = JsNum(r.loans.0 + 1.0);
    let b = s.creditBook.get_or_insert_with(|| GameStateCreditBook { loans: JsNum(0.0), termM: JsNum(0.0), defaults: JsNum(0.0), resolved: JsNum(0.0), ead: JsNum(0.0), loss: JsNum(0.0) });
    b.loans = JsNum(b.loans.0 + 1.0);
    b.termM = JsNum(b.termM.0 + max(1.0, term_m));
    r
}

fn single_name_cap(kind: LenderKind) -> f64 {
    match kind { LenderKind::Bank => 0.12, LenderKind::Life | LenderKind::Agency => 0.30, LenderKind::Conduit => 0.30, _ => 0.35 }
}
/// The most one lender holds against one borrower, whoever the borrower is.
pub fn name_limit(s: &GameState, l: &Lender) -> f64 { name_limit_at(s, &l.name, l.kind, l.capital.0, l.book.0) }
/// `name_limit` at a capital and a book of loans: a local bank's own limit is three quarters of the law's (15% of the
/// whole bank's capital), a national bank's is its biggest loan, and a lender that sells its loans on or has a parent
/// behind it has none.
pub fn name_limit_at(s: &GameState, name: &str, kind: LenderKind, capital: f64, book: f64) -> f64 {
    if T::get(T::LENDER_PARENT, name).is_some() {
        let most = quote::products().filter(|p| p.lender == name).fold(0.0, |a, p| max(a, p.max_loan));
        return if most > 0.0 { round(most * super::playerquote::size_area_scale(s) * s.econ.cpi.map_or(1.0, |v| v.0)) } else { f64::INFINITY };
    }
    if kind == LenderKind::Bank { return T::HOUSE_LIMIT_SHARE * T::LEGAL_LENDING_LIMIT * max(0.0, capital) / T::BANK_CRE_SHARE; }
    max(0.0, book) * single_name_cap(kind)
}
pub fn target_capital(name: &str) -> f64 { T::get(T::LENDER_CAPITAL_RATIO, name).unwrap_or(0.1) }
/// What a lender's capital, at its target, leaves it to lend anybody: its loans count against it, and so does what it
/// has promised on buildings going up and not yet paid out, and what it has lent and been repaid since those were added up
/// (`moved`, and lenders.rs `recount`).
pub(super) fn capital_left(l: &Lender) -> f64 {
    let n = |v: Option<JsNum>| v.map_or(0.0, |v| v.0);
    l.capital.0 / max(0.01, target_capital(&l.name)) - l.book.0 - n(l.promised) - n(l.wrote)
}
/// A lender has `by` more out than it had: what it can still lend falls by it there and then.
pub(super) fn moved(s: &mut GameState, lender: &str, by: f64) {
    if by == 0.0 { return; }
    let Some(l) = s.lenders.iter_mut().flatten().find(|l| l.name == lender && l.failedM.is_none() && l.namedOnly == Some(true)) else { return };
    l.wrote = Some(JsNum(round(l.wrote.map_or(0.0, |v| v.0) + by)));
}
/// A firm's loan is paid off or gone: its lender's own part of it is no longer out.
fn repaid(s: &mut GameState, x: &CityLoan) { if x.heldBy.is_none() { moved(s, &x.lender, -kept(x.balance.0, x.share)); } }
/// ... and what you have borrowed, repaid and been promised there since.
pub(super) fn capital_for_you(s: &GameState, l: &Lender) -> f64 {
    capital_left(l) + you_at(s, l) - super::lenders::owed_by_you(s, &l.name) - super::lenders::promised_to_you(s, &l.name)
}
/// What you owed it and it had promised you when its month was struck. (A save from before that was written down has the first.)
fn you_at(s: &GameState, l: &Lender) -> f64 { l.youAt.map_or_else(|| l.yours.0 + super::lenders::promised_to_you(s, &l.name), |v| v.0) }
/// ... and its year's limit, where it has one (aptcap.rs): what it has for anybody.
pub(super) fn left_to_lend(l: &Lender) -> f64 { min(capital_left(l), super::aptcap::left(l)) }

/// The part of a loan its lender keeps: all of it, unless other banks hold the rest.
pub fn kept(v: f64, share: Option<JsNum>) -> f64 { v * share.map_or(1.0, |x| x.0) }
/// A LOCAL BANK LENDS PAST ITS LIMIT BY SELLING PARTS OF THE LOAN. A part sold without recourse, its losses split pro
/// rata, counts toward neither its limit on one borrower nor its capital, and the regulator names it as how a bank goes on
/// lending to a borrower that has reached the limit. The buyers are banks out of town; the borrower still deals with one
/// lender, on one rate. A lender with a parent behind it asks the parent instead (quote.rs note_shut_out).
/// https://www.law.cornell.edu/cfr/text/12/32.2 (q)(2)(vi)
/// https://www.occ.gov/news-issuances/bulletins/1997/bulletin-1997-21a.pdf
/// Not before its capital has been set from the loans the town opens with (lenders.rs lender_month): until then it is a
/// placeholder. (The loans the town opens with were sold on it: First Harbor kept $1.6M of its $122M to private owners,
/// and its capital was set from that.)
pub(super) fn sells_shares(l: &Lender) -> bool { l.kind == LenderKind::Bank && T::get(T::LENDER_PARENT, &l.name).is_none() && l.namedOnly == Some(true) }
/// What a lender will write for a borrower it has `room` of its own for. A bank that sells parts writes any amount while its
/// capital (`of_capital`), and its limit on the borrower less what it could not sell of theirs (`of_name`: their line and
/// their loans in trouble stay with it), leave it room for the smallest loan there is, and nothing once they do not. (One
/// with $3 left to lend wrote a loan of $3.)
pub(super) fn reach(l: &Lender, of_name: f64, of_capital: f64, room: f64) -> f64 {
    if !sells_shares(l) { room } else if min(of_name, of_capital) >= super::balloon::MIN_NEW_LOAN { f64::INFINITY } else { 0.0 }
}
/// The part a lender keeps of a new loan of `amount`, given what else it holds of the borrower's that it could sell
/// (`sellable`) and could not (`stuck`): what its limit on one borrower and its `capital` allow, the limit shared evenly over
/// all it could sell. With it, what is left of its part in each of those: no more of them is sold than the new part needs.
fn split(name_limit: f64, amount: f64, sellable: f64, stuck: f64, capital: f64) -> (Option<JsNum>, f64) {
    let of_name = max(0.0, min(1.0, (name_limit - stuck) / (sellable + amount)));
    let new = max(0.0, min(of_name, capital / amount));
    let others = if sellable > 0.0 { max(0.0, min(1.0, (name_limit - stuck - new * amount) / sellable)) } else { 1.0 };
    (if new < 1.0 { Some(JsNum((new * 1e4).floor() / 1e4)) } else { None }, others)
}
/// Who borrows, as a lender's limit on one borrower counts them.
#[derive(Clone, Copy)]
pub enum Borrower<'a> { You, Firm(&'a str), Owner(&'a str) }
/// A loan of `amount` by `lender` on `bbl` is being signed: the part it keeps (None: all of it). Where that takes it to its
/// limit on the borrower it sells down what else it holds of theirs too. `back`: what it gets back of a loan this one pays off
/// (read for you from what you owe it). What a firm or a private owner signs counts against its capital from today
/// (`moved`), as what you sign does (`capital_for_you`): two loans the same month were each held to all it had at the
/// month's start.
pub fn lead(s: &mut GameState, lender: &str, who: Borrower, bbl: &str, amount: f64, back: f64) -> Option<JsNum> {
    let l = s.lenders.iter().flatten().find(|l| l.name == lender && l.failedM.is_none())?.clone();
    let (mut share, mut sold) = (None, 0.0);
    if sells_shares(&l) && amount > 0.0 {
        let (sellable, stuck) = sells_or_stuck(s, lender, who, bbl);
        let capital = capital_left(&l) + match who { Borrower::You => you_at(s, &l) - sellable - stuck, _ => back };
        let (part, others) = split(name_limit(s, &l), amount, sellable, stuck, capital);
        if others < 1.0 { sell_down(s, lender, who, bbl, others); sold = sellable * (1.0 - others); }
        share = part;
    }
    if !matches!(who, Borrower::You) { moved(s, lender, kept(amount, share) - back - sold); }
    share
}
/// What a lender has lent a borrower on all but `bbl`: what it could sell, and what stays with it (their line and their
/// loans in trouble).
fn sells_or_stuck(s: &mut GameState, lender: &str, who: Borrower, bbl: &str) -> (f64, f64) {
    let (mut sellable, mut stuck) = (0.0, 0.0);
    held_of(s, lender, who, &mut |b, v, share, sound| { if b != bbl { if sound { sellable += kept(v, *share); } else { stuck += kept(v, *share); } } });
    stuck += match who {
        Borrower::You => (if pricing::line_lender(s).is_some_and(|x| x.name == lender) { max(0.0, s.loc.balance.0) } else { 0.0 })
            + s.facility.as_ref().filter(|f| f.lender == lender).map_or(0.0, |f| max(0.0, f.balance.0)),
        Borrower::Firm(id) => s.rivals.iter().filter(|r| r.id == id && r.lineBank.as_deref() == Some(lender)).fold(0.0, |a, r| a + max(0.0, r.lineBal.map_or(0.0, |v| v.0))),
        _ => 0.0,
    };
    (sellable, stuck)
}
/// It keeps `of` its part of each of a borrower's sound loans but the one on `bbl`.
fn sell_down(s: &mut GameState, lender: &str, who: Borrower, bbl: &str, of: f64) {
    held_of(s, lender, who, &mut |b, _, share, sound| if b != bbl && sound { *share = Some(JsNum((kept(1.0, *share) * of * 1e4).floor() / 1e4)); });
}
/// The day a bank's capital is set from the loans the town opens with: what it holds over its limit on any borrower is sold
/// to other banks, as it would have been when each was made.
pub(super) fn opening_shares(s: &mut GameState, lender: &str) {
    let Some(l) = s.lenders.iter().flatten().find(|l| l.name == lender).filter(|l| sells_shares(l)).cloned() else { return };
    let limit = name_limit(s, &l);
    let firms: std::collections::BTreeSet<String> = s.rivals.iter().map(|r| r.id.clone()).collect();
    let owners: std::collections::BTreeSet<String> = s.streetLoans.iter().flat_map(|x| &x.0).filter(|(_, x)| x.lender == lender).map(|(_, x)| x.holderId.clone()).collect();
    for who in [Borrower::You].into_iter().chain(firms.iter().map(|x| Borrower::Firm(x))).chain(owners.iter().map(|x| Borrower::Owner(x))) {
        let (sellable, stuck) = sells_or_stuck(s, lender, who, "");
        let may = max(0.0, limit - stuck);
        if sellable > may { sell_down(s, lender, who, "", may / sellable); }
    }
}
/// `lead` on the loan you are signing on `bbl`, in place of the one there now.
pub fn lead_yours(s: &mut GameState, bbl: &str, loan: &mut Loan) {
    let lender = super::playerloans::loan_lender(loan);
    let back = s.holdings.get(bbl).and_then(|h| super::playerloans::owed_on(s, h)).filter(|o| o.0 == lender).map_or(0.0, |o| o.1);
    loan.share = lead(s, &lender, Borrower::You, bbl, loan.balance.0, back);
}
/// A loan of yours that a new one pays off: its lender, what that lender gets back, and how much of that it could not have
/// sold (playerloans.rs `owed_on`).
pub type PaidOff<'a> = (&'a str, f64, f64);
/// `reach` for you, `room` being what the lender has of its own for you, once `old` is paid off.
pub fn reach_you(s: &GameState, lender: &str, room: f64, old: Option<PaidOff>) -> f64 {
    let Some(l) = s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == lender && l.failedM.is_none()).filter(|l| sells_shares(l)) else { return room };
    let (back, loose) = old.filter(|o| o.0 == lender).map_or((0.0, 0.0), |o| (o.1, o.2));
    reach(l, name_limit(s, l) - super::lenders::stuck_with_you(s, lender) + loose, capital_for_you(s, l) + back, room)
}
/// `reach_you` for a new loan.
pub(super) fn room_for_you(s: &GameState, l: &Lender) -> f64 {
    if l.failedM.is_some() { return 0.0; }
    let yours = super::lenders::owed_by_you(s, &l.name);
    let room = min(name_limit(s, l) - yours - super::lenders::promised_to_you(s, &l.name), capital_for_you(s, l));
    reach_you(s, &l.name, room, None)
}
/// What a bank can have out to you on the credit line, `loans` being your others (lenders.rs `your_other_loans`): its limit on
/// one borrower less what it has promised you on buildings going up, or its spare capital with what you have there already,
/// whichever is less, as a firm's is (`desk_room_with_rows`); less those others. A commitment to lend counts toward
/// that limit in full, a line's as much as a building's. https://www.law.cornell.edu/cfr/text/12/32.2
pub(super) fn line_room_yours(s: &GameState, l: &Lender, loans: &[super::lenders::BookLoan]) -> f64 {
    let spare = if s.month.0 == 0.0 { f64::INFINITY } else { capital_left(l) + you_at(s, l) - super::lenders::promised_to_you(s, &l.name) };
    max(0.0, min(name_limit(s, l) - super::lenders::promised_to_you(s, &l.name), spare) - loans.iter().filter(|x| x.holder == l.name).fold(0.0, |a, x| a + x.balance))
}
/// Where a credit line with nothing drawn is, anybody's: the bank with the most `room` for the borrower, its `own` where
/// another has no more. A borrower that outgrows its bank's limit is written by a bigger one.
pub(super) fn line_moves<'a>(own: &'a Lender, live: &[&'a Lender], room: impl Fn(&Lender) -> f64) -> &'a Lender {
    live.iter().copied().fold((own, room(own)), |a, l| { let r = room(l); if r > a.1 { (l, r) } else { a } }).0
}
/// What each lender will write for a firm, in the lenders' order.
pub(super) fn rooms_for(s: &GameState, firm: &str) -> std::sync::Arc<Vec<f64>> { room::desks_seen(s, firm, || desk_rooms(s, firm, false)) }
/// What is at stake on a loan for a building going up: all its lender has promised, or what is owed where it will pay out no
/// more, the job stopped or the rest cancelled by its receiver (lenders.rs `repudiate_commitments`).
fn at_stake(promised: f64, owed: f64, no_more: bool) -> f64 { if no_more || owed.is_nan() { owed } else { max(promised, owed) } }
fn pays_no_more(j: &GameStateCityJobsItem) -> bool { j.orphaned == Some(true) || j.repudiatedM.is_some() }
/// Who lends on your building going up. (A save from before a job taken over kept its lender has none written.)
pub(super) fn builds_with(d: &Development) -> &str { d.lender.as_deref().unwrap_or(T::CONSTRUCTION_LENDER) }
/// Every loan a lender holds of a borrower's: its deed, what is at stake, the lender's part, and whether it is sound.
fn held_of(s: &mut GameState, lender: &str, who: Borrower, each: &mut dyn FnMut(&str, f64, &mut Option<JsNum>, bool)) {
    match who {
        Borrower::You => {
            let bad: Vec<String> = s.workouts.iter().flat_map(|w| w.keys().map(String::from)).collect();
            for (_, h) in s.holdings.0.iter_mut() {
                let bbl = h.bbl.clone();
                let Some(x) = h.loan.val_mut() else { continue };
                if !(x.balance.0 > 0.0) || x.holder.as_deref().filter(|n| !n.is_empty()).or_else(|| T::get(T::PRODUCT_LENDER, &x.product)) != Some(lender) { continue; }
                let sound = !x.sweep && x.arrearsMs.map_or(0.0, |v| v.0) == 0.0 && !bad.contains(&bbl);
                each(&bbl, x.balance.0, &mut x.share, sound);
            }
            for (_, d) in s.developments.0.iter_mut() {
                if builds_with(d) != lender { continue; }
                let (bbl, v) = (d.bbl.clone(), at_stake(d.commitment.0, d.loanBalance.0, d.repudiatedM.is_some()));
                each(&bbl, max(0.0, v), &mut d.share, true);
            }
        }
        Borrower::Firm(id) => {
            for (_, x) in s.cityLoans.iter_mut().flat_map(|l| l.0.iter_mut()) {
                if x.obligorId != id || x.lender != lender || x.heldBy.is_some() { continue; }
                let (bbl, sound) = (x.bbl.clone(), x.status == CityLoanStatus::Current);
                each(&bbl, x.balance.0, &mut x.share, sound);
            }
            for j in s.cityJobs.iter_mut().flatten() {
                if j.firmId.as_deref() != Some(id) || j.lender.as_deref() != Some(lender) { continue; }
                let (bbl, v, sound) = (j.bbl.clone(), owed_whole(j), j.orphaned != Some(true));
                each(&bbl, max(0.0, v), &mut j.share, sound);
            }
        }
        Borrower::Owner(id) => for (_, x) in s.streetLoans.iter_mut().flat_map(|l| l.0.iter_mut()) {
            if x.holderId != id || x.lender != lender { continue; }
            let (bbl, sound) = (x.bbl.clone(), x.status == StreetLoanStatus::Current);
            each(&bbl, x.balance.0, &mut x.share, sound);
        },
    }
}
/// What a lender has promised on buildings going up and not yet paid out, its own part of it.
pub fn promised_by(s: &GameState, lender: &str) -> f64 {
    super::lenders::promised_to_you(s, lender)
        + s.cityJobs.iter().flatten().filter(|j| j.firmId.as_deref().is_some_and(|f| !f.is_empty()) && !pays_no_more(j) && j.lender.as_deref() == Some(lender))
            .fold(0.0, |a, j| a + kept(max(0.0, j.commitment.map_or(0.0, |v| v.0) - j.debt.map_or(0.0, |v| v.0)), j.share))
}
fn at_opening(s: &GameState, opening: bool) -> bool { opening || s.month.0 == 0.0 }
fn room_of(s: &GameState, l: &Lender, on_desk: f64, exposure: f64, opening: bool) -> f64 { room_within(name_limit(s, l), l, on_desk, exposure, opening) }
fn room_within(name_limit: f64, l: &Lender, on_desk: f64, exposure: f64, opening: bool) -> f64 {
    let name_room = name_limit - exposure;
    let room = if opening { l.book.0 * 0.75 - on_desk } else { left_to_lend(l) };
    min(name_room, room)
}
/// Each desk's street paper and this borrower's exposure to it: rows (not sold on), lines, and (exposure only) jobs, at all
/// that is promised on them (12 CFR 32.2(q): a commitment to lend counts); then the part of the exposure it could not sell.
// Only opening capacity uses the whole book. Later, room_of reads the
// lender's posted book and just this name's exposure, in original row order:
// this name's own rows, line and jobs are all it needs.
fn desk_sums<'a>(s: &'a GameState, obligor: &str, live_only: bool, opening: bool) -> Vec<(&'a str, f64, f64, f64)> {
    use crate::state::same;
    let mut acc: Vec<(&str, f64, f64, f64)> = Vec::new();
    for l in s.lenders.as_deref().unwrap_or(&[]) {
        if live_only && l.failedM.is_some() { continue; }
        if !acc.iter().any(|a| same(a.0, &l.name)) { acc.push((&l.name, 0.0, 0.0, 0.0)); }
    }
    // (what is on each desk is the same whoever asks: in a scope it is added up once)
    let whole = opening && room::lent_out(s, || lent_out(s), |out| for a in acc.iter_mut() { a.1 = out.iter().find(|x| same(&x.0, a.0)).map_or(0.0, |x| x.1); }).is_none();
    let mut loan = |x: &CityLoan| {
        if x.heldBy.is_some() { return; }
        let Some(a) = acc.iter_mut().find(|a| same(a.0, &x.lender)) else { return };
        let v = x.balance.0 * x.share.map_or(1.0, |v| v.0);
        if whole || !opening { a.1 += v; }
        if x.obligorId == obligor { a.2 += v; if x.status != CityLoanStatus::Current { a.3 += v; } }
    };
    if whole { for (_, x) in s.cityLoans.iter().flat_map(|l| &l.0) { loan(x); } } else { for (_, x) in room::loans_of(s, obligor) { loan(x); } }
    let mut line = |r: &Rival| {
        let lb = r.lineBal.map_or(0.0, |v| v.0);
        if !(lb > 0.0) { return; }
        let Some(bank) = r.lineBank.as_deref() else { return };
        let Some(a) = acc.iter_mut().find(|a| same(a.0, bank)) else { return };
        if whole || !opening { a.1 += lb; }
        if r.id == obligor { a.2 += lb; a.3 += lb; }
    };
    if whole { s.rivals.iter().for_each(&mut line); } else { room::rivals_named(s, obligor).into_iter().for_each(&mut line); }
    for j in room::jobs_of(s, obligor) {
        let d = job_owed(j);
        if !(d != 0.0 && !d.is_nan()) { continue; }
        let Some(lender) = j.lender.as_deref().filter(|x| !x.is_empty()) else { continue };
        if let Some(a) = acc.iter_mut().find(|a| same(a.0, lender)) { a.2 += d; if j.orphaned == Some(true) { a.3 += d; } }
    }
    acc
}
/// What a lender has at stake on a job (`at_stake`), its own part.
pub(super) fn job_owed(j: &GameStateCityJobsItem) -> f64 { kept(owed_whole(j), j.share) }
fn owed_whole(j: &GameStateCityJobsItem) -> f64 { at_stake(j.commitment.map_or(0.0, |v| v.0), j.debt.map_or(0.0, |v| v.0), pays_no_more(j)) }
/// What each lender has out: its loans, sold ones aside, in the book's order, then the firms' lines.
fn lent_out(s: &GameState) -> room::Lent {
    let mut out = room::Lent::new();
    let mut add = |who: &str, v: f64| match out.iter_mut().find(|x| crate::state::same(&x.0, who)) { Some(x) => x.1 += v, None => out.push((who.into(), 0.0 + v)) };
    for (_, x) in s.cityLoans.iter().flat_map(|l| &l.0) { if x.heldBy.is_none() { add(&x.lender, x.balance.0 * x.share.map_or(1.0, |v| v.0)); } }
    for r in &s.rivals { if let (Some(bank), Some(b)) = (r.lineBank.as_deref(), r.lineBal.filter(|b| b.0 > 0.0)) { add(bank, b.0); } }
    out
}
/// deskWithRoom: some live desk would take `amount` more against this name.
pub fn desk_with_room(s: &GameState, obligor: &str, amount: f64, opening: bool) -> bool {
    let opening = at_opening(s, opening);
    let acc = desk_sums(s, obligor, true, opening);
    if acc.is_empty() { return false; }
    for l in s.lenders.as_deref().unwrap_or(&[]) {
        if l.failedM.is_some() { continue; }
        let a = acc.iter().find(|a| a.0 == l.name).unwrap();
        let limit = name_limit(s, l);
        let room = room_within(limit, l, a.1, a.2, opening);
        if (if opening { room } else { reach(l, limit - a.3, capital_left(l), room) }) >= amount { return true; }
    }
    false
}
/// deskRoom: what one desk still has room to lend this borrower.
pub fn desk_room(s: &GameState, l: &Lender, obligor: &str, opening: bool) -> f64 {
    desk_room_with_rows(s, l, obligor, opening, None)
}

pub(super) fn desk_room_with_rows(s: &GameState, l: &Lender, obligor: &str, opening: bool, rows: Option<&[&CityLoan]>) -> f64 {
    if l.failedM.is_some() { return 0.0; }
    let opening = at_opening(s, opening);
    let out = if opening { room::lent_out(s, || lent_out(s), |out| out.iter().find(|x| x.0 == l.name).map_or(0.0, |x| x.1)) } else { None };
    let whole = opening && out.is_none();
    let (mut on_desk, mut exposure) = (0.0, 0.0);
    let mut add = |x: &CityLoan| {
        if x.lender != l.name || x.heldBy.is_some() { return; }
        let v = x.balance.0 * x.share.map_or(1.0, |v| v.0);
        on_desk += v;
        if x.obligorId == obligor { exposure += v; }
    };
    // (past the opening `on_desk` is not read, room_of, so only this name's own paper is asked for)
    match rows {
        _ if whole => for (_, x) in s.cityLoans.iter().flat_map(|b| &b.0) { add(x); },
        Some(rows) => for x in rows { add(x); },
        None => for (_, x) in room::loans_of(s, obligor) { add(x); },
    }
    let mut line = |r: &Rival| {
        let lb = r.lineBal.map_or(0.0, |v| v.0);
        if r.lineBank.as_deref() == Some(l.name.as_str()) && lb > 0.0 { on_desk += lb; if r.id == obligor { exposure += lb; } }
    };
    if whole { s.rivals.iter().for_each(&mut line); } else { room::rivals_named(s, obligor).into_iter().for_each(&mut line); }
    for j in room::jobs_of(s, obligor) {
        if j.lender.as_deref() == Some(l.name.as_str()) { exposure += job_owed(j); }
    }
    room_of(s, l, out.unwrap_or(on_desk), exposure, opening)
}
/// What every desk will write for this borrower (`reach`), off one walk.
pub fn desk_rooms(s: &GameState, obligor: &str, opening: bool) -> Vec<f64> {
    let opening = at_opening(s, opening);
    let acc = desk_sums(s, obligor, false, opening);
    let tape = super::lendtape::tape(s);
    let limits = tape.as_ref().map(|t| t.name_limits(s));
    s.lenders.as_deref().unwrap_or(&[]).iter().enumerate().map(|(i, l)| {
        if l.failedM.is_some() { return 0.0; }
        let a = acc.iter().find(|a| a.0 == l.name).unwrap();
        let limit = limits.map_or_else(|| name_limit(s, l), |x| x[i]);
        let room = room_within(limit, l, a.1, a.2, opening);
        if opening { room } else { reach(l, limit - a.3, capital_left(l), room) }
    }).collect()
}

/// What a lender gets back when the loan `old` is paid off: its share of the balance.
fn paid_back(l: &Lender, old: Option<&CityLoan>) -> f64 {
    old.filter(|x| x.lender == l.name && x.heldBy.is_none() && l.failedM.is_none()).map_or(0.0, |x| x.balance.0 * x.share.map_or(1.0, |v| v.0))
}

/// Each lender's room once `old` is paid off: what comes back is capital to lend again, and none of the year's limit, as a
/// renewal is a new loan (aptcap.rs). A bank that sells parts has it back before it says how far it will go (`reach`), as it
/// does when the loan is yours or a private owner's.
fn rooms_after(s: &GameState, rooms: &[f64], old: Option<&CityLoan>) -> Vec<f64> {
    rooms.iter().zip(s.lenders.as_deref().unwrap_or(&[])).map(|(r, l)| {
        let back = paid_back(l, old);
        let r = match old { Some(x) if back > 0.0 && sells_shares(l) && !(*r >= x.balance.0) => {
            let stuck = desk_sums(s, &x.obligorId, false, false).iter().find(|a| a.0 == l.name).map_or(0.0, |a| a.3);
            reach(l, name_limit(s, l) - stuck + if x.status != CityLoanStatus::Current { back } else { 0.0 }, capital_left(l) + back, 0.0)
        } _ => r + back };
        min(r, super::aptcap::left(l))
    }).collect()
}

/// The most any one lender will lend this borrower on a building, up to `max_ltv` of its value, and what held it there.
/// It is what the closing can really get (`pick_desk`): every open lender's own quote on this class and condition, no
/// more than it has left to lend and no less than its smallest loan.
pub fn most_lent(s: &GameState, obligor: &str, value: f64, noi_yr: f64, max_ltv: f64, o: Ask, old: Option<&CityLoan>) -> (f64, &'static str) {
    let _still = super::lendtape::still(s);
    let opening = at_opening(s, o.opening);
    // (the opening's own reading is kept beside a later month's, under the name with a mark no firm's id has)
    let name: std::borrow::Cow<str> = if opening && s.month.0 != 0.0 { format!("{obligor}|opening").into() } else { obligor.into() };
    let rooms = room::desks_seen(s, &name, || desk_rooms(s, obligor, opening));
    let rooms = rooms_after(s, &rooms, old);
    let (most, why, _) = most_lent_in(s, obligor, &rooms, value, noi_yr, max_ltv, o);
    (most, why)
}
/// `most_lent` to roll the loan `x` of a firm whose room with each lender is `rooms`, to `max_ltv` of the building.
pub(super) fn most_rolled(s: &GameState, rooms: &[f64], x: &CityLoan, read: quote::Reading, value: f64, noi_yr: f64, max_ltv: f64) -> f64 {
    let rooms = rooms_after(s, rooms, Some(x));
    most_lent_in(s, &x.obligorId, &rooms, value, noi_yr, max_ltv, Ask { klass: Some(&x.klass), read, uses: Some(super::liquid::payoff(x.balance.0)), ..Default::default() }).0
}
/// `most_lent` where each lender's room for the borrower is known, with the lender's place on the list.
pub(super) fn most_lent_in(s: &GameState, obligor: &str, rooms: &[f64], value: f64, noi_yr: f64, max_ltv: f64, o: Ask) -> (f64, &'static str, Option<usize>) {
    let ask = round(max_ltv * value);
    let (mut best, mut why, mut who) = (0.0, "advance rate", None);
    let tape = super::lendtape::tape(s);
    let (mut listed, mut each);
    let writers: &mut dyn Iterator<Item = (quote::Product, usize)> = match tape.as_ref().and_then(|t| t.writers(s, noi_yr, o.klass)) {
        Some(w) => { listed = w.iter().copied(); &mut listed }
        None => { each = quote::writers(s, noi_yr, o.klass); &mut each }
    };
    for (p, k) in writers {
        if (o.standing && p.bridge) || !(min(ask, rooms[k]) > best) || !o.read.taken(&p) { continue; }
        let d = tape.as_ref().map_or_else(|| quote::Sheet::of(s, &p, o.klass, 0.0), |t| t.sheet(s, &p, o.klass));
        let stab = if p.bridge { o.stab } else { None };
        // a lender that can't beat the best so far, whatever the rest of its tests say, isn't sized (its loan is a whole
        // number of dollars: a dollar over covers the rounding)
        if best > 0.0 && stab.is_none() && quote::on_income(&p) && !(min(ask, min(d.at_most_covered(value, noi_yr, o.klass) + 1.0, rooms[k])) > best) {
            debug_assert!(!(min(ask, min(quote::quote_on(&d, value, max(0.0, noi_yr), o.klass, stab, o.read).0, rooms[k])) > best));
            continue;
        }
        let (most, rate, test) = quote::quote_on(&d, value, max(0.0, noi_yr), o.klass, stab, o.read);
        let take = min(ask, min(most, rooms[k]));
        if !(take > best) || take < d.minimum { continue; }
        if let Some(uses) = o.uses {
            let left = super::liquid::to_firm(s, obligor, &p, take, rate, uses);
            if left < take {
                if left > best && left >= d.minimum { (best, why, who) = (left, "cash left after closing", Some(k)); }
                continue;
            }
        }
        (best, why, who) = (take, if take == ask { "their own covenant" } else if take < most { "what the lender has left to lend them" } else { test }, Some(k));
        if best == ask { break; }
    }
    // (a buyer counts on the debt fund only where no other lender writes, as it bids: dealview.rs)
    if o.standing && !(best > 0.0) { return most_lent_in(s, obligor, rooms, value, noi_yr, max_ltv, Ask { standing: false, stab: o.stab.or_else(|| o.stab_at?()), stab_at: None, ..o }); }
    (best.floor(), why, who)
}
/// What each building of a book sold as one would borrow, on its own share of the price: no lender lends past what it
/// has left over the lot, and each closing leaves the buyer that much less in cash (`paid`: what has left its account for
/// them already). Items are (value, income, class, what a lender reads of it).
pub(super) fn package_loans(s: &GameState, id: &str, max_ltv: f64, paid: f64, items: &[(f64, f64, Option<&str>, quote::Reading)]) -> Vec<f64> {
    let mut rooms = desk_rooms(s, id, false);
    let mut spent = -paid;
    items.iter().map(|&(v, noi, klass, read)| {
        spent += super::closing::taken(s, v);
        if !(noi > 0.0) { return 0.0; }
        let (loan, _, who) = most_lent_in(s, id, &rooms, v, noi, min(1.0, max_ltv), Ask { klass, read, uses: Some(spent), ..Default::default() });
        if let Some(k) = who { rooms[k] -= loan; }
        spent -= loan;
        loan
    }).collect()
}

/// debt.ts relDiscountAt: the borrower's own record on one sheet (none on mezz). Every lender reads the same list of past
/// defaults; with the bond lender and the debt fund out, a bad record cost nothing where either came second.
pub fn rel_discount_at(s: &GameState, p: &Product, rec: Option<&CreditRecord>) -> f64 {
    if p.id == "mezz" { return 0.0; }
    let v = super::bidder::record_spread(s, rec);
    if v == 0.0 { 0.0 } else { -v }
}

/// What a firm asks the desks for.
#[derive(Clone, Copy, Default)]
pub struct Ask<'a> { pub klass: Option<&'a str>, pub stab: Option<super::playerquote::StabView>,
    /// `stab` read only if a lender on a plan is asked after all (`standing`)
    pub stab_at: Option<&'a dyn Fn() -> Option<super::playerquote::StabView>>,
    /// what a lender reads of the building (balloon.rs read_of)
    pub read: quote::Reading<'a>, pub opening: bool, pub record: bool,
    /// what the closing takes besides the loan's own costs, for the lender that asks what it leaves (liquid.rs). None: not asked
    pub uses: Option<f64>,
    /// a purchase: the debt fund is asked only where no other lender writes
    pub standing: bool,
    /// the years it means to keep the building from here (none given: HOLD_YR)
    pub hold_yr: Option<f64> }
/// The desk that writes a loan, its coupon, term and sheet.
#[derive(Clone, Debug)]
pub struct Origination { pub lender: String, pub rate_pct: f64, pub term_m: f64, pub product: String, /** what it lends */ pub amount: f64 }

/// The years a firm means to keep a building it buys (mind.rs keeps_yr).
pub(super) fn plan_yr(s: &GameState, r: &Rival) -> f64 { super::mind::keeps_yr(&super::mind::mind_of(s, r)) }
/// The years a firm means to keep a building from here: its fund's plan less what is gone of it, or as long as it keeps
/// buildings where it has no date to sell by (mind.rs keeps_yr).
pub fn hold_left_yr(s: &GameState, r: &Rival, bbl: &str) -> f64 {
    let gone = r.heldSince.as_ref().and_then(|h| h.get(bbl)).map_or(0.0, |m| max(0.0, s.month.0 - m.0) / 12.0);
    let m = super::mind::mind_of(s, r);
    if matches!(m.holdYears, crate::state::Nullable::Val(_)) { max(1.0, super::mind::keeps_yr(&m) - gone) } else { super::mind::keeps_yr(&m) }
}
/// What a firm pays to pay off the loan on a building before its time, on the loan's own terms: as you and the private
/// owners do (holderfloor::prepay_penalty).
pub fn exit_penalty(s: &GameState, r: &Rival, bbl: &str) -> f64 {
    let Some(x) = s.cityLoans.as_ref().and_then(|l| l.get(bbl)).filter(|x| x.obligorId == r.id && x.balance.0 > 0.0) else { return 0.0 };
    let Some(p) = x.product.as_deref().and_then(quote::product_by_id) else { return 0.0 };
    let (kind, lock) = (T::get(T::PRODUCT_PREPAY, p.id).unwrap_or("open"), T::get(T::PRODUCT_PREPAY_M, p.id).unwrap_or(0.0));
    if kind == "open" || !(lock > 0.0) { return 0.0; }
    super::holderfloor::prepay_penalty(kind, min(x.originM.0 + lock, x.maturityM.0 - T::OPEN_BEFORE_MATURITY_M), x.balance.0, x.ratePct.0, x.spread.is_some() || p.floating, s.month.0, &s.econ)
}

/// The cheapest lender that writes the whole amount with room for it, held to the runner-up's term sheet; where none
/// does, the one that will write the most, for that much; nothing where no lender writes at all. (The opening's books
/// are what they are: a loan on them is always somebody's.)
pub fn pick_desk(s: &mut GameState, obligor: &str, amount: f64, value: f64, noi_yr: f64, o: Ask, credit: Option<&CreditRecord>) -> Option<Origination> {
    let rooms = desk_rooms(s, obligor, o.opening);
    pick_desk_in(s, obligor, &rooms, amount, value, noi_yr, o, credit)
}
/// pick_desk where each desk's room for the borrower is known (`desk_rooms`).
fn pick_desk_in(s: &mut GameState, obligor: &str, rooms: &[f64], amount: f64, value: f64, noi_yr: f64, o: Ask, credit: Option<&CreditRecord>) -> Option<Origination> {
    let (out, told) = picked(s, obligor, rooms, amount, value, noi_yr, o, credit)?;
    if let Some((won, all)) = told { quote::note_competition(s, &won, &all, amount, value, o.klass); }
    Some(out)
}
/// ... and the contest it was won in, where there was one to write down. Nothing is written.
#[allow(clippy::too_many_arguments, clippy::type_complexity)]
fn picked(s: &GameState, obligor: &str, rooms: &[f64], amount: f64, value: f64, noi_yr: f64, o: Ask, credit: Option<&CreditRecord>) -> Option<(Origination, Option<(quote::Contest, Vec<quote::Contest>)>)> {
    struct C { lender: &'static str, product: &'static str, rate_pct: f64, term_m: f64, principal: f64, room: f64, writes: bool, over: f64 }
    let lenders: Vec<String> = s.lenders.as_deref().unwrap_or(&[]).iter().map(|l| l.name.clone()).collect();
    let room_by = |name: &str| lenders.iter().position(|n| n == name).map_or(f64::NAN, |i| rooms[i]);
    let file_off = |s: &GameState, product: &str| quote::product_by_id(product).map_or(0.0, |p| rel_discount_at(s, &p, credit));
    let st: &GameState = s;
    let regular = super::lenderfile::Regular::firm(st, obligor);
    // (the firm's own return, and the years it keeps this building)
    let asks = st.rivals.iter().find(|r| r.id == obligor).map(|r| super::mind::mind_of(st, r).premiumPp.0);
    let who = quote::Keeper::of(&st.econ, o.hold_yr.unwrap_or(T::HOLD_YR), asks);
    let offers: Vec<C> = quote::desk_quotes_for(st, value, noi_yr, o.klass, o.stab, o.read, &who, amount).into_iter().map(|c| {
        let p = quote::product_by_id(c.product).unwrap();
        let take = min(amount, c.principal);
        let base = if value > 0.0 && take < c.principal * 0.995 {
            min(c.rate_pct, super::dealview::street_rate_at(st, &p, take / value, o.klass))
        } else { c.rate_pct };
        let rate_pct = max(0.05, base - file_off(st, c.product) - regular.off(c.lender));
        let room = room_by(c.lender);
        let kept = o.uses.map_or(take, |u| super::liquid::to_firm(st, obligor, &p, take, rate_pct, u));
        let c = if kept < take { quote::DeskQuote { principal: kept, ..c } } else { c };
        let writes = c.principal >= amount * 0.98 && room >= amount && amount >= quote::loan_min(st, &p);
        // (what it costs to leave is read off the coupon this borrower is charged)
        let over = if rate_pct == c.rate_pct { c.over } else { quote::over_of(st, &p, rate_pct, &who, c.signed).all() };
        C { lender: c.lender, product: c.product, rate_pct, term_m: c.term_m, principal: c.principal, room, writes, over }
    }).collect();
    let mut writers: Vec<&C> = offers.iter().filter(|c| c.writes).collect();
    // V8's own order (firmops::js_sort_by): a NaN coupon or room off a NaN in the book is ordered as the TypeScript orders it
    super::firmops::js_sort_by(&mut writers, |a, b| (quote::spread_of(st, a.product, a.rate_pct) + a.over) - (quote::spread_of(st, b.product, b.rate_pct) + b.over));
    if let Some(best) = writers.first() {
        let contest = |c: &C| quote::Contest { lender: c.lender, product: c.product, rate_pct: c.rate_pct, principal: c.principal, room: Some(c.room), over: c.over };
        let ws: Vec<quote::Contest> = writers.iter().map(|c| contest(c)).collect();
        let won = quote::Contest { rate_pct: quote::matched_rate(st, &contest(best), &ws, amount, value, o.klass), ..contest(best) };
        let out = Origination { lender: won.lender.to_string(), rate_pct: won.rate_pct, term_m: best.term_m, product: won.product.to_string(), amount };
        let told = o.record.then(|| (won, offers.iter().map(|c| contest(c)).collect()));
        return Some((out, told));
    }
    let of = |c: &C, amount: f64| Some((Origination { lender: c.lender.to_string(), rate_pct: c.rate_pct, term_m: c.term_m, product: c.product.to_string(), amount }, None));
    if !at_opening(st, o.opening) {
        let lends = |c: &C| min(amount, min(c.principal, c.room)).floor();
        let mut some: Vec<&C> = offers.iter().filter(|c| lends(c) > 0.0 && lends(c) >= quote::product_by_id(c.product).map_or(0.0, |p| quote::loan_min(st, &p))).collect();
        super::firmops::js_sort_by(&mut some, |a, b| lends(b) - lends(a));
        return some.first().and_then(|c| of(c, lends(c)));
    }
    let mut roomy: Vec<&C> = offers.iter().filter(|c| c.room >= amount).collect();
    super::firmops::js_sort_by(&mut roomy, |a, b| b.principal - a.principal);
    if let Some(c) = roomy.first() { return of(c, amount); }
    if !offers.is_empty() {
        let mut cs: Vec<&C> = offers.iter().collect();
        super::firmops::js_sort_by(&mut cs, |a, b| b.room - a.room);
        return of(cs[0], amount);
    }
    // every window shut: the desk with the most room, at the street's coupon for its benchmark
    let ls = s.lenders.as_deref().unwrap_or(&[]);
    let mut live: Vec<(usize, &Lender)> = ls.iter().enumerate().filter(|(_, l)| l.failedM.is_none() && l.kind != LenderKind::Fund).collect();
    super::firmops::js_sort_by(&mut live, |a, b| rooms[b.0] - rooms[a.0]);
    let best = live.first().map(|x| x.1);
    let fallback = quote::product_by_id(if noi_yr > 0.0 { "harbor" } else { "land" }).unwrap();
    let lender = best.map_or(fallback.lender.to_string(), |l| l.name.clone());
    let spread = match best { Some(l) => pricing::live_spread(&pricing::desk_px_of(s, &l.name), "income", None), None => quote::product_spread(s, &fallback, None, None) };
    Some((Origination { rate_pct: max(0.05, pricing::bank_rate_pct(s.econ.indexRate.0, spread, 0.0, 0.0, 0.0) - file_off(s, fallback.id)), lender, term_m: fallback.term_m, product: fallback.id.to_string(), amount }, None))
}

fn points_of(p: Option<&Product>) -> f64 { p.and_then(|p| T::get(T::PRODUCT_POINTS, p.id)).unwrap_or(0.0) }
/// streetLoanCost / productCost: the points on what is borrowed, the refinance fee, a floater's cap.
pub fn product_cost(e: &Econ, product: Option<&str>, borrowed: f64, refi_balance: f64) -> f64 {
    let p = quote::product_by_id(product.unwrap_or("harbor"));
    let base = max(borrowed, refi_balance);
    round(borrowed * points_of(p.as_ref()) + refi_balance * T::REFI_FEE) + p.map_or(0.0, |p| ratecap::on_new(e, &p, base))
}

/// originateRow: a first mortgage on the deed (a refinancing of any loan of the firm's already on it). Returns what a
/// lender will put up of `amount`, 0 where none will.
pub fn originate_row(s: &mut GameState, i: usize, bbl: &str, amount: f64, value: f64, noi_yr: f64, o: Ask, backdate: bool) -> f64 {
    let amount = round(amount);
    if !(amount > 0.0) { return 0.0; }
    let prior = s.cityLoans.as_ref().and_then(|l| l.get(bbl)).filter(|x| x.obligorId == s.rivals[i].id).map_or(0.0, |x| x.balance.0);
    let o = Ask { uses: o.uses.map(|u| u + prior), ..o };
    max(0.0, write_row(s, i, bbl, prior + amount, prior, value, noi_yr, o, backdate) - prior)
}
/// A firm's finished job's loan paid off by a new mortgage for all of it; where no lender writes that, its construction
/// lender's own loan runs on, on the terms yours does (devmonth.rs). A deed carries one mortgage, so what the firm still
/// owed on the lot is in it, as it is in yours: written over, that loan was gone and nobody had repaid it.
pub fn takeout_row(s: &mut GameState, i: usize, bbl: &str, debt: f64, job: &GameStateCityJobsItem, value: f64, noi_yr: f64, o: Ask) {
    let holder = job.lender.as_deref().filter(|l| !l.is_empty()).unwrap_or(T::CONSTRUCTION_LENDER);
    // (its construction lender has back what it had out and promised on the job: `job` is as it stood the day it finished)
    moved(s, holder, -job_owed(job));
    let lot = s.cityLoans.as_ref().and_then(|l| l.get(bbl)).filter(|x| x.obligorId == s.rivals[i].id).cloned();
    let debt = debt + lot.as_ref().map_or(0.0, |x| x.balance.0);
    if write_row(s, i, bbl, debt, debt, value, noi_yr, o, false) > 0.0 {
        // (the building is still to be let: its tests wait as long as those of your loan on a new building)
        let until = super::devmonth::mini_perm_tests(s.month.0).2;
        if let Some(t) = s.cityLoans.as_mut().and_then(|l| l.get_mut(bbl)).and_then(|x| x.test.as_mut()) { t.holidayUntilM = Some(JsNum(until)); }
        return;
    }
    let (m, id) = (s.month.0, s.rivals[i].id.clone());
    let row = CityLoan {
        modM: None, dflt: None, bbl: bbl.to_string(), lender: holder.to_string(), obligorId: id, balance: JsNum(debt),
        ratePct: JsNum(fixed(s.econ.indexRate.0 + job.openSpread.map_or(super::devmonth::MINI_PERM_SPREAD, |v| v.0), 2)), originM: JsNum(m), maturityM: JsNum(m + super::devmonth::MINI_PERM_TERM_M),
        origValue: JsNum(round(max(value, 1.0))), klass: o.klass.unwrap_or("land").to_string(), status: CityLoanStatus::Current, product: None, arrearsMs: None, pastDue: None, heldBy: None,
        spread: None, cap: None, whyId: None, covTrip: None, cleanQs: None, share: job.share, extensions: None,
        test: Some(super::rivaltests::on_a_construction_loan(m, debt, value)),
    };
    if let Some(x) = lot { repaid(s, &x); }
    moved(s, holder, kept(debt, job.share));
    s.cityLoans.as_mut().unwrap().set(bbl, row);
    sync_debt(s, i);
}
/// The deed's mortgage written afresh for `total`, in place of the firm's loan on it if it has one. Returns what the new
/// loan is for, 0 where no lender writes at least `least` (the old loan then stands).
fn write_row(s: &mut GameState, i: usize, bbl: &str, total: f64, least: f64, value: f64, noi_yr: f64, o: Ask, backdate: bool) -> f64 {
    if s.cityLoans.is_none() { s.cityLoans = Some(JsMap::new()); }
    let id = s.rivals[i].id.clone();
    let old = s.cityLoans.as_ref().unwrap().get(bbl).cloned();
    let credit = s.rivals[i].creditRec.clone();
    let mine = old.as_ref().filter(|x| x.obligorId == id);
    let rooms = rooms_after(s, &desk_rooms(s, &id, o.opening), mine);
    let hold_yr = o.hold_yr.or_else(|| Some(hold_left_yr(s, &s.rivals[i], bbl)));
    let Some(d) = pick_desk_in(s, &id, &rooms, total, max(value, total), noi_yr, Ask { opening: o.opening || backdate, record: !o.opening && !backdate, hold_yr, ..o }, credit.as_ref()).filter(|d| d.amount >= least) else { return 0.0 };
    let total = d.amount;
    let origin_m = if backdate { s.month.0 - round(hash01(&format!("{bbl}:{id}")) * max(1.0, d.term_m - 6.0)) } else { s.month.0 };
    let mut row = CityLoan {
        modM: None, dflt: None, bbl: bbl.to_string(), lender: d.lender.clone(), obligorId: id.clone(), balance: JsNum(total),
        ratePct: JsNum(fixed(d.rate_pct, 2)), originM: JsNum(origin_m), maturityM: JsNum(origin_m + d.term_m),
        origValue: JsNum(round(max(value, 1.0))), klass: o.klass.map(|k| k.to_string()).or(old.as_ref().map(|x| x.klass.clone())).unwrap_or_else(|| "land".into()),
        status: CityLoanStatus::Current, product: Some(d.product.clone()), arrearsMs: None, pastDue: None, heldBy: None, spread: None, cap: None, whyId: None,
        covTrip: None, cleanQs: None, share: None, extensions: None,
        test: super::rivaltests::at_close(s, &d.product, o.read.condition, total, d.rate_pct, value, noi_yr),
    };
    if !o.opening && !backdate {
        let back = s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == d.lender).map_or(0.0, |l| paid_back(l, mine));
        row.share = lead(s, &d.lender, Borrower::Firm(&id), bbl, total, back);
        if let Some(x) = mine.filter(|x| x.lender != d.lender) { repaid(s, x); }
    }
    if quote::product_by_id(&d.product).is_some_and(|p| p.floating) {
        let idx = pricing::short_index_of(&s.econ);
        row.spread = Some(JsNum(fixed(row.ratePct.0 - idx, 2)));
        row.cap = Some(ratecap::running(s, origin_m, origin_m + d.term_m).into());
    }
    if origin_m == s.month.0 { super::aptcap::lent(s, &d.lender, total * row.share.map_or(1.0, |v| v.0)); }
    s.cityLoans.as_mut().unwrap().set(bbl, row);
    sync_debt(s, i);
    let rec = s.rivals[i].creditRec.take();
    s.rivals[i].creditRec = Some(note_loan_closed(s, rec, d.term_m));
    total
}

/// A firm's loan paid off and one for as much written in its place, or for what a lender will write. Returns (the new loan's
/// fees, the rest of the old one, which its owner pays).
pub(super) fn pay_off_and_borrow(s: &mut GameState, i: usize, bbl: &str, value: f64, noi_yr: f64, o: Ask) -> (f64, f64) {
    let owed = s.cityLoans.as_ref().and_then(|l| l.get(bbl)).map_or(0.0, |x| x.balance.0);
    let old = s.cityLoans.as_ref().and_then(|l| l.get(bbl)).cloned();
    let lent = write_row(s, i, bbl, round(owed), 0.0, value, noi_yr, o, false);
    if let Some(mut x) = old {
        if !(lent > 0.0) { repaid(s, &x); }
        let rec = s.rivals[i].creditRec.take();
        s.rivals[i].creditRec = note_resolved(s, rec, &mut x.dflt, kept(x.balance.0, x.share), 0.0, true);
    }
    if !(lent > 0.0) { s.cityLoans.as_mut().unwrap().remove(bbl); sync_debt(s, i); return (0.0, owed); }
    let product = s.cityLoans.as_ref().and_then(|l| l.get(bbl)).and_then(|x| x.product.clone());
    (product_cost(&s.econ, product.as_deref(), lent, 0.0), owed - lent)
}

/// A loan that comes with a company: on which deed and with whom, its lender's part of it and whether it is sound, what is
/// owed, and what the building is worth, pays and is to a lender.
#[derive(Clone, Debug)]
pub struct Owing { pub bbl: String, pub lender: String, pub kept: f64, pub sound: bool, pub owed: f64, pub value: f64, pub noi: f64, pub klass: String, pub read: quote::Reading<'static> }
/// What the loans that come with the company `of` cost the firm that buys it, asked before it does: each paid off by a new one
/// in turn as `pay_off_and_borrow` will, on that firm's own record and on what each lender will then hold of the two together,
/// their jobs and their lines too. Returns (the new loans' fees, the rest, which it pays in cash). (It was asked for nobody in
/// particular, and a buyer that had reached a lender's limit on one borrower paid in cash what it had not been told of.)
pub(super) fn borrowed_again(s: &GameState, r: &Rival, of: &str, owing: &[Owing]) -> (f64, f64) {
    if owing.is_empty() { return (0.0, 0.0); }
    /// What a lender holds of the two that it could sell and could not, and what it has left to lend: its capital and its year.
    struct At<'a> { l: &'a Lender, limit: f64, loose: f64, stuck: f64, free: f64, year: f64 }
    impl At<'_> {
        fn room(&self) -> f64 {
            if self.l.failedM.is_some() { return 0.0; }
            min(reach(self.l, self.limit - self.stuck, self.free, min(self.limit - self.loose - self.stuck, self.free)), self.year)
        }
        fn back(&mut self, x: &Owing) { self.free += x.kept; if x.sound { self.loose -= x.kept; } else { self.stuck -= x.kept; } }
        fn writes(&mut self, amount: f64) {
            let (part, others) = if sells_shares(self.l) { split(self.limit, amount, self.loose, self.stuck, self.free) } else { (None, 1.0) };
            let new = kept(amount, part);
            (self.free, self.loose, self.year) = (self.free + self.loose * (1.0 - others) - new, self.loose * others + new, self.year - new);
        }
    }
    let (ours, theirs) = (desk_sums(s, &r.id, false, false), desk_sums(s, of, false, false));
    let mut at: Vec<At> = s.lenders.iter().flatten().map(|l| {
        let (mut loose, mut stuck) = (0.0, 0.0);
        for a in ours.iter().chain(&theirs).filter(|a| a.0 == l.name) { loose += a.2 - a.3; stuck += a.3; }
        At { l, limit: name_limit(s, l), loose, stuck, free: capital_left(l), year: super::aptcap::left(l) }
    }).collect();
    // (the company's credit line goes on its buyer's, at its buyer's bank)
    if let Some(t) = s.rivals.iter().find(|t| t.id == of) {
        let line = t.lineBal.map_or(0.0, |v| v.0);
        if let (true, Some(from), Some(to)) = (line > 0.0, t.lineBank.as_deref(), firmbills::line_bank_of(s, r).map(|l| l.name.as_str())) {
            for a in &mut at {
                if a.l.name == from { a.stuck -= line; a.free += line; }
                if a.l.name == to { a.stuck += line; a.free -= line; }
            }
        }
    }
    let (mut fees, mut rest) = (0.0, 0.0);
    for x in owing {
        let owed = round(x.owed);
        if let Some(a) = at.iter_mut().find(|a| a.l.name == x.lender && a.l.failedM.is_none()) { a.back(x); }
        let rooms: Vec<f64> = at.iter().map(At::room).collect();
        let o = Ask { klass: Some(&x.klass), read: x.read, uses: Some(super::liquid::payoff(x.owed)), hold_yr: Some(plan_yr(s, r)), ..Default::default() };
        let d = picked(s, &r.id, &rooms, owed, max(x.value, owed), x.noi, o, r.creditRec.as_ref()).map(|d| d.0).filter(|d| d.amount > 0.0);
        let lent = d.as_ref().map_or(0.0, |d| min(owed, d.amount));
        if let Some(d) = d {
            fees += product_cost(&s.econ, Some(&d.product), lent, 0.0);
            if let Some(a) = at.iter_mut().find(|a| a.l.name == d.lender) { a.writes(lent); }
        }
        rest += owed - lent;
    }
    (fees, rest)
}

/// originationCost: what a new loan will cost at the table, asked before it is written.
pub fn origination_cost(s: &mut GameState, i: usize, bbl: &str, borrowed: f64, value: f64, noi_yr: f64, o: Ask) -> f64 {
    let amount = round(borrowed);
    if !(amount > 0.0) { return 0.0; }
    let r = &s.rivals[i];
    let id = r.id.clone();
    let credit = r.creditRec.clone();
    let prior = s.cityLoans.as_ref().and_then(|l| l.get(bbl)).filter(|x| x.obligorId == id).map_or(0.0, |x| x.balance.0);
    let total = prior + amount;
    let hold_yr = o.hold_yr.or_else(|| Some(hold_left_yr(s, &s.rivals[i], bbl)));
    let uses = o.uses.map(|u| u + prior);
    pick_desk(s, &id, total, max(value, total), noi_yr, Ask { record: false, opening: false, hold_yr, uses, ..o }, credit.as_ref()).map_or(0.0, |d| product_cost(&s.econ, Some(&d.product), borrowed, 0.0))
}

/// renewRow: a loan come due paid off by a new one of `to`, from whichever lender writes that much cheapest today. The
/// caller pays the rest of the old loan, and the fee this returns; None where nobody writes it, and the old loan stands.
pub fn renew_row(s: &mut GameState, i: usize, bbl: &str, to: f64, value: f64, noi_yr: f64, stab: Option<super::playerquote::StabView>, read: quote::Reading) -> Option<f64> {
    let id = s.rivals[i].id.clone();
    let x = s.cityLoans.as_ref().and_then(|l| l.get(bbl)).filter(|x| x.obligorId == id).cloned()?;
    let bal = min(round(x.balance.0), round(to));
    if !(round(x.balance.0) > 0.0) { s.cityLoans.as_mut().unwrap().remove(bbl); return Some(0.0); }
    if !(bal > 0.0) { return None; }
    if !(write_row(s, i, bbl, bal, bal, value, noi_yr, Ask { klass: Some(&x.klass), stab, read, uses: Some(super::liquid::payoff(x.balance.0)), ..Default::default() }, false) > 0.0) { return None; }
    // (the old loan is paid off whole, what was missed on it too: the new one starts with nothing owed at once)
    let mut old = x.dflt;
    let rec = s.rivals[i].creditRec.take();
    s.rivals[i].creditRec = note_resolved(s, rec, &mut old, x.balance.0 * x.share.map_or(1.0, |v| v.0), 0.0, true);
    let row = s.cityLoans.as_ref().unwrap().get(bbl).unwrap();
    let p = quote::product_by_id(row.product.as_deref().unwrap_or("harbor"));
    Some(round(bal * (T::REFI_FEE + points_of(p.as_ref()))) + p.map_or(0.0, |p| ratecap::on_new(&s.econ, &p, bal)))
}

fn pin_line(s: &mut GameState, i: usize) {
    let r = &s.rivals[i];
    if r.lineBank.is_none() || r.lineBal.map_or(0.0, |v| v.0) <= 0.0 {
        let name = firmbills::line_bank_of(s, r).map(|l| l.name.clone());
        if let Some(n) = name { s.rivals[i].lineBank = Some(n); }
    }
}
/// A firm has `by` more drawn on its credit line, or less: so has its bank out.
pub(super) fn line_moved(s: &mut GameState, i: usize, by: f64) {
    if let Some(bank) = s.rivals[i].lineBank.clone() { moved(s, &bank, by); }
}
/// drawLine: cash in, balance up, at the firm's bank.
pub fn draw_line(s: &mut GameState, i: usize, draw: f64) {
    let draw = round(draw);
    if !(draw > 0.0) { return; }
    pin_line(s, i);
    line_moved(s, i, draw);
    let r = &mut s.rivals[i];
    r.lineBal = Some(JsNum(r.lineBal.map_or(0.0, |v| v.0) + draw));
    r.revolver = Some(JsNum(r.revolver.map_or(0.0, |v| v.0) + draw));
    r.cash = JsNum(r.cash.0 + draw);
    sync_debt(s, i);
}
/// addToLine: debt with no cash and no deed behind it, owed on the line.
pub fn add_to_line(s: &mut GameState, i: usize, amt: f64) {
    let amt = round(amt);
    if !(amt > 0.0) { return; }
    pin_line(s, i);
    line_moved(s, i, amt);
    let r = &mut s.rivals[i];
    r.lineBal = Some(JsNum(r.lineBal.map_or(0.0, |v| v.0) + amt));
    sync_debt(s, i);
}
/// payDown: the line first, then the mortgages, dearest coupon first; returns what was repaid.
pub fn pay_down(s: &mut GameState, i: usize, amt: f64) -> f64 {
    let mut left = round(amt);
    if !(left > 0.0) { return 0.0; }
    let r = &mut s.rivals[i];
    let lb = r.lineBal.map_or(0.0, |v| v.0);
    let from_line = min(left, lb);
    r.lineBal = Some(JsNum(lb - from_line));
    line_moved(s, i, -from_line);
    left -= from_line;
    if left > 0.0 {
        let id = s.rivals[i].id.clone();
        let mut keys: Vec<(String, f64)> = room::loans_of(s, &id).into_iter().map(|(k, x)| (k.clone(), x.ratePct.0)).collect();
        super::firmops::js_sort_by(&mut keys, |a, b| b.1 - a.1);
        for (k, _) in keys {
            if left <= 0.0 { break; }
            let l = s.cityLoans.as_mut().unwrap();
            let x = l.get_mut(&k).unwrap();
            let take = min(left, x.balance.0);
            pay_on(x, take);
            left -= take;
            let (lender, back, gone) = (x.lender.clone(), if x.heldBy.is_none() { kept(take, x.share) } else { 0.0 }, x.balance.0 <= 0.0);
            if gone { l.remove(&k); }
            moved(s, &lender, -back);
        }
    }
    sync_debt(s, i);
    round(amt) - left
}
/// dropDeed: the deed leaves with its loan; returns what the row was.
pub fn drop_deed(s: &mut GameState, i: usize, bbl: &str) -> f64 {
    let id = s.rivals[i].id.clone();
    let Some(x) = s.cityLoans.as_ref().and_then(|l| l.get(bbl)).filter(|x| x.obligorId == id).cloned() else { sync_debt(s, i); return 0.0 };
    s.cityLoans.as_mut().unwrap().remove(bbl);
    repaid(s, &x);
    sync_debt(s, i);
    x.balance.0
}
/// saleRelief: what a sale at `price` retires: the row, then the construction loan on its stalled job there, then the
/// line, the last two from what is left after the seller's costs.
pub fn sale_relief(s: &GameState, r: &Rival, bbl: &str, price: f64, keep: f64) -> f64 {
    let row = s.cityLoans.as_ref().and_then(|l| l.get(bbl)).filter(|x| x.obligorId == r.id).map_or(0.0, |x| x.balance.0);
    let after = max(0.0, price - row - max(0.0, keep));
    let lien = min(after, super::orphans::frame_lien(s, &r.id, bbl));
    min(price, row) + lien + min(after - lien, r.lineBal.map_or(0.0, |v| v.0))
}

/// debt.ts bridgeDesk: a desk that writes a bridge sheet.
pub fn bridge_desk(lender: &str) -> bool { quote::products().any(|p| p.bridge && p.lender == lender) }
fn credit_book(s: &mut GameState) -> &mut GameStateCreditBook {
    s.creditBook.get_or_insert_with(|| GameStateCreditBook { loans: JsNum(0.0), termM: JsNum(0.0), defaults: JsNum(0.0), resolved: JsNum(0.0), ead: JsNum(0.0), loss: JsNum(0.0) })
}
/// debt.ts noteLoanDefault: once until it cures, on the loan's flag, the borrower's record and the town's.
pub fn note_loan_default(s: &mut GameState, rec: Option<CreditRecord>, dflt: &mut Option<bool>) -> Option<CreditRecord> {
    if *dflt == Some(true) { return rec; }
    *dflt = Some(true);
    let mut r = rec.unwrap_or(CreditRecord { loans: JsNum(0.0), defaults: JsNum(0.0) });
    r.defaults = JsNum(r.defaults.0 + 1.0);
    let b = credit_book(s);
    b.defaults = JsNum(b.defaults.0 + 1.0);
    Some(r)
}
/// debt.ts noteResolved: a default resolved, at a loss or cured.
pub fn note_resolved(s: &mut GameState, rec: Option<CreditRecord>, dflt: &mut Option<bool>, ead: f64, loss: f64, cure: bool) -> Option<CreditRecord> {
    let r = if !cure { note_loan_default(s, rec, dflt) } else if *dflt != Some(true) { return rec; } else { *dflt = None; rec };
    if !(ead > 0.0) { return r; }
    let b = credit_book(s);
    b.resolved = JsNum(b.resolved.0 + 1.0);
    b.ead = JsNum(b.ead.0 + ead);
    b.loss = JsNum(b.loss.0 + max(0.0, min(ead, loss)));
    r
}
fn usd_short(n: f64) -> String { if n >= 1e6 { super::demand::money(n) } else { format!("${}k", crate::fmt::number_to_string(round(n / 1000.0))) } }
/// Who a loss is charged on (lenders.ts chargeLenderLoss `who`).
pub struct Who { pub borrower: String, pub id: Option<String>, pub bbl: Option<String>, pub cls: LossClass, pub how: Option<String>, pub why: Option<f64> }
/// lenders.ts chargeLenderLoss: the desk's capital, its charge-offs, its loss experience and its statement.
pub fn charge_lender_loss(s: &mut GameState, lender: &str, loss: f64, who: Option<Who>) {
    let month = s.month;
    let Some(li) = s.lenders.as_ref().and_then(|ls| ls.iter().position(|l| l.name == lender)) else { return };
    if loss <= 0.0 { return; }
    let (lid, lname, cls) = {
        let l = &mut s.lenders.as_mut().unwrap()[li];
        let borne = if l.kind == LenderKind::Conduit { max(0.0, min(loss, l.capital.0)) } else { loss };
        l.capital = JsNum(round(l.capital.0 - if l.kind == LenderKind::Bank { borne * T::BANK_CRE_SHARE } else { borne }));
        l.chargeOffsYr = JsNum(l.chargeOffsYr.0 + loss);
        l.chargeOffsTotal = JsNum(l.chargeOffsTotal.0 + loss);
        if who.as_ref().is_none_or(|w| w.id.as_deref() == Some("player")) { l.yours = JsNum(max(0.0, l.yours.0 - loss)); }
        let cls = who.as_ref().map_or(LossClass::Income, |w| w.cls);
        let m = l.lossM.get_or_insert_with(JsMap::new);
        let was = m.get(cls.as_str()).map_or(0.0, |v| v.0);
        m.set(cls.as_str(), JsNum(was + borne));
        l.lossLog.get_or_insert_with(Vec::new).insert(0, LossEntry {
            m: month, borrower: who.as_ref().map_or("unattributed".into(), |w| w.borrower.clone()), id: who.as_ref().and_then(|w| w.id.clone()),
            bbl: who.as_ref().and_then(|w| w.bbl.clone()), cls, amount: JsNum(round(loss)), how: who.as_ref().and_then(|w| w.how.clone()),
        });
        (l.id.clone(), l.name.clone(), cls)
    };
    let _ = cls;
    if let Some(w) = who {
        let mut n = JsMap::new();
        n.set("loss", JsNum(round(loss)));
        let t = format!("{} writes off {} on {}{}", lname, usd_short(loss), w.borrower, w.how.as_ref().map_or(String::new(), |h| format!(" ({h})")));
        let ev = super::why::Ev { k: "bank.chargeoff".into(), a: Some(WhyEventA::Bank), aid: Some(lid), name: Some(lname), bbl: w.bbl.clone(), n: Some(n), t, m: None };
        let id = super::why::why(s, ev, &[w.why]);
        s.lenders.as_mut().unwrap()[li].lossWhy = Some(JsNum(id));
    }
    let l = &mut s.lenders.as_mut().unwrap()[li];
    if let Some(log) = l.lossLog.as_mut() { if log.len() > 40 { log.truncate(40); } }
}

/// settleSale: the closing table: the deed's mortgage off the price (a shortfall is the firm's to pay where it guaranteed the
/// loan, and its lender's loss where it did not), the line from what is left; returns the debt retired. One its lender has
/// sold pays the firm that bought it, which bears what the price falls short: its lender took its loss the day it sold
/// (paper.rs `hold_paper`). (A note of yours is paid as it is serviced, playernotes.rs.)
pub fn settle_sale(s: &mut GameState, i: usize, bbl: &str, price: f64, keep: f64) -> f64 {
    let relief = sale_relief(s, &s.rivals[i], bbl, price, keep);
    let id = s.rivals[i].id.clone();
    let row = s.cityLoans.as_ref().and_then(|l| l.get(bbl)).filter(|x| x.obligorId == id).cloned();
    if let Some(mut row) = row.clone() {
        s.cityLoans.as_mut().unwrap().remove(bbl);
        repaid(s, &row);
        let share = row.share.map_or(1.0, |v| v.0);
        if let Some(by) = row.heldBy.as_deref() {
            if let Some(k) = s.rivals.iter().position(|r| r.id == by) {
                let paid = min(price, row.balance.0);
                s.rivals[k].cash = JsNum(s.rivals[k].cash.0 + paid);
            }
            if let Some(ns) = s.rivalNotes.as_mut() { ns.retain(|n| n.bbl != bbl); }
        } else if row.balance.0 > price {
            // (a firm owes what the price does not cover of a loan it guaranteed, as it does on a building it hands back or
            // loses at foreclosure. A deed that moves with no price is no sale of it.)
            if price > 0.0 && super::rivaltests::recourse(&row) {
                pay_shortfall(s, i, &row.lender, bbl, row.balance.0 - price, keep);
                let rec = s.rivals[i].creditRec.take();
                s.rivals[i].creditRec = note_resolved(s, rec, &mut row.dflt, row.balance.0 * share, 0.0, true);
            } else if row.klass == "land" { add_to_line(s, i, row.balance.0 - price); }
            else {
                let loss = round((row.balance.0 - price) * share);
                let name = s.rivals[i].name.clone();
                charge_lender_loss(s, &row.lender, loss, Some(Who { borrower: name, id: Some(id.clone()), bbl: Some(bbl.to_string()), cls: LossClass::Income, how: Some("short sale".into()), why: None }));
                let rec = s.rivals[i].creditRec.take();
                s.rivals[i].creditRec = note_resolved(s, rec, &mut row.dflt, row.balance.0 * share, loss, false);
            }
        } else if row.dflt == Some(true) {
            let rec = s.rivals[i].creditRec.take();
            s.rivals[i].creditRec = note_resolved(s, rec, &mut row.dflt, row.balance.0 * share, 0.0, true);
        }
    }
    let on_row = min(price, row.as_ref().map_or(0.0, |x| x.balance.0));
    let lien = min(max(0.0, price - on_row - max(0.0, keep)), super::orphans::frame_lien(s, &id, bbl));
    super::orphans::release_frame(s, bbl, lien);
    let from_line = relief - on_row - lien;
    line_moved(s, i, -from_line);
    let r = &mut s.rivals[i];
    r.lineBal = Some(JsNum(max(0.0, r.lineBal.map_or(0.0, |v| v.0) - from_line)));
    sync_debt(s, i);
    relief
}

/// What a firm has missed on its loans and not made up, on all of them.
pub fn past_due(s: &GameState, id: &str) -> f64 { room::loans_of(s, id).into_iter().fold(0.0, |a, (_, x)| a + x.pastDue.map_or(0.0, |v| v.0)) }
/// Money paid on a firm's loan: off the balance, and off what it missed first (playerloans.rs `pay_past_due`).
pub fn pay_on(x: &mut CityLoan, paid: f64) {
    x.balance = JsNum(x.balance.0 - paid);
    x.pastDue = x.pastDue.map(|v| JsNum(v.0 - paid)).filter(|v| v.0 > 0.0);
}

/// markPayments: which payments the firm could not make this month, and what it owes of them; its loans' status, the
/// record's defaults and cures, and the desk files.
///
/// THE PLAYER'S RULE (playerloans.rs `tick_loan`, `miss_payment`, `catch_up`). A building that earns its payment makes it,
/// and one that does not is missed for what it lacks: the worst covered first, until the firm's shortfall is placed. What
/// is not paid is not taken from the firm's account, and it stays owed on that loan. It used to leave the account anyway,
/// below zero, and be charged again to stop a foreclosure or to change the loan. What else the firm is short of, tax or
/// repairs, is an overdraft and no lender's business. What was missed is paid as soon as the money for it is there; once
/// there is a notice, that is `auction::tick_bank_foreclosures`'s to decide. Paper sold on keeps its own arrears
/// (playernotes.rs).
pub fn mark_payments(s: &mut GameState, i: usize, shortfall: f64, by_row: &[(String, f64)], noi_of: &dyn Fn(&str) -> f64, extended: &dyn Fn(&str) -> bool) {
    let id = s.rivals[i].id.clone();
    let keys: Vec<String> = room::loans_of(s, &id).into_iter().map(|(k, _)| k.clone()).collect();
    let along = super::firmbills::Along::default();
    let svc_of = |b: &str| along.find(by_row, |x| &x.0, b).map(|x| x.1);
    let cover = |b: &str| noi_of(b) / 12.0 / max(1.0, svc_of(b).unwrap_or(1.0));
    let mut missed: Vec<(String, f64)> = Vec::new();
    if shortfall > 0.0 {
        let mut left = shortfall;
        let mut order: Vec<(String, f64)> = keys.iter().map(|k| s.cityLoans.as_ref().unwrap().get(k).unwrap()).filter(|x| x.heldBy.is_none())
            .map(|x| (x.bbl.clone(), cover(&x.bbl))).collect();
        super::firmops::js_sort_by(&mut order, |a, b| a.1 - b.1);
        for (b, _) in order {
            if left <= 0.0 { break; }
            let svc = svc_of(&b).unwrap_or(0.0);
            let short = round(min(left, max(0.0, min(svc, svc - noi_of(&b) / 12.0))));
            if short > 0.0 { left -= short; missed.push((b, short)); }
        }
    }
    for k in keys {
        let x = s.cityLoans.as_ref().unwrap().get(&k).unwrap().clone();
        let miss = missed.iter().find(|m| m.0 == x.bbl).map_or(0.0, |m| m.1);
        let is_missed = miss > 0.0;
        let mut why_id = x.whyId;
        if is_missed && !(x.arrearsMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan())) {
            let svc = svc_of(&x.bbl).unwrap_or(0.0);
            let r = &s.rivals[i];
            let noi = noi_of(&x.bbl);
            let mut n = JsMap::new();
            n.set("owedMo", JsNum(round(svc)));
            n.set("buildingNoiMo", JsNum(round(noi / 12.0)));
            n.set("firmShortMo", JsNum(round(shortfall)));
            n.set("balance", JsNum(round(x.balance.0)));
            n.set("lineBal", JsNum(round(r.lineBal.map_or(0.0, |v| v.0))));
            let nts = crate::fmt::number_to_string;
            let t = format!("{} missed its payment to {} · the building pays ${}k a month against ${}k a month owed · the firm was ${}k short after its line of credit",
                r.name, x.lender, nts(round(noi / 12.0 / 1000.0)), nts(round(svc / 1000.0)), nts(round(shortfall / 1000.0)));
            let ev = super::why::Ev { k: "loan.default".into(), a: Some(WhyEventA::Rival), aid: Some(r.id.clone()), name: Some(r.name.clone()), bbl: Some(x.bbl.clone()), n: Some(n), t, m: None };
            why_id = Some(JsNum(super::why::why(s, ev, &[])));
        }
        let was = x.arrearsMs.map_or(0.0, |v| v.0);
        let mut due = x.pastDue.map_or(0.0, |v| v.0);
        if is_missed {
            let r = &mut s.rivals[i];
            r.cash = JsNum(r.cash.0 + miss);
            super::firmops::tag_rival_deed(s.month.0, r, "debtSvc", -miss, Some(&x.bbl));
            due += miss;
        } else if due > 0.0 && s.rivals[i].cash.0 >= due && !s.bankFcls.iter().flatten().any(|f| f.bbl == x.bbl) {
            pay_missed(s, i, &k, due);
            super::firmops::log_firm(s, &id, FirmMove::Event, format!("Paid {} of missed payments to {}", super::demand::money(due), x.lender), Some(&x.bbl), Some(due));
            due = 0.0;
        }
        let arrears = if is_missed { was + 1.0 } else if due > 0.0 { was } else { 0.0 };
        // (in default: three months behind, or past its date with a sale under way)
        let late = arrears >= T::DEFAULT_DPD_M;
        let penalty = if x.heldBy.is_none() && (late || s.month.0 > x.maturityM.0) { super::playerloans::default_interest(x.balance.0) } else { 0.0 };
        let watch = extended(&x.bbl) || (x.klass != "land" && !bridge_desk(&x.lender) && cover(&x.bbl) < 1.0) || x.test.as_ref().is_some_and(|t| t.sweep == Some(true));
        let mut dflt = x.dflt;
        if arrears >= T::DEFAULT_DPD_M {
            let rec = s.rivals[i].creditRec.take();
            s.rivals[i].creditRec = note_loan_default(s, rec, &mut dflt);
        } else if arrears == 0.0 && dflt == Some(true) {
            let rec = s.rivals[i].creditRec.take();
            s.rivals[i].creditRec = note_resolved(s, rec, &mut dflt, x.balance.0 * x.share.map_or(1.0, |v| v.0), 0.0, true);
        }
        {
            let row = s.cityLoans.as_mut().unwrap().get_mut(&k).unwrap();
            row.balance = JsNum(row.balance.0 + (miss + penalty));
            if late || is_missed { row.pastDue = Some(JsNum(due + if late { penalty } else { 0.0 })); }
            row.whyId = why_id;
            row.arrearsMs = Some(JsNum(arrears));
            row.status = if arrears >= 1.0 { CityLoanStatus::Workout } else if watch { CityLoanStatus::Watch } else { CityLoanStatus::Current };
            row.dflt = dflt;
        }
        if x.heldBy.is_none() { file_events(s, &k, watch); }
    }
    sync_debt(s, i);
}
/// The missed payments of one of the firm's loans, all paid.
pub fn pay_missed(s: &mut GameState, i: usize, bbl: &str, due: f64) {
    let r = &mut s.rivals[i];
    r.cash = JsNum(r.cash.0 - due);
    super::firmops::tag_rival_deed(s.month.0, r, "debtSvc", due, Some(bbl));
    let x = s.cityLoans.as_mut().unwrap().get_mut(bbl).unwrap();
    pay_on(x, due);
    x.arrearsMs = Some(JsNum(0.0));
    sync_debt(s, i);
}
/// What a firm still owes on a loan it guaranteed, with the building gone: from its cash, and the rest on its line of
/// credit, where the shortfall on a sale of land goes (`settle_sale`). `costs` is what closing a sale still takes of its cash.
pub fn pay_shortfall(s: &mut GameState, i: usize, lender: &str, bbl: &str, short: f64, costs: f64) {
    let own = min(max(0.0, (s.rivals[i].cash.0 - max(0.0, costs)).floor()), short);
    let r = &mut s.rivals[i];
    r.cash = JsNum(r.cash.0 - own);
    add_to_line(s, i, short - own);
    super::firmops::log_firm(s, &s.rivals[i].id.clone(), FirmMove::Event, format!("Owed {lender} {} on a loan it guaranteed", super::demand::money(short)), Some(bbl), Some(short));
}
/// A loan with no tests of its own, held to its lender's each quarter: failed, and passed again after two clean ones.
fn file_events(s: &mut GameState, k: &str, watch: bool) {
    let month = s.month.0;
    let x = s.cityLoans.as_mut().unwrap().get_mut(k).unwrap();
    if month % 3.0 == 2.0 && x.test.is_none() {
        if watch {
            x.covTrip = Some(true);
            x.cleanQs = Some(JsNum(0.0));
        } else if x.covTrip == Some(true) {
            let c = x.cleanQs.map_or(0.0, |v| v.0) + 1.0;
            x.cleanQs = Some(JsNum(c));
            if c >= 2.0 { x.covTrip = None; x.cleanQs = None; }
        }
    }
}
