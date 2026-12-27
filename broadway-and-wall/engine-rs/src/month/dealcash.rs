//! WHAT A COMPETITOR'S DEAL PAYS ITS INVESTORS BEFORE IT IS SOLD. A firm that signs partners for a building owes them their
//! share of its rent after costs and of any money a refinancing takes out, as you owe yours (syndicate.rs settle_syndications,
//! sale.rs distribute: capital and the preferred return first, side by side, then the split above it). A competitor's were
//! paid out of the sale alone, so one that refinanced and then sold kept their money: a builder that doubled its own had its
//! investors down for nothing back, and lost its name and its network for it.
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::JsNum;
use super::tables as T;
use super::workout;

fn grown(v: f64, months: f64) -> f64 { v * crate::fmath::pow(1.0 + T::FUND_PREF, max(0.0, months) / 12.0) }
/// The capital and preferred return a deal still owes both sides this month.
pub fn owed(jv: &RivalJvsEntry, month: f64) -> f64 {
    let put = jv.lp.0 + jv.gp.0;
    match &jv.paid { Some(p) => grown(p.owed.0, month - p.m.0) + max(0.0, put - p.put.0), None => grown(put, month - jv.m.0) }
}
/// The investors' part of `net` paid out of a deal that still owes `due`.
pub fn share(jv: &RivalJvsEntry, net: f64, due: f64) -> f64 {
    let f = jv.lp.0 / (jv.lp.0 + jv.gp.0);
    if net <= due { return round(net * f); }
    round(due * f + (net - due) * f * (1.0 - T::FUND_PROMOTE))
}
/// A SALE PAYS THE BUILDING'S OWN DEBTS, THEN ITS PARTNERS, THEN THE FIRM'S. What the investors take of `px`: after the loans on
/// the building and the costs of selling it, before the firm's credit line and its tax, which are the firm's own. The line
/// came out first, so a firm that owed its bank sold buildings at a profit and its partners in them got nothing: over four
/// small towns and 25 years a third of builders' deals paid their investors under 0.7 of what they put in, and half of those
/// nothing at all. Yours never paid for your line (sale.rs).
pub fn of_sale(s: &GameState, r: &Rival, bbl: &str, px: f64, costs: f64, early: f64) -> f64 {
    let Some(jv) = r.jvs.as_ref().and_then(|j| j.get(bbl)) else { return 0.0 };
    let row = s.cityLoans.as_ref().and_then(|l| l.get(bbl)).filter(|x| x.obligorId == r.id).map_or(0.0, |x| x.balance.0);
    let left = px - row - costs;
    let left = left - super::orphans::frame_lien(s, &r.id, bbl) - early;
    super::seller::jv_lp_take(Some(jv), left + jv.letting.map_or(0.0, |v| v.0), s.month.0)
}
/// The firm's part of the tax on a sale: a partnership's gain is taxed to its partners, each on its own share (26 USC 701 and
/// 702), as on yours (sale.rs tax_share).
pub fn tax_part(s: &GameState, r: &Rival, bbl: &str) -> f64 {
    if !super::room::played(s) { return 1.0; }
    r.jvs.as_ref().and_then(|j| j.get(bbl)).filter(|j| j.lp.0 > 0.0).map_or(1.0, |j| j.gp.0 / (j.lp.0 + j.gp.0))
}

/// What the investors have had already, and when.
pub fn paid(jv: &RivalJvsEntry) -> f64 { jv.paid.as_ref().map_or(0.0, |p| p.cf.iter().skip(1).step_by(2).fold(0.0, |a, x| a + x.0)) }
/// Their return on the whole deal, `last` paid this month: on the dates it was paid where some came early.
pub fn irr(jv: &RivalJvsEntry, last: f64, month: f64) -> f64 {
    let from = jv.mw.map_or(jv.m.0, |v| v.0);
    let early = paid(jv);
    if early > 0.0 && jv.lp.0 > 0.0 {
        let mut cf = vec![from, -jv.lp.0];
        for w in jv.paid.as_ref().unwrap().cf.chunks(2) { cf.extend([max(from, w[0].0), w[1].0]); }
        cf.extend([month, last]);
        if let Some(r) = super::firmend::deed_irr(&cf) { return r; }
    }
    let mult = (early + max(0.0, last)) / jv.lp.0;
    if mult > 0.0 { crate::fmath::pow(mult, 12.0 / max(1.0, month - from)) - 1.0 } else { -1.0 }
}

/// A job that stops leaves its partners in the site as long as the firm has it: what it sells for is theirs too, or they lose it
/// with the firm when a lender takes it. They were struck off the day work stopped, and the firm kept the whole of the sale.
pub fn stands(played: bool, r: &Rival, bbl: &str) -> bool { played && r.bbls.iter().any(|b| b == bbl) && r.failedM.is_none() }
/// A firm that takes over another's building takes its partners with it: they had vanished with the old firm.
pub fn carry(s: &mut GameState, to: usize, bbl: &str, jv: Option<RivalJvsEntry>) {
    let Some(mut jv) = jv.filter(|j| j.lp.0 > 0.0) else { return };
    let month = s.month.0;
    if !super::room::played(s) { return; }
    if jv.paid.is_none() && !s.cityJobs.iter().flatten().any(|j| j.bbl == bbl) {
        jv.paid = Some(RivalJvPaid { m: s.month, owed: JsNum(round(owed(&jv, month))), put: JsNum(jv.lp.0 + jv.gp.0), cf: Vec::new() });
    }
    s.rivals[to].jvs.get_or_insert_with(crate::state::JsMap::new).set(bbl, jv);
}

/// At a quarter's end each finished building with partners shares out what it made since the last: rent less its costs and
/// its loan, and money borrowed against it. A quarter that cost money is called from them as a job's bills are.
pub fn settle(s: &mut GameState, i: usize) {
    let month = s.month.0;
    if !(month > 0.0 && month % 3.0 == 2.0) { return; }
    let bbls: Vec<String> = s.rivals[i].jvs.iter().flat_map(|j| &j.0).filter(|(_, jv)| jv.lp.0 > 0.0).map(|(b, _)| b.to_string()).collect();
    for bbl in bbls {
        let r = &s.rivals[i];
        // (a job under way spends their money; it pays nothing out)
        let opened = r.deliveredM.as_ref().and_then(|d| d.get(&bbl)).map(|v| v.0);
        if opened.is_none() && !r.jvs.as_ref().unwrap().get(&bbl).is_some_and(|j| j.paid.is_some()) { continue; }
        if !r.bbls.iter().any(|b| *b == bbl) || s.cityJobs.iter().flatten().any(|j| j.bbl == bbl) { continue; }
        let jv = r.jvs.as_ref().unwrap().get(&bbl).unwrap().clone();
        // (a deal already open when the game starts, or in an older save, shares out from this quarter on)
        let from = jv.paid.as_ref().map_or(max(opened.unwrap_or(0.0), month - 3.0), |p| p.m.0);
        let net = r.deedCf.as_ref().and_then(|d| d.get(&bbl)).map_or(0.0, |l| l.cf.chunks(2).filter(|w| w[0].0 > from && w[0].0 <= month).fold(0.0, |a, w| a + w[1].0));
        // (what the construction lender advanced to let the building is owed on it, so it is the deal's: the letting bills come out
        // of it first, and what is left once the building pays its way is shared out. Partners were called for those bills and then
        // bore the loan as well, out of the sale)
        let kept = jv.letting.map_or(0.0, |v| v.0);
        let (net, kept) = if net > 0.0 { (net + kept, 0.0) } else { (min(0.0, net + kept), max(0.0, kept + net)) };
        let due = owed(&jv, month);
        let to_them = if net > 0.0 { share(&jv, net, due) } else { 0.0 };
        {
            let r = &mut s.rivals[i];
            let p = r.jvs.as_mut().unwrap().get_mut(&bbl).unwrap();
            let put = JsNum(p.lp.0 + p.gp.0);
            p.letting = Some(JsNum(kept)).filter(|v| v.0 > 0.0);
            let a = p.paid.get_or_insert_with(|| RivalJvPaid { m: JsNum(month), owed: JsNum(0.0), put, cf: Vec::new() });
            a.m = JsNum(month); a.put = put; a.owed = JsNum(round(max(0.0, due - max(0.0, net))));
            if to_them > 0.0 { a.cf.extend([JsNum(month), JsNum(to_them)]); }
            r.cash = JsNum(r.cash.0 - to_them);
        }
        if to_them > 0.0 { workout::note_flow_at(s, i, -to_them, false); }
        if net < 0.0 { super::cityjobs::jv_fund(s, i, &bbl, -net); }
    }
}
