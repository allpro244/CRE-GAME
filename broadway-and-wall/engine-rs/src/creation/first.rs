//! THE FIRST LISTINGS (sim.ts firstListings): what a new game does before its first month, step by step as
//! sim.ts names them (newGameStepHook).
use crate::jsnum::{max, round};
use crate::month::tables as T;
use crate::state::types::{GameState, ParcelRecord};
use crate::state::{JsMap, JsNum};

/// holderIds.ts migrateHolderIds: a new game is at the current holder ids, and the migration of an older save is
/// save.ts's (TypeScript).
pub fn migrate_holder_ids(s: &mut GameState) -> Result<(), String> {
    if s.holderIds.map(|v| v.0) == Some(T::HOLDER_IDS_V) { return Ok(()); }
    Err("migrateHolderIds: a save before holder ids v2 migrates in TypeScript (save.ts)".into())
}
/// rivals.ts noteFirmLive0: the firms living at the opening.
pub fn note_firm_live0(s: &mut GameState) {
    if s.firmLive0.is_some() { return; }
    let live = s.rivals.iter().filter(|r| r.failedM.is_none() && r.retiredM.is_none()).count();
    s.firmLive0 = Some(JsNum(live as f64));
}
/// firstListings' marks: each firm's book marked (aum, income, land), and a loan above its target leverage on the
/// mark trimmed to it (or let go).
pub fn mark_opening_books(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    for i in 0..s.rivals.len() {
        if s.rivals[i].failedM.is_some() || s.rivals[i].bbls.is_empty() { continue; }
        let mk = {
            let st: &GameState = s;
            let snap = std::cell::RefCell::new(crate::month::lots::TownSnap::new(st, p));
            let m = crate::month::land::market_of(&st.econ);
            let lp = crate::month::value::LandPx::new(&st.econ, m.as_ref());
            let recs = |b: &str| crate::month::lots::resolve_rec(p, st, &mut snap.borrow_mut(), b);
            crate::month::mark::mark_rival(st, &lp, &recs, &st.rivals[i])
        };
        let r = &mut s.rivals[i];
        r.aum = Some(JsNum(round(mk.aum))); r.markNoi = Some(JsNum(mk.noi)); r.markLand = Some(JsNum(mk.land_v));
        let id = r.id.clone();
        let ltv = r.targetLtv.0;
        let bbls = r.bbls.clone();
        let mut trimmed = false;
        for bbl in &bbls {
            let Some(row) = s.cityLoans.as_ref().and_then(|l| l.get(bbl)) else { continue };
            let Some(v) = mk.by.iter().find(|x| x.0 == *bbl).map(|x| x.1) else { continue };
            if row.obligorId != id { continue; }
            let cap = max(0.0, round(v * ltv));
            if row.balance.0 <= cap { continue; }
            if cap > 0.0 {
                let row = s.cityLoans.as_mut().unwrap().get_mut(bbl).unwrap();
                row.balance = JsNum(cap);
                row.origValue = JsNum(round(v));
            } else {
                s.cityLoans.as_mut().unwrap().remove(bbl);
            }
            trimmed = true;
        }
        if trimmed { crate::month::rivaldebt::sync_debt(s, i); }
    }
}
