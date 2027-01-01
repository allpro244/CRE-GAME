//! WHAT A BORROWER HAS DONE WITH EACH LENDER, and what a bank takes off its rate for it.
//!
//! A repeat borrower is told by its loans: the part of all it borrowed over the last five years that came from this lender
//! (Bharath, Dahiya, Saunders and Srinivasan measure it so). Everything it owes counts: mortgages, a loan across several
//! buildings, a construction loan, mezzanine and a credit line. The same for you and for a competing firm; a private owner
//! borrows on one building at a time, so its loans today are its five years.
//! It replaced a score out of 100 that events added points to. The points had no source, a portfolio loan earned none, and
//! the score changed nothing but one lender's answer to one question.
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::{lenders, room, tables as T};

/// A month's part of the five-year average: 2 / (60 + 1), which makes the average dollar in it as old as in a plain average
/// of the last sixty months.
const MONTH_OF_FIVE_YEARS: f64 = 2.0 / 61.0;
/// Under this a lender is dropped: dollars nobody owes any more.
const NOTHING: f64 = 100.0;

fn rolled(was: f64, owed: f64) -> f64 { round(was + (owed - was) * MONTH_OF_FIVE_YEARS) }
/// The average after `months` at one balance, from nothing: what a loan already running when the records began has built up.
fn built_up(owed: f64, months: f64) -> f64 { owed * (1.0 - crate::fmath::pow(1.0 - MONTH_OF_FIVE_YEARS, max(0.0, months))) }

/// The month's owed by lender, summed.
fn by_lender<'a>(owed: impl Iterator<Item = (&'a str, f64)>) -> Vec<(&'a str, f64)> {
    let mut out: Vec<(&str, f64)> = Vec::new();
    for (l, v) in owed { if v > 0.0 { match out.iter_mut().find(|x| x.0 == l) { Some(x) => x.1 += v, None => out.push((l, v)) } } }
    out
}

/// A month of a firm's average with each lender (ledgerbook.rs, once its loans are squared).
pub(super) fn roll_firm(r: &mut Rival, owed: &[(&str, f64)]) {
    if owed.is_empty() && r.owed5.is_none() { return; }
    let avg = r.owed5.get_or_insert_with(JsMap::new);
    for (l, v) in avg.0.iter_mut() { v.0 = rolled(v.0, owed.iter().find(|x| x.0 == l).map_or(0.0, |x| x.1)); }
    for (l, v) in owed { if avg.get(l).is_none() { avg.set(l, JsNum(rolled(0.0, *v))); } }
    if avg.0.iter().any(|(_, v)| v.0 < NOTHING) { *avg = JsMap::of(std::mem::replace(avg, JsMap::new()).0.into_iter().filter(|(_, v)| v.0 >= NOTHING).collect()); }
}

/// Your file with each lender, a firm that lent to you or bought a loan of yours too: kept since the game began, or in an
/// older save read off the loans you have now.
pub fn yours(s: &GameState) -> JsMap<LenderFile> {
    if let Some(f) = &s.lenderFiles { return f.clone(); }
    let mut out: JsMap<LenderFile> = JsMap::new();
    for x in lenders::your_loans(s) {
        let from = x.origin_m.unwrap_or(s.month.0);
        let f = file_of(&mut out, &x.holder, from);
        f.older = Some(true);
        f.since = JsNum(min(f.since.0, from));
        f.loans.0 += 1.0;
        f.lent.0 += round(x.balance);
        f.owed5.0 += round(built_up(x.balance, s.month.0 - from));
        f.paidM.0 = max(f.paidM.0, s.month.0 - from);
    }
    out
}
fn file_of<'a>(files: &'a mut JsMap<LenderFile>, lender: &str, m: f64) -> &'a mut LenderFile {
    if files.get(lender).is_none() {
        files.set(lender, LenderFile { since: JsNum(m), loans: JsNum(0.0), lent: JsNum(0.0), paidM: JsNum(0.0), lateM: JsNum(0.0), owed5: JsNum(0.0), older: None });
    }
    files.get_mut(lender).unwrap()
}

/// A save from before the files were kept: they are written from its loans as it opens, so nothing done next is counted twice.
pub fn open_older(s: &mut GameState) {
    if s.lenderFiles.is_none() { s.lenderFiles = Some(yours(s)); }
    if s.payLog.is_none() {
        let since = lenders::your_loans(s).iter().filter_map(|x| x.origin_m).fold(s.month.0, min);
        if s.month.0 > since { s.payLog = Some("p".repeat(min(T::SPONSOR_MEMORY_M, s.month.0 - since) as usize)); }
    }
}
/// A loan closed, for the amount it was written at. Called before the loan is on your books: files read off the loans there
/// (`yours`) would count this one twice.
pub fn note_borrowed(s: &mut GameState, lender: &str, amount: f64) {
    if !(amount > 0.0) || lender.is_empty() { return; }
    let mut files = yours(s);
    let f = file_of(&mut files, lender, s.month.0);
    f.loans.0 += 1.0;
    f.lent.0 += round(amount);
    s.lenderFiles = Some(files);
    super::aptcap::lent(s, lender, amount);
}

/// A construction loan closed, on a new building, a conversion or a job taken over: in its lender's file and on your credit
/// record.
pub fn note_construction(s: &mut GameState, lender: &str, commitment: f64, months: f64) {
    if !(commitment > 0.0) { return; }
    note_borrowed(s, lender, commitment);
    let r = s.creditRec.take();
    s.creditRec = Some(super::rivaldebt::note_loan_closed(s, r, months));
}

/// A month of yours, once its payments are taken (`tickWorkouts`): what you owe each lender, and whether every loan of its was
/// paid.
pub fn roll_yours(s: &mut GameState) {
    let mut files = yours(s);
    let loans = lenders::your_loans(s);
    let owed = by_lender(loans.iter().map(|x| (x.holder.as_str(), x.balance)));
    note_month(s, if owed.is_empty() { '-' } else if loans.iter().any(|x| x.late) { 'l' } else { 'p' });
    if owed.is_empty() && files.is_empty() { return; }
    for (l, f) in files.0.iter_mut() { f.owed5 = JsNum(rolled(f.owed5.0, owed.iter().find(|x| x.0 == l).map_or(0.0, |x| x.1))); }
    for (l, v) in &owed {
        // (a loan that came with a building, or was sold from one lender to another, opens a file too)
        let new = files.get(l).is_none();
        let f = file_of(&mut files, l, s.month.0);
        if new { f.owed5 = JsNum(rolled(0.0, *v)); }
        if loans.iter().any(|x| x.holder == *l && x.late) { f.lateM.0 += 1.0; } else { f.paidM.0 += 1.0; }
    }
    s.lenderFiles = Some(files);
}
/// The last ten years, a letter a month: p, every loan paid; l, one late; -, nothing owed. One month is one month however many
/// lenders you owe, and what is older than lenders look back is off it.
fn note_month(s: &mut GameState, c: char) {
    if c == '-' && s.payLog.is_none() { return; }
    let log = s.payLog.get_or_insert_with(String::new);
    log.push(c);
    let over = log.len().saturating_sub(T::SPONSOR_MEMORY_M as usize);
    log.drain(..over);
}
/// Of the last ten years' months with a loan: those with every loan paid, and those with one late.
pub fn your_months(s: &GameState) -> (f64, f64) {
    let n = |c: char| s.payLog.as_ref().map_or(0.0, |l| l.chars().filter(|x| *x == c).count() as f64);
    (n('p'), n('l'))
}

/// WHAT A BORROWER'S HISTORY IS WORTH AT EACH LENDER: the part of its five years' borrowing that is there, and whether a loan
/// of its there is in trouble today.
#[derive(Default)]
pub struct Regular<'a> { of: Vec<(&'a str, f64)>, all: f64, trouble: Vec<&'a str>, standards: f64 }
impl<'a> Regular<'a> {
    fn new(s: &GameState, of: Vec<(&'a str, f64)>, trouble: Vec<&'a str>) -> Self {
        let all = of.iter().fold(0.0, |a, x| a + x.1);
        Regular { of, all, trouble, standards: lenders::underwriting_standards(s) }
    }
    /// A competing firm's.
    pub fn firm(s: &'a GameState, id: &str) -> Self {
        let of = room::rivals_named(s, id).into_iter().find_map(|r| r.owed5.as_ref()).map_or(Vec::new(), |m| m.0.iter().map(|(l, v)| (l.as_str(), v.0)).collect());
        let trouble = if of.is_empty() { Vec::new() } else { room::loans_of(s, id).into_iter().map(|(_, x)| x).filter(|x| x.heldBy.is_none() && x.balance.0 > 0.0 && (x.dflt == Some(true) || x.arrearsMs.is_some_and(|v| v.0 > 0.0))).map(|x| x.lender.as_str()).chain(lost_on(s, id)).collect() };
        Self::new(s, of, trouble)
    }
    /// A private owner's.
    pub fn owner(s: &'a GameState, id: &str) -> Self {
        let its = || s.streetLoans.iter().flat_map(|l| &l.0).map(|(_, x)| x).filter(|x| x.holderId == id && x.balance.0 > 0.0);
        Self::new(s, by_lender(its().map(|x| (x.lender.as_str(), built_up(x.balance.0, s.month.0 - x.originM.0)))),
            its().filter(|x| x.dflt == Some(true) || x.arrearsMs.0 > 0.0).map(|x| x.lender.as_str()).collect())
    }
    /// The part of its borrowing over five years that came from `lender`, 0 to 1.
    pub fn share(&self, lender: &str) -> f64 { if self.all > 0.0 { self.of.iter().filter(|x| x.0 == lender).fold(0.0, |a, x| a + x.1) / self.all } else { 0.0 } }
    /// What `lender` takes off its rate for it, in points.
    pub fn off(&self, lender: &str) -> f64 { off_at(lender, self.share(lender), self.standards, self.trouble.contains(&lender)) }
}
/// The lenders that lost money on this firm in the ten years a lender looks back (`playerexit.rs lost_on_you` is yours).
fn lost_on<'a>(s: &'a GameState, id: &str) -> Vec<&'a str> {
    s.lenders.iter().flatten().filter(move |l| l.lossLog.iter().flatten().any(|e| e.id.as_deref() == Some(id) && s.month.0 - e.m.0 < T::SPONSOR_MEMORY_M)).map(|l| l.name.as_str()).collect()
}
/// Points off at a bank for a borrower with `share` of its five years' borrowing there. More when credit is tight, less when it
/// is easy: a bank that knows its borrower charges a little more in good times and does not raise its price as others do in bad.
pub fn off_at(lender: &str, share: f64, standards: f64, trouble: bool) -> f64 {
    if trouble || T::get(T::LENDER_KIND, lender) != Some("bank") { return 0.0; }
    share * max(0.0, T::REPEAT_BORROWER_OFF - T::REPEAT_BORROWER_SWING / 2.0 * standards)
}
/// The part of your borrowing over five years that came from `lender`.
pub fn your_share(s: &GameState, lender: &str) -> f64 {
    let f = yours(s);
    let all = f.0.iter().fold(0.0, |a, (_, x)| a + x.owed5.0);
    if all > 0.0 { f.get(lender).map_or(0.0, |x| x.owed5.0) / all } else { 0.0 }
}
/// What `lender` takes off your rate for it, in points: nothing with a loan of yours there in trouble.
pub fn your_off(s: &GameState, lender: &str) -> f64 {
    if T::get(T::LENDER_KIND, lender) != Some("bank") { return 0.0; }
    off_at(lender, your_share(s, lender), lenders::underwriting_standards(s), in_trouble(s, lender))
}
/// Whether a loan of yours at `lender` is behind, in default or being worked out.
fn in_trouble(s: &GameState, lender: &str) -> bool {
    let behind = |a: Option<JsNum>| a.is_some_and(|v| v.0 > 0.0);
    s.facility.iter().any(|f| f.lender == lender && f.balance.0 > 0.0 && (lenders::pool_past_date(f) || behind(f.arrearsMs)))
        || s.holdings.0.iter().any(|(b, h)| h.loan.val().is_some_and(|l| l.balance.0 > 0.0 && super::playerloans::loan_lender(l) == lender
            && (l.dflt == Some(true) || behind(l.arrearsMs) || s.workouts.as_ref().is_some_and(|w| w.get(b).is_some()))))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn five_years_at_one_balance_is_most_of_it_and_leaving_fades() {
        let mut v = 0.0;
        for _ in 0..60 { v = rolled(v, 1e6); }
        assert!((v / 1e6 - 0.865).abs() < 0.01, "{v}");
        assert!((v - built_up(1e6, 60.0)).abs() < 100.0);
        for _ in 0..60 { v = rolled(v, 0.0); }
        assert!((v / 1e6 - 0.117).abs() < 0.01, "{v}");
    }
    #[test]
    fn a_bank_takes_off_more_for_more_of_your_borrowing_and_in_a_crunch() {
        let bank = "First Harbor Bank";
        let at = |share, st| off_at(bank, share, st, false);
        assert!((at(1.0, 0.0) - 0.129).abs() < 1e-9 && (at(0.5, 0.0) - 0.0645).abs() < 1e-9);
        assert!((at(1.0, -1.0) - at(1.0, 1.0) - 0.20).abs() < 1e-9 && at(1.0, 1.0) > 0.0);
        assert_eq!(off_at(bank, 1.0, -1.0, true), 0.0);
        assert_eq!(off_at("Meridian Street Capital", 1.0, -1.0, false), 0.0);
    }
}
