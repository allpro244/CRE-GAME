//! THE PLAYER'S STANDING, read each quarter at the month's close: standing.ts `returnsToDate` /
//! `recordMarks` (the book still held, at the mark) and reputation.ts `playerEvidence`, `scoreOf`,
//! `floorBand`, `rankBand`, `rankStreet`, `reputationNow` and `updateReputation`. The rivals' side of the
//! record (`rivalEvidence` and its pieces) is room.rs's.

use crate::fmt::to_fixed;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::room::{concentration, fault_mult, outcome_evidence, own_money_evidence, price_level, rival_evidence, size_weight};
use super::tables as T;
use super::{credit, firmops, lots, streetmonth};

// Older closed funds kept only the combined multiple. Leave those records intact.
fn investor_result(f: &GameStateFundHistoryItem) -> (f64, f64) {
    match f.lpDistributed {
        Some(paid) => (paid.0, max(0.0, f.called.0 - f.gpCommit.0)),
        None => (f.distributed.0, f.called.0),
    }
}
/// MONEY THAT WAS NEVER INVESTED SHOWS NO SKILL: a gain counts at the size of what the fund put into buildings, and one that bought
/// nothing says nothing for you (it gave 5 points for handing the money back, where one that returned 1.93x gave 2.3). A loss is its
/// investors' own, whatever was bought. `invested` none: not kept, and the whole fund is read as before.
fn shown_by(size: f64, invested: Option<f64>) -> f64 { invested.map_or(size, |x| max(0.0, min(size, x))) }
fn returned_capital(f: &GameStateFundHistoryItem) -> bool {
    if f.invested.is_some_and(|x| x.0 <= 0.0) { return false; }
    let (paid, called) = investor_result(f);
    called > 0.0 && round(paid - called) >= 0.0
}

const QUIET_M: f64 = 84.0;
const FADE_M: f64 = 120.0;
pub(super) const DROP_M: f64 = 360.0;
const MISCONDUCT_FADE_M: f64 = 240.0;
pub(super) const UNREALISED_WEIGHT: f64 = 0.6;
pub(super) const UNREALISED_MIN_Y: f64 = 2.0;

/// HOW LONG A LOSS FOLLOWS A SPONSOR: ten years. SEC Industry Guide 5, item 8, has a real estate sponsor set out what it
/// did over the last ten years with its "adverse business developments" beside it, and staff ask why anything older is
/// there (comment letters to AEI Core Property Income Trust, 2011, and Excel Trust, 2010).
const NEG_FADE_M: f64 = 120.0;

const BANDS: [&str; 7] = ["Toxic", "Questioned", "Unknown", "Emerging", "Proven", "Institutional", "Blue-chip"];
fn band_idx(b: &str) -> i32 { BANDS.iter().position(|x| *x == b).map_or(-1, |i| i as i32) }

fn or0(x: Option<JsNum>) -> f64 { x.map_or(0.0, |v| v.0) }

/// One piece of the record: its month, weight, size, whether investors were in it, and misconduct; its kind and line
/// as the Investors page shows it (reputation.ts Evidence).
struct Ev { m: f64, ev: f64, size: f64,
    /// A LOSS ON YOUR OWN MONEY IS WEIGHED AS A GAIN IS, by how many such results there are (`score_of`): nobody was
    /// promised anything and no one else lost, so it only says what kind of buyer you are, and one deal says little of
    /// that either way. Founders whose last company failed do as well in the next as people who never had one, 20%
    /// against 18%, where those who had a success reach 30% (Gompers, Kovner, Lerner and Scharfstein, "Performance
    /// Persistence in Entrepreneurship", JFE 2010). So one bad sale leaves a name near unknown and a run of them ruins
    /// it. This is the size it counts at; 0 for investors' losses, defaults and forced sales, which land in full.
    thin: f64,
    investor: bool, misconduct: bool, kind: &'static str, label: String,
    /// the building of yours it is about, where you still hold it
    bbl: Option<String> }

/// standing.ts DeedReturn.
pub struct DeedReturn { pub bbl: String, pub equity_in: f64, pub cash_back: f64, pub equity_now: f64, pub multiple: f64, pub irr: Option<f64>, pub years: f64,
    /// what this month alone has brought or taken so far: a sale this month is one flow with it in the ledger, not two
    pub month_net: f64 }

use super::sale::partner_share;

/// standing.ts returnsToDate: the levered return on each deed with its own ledger, best IRR first (the Portfolio
/// screen's and recordMarks' rows). It reads the marks through the desks' views, so it takes the caller's. `fund`: the
/// live fund's own deeds in place of yours, whole, as their sales go on the record.
pub fn returns_to_date(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, dv: &mut streetmonth::DeskViews, fund: bool) -> Vec<DeedReturn> {
    let hs: Vec<Holding> = s.holdings.0.iter().map(|(_, h)| h.clone()).collect();
    let m = s.month.0;
    let mut rows: Vec<DeedReturn> = Vec::new();
    for h in &hs {
        if credit::fund_purse(s, Some(h)) != fund { continue; }
        let Some(l) = s.deedCf.as_ref().and_then(|d| d.get(&h.bbl)).cloned() else { continue };
        if l.pooled.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) { continue; }
        let Some(from) = l.from else { continue };
        if from.0 > h.boughtM.0 { continue; }
        let (mut inn, mut back) = (0.0, 0.0);
        let mut i = 1;
        while i < l.cf.len() { if l.cf[i].0 < 0.0 { inn -= l.cf[i].0; } else { back += l.cf[i].0; } i += 2; }
        if inn <= 0.0 { continue; }
        let loan = h.loan.val();
        let raw = credit::owned_holding_value(s, dv, p, snap, h) - loan.map_or(0.0, |x| x.balance.0) - h.mezz.as_ref().and_then(|x| x.val()).map_or(0.0, |x| x.balance.0);
        // A JOB UNDER WAY is worth the money in it past its loan, as net worth counts it (networth.rs cip_equity): the
        // ledger has that money going in, and with nothing for it here a site two years into its building read as a loss.
        let job = s.developments.get(&h.bbl).map(|d| { let spent = max(0.0, d.equitySpent.0 + d.drawn.0 - d.reserveUsed.0); spent - min(d.loanBalance.0, spent) });
        let eq_now = ((if loan.is_some_and(|x| x.recourse == Some(true)) { raw } else { max(0.0, raw) }) + job.unwrap_or(0.0)) * (1.0 - partner_share(s, h));
        let mut cf: Vec<f64> = l.cf.iter().map(|v| v.0).collect();
        let last = cf.len() - 2;
        let month_net = if cf[last] == m { cf[last + 1] } else { 0.0 };
        if cf[last] == m { cf[last + 1] += eq_now; } else { cf.push(m); cf.push(eq_now); }
        // (a job stands at what it cost, which is no return to put a yearly rate on)
        let irr = if job.is_none() && m - h.boughtM.0 >= 12.0 { super::firmend::deed_irr(&cf) } else { None };
        rows.push(DeedReturn { bbl: h.bbl.clone(), equity_in: inn, cash_back: back, equity_now: eq_now, multiple: (back + eq_now) / inn, irr, years: (m - h.boughtM.0) / 12.0, month_net });
    }
    firmops::js_sort_by(&mut rows, |a, b| b.irr.unwrap_or(-9.0) - a.irr.unwrap_or(-9.0));
    rows
}

/// standing.ts returnsToDate, then recordMarks: the levered return on each deed with its own ledger,
/// and the unlevered multiple on each other deed of the firm's own.
pub fn record_marks(s: &mut GameState, p: &JsMap<ParcelRecord>) -> Vec<DeedReturn> {
    let mut snap = lots::TownSnap::new(s, p);
    let mut dv = streetmonth::DeskViews::new(p);
    let hs: Vec<Holding> = s.holdings.0.iter().map(|(_, h)| h.clone()).collect();
    let m = s.month.0;
    let mut rows = returns_to_date(s, p, &mut snap, &mut dv, false);
    let have: Vec<String> = rows.iter().map(|r| r.bbl.clone()).collect();
    for h in &hs {
        if have.contains(&h.bbl) || credit::fund_purse(s, Some(h)) || !(credit::cost_paid(h) > 0.0) { continue; }
        let value = credit::owned_holding_value(s, &mut dv, p, &mut snap, h);
        let share = 1.0 - partner_share(s, h);
        rows.push(DeedReturn { bbl: h.bbl.clone(), equity_in: 0.35 * credit::cost_paid(h) * share, cash_back: 0.0, equity_now: value * share, multiple: value / credit::cost_paid(h), irr: None, years: (m - h.boughtM.0) / 12.0, month_net: 0.0 });
    }
    rows
}

/// What the live fund's investors have had and would have if it were wound up today, on each dollar they put in; None
/// with no fund, or before UNREALISED_MIN_Y years of it: a young fund stands at its costs and its fees.
fn fund_mark(s: &mut GameState, p: &JsMap<ParcelRecord>) -> Option<GameStateReputationFundItem> {
    let f = s.fund.as_ref().and_then(|f| f.val()).filter(|f| f.settled != Some(true) && f.defaultM.is_none())?.clone();
    let years = (s.month.0 - f.raisedM.0) / 12.0;
    if years < UNREALISED_MIN_Y { return None; }
    let mut nav = 0.0;
    super::monthclose::portfolio_mark_seen(s, p, &mut |t| if let super::monthclose::Term::Fund(x) = t { nav = x });
    let mult = super::fund::lp_multiple(&f, nav)?;
    Some(GameStateReputationFundItem { raisedM: f.raisedM, mult: JsNum(round(mult * 1000.0) / 1000.0) })
}

/// reputation.ts playerEvidence.
fn player_evidence(s: &GameState) -> Vec<Ev> { evidence_with(s, false) }
/// `ended`: with the running fund's line even if it has been wound up since the mark, as the last read had it.
fn evidence_with(s: &GameState, ended: bool) -> Vec<Ev> {
    let mut out: Vec<Ev> = Vec::new();
    let exits: Vec<&Exit> = s.exits.iter().filter(|e| e.irr.is_some() && or0(e.equityIn) > 0.0).collect();
    let closed: &[SynRecord] = s.synClosed.as_deref().unwrap_or(&[]);
    let level = price_level(&s.econ);
    let mut managed = 0.0;
    for e in &exits { managed += or0(e.equityIn); }
    for e in &exits {
        let syn = closed.iter().find(|c| c.recap != Some(true) && c.bbl == e.bbl && (c.closedM.0 - e.soldM.0).abs() <= 2.0);
        let (actual, pitch, multiple, equity, mut outside, mut gp_share);
        match syn {
            Some(c) if c.lpIn.0 > 0.0 => {
                actual = c.lpIrr.val().map(|v| v.0);
                pitch = c.pitchIrr.or(e.planIrr).map(|v| v.0);
                multiple = c.lpOut.0 / c.lpIn.0;
                equity = c.lpIn.0 + c.gpIn.0;
                outside = c.lpIn.0 / equity;
                gp_share = c.gpIn.0 / equity;
            }
            _ => {
                actual = None; pitch = None;
                multiple = or0(e.equityOut) / e.equityIn.map_or(1.0, |v| v.0);
                equity = or0(e.equityIn);
                outside = 0.0; gp_share = 1.0;
            }
        }
        let _ = (&mut outside, &mut gp_share);
        let size = size_weight(equity, level);
        let mut ev = if syn.is_some() { outcome_evidence(actual, pitch, multiple) } else { own_money_evidence(multiple) };
        let own_choice = syn.is_none() && e.forced != Some(true);
        if syn.is_none() && e.forced == Some(true) { ev = min(ev, -8.0); }
        if ev > 0.0 { ev *= size; }
        else if syn.is_some_and(|c| c.misconduct == Some(true)) {
            ev *= 2.0 * concentration(equity / max(1.0, managed), true);
        } else {
            if syn.is_none() { ev *= size; }
            ev *= fault_mult(s, e.boughtM.0, e.soldM.0);
            // (a first deal is all of a small book by itself: that weighs double on money raised for it, not on your own)
            let c = concentration(equity / max(1.0, managed), syn.is_some());
            ev *= if own_choice { min(1.0, c) } else { c };
            if gp_share >= 0.10 { ev *= 0.85; }
        }
        ev *= T::OWN_WEIGHT + (1.0 - T::OWN_WEIGHT) * outside;
        out.push(Ev { m: e.soldM.0, ev, size: if ev > 0.0 { size } else { 0.0 }, thin: if ev < 0.0 && own_choice { size } else { 0.0 }, investor: syn.is_some(), misconduct: false, bbl: None,
            kind: if syn.is_some() { "investor" } else { "own" }, label: e.address.clone() });
    }
    let held: &[GameStateReputationHeldItem] = s.reputation.as_ref().and_then(|r| r.held.as_deref()).unwrap_or(&[]);
    let held_book = held.iter().fold(0.0, |a, d| a + max(0.0, d.eqIn.0));
    for d in held {
        if d.years.0 < UNREALISED_MIN_Y || !(d.eqIn.0 > 0.0) { continue; }
        if d.mult.0 >= 0.9 && d.mult.0 < 1.0 { continue; }
        let size = size_weight(d.eqIn.0, level);
        let mut ev = own_money_evidence(d.mult.0);
        if ev > 0.0 { ev *= size * UNREALISED_WEIGHT; }
        // (with the whole market down it counts half, as the sale of it would)
        else { ev *= fault_mult(s, s.month.0 - d.years.0 * 12.0, s.month.0) * size * UNREALISED_WEIGHT * min(1.0, concentration(d.eqIn.0 / max(1.0, managed + held_book), false)); }
        ev *= T::OWN_WEIGHT;
        out.push(Ev { m: s.month.0, ev, size: if ev > 0.0 { size * UNREALISED_WEIGHT } else { 0.0 }, thin: if ev < 0.0 { size * UNREALISED_WEIGHT } else { 0.0 }, investor: false, misconduct: false, bbl: Some(d.bbl.clone()),
            kind: "own", label: format!("{}x unrealized, at appraisal", to_fixed(d.mult.0, 2)) });
    }
    {
        let implied = |eq: f64| super::room::implied_deals(eq, level);
        let nw = max(0.0, s.nwHistory.last().map_or(0.0, |v| v.0));
        let start = max(0.0, s.nwHistory.first().map_or(0.0, |v| v.0));
        let fill = if nw > start { max(0.0, implied(nw) - implied(start)) } else { 0.0 };
        let size = size_weight(0.15 * nw, level);
        let mut i = 0.0;
        while i < fill { out.push(Ev { m: s.month.0, ev: 4.0 * size * T::OWN_WEIGHT, size, thin: 0.0, investor: false, misconduct: false, bbl: None, kind: "derived", label: "Track record implied by the firm's growth".into() }); i += 1.0; }
    }
    for c in closed {
        if c.recap != Some(true) || !(c.lpIn.0 > 0.0) { continue; }
        let equity = c.lpIn.0 + c.gpIn.0;
        let multiple = c.lpOut.0 / c.lpIn.0;
        let size = size_weight(equity, level);
        let mut ev = outcome_evidence(c.lpIrr.val().map(|v| v.0), c.pitchIrr.map(|v| v.0), multiple);
        if ev > 0.0 { ev *= size; } else {
            ev *= concentration(equity / max(1.0, managed + equity), true);
            if c.gpIn.0 / equity >= 0.10 { ev *= 0.85; }
        }
        ev *= T::OWN_WEIGHT + (1.0 - T::OWN_WEIGHT) * (c.lpIn.0 / equity);
        out.push(Ev { m: c.closedM.0, ev, size: if ev > 0.0 { size } else { 0.0 }, thin: 0.0, investor: true, misconduct: false, bbl: None, kind: "investor", label: format!("{} (bought out)", c.address) });
    }
    for r in s.recaps.as_deref().unwrap_or(&[]) {
        let e = s.exits.iter().find(|x| x.bbl == r.bbl && x.soldM.0 >= r.m.0 && x.soldM.0 - r.m.0 <= 24.0);
        if let Some(e) = e { if r.value.0 > 0.0 && e.price.0 > 1.15 * r.value.0 { out.push(Ev { m: e.soldM.0, ev: -10.0, size: 0.0, thin: 0.0, investor: false, misconduct: false, bbl: None, kind: "credit",
            label: format!("{}: sold {}% over the buyout appraisal", e.address, crate::fmt::number_to_string(round((e.price.0 / r.value.0 - 1.0) * 100.0))) }); } }
    }
    for f in s.fundHistory.as_deref().unwrap_or(&[]) {
        let (paid, called) = investor_result(f);
        if !(called > 0.0) { continue; }
        let multiple = paid / called;
        let size = size_weight(shown_by(f.size.0, f.invested.map(|x| x.0)), level);
        let mut ev = outcome_evidence(None, None, multiple);
        if ev > 0.0 && size <= 0.0 { continue; }
        if ev > 0.0 { ev *= size; } else {
            ev *= fault_mult(s, f.raisedM.0, f.closedM.0);
            ev *= concentration(f.called.0 / max(1.0, managed + f.called.0), true);
            if f.gpCommit.0 / max(1.0, f.size.0) >= 0.10 { ev *= 0.85; }
        }
        out.push(Ev { m: f.closedM.0, ev, size: if ev > 0.0 { size } else { 0.0 }, thin: 0.0, investor: true, misconduct: false, bbl: None, kind: "investor", label: format!("Your fund, {}x to its investors", to_fixed(multiple, 2)) });
    }
    // THE FUND STILL RUNNING, at its mark: how the present fund is doing is what an investor in the next one asks first.
    // It weighs what a building you hold does against one you sold (UNREALISED_WEIGHT), and like it says nothing while
    // it is a little under what went in. It counts as no finished investor deal, and its wind-up takes its place.
    if let (Some(x), Some(f)) = (s.reputation.as_ref().and_then(|r| r.fund.as_ref()), s.fund.as_ref().and_then(|f| f.val()).filter(|f| ended || f.settled != Some(true))) {
        if x.raisedM == f.raisedM && !(x.mult.0 >= 0.9 && x.mult.0 < 1.0) {
            let invested = (f.deployUnmeasured != Some(true) && f.flows.is_some()).then(|| super::fund::deployed_of(f));
            let size = size_weight(shown_by(f.size.0, invested), level) * UNREALISED_WEIGHT;
            let mut ev = outcome_evidence(None, None, x.mult.0);
            if ev > 0.0 { ev *= size; }
            else { ev *= UNREALISED_WEIGHT * fault_mult(s, f.raisedM.0, s.month.0) * concentration(f.called.0 / max(1.0, managed + f.called.0), true); }
            out.push(Ev { m: s.month.0, ev, size: if ev > 0.0 { size } else { 0.0 }, thin: 0.0, investor: false, misconduct: false, bbl: None, kind: "fund", label: "Your running fund".into() });
        }
    }
    for c in closed { if c.misconduct == Some(true) { out.push(Ev { m: c.closedM.0, ev: -25.0, size: 0.0, thin: 0.0, investor: false, misconduct: true, bbl: None, kind: "misconduct", label: format!("{}: completion guarantee broken", c.address) }); } }
    for c in s.fundConflicts.as_deref().unwrap_or(&[]) {
        let withheld = max(0.0, c.entitled.0 - c.fundShare.0);
        if withheld > 0.0 { out.push(Ev { m: c.m.0, ev: -10.0 * withheld * c.times.map_or(1.0, |v| v.0), size: 0.0, thin: 0.0, investor: false, misconduct: false, bbl: None, kind: "credit",
            label: format!("{}: fund allocation conflict. The fund got {}% of a deal it had first call on", c.address, crate::fmt::number_to_string(round(c.fundShare.0 * 100.0))) }); }
    }
    for (_, w) in s.syndications.as_ref().map_or(&[][..], |m| &m.0[..]) {
        let n = w.flags.as_ref().map_or(0, |f| f.len()) as f64;
        if n > 0.0 { out.push(Ev { m: s.month.0, ev: max(-10.0, -3.0 * n), size: 0.0, thin: 0.0, investor: false, misconduct: false, bbl: None, kind: "warning",
            label: format!("Investor report flags on a live deal: {}", w.flags.as_deref().unwrap_or(&[]).iter().map(|f| match f.as_str() { "late" => "late delivery", "over" => "over budget", "leaseup" => "income below projections", "dist" => "no distributions in a year", x => x }).collect::<Vec<_>>().join(", ")) }); }
    }
    for c in &s.sponsor.events {
        let inside = s.exits.iter().any(|e| e.address == c.address && (e.soldM.0 - c.m.0).abs() <= 3.0 && e.irr.is_some());
        if inside { continue; }
        let what = match c.kind { SponsorEventKind::Forced => "Forced sale", SponsorEventKind::Deficiency => "Loan shortfall charged to you", SponsorEventKind::Seized => "Seizure", _ => "Discounted payoff" };
        out.push(Ev { m: c.m.0, ev: -30.0, size: 0.0, thin: 0.0, investor: false, misconduct: false, bbl: None, kind: "credit", label: format!("{what} \u{b7} {}", c.address) });
    }
    out
}

/// reputation.ts scoreOf: (score, n, deals, investorDeals, misconduct).
struct Score { pub score: f64, pub n: f64, pub deals: f64, pub inv: f64, pub misconduct: bool }
fn score_of(ev: &[Ev], now: f64) -> Score { points_of(ev, now).0 }
/// The score, and the points each piece of the record puts on it today: they add up to it, short of its ends at 100.
fn points_of(ev: &[Ev], now: f64) -> (Score, Vec<f64>) {
    let live = |e: &Ev| now - e.m <= DROP_M;
    let last_pos = ev.iter().filter(|e| live(e)).fold(f64::NEG_INFINITY, |a, e| if e.ev > 0.0 { max(a, e.m) } else { a });
    let quiet = now - last_pos;
    let pos_fade = if quiet <= QUIET_M { 1.0 } else { max(0.0, 1.0 - (quiet - QUIET_M) / FADE_M) };
    let fade = |e: &Ev| max(0.0, 1.0 - (now - e.m) / if e.misconduct { MISCONDUCT_FADE_M } else { NEG_FADE_M });
    let (mut n, mut losses, mut deals, mut inv, mut mis) = (0.0, 0.0, 0.0, 0.0, false);
    for e in ev.iter().filter(|e| live(e)) {
        if e.ev > 0.0 { n += e.size * pos_fade; deals += 1.0; if e.investor { inv += 1.0; } }
        else if e.ev < 0.0 { losses += e.thin * fade(e); if e.misconduct && fade(e) > 0.0 { mis = true; } }
    }
    let known = |k: f64| k / (k + T::SHRINK_K);
    let pts: Vec<f64> = ev.iter().map(|e| {
        if !live(e) { 0.0 } else if e.ev > 0.0 { e.ev * pos_fade * known(n) }
        else { e.ev * fade(e) * if e.thin > 0.0 { known(losses) } else { 1.0 } }
    }).collect();
    let (mut pos, mut neg, mut own) = (0.0, 0.0, 0.0);
    for e in ev.iter().filter(|e| live(e)) {
        if e.ev > 0.0 { pos += e.ev * pos_fade; } else if e.ev < 0.0 { if e.thin > 0.0 { own += e.ev * fade(e); } else { neg += e.ev * fade(e); } }
    }
    let shrunk = pos * known(n);
    (Score { score: max(-100.0, min(100.0, shrunk + (neg + own * known(losses)))), n, deals, inv, misconduct: mis }, pts)
}
/// reputation.ts floorBand.
fn floor_band(sc: &Score, fund: bool) -> &'static str {
    if sc.score < -40.0 || sc.misconduct { return "Toxic"; }
    if sc.score < -10.0 { return "Questioned"; }
    if sc.score >= 55.0 && sc.n >= 12.0 && sc.deals >= 4.0 && fund { return "Blue-chip"; }
    if sc.score >= 40.0 && sc.n >= 8.0 && sc.deals >= 3.0 && (sc.inv >= 1.0 || (sc.n >= 12.0 && sc.deals >= 6.0)) { return "Institutional"; }
    if sc.score >= 25.0 && sc.n >= 3.0 && sc.deals >= 2.0 { return "Proven"; }
    if sc.score >= 10.0 { return "Emerging"; }
    "Unknown"
}
/// A competitor's record, to be scored as yours is.
fn as_yours(ev: Vec<super::room::Ev>) -> Vec<Ev> {
    ev.into_iter().map(|e| Ev { m: e.m, ev: e.ev, size: e.size, thin: e.thin, investor: e.investor, misconduct: false, bbl: None, kind: "", label: String::new() }).collect()
}
/// The band a competitor's record allows by itself.
pub(super) fn record_band(ev: Vec<super::room::Ev>, now: f64) -> &'static str { floor_band(&score_of(&as_yours(ev), now), false) }
/// reputation.ts rankBand.
fn rank_band(rank: f64, of: f64) -> &'static str {
    let blue = max(1.0, round(0.05 * of));
    let inst = blue + round(0.10 * of);
    let proven = inst + round(0.20 * of);
    let emerging = proven + round(0.27 * of);
    if rank <= blue { return "Blue-chip"; }
    if rank <= inst { return "Institutional"; }
    if rank <= proven { return "Proven"; }
    if rank <= emerging { return "Emerging"; }
    "Unknown"
}
fn min_band(a: &'static str, b: &'static str) -> &'static str { if band_idx(a) <= band_idx(b) { a } else { b } }
fn max_band(a: &'static str, b: &'static str) -> &'static str { if band_idx(a) >= band_idx(b) { a } else { b } }

/// reputation.ts FirmStanding (what the month reads of it).
struct Standing { id: String, name: String, score: f64, n: f64, rank: f64, size_rank: f64, band: &'static str, eq: f64 }
/// reputation.ts reputationNow(s): (rank, of) — the player's place on the street today.
pub(super) fn street_place(s: &GameState) -> (f64, f64) {
    let st = rank_street(s);
    let me = st.iter().find(|x| x.id == "you").map_or(0.0, |x| x.rank);
    (me, st.len() as f64)
}
/// reputation.ts rankStreet.
fn rank_street(s: &GameState) -> Vec<Standing> {
    struct Row { id: String, name: String, sc: Score, born: f64, fund: bool, inst: bool, eq: f64 }
    let mut rows: Vec<Row> = Vec::new();
    let fund_done = s.fundHistory.as_deref().unwrap_or(&[]).iter().any(returned_capital);
    let you_eq = max(0.0, s.nwHistory.last().map_or(0.0, |v| v.0));
    rows.push(Row { id: "you".into(), name: "You".into(), sc: score_of(&player_evidence(s), s.month.0), born: 0.0, fund: fund_done, inst: false, eq: you_eq });
    for r in &s.rivals {
        if r.failedM.is_some() || r.retiredM.is_some() { continue; }
        let ev = as_yours(rival_evidence(s, r));
        let capital = match &r.mind { Some(m) => serde_json::to_value(m.capital).unwrap().as_str().unwrap().to_string(), None => super::mind::source_of(r) };
        let inst = T::get(T::CAPITAL_POOL, &capital) != Some("principal");
        rows.push(Row { id: r.id.clone(), name: r.name.clone(), sc: score_of(&ev, s.month.0), born: r.bornM.0, fund: false, inst, eq: max(0.0, r.aum.map_or(0.0, |v| v.0) - r.debt.0 + r.cash.0) });
    }
    let fall = |d: f64| d != 0.0 && !d.is_nan();
    firmops::js_sort_by(&mut rows, |a, b| {
        let d = b.sc.score - a.sc.score; if fall(d) { return d; }
        let d = b.sc.n - a.sc.n; if fall(d) { return d; }
        let d = a.born - b.born; if fall(d) { return d; }
        if a.id < b.id { -1.0 } else { 1.0 }
    });
    let of = rows.len() as f64;
    let mut by_size: Vec<(String, f64)> = rows.iter().map(|x| (x.id.clone(), x.eq)).collect();
    firmops::js_sort_by(&mut by_size, |a, b| { let d = b.1 - a.1; if fall(d) { d } else if a.0 < b.0 { -1.0 } else { 1.0 } });
    rows.iter().enumerate().map(|(i, x)| {
        let sc = Score { score: x.sc.score, n: x.sc.n, deals: x.sc.deals, inv: if x.inst && x.sc.inv == 0.0 { x.sc.deals } else { x.sc.inv }, misconduct: x.sc.misconduct };
        let sr = by_size.iter().position(|y| y.0 == x.id).map_or(of, |k| (k + 1) as f64);
        let rank = (i + 1) as f64;
        Standing { id: x.id.clone(), name: x.name.clone(), score: round(x.sc.score * 10.0) / 10.0, n: x.sc.n, rank, size_rank: sr, eq: x.eq,
            band: min_band(max_band(rank_band(rank, of), rank_band(sr, of)), floor_band(&sc, x.fund)) }
    }).collect()
}

fn band_of(b: &str) -> Band { Band::from_js(b).unwrap() }

/// What the record's points were put on, by what they are about: a building you hold is one entry however its mark
/// moves, and a sale takes the place of the mark.
fn points_by_name(s: &GameState, upto: f64, ended: bool) -> Vec<(String, Option<String>, f64)> {
    let ev = evidence_with(s, ended);
    let ev: Vec<Ev> = ev.into_iter().filter(|e| e.bbl.is_some() || e.kind == "fund" || e.m <= upto).collect();
    let pts = points_of(&ev, upto).1;
    let mut out: Vec<(String, Option<String>, f64)> = Vec::new();
    for (e, p) in ev.into_iter().zip(pts) {
        match out.iter_mut().find(|x| if e.bbl.is_some() { x.1 == e.bbl } else { x.1.is_none() && x.0 == e.label }) { Some(x) => x.2 += p, None => out.push((e.label, e.bbl, p)) }
    }
    out
}

/// reputation.ts updateReputation(s, recordMarks(s, parcels)): the quarterly read.
pub fn update_reputation(s: &mut GameState, held: &[DeedReturn], fund: Option<GameStateReputationFundItem>) {
    let before = s.reputation.as_ref().map(|r| r.m.0).map_or_else(Vec::new, |m| points_by_name(s, m, true));
    let marks: Vec<GameStateReputationHeldItem> = held.iter().map(|d| GameStateReputationHeldItem {
        bbl: d.bbl.clone(), eqIn: JsNum(round(d.equity_in)), mult: JsNum(round(d.multiple * 1000.0) / 1000.0), years: JsNum(round(d.years * 10.0) / 10.0),
    }).collect();
    let m = s.month;
    match s.reputation.as_mut() {
        Some(r) => r.held = Some(marks),
        None => s.reputation = Some(GameStateReputation { band: Band::Unknown, pending: None, pendingQ: None, score: JsNum(0.0), rank: JsNum(0.0), of: JsNum(0.0), m, sizeRank: None, held: Some(marks), fund: None, street: None, streetSize: None, moved: None }),
    }
    s.reputation.as_mut().unwrap().fund = fund;
    // reputationNow
    let street = rank_street(s);
    let me = street.iter().find(|x| x.id == "you").unwrap();
    let (r_score, r_rank, r_of, band_now) = (me.score, me.rank, street.len() as f64, me.band);
    // what moved it since the last read, the most first: said with the news, and on the Investors page
    let after = points_by_name(s, m.0, false);
    let mut moved: Vec<GameStateReputationMovedItem> = after.iter().map(|a| (a, a.2 - before.iter().find(|b| b.0 == a.0 && b.1 == a.1 || a.1.is_some() && b.1 == a.1).map_or(0.0, |b| b.2)))
        .chain(before.iter().filter(|b| !after.iter().any(|a| b.0 == a.0 && b.1 == a.1 || b.1.is_some() && b.1 == a.1)).map(|b| (b, -b.2)))
        .map(|(x, by)| GameStateReputationMovedItem { label: x.0.clone(), bbl: x.1.clone(), by: JsNum(round(by * 10.0) / 10.0) })
        .filter(|x| x.by.0 != 0.0).collect();
    firmops::js_sort_by(&mut moved, |a, b| b.by.0.abs() - a.by.0.abs());
    // (nobody has bought or sold anything yet: idle cash grew, and that is no news)
    if s.holdings.is_empty() && s.exits.is_empty() { moved.clear(); }
    moved.truncate(3);
    let cur = s.reputation.as_ref().unwrap();
    let cur_band = cur.band.as_str();
    let cur_pending = cur.pending.map(|p| p.as_str());
    let mut band = cur_band;
    let mut pending = cur_pending;
    let mut pending_q = cur.pendingQ.map_or(0.0, |v| v.0);
    if band_idx(band_now) < band_idx(band) { band = band_now; pending = None; pending_q = 0.0; }
    else if band_idx(band_now) > band_idx(band) {
        if pending == Some(band_now) && pending_q >= 1.0 { band = band_now; pending = None; pending_q = 0.0; }
        else { pending = Some(band_now); pending_q = if pending == cur_pending { pending_q + 1.0 } else { 1.0 }; }
    } else { pending = None; pending_q = 0.0; }
    if band != cur_band {
        let up = band_idx(band) > band_idx(cur_band);
        let said = moved.iter().find(|x| (x.by.0 > 0.0) == up).map_or(String::new(), |x| {
            let name = x.bbl.as_deref().map_or(x.label.clone(), |b| crate::month::lots::with_parcels(|p| p.get(b).map_or(b.to_string(), |r| r.address.clone())));
            format!(" {name}: {}{} points.", if x.by.0 < 0.0 { "\u{2212}" } else { "+" }, crate::fmt::number_to_string(x.by.0.abs()))
        });
        let text = if up {
            format!("Reputation up: {band} (#{} of {}, score {}). Better terms and more access.{}", crate::fmt::number_to_string(r_rank), crate::fmt::number_to_string(r_of), to_fixed(r_score, 0), said)
        } else {
            format!("Reputation down: {band} (#{} of {}, score {}). Tighter terms.{}", crate::fmt::number_to_string(r_rank), crate::fmt::number_to_string(r_of), to_fixed(r_score, 0), said)
        };
        s.news.insert(0, NewsItem { q: s.month, kind: if up { NewsItemKind::Deal } else { NewsItemKind::Warn }, text, bbl: None, why: None, lease: None });
    }
    let mut st: JsMap<Band> = JsMap::new();
    let mut st_size: JsMap<JsNum> = JsMap::new();
    for f in &street { if f.id != "you" { st.set(&f.id, band_of(f.band)); st_size.set(&f.id, JsNum(f.size_rank)); } }
    let size_rank = street.iter().find(|x| x.id == "you").map(|x| JsNum(x.size_rank));
    let fund_now = s.reputation.as_ref().and_then(|r| r.fund.clone());
    let held_now = s.reputation.as_ref().and_then(|r| r.held.clone());
    s.reputation = Some(GameStateReputation {
        band: band_of(band), pending: pending.map(|p| GameStateReputationPending::from_js(p).unwrap()), pendingQ: Some(JsNum(pending_q)),
        score: JsNum(r_score), rank: JsNum(r_rank), of: JsNum(r_of), m: s.month, sizeRank: size_rank, held: held_now, fund: fund_now, street: Some(st), streetSize: Some(st_size), moved: if moved.is_empty() { None } else { Some(moved) },
    });
}

/// The quarter's read as the month runs it: updateReputation(s, recordMarks(s, parcels)).
pub fn quarter_reputation(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let marks = record_marks(s, p);
    let fund = fund_mark(s, p);
    update_reputation(s, &marks, fund);
}

/// reputation.ts rankStreet, as the Investors page reads it: every living firm, scored and placed.
pub(crate) fn rank_street_view(s: &GameState) -> serde_json::Value {
    serde_json::Value::Array(rank_street(s).into_iter().map(|x| serde_json::json!({
        "id": x.id, "name": x.name, "score": x.score, "n": x.n, "rank": x.rank, "sizeRank": x.size_rank, "eq": x.eq, "band": x.band,
    })).collect())
}

/// reputation.ts nextBandNeeds: what the next band needs against the record today, as checklist rows; null at the top.
pub(crate) fn next_band_needs(s: &GameState) -> serde_json::Value {
    use crate::fmt::{number_to_string as n, to_fixed};
    let cur = s.reputation.as_ref().map_or("Unknown", |r| r.band.as_str());
    let i = band_idx(cur);
    if i >= BANDS.len() as i32 - 1 { return serde_json::Value::Null; }
    let next = BANDS[(i + 1) as usize];
    let sc = score_of(&player_evidence(s), s.month.0);
    let street = rank_street(s);
    let me = street.iter().find(|x| x.id == "you");
    let of = max(1.0, street.len() as f64);
    let mut rows: Vec<serde_json::Value> = Vec::new();
    let row = |label: &str, have: String, need: String, ok: bool| serde_json::json!({ "label": label, "have": have, "need": need, "ok": ok });
    let f1 = |x: f64| to_fixed(x, 1);
    if sc.misconduct { rows.push(row("Misconduct", "On record".into(), "Clear after 20 yr".into(), false)); }
    // (score, n, deals, inv, fund) the floor of each band (floorBand)
    let floor: Option<(f64, f64, f64, f64, bool)> = match next {
        "Questioned" => Some((-40.0, 0.0, 0.0, 0.0, false)), "Unknown" => Some((-10.0, 0.0, 0.0, 0.0, false)), "Emerging" => Some((10.0, 0.0, 0.0, 0.0, false)),
        "Proven" => Some((25.0, 3.0, 2.0, 0.0, false)), "Institutional" => Some((40.0, 8.0, 3.0, 1.0, false)), "Blue-chip" => Some((55.0, 12.0, 4.0, 0.0, true)),
        _ => None,
    };
    if let Some((score, fnn, deals, inv, fund)) = floor {
        rows.push(row("Investor score", f1(sc.score), format!("{}+", n(score)), sc.score >= score));
        if fnn != 0.0 { rows.push(row("Experience (deals weighted by size)", f1(sc.n), format!("{}+", n(fnn)), sc.n >= fnn)); }
        if deals != 0.0 { rows.push(row("Profitable deals, sold or held 2+ yr", n(sc.deals), format!("{}+", n(deals)), sc.deals >= deals)); }
        if inv != 0.0 {
            let long_own = sc.n >= 12.0 && sc.deals >= 6.0;
            rows.push(row("1 investor deal, or 6 deals and 12 experience",
                format!("{} investor, {} total, {} experience", n(sc.inv), n(sc.deals), f1(sc.n)), "1+, or 6+ and 12+".into(), sc.inv >= inv || long_own));
        }
        if fund {
            let ok = s.fundHistory.as_deref().unwrap_or(&[]).iter().any(returned_capital);
            rows.push(row("A fund that returned its capital", if ok { "yes" } else { "no" }.into(), "yes".into(), ok));
        }
    }
    if let Some(me) = me.filter(|_| band_idx(next) >= band_idx("Emerging")) {
        let mut cut = 0.0;
        let mut r = 1.0;
        while r <= of { if band_idx(rank_band(r, of)) >= band_idx(next) { cut = r; } r += 1.0; }
        let best = min(me.rank, me.size_rank);
        rows.push(row("City rank, record or size", format!("#{} by record, #{} by size", n(me.rank), n(me.size_rank)), format!("#{} or better", n(cut)), best <= cut));
    }
    serde_json::json!({ "next": next, "rows": rows })
}

/// reputation.ts reputationNow: what the player's record and rank say today, with the evidence line by line.
pub(crate) fn reputation_now(s: &GameState) -> serde_json::Value {
    let street = rank_street(s);
    let me = street.iter().find(|x| x.id == "you").unwrap();
    let ev = player_evidence(s);
    let (sc, pts) = points_of(&ev, s.month.0);
    let of = street.len() as f64;
    let evidence: Vec<serde_json::Value> = ev.iter().zip(&pts).map(|(e, now)| {
        let mut v = serde_json::json!({ "m": e.m, "ev": e.ev, "now": round(now * 10.0) / 10.0, "size": e.size, "kind": e.kind, "label": e.label });
        // the month a loss is off the record; a building you still hold stays on it until its mark or its sale takes it off
        if e.ev < 0.0 && e.bbl.is_none() && e.kind != "warning" && e.kind != "fund" { v["offM"] = serde_json::json!(e.m + if e.misconduct { MISCONDUCT_FADE_M } else { NEG_FADE_M }); }
        if e.misconduct { v["misconduct"] = serde_json::json!(true); }
        if let Some(b) = &e.bbl { v["bbl"] = serde_json::json!(b); }
        v
    }).collect();
    serde_json::json!({
        "score": me.score, "n": sc.n, "deals": sc.deals, "rank": me.rank, "of": of,
        "percentile": if of > 1.0 { round(100.0 * (of - me.rank) / (of - 1.0)) } else { 100.0 },
        "bandNow": me.band, "band": s.reputation.as_ref().map_or("Unknown", |r| r.band.as_str()), "evidence": evidence, "mend": mend(s, ev),
    })
}

/// WHAT WOULD MEND A RECORD under the floor of Unknown: the month the losses have faded enough for the next band, with
/// everything you hold marked as it is now; and what one more profitable deal of your usual size would add today.
fn mend(s: &GameState, mut ev: Vec<Ev>) -> serde_json::Value {
    let now = s.month.0;
    let sc = score_of(&ev, now);
    let here = floor_band(&sc, false);
    if band_idx(here) >= band_idx("Unknown") { return serde_json::Value::Null; }
    let mut fades = serde_json::Value::Null;
    for i in 1..=(MISCONDUCT_FADE_M as i32) {
        for e in ev.iter_mut().filter(|e| e.bbl.is_some() || e.kind == "warning" || e.kind == "derived" || e.kind == "fund") { e.m += 1.0; }
        let then = floor_band(&score_of(&ev, now + i as f64), false);
        if band_idx(then) > band_idx(here) { fades = serde_json::json!({ "m": now + i as f64, "band": then }); break; }
    }
    let mine: Vec<f64> = s.exits.iter().filter_map(|e| e.equityIn).chain(s.reputation.iter().flat_map(|r| r.held.iter().flatten()).map(|h| h.eqIn)).map(|v| v.0).filter(|v| *v > 0.0).collect();
    let mut deal = serde_json::Value::Null;
    if !mine.is_empty() {
        let equity = mine.iter().sum::<f64>() / mine.len() as f64;
        let size = size_weight(equity, price_level(&s.econ));
        let mut more = player_evidence(s);
        more.push(Ev { m: now, ev: own_money_evidence(1.0) * size * T::OWN_WEIGHT, size, thin: 0.0, investor: false, misconduct: false, bbl: None, kind: "own", label: String::new() });
        deal = serde_json::json!({ "equity": round(equity), "by": round((score_of(&more, now).score - sc.score) * 10.0) / 10.0 });
    }
    serde_json::json!({ "fades": fades, "deal": deal })
}

/// The next multiple, to the cent on the dollar, that a sale on your own money counts for more at: read off the rule itself
/// (room.rs own_money_evidence), which rises in steps. None past the last.
fn next_step(mult: f64) -> Option<f64> {
    let cents = (mult * 100.0).floor() as i32;
    (cents + 1..=cents + 1000).map(|c| c as f64 / 100.0).find(|x| own_money_evidence(*x) > own_money_evidence(mult))
}

/// recordAfterSale(s, bbl, equityIn, equityOut): the score today and with this building sold for its money, the band
/// investors would then act on, and the next multiple that would count for more, with the score there.
pub(crate) fn record_after_sale(s: &mut GameState, bbl: &str, equity_in: f64, equity_out: f64) -> serde_json::Value {
    let Some(h) = s.holdings.get(bbl) else { return serde_json::Value::Null };
    if !(equity_in > 0.0) || !equity_out.is_finite() { return serde_json::Value::Null; }
    let exit = Exit { bbl: bbl.into(), address: String::new(), boughtM: h.boughtM, soldM: s.month, price: JsNum(0.0), basis: JsNum(0.0), gain: JsNum(0.0),
        forced: None, equityIn: Some(JsNum(equity_in)), equityOut: Some(JsNum(equity_out)), irr: Some(crate::state::Nullable::Null), planIrr: None, takenBy: None, takenCash: None, resold: None };
    let was = score_of(&player_evidence(s), s.month.0).score;
    let held = s.reputation.as_ref().and_then(|r| r.held.clone());
    s.exits.push(exit);
    if let Some(l) = s.reputation.as_mut().and_then(|r| r.held.as_mut()) { l.retain(|x| x.bbl != bbl); }
    let score = score_of(&player_evidence(s), s.month.0).score;
    let street = rank_street(s);
    let next = next_step(equity_out / equity_in).map(|x| {
        s.exits.last_mut().unwrap().equityOut = Some(JsNum((x * equity_in).ceil()));
        (x, score_of(&player_evidence(s), s.month.0).score)
    });
    s.exits.pop();
    if let Some(r) = s.reputation.as_mut() { r.held = held; }
    let cur = s.reputation.as_ref().map_or("Unknown", |r| r.band.as_str());
    let band = street.iter().find(|x| x.id == "you").map_or(cur, |x| if band_idx(x.band) < band_idx(cur) { x.band } else { cur });
    let f = |x: f64| round(x * 10.0) / 10.0;
    serde_json::json!({ "score": f(was), "after": f(score), "band": band, "next": next.filter(|n| f(n.1) > f(score)).map(|n| serde_json::json!({ "mult": n.0, "after": f(n.1) })) })
}
