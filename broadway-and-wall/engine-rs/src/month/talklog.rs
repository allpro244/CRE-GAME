//! WHAT PASSED BETWEEN YOU AND A FIRM, AND WHAT YOUR LOANS DID: two lists the pages read (src/shared/firmStory.ts withYou, the
//! firm's History). Nothing in the engine decides on them.
use crate::state::types::{FirmTalk, GameState, GameStateTakePrivateBid, LoanLine};
use crate::state::JsNum;

/// The last 200 lines of each stay in the save, as the exits do. The deals themselves stay on the buildings' own record.
fn keep<T>(log: &mut Vec<T>, x: T) { log.push(x); if log.len() > 200 { let n = log.len() - 200; log.drain(0..n); } }

/// A turn of a talk with a firm; `bbl` None when it is the whole firm you asked for.
pub fn note_talk(s: &mut GameState, firm: String, bbl: Option<&str>, k: &str, yours: Option<f64>, theirs: Option<f64>, until: Option<f64>) {
    let x = FirmTalk { m: s.month, firmId: firm, bbl: bbl.map(String::from), k: k.into(), yours: yours.map(JsNum), theirs: theirs.map(JsNum), untilM: until.map(JsNum), who: None };
    keep(s.firmTalks.get_or_insert_with(Vec::new), x);
}
/// What became of a competitor's bid over yours for a whole firm, on both their pages: `k` on the firm's, `k_by` on the bidder's.
pub fn note_bid(s: &mut GameState, b: &GameStateTakePrivateBid, k: &str, k_by: &str, yours: Option<f64>) {
    for (firm, who, k) in [(&b.firmId, &b.by, k), (&b.byId, &b.name, k_by)] {
        let x = FirmTalk { m: s.month, firmId: firm.clone(), bbl: None, k: k.into(), yours: yours.map(JsNum), theirs: Some(b.price), untilM: None, who: Some(who.clone()) };
        keep(s.firmTalks.get_or_insert_with(Vec::new), x);
    }
}
/// The same over a building, if a firm still trading owns it: a private owner has no page to say it on.
pub fn note_deed_talk(s: &mut GameState, bbl: &str, k: &str, yours: Option<f64>, theirs: Option<f64>, until: Option<f64>) {
    let Some(id) = crate::state::firm_of(&s.rivals, bbl).map(|i| &s.rivals[i]).filter(|r| r.failedM.is_none()).map(|r| r.id.clone()) else { return };
    note_talk(s, id, Some(bbl), k, yours, theirs, until);
}
/// The facility's lines, for no one building: the pages' own name for it (src/state/moneyAhead.ts POOL).
pub const POOL: &str = "facility";
/// One line a year for each building and each kind, so that a bad year of a large portfolio does not push out the ones before it.
pub fn note_loan(s: &mut GameState, bbl: &str, k: &str, amt: Option<f64>) {
    let (m, year) = (s.month, (s.month.0 / 12.0).floor());
    if let Some(x) = s.loanLog.iter_mut().flatten().rev().take_while(|x| (x.m.0 / 12.0).floor() == year).find(|x| x.bbl == bbl && x.k == k) {
        x.m = m;
        x.n = JsNum(x.n.0 + 1.0);
        if let Some(a) = amt { x.amt = Some(JsNum(x.amt.map_or(0.0, |v| v.0) + a)); }
        return;
    }
    let x = LoanLine { m, bbl: bbl.into(), k: k.into(), n: JsNum(1.0), amt: amt.map(JsNum) };
    keep(s.loanLog.get_or_insert_with(Vec::new), x);
}
