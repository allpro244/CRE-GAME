//! WHAT PASSED BETWEEN YOU AND A FIRM, AND WHAT YOUR LOANS DID: two lists the pages read (src/shared/firmStory.ts withYou, the
//! firm's History). Nothing in the engine decides on them.
use crate::state::types::{FirmTalk, GameState, LoanLine};
use crate::state::JsNum;

/// Lines kept of each: a page's memory, not a rule. The deals themselves stay on the buildings' own record.
const KEEP: usize = 200;
fn keep<T>(log: &mut Vec<T>, x: T) { log.push(x); if log.len() > KEEP { let n = log.len() - KEEP; log.drain(0..n); } }

/// A turn of a talk with a firm; `bbl` None when it is the whole firm you asked for.
pub fn note_talk(s: &mut GameState, firm: String, bbl: Option<&str>, k: &str, yours: Option<f64>, theirs: Option<f64>, until: Option<f64>) {
    let x = FirmTalk { m: s.month, firmId: firm, bbl: bbl.map(String::from), k: k.into(), yours: yours.map(JsNum), theirs: theirs.map(JsNum), untilM: until.map(JsNum) };
    keep(s.firmTalks.get_or_insert_with(Vec::new), x);
}
/// The same over a building, if a firm still trading owns it: a private owner has no page to say it on.
pub fn note_deed_talk(s: &mut GameState, bbl: &str, k: &str, yours: Option<f64>, theirs: Option<f64>, until: Option<f64>) {
    let Some(id) = crate::state::firm_of(&s.rivals, bbl).map(|i| &s.rivals[i]).filter(|r| r.failedM.is_none()).map(|r| r.id.clone()) else { return };
    note_talk(s, id, Some(bbl), k, yours, theirs, until);
}
pub fn note_loan(s: &mut GameState, bbl: &str, k: &str, amt: Option<f64>) {
    let x = LoanLine { m: s.month, bbl: bbl.into(), k: k.into(), amt: amt.map(JsNum) };
    keep(s.loanLog.get_or_insert_with(Vec::new), x);
}
