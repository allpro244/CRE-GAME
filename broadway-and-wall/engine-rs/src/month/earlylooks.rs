//! broker.ts tickEarlyLooks: a private window that closed with nothing to show for it. A firm's quiet call lapses
//! into an ordinary listing; a broker's early look you did not act on (no talk, no deed) is one it will think of you less
//! often for (listings.rs look_odds). Nobody asked you for an answer, so it is no mark against you.
use super::lots::{self, TownSnap};
use crate::state::types::GameState;
use crate::state::JsNum;

/// broker.ts tickEarlyLooks
pub fn tick_early_looks(s: &mut GameState) {
    let m = s.month.0;
    for i in 0..s.listings.len() {
        let li = &s.listings[i];
        if li.quietFrom.is_some() && li.earlyUntilM.is_some_and(|e| m >= e.0) {
            let li = &mut s.listings[i];
            li.quietFrom = None; li.earlyUntilM = None;
            continue;
        }
        let (Some(via), Some(e)) = (li.via.clone(), li.earlyUntilM) else { continue };
        if m < e.0 { continue; }
        let bbl = li.bbl.clone();
        let acted = s.talks.as_ref().is_some_and(|t| t.get(&bbl).is_some()) || s.holdings.get(&bbl).is_some();
        let class = lots::with_parcels(|p| { let mut snap = TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, &bbl) }).map(|r| r.class.as_str());
        if let Some(c) = class { super::listings::note_look(s, &via, c, acted); }
        if !acted {
            if let Some(rel) = s.brokerRel.as_mut().and_then(|r| r.get_mut(&via)) { rel.ignores = JsNum(rel.ignores.0 + 1.0); }
        }
        let li = &mut s.listings[i];
        li.via = None; li.earlyUntilM = None;
    }
}
