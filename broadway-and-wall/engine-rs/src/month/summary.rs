//! THE SCREENS' SUMMARY READS (actions/queries.rs asks them): sim.ts `portfolioPropertyMonthlyCF` and
//! `portfolioMonthlyCF` (the top bar's cash flow), goals.ts `goalProgress` and `goalVerdict` (the goal strip and
//! the store's verdict), standing.ts `yearReview` (with `competitorYear`, `ordinal`) and `periodRecap` (the
//! year card and the skip's recap). Each is the TypeScript function of the same name, line for line, its
//! operations in the same order; none draws a random number or moves a dollar.
use crate::fmt::{number_to_string, to_fixed, to_locale_string};
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::lots::{self, TownSnap};

// ---------------------------------------------------------------- sim.ts

/// sim.ts portfolioPropertyMonthlyCF: each deed's month of NOI less its mortgage's and its mezz's payments.
pub fn portfolio_property_monthly_cf(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> f64 {
    let mut cf = 0.0;
    for h in s.holdings.0.iter().map(|(_, h)| h) {
        // value.ts ownedMonthlyNoi resolves the record again: the same record (resolveRec reads, it does not move)
        let Some(rec) = lots::resolve_rec(p, s, snap, &h.bbl) else { continue };
        let noi = super::credit::owned_holding_noi_yr_from_rec(s, &rec, h) / 12.0;
        let loan = h.loan.val().map_or(0.0, |l| l.monthlyPmt.0);
        let mezz = h.mezz.as_ref().and_then(|m| m.val()).map_or(0.0, |m| m.monthlyPmt.0);
        // `cf += a - b - c` is cf + ((a - b) - c)
        let all = noi - loan - mezz;
        let share = your_share(s, h);
        cf += if share == 1.0 { all } else { all * share };
    }
    cf
}
/// THE FREE RENT IN THIS MONTH'S CASH FLOW, your share of it (first time player 10: the best lease of a game read as a
/// loss of $116K a year, its three free months times twelve). `mo` is what the month's figure is short by while the
/// leases' free months run, on the statement's own sums; `left` the rent still to be let off, and `until` the last such month's end.
pub fn portfolio_free_rent(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> (f64, f64, f64) {
    use super::holding::{operating_statement, remaining_abatement, HoldView};
    let m = s.month.0;
    let (mut mo, mut left, mut until) = (0.0, 0.0, m);
    for h in s.holdings.0.iter().map(|(_, h)| h) {
        let last = h.tenants.iter().filter_map(|t| t.freeUntilM).fold(m, |a, f| max(a, f.0));
        if last <= m || h.groundLeased == Some(true) || h.renovatingUntilM.is_some_and(|r| m < r.0) { continue; }
        let share = your_share(s, h);
        if !(share > 0.0) { continue; }
        let Some(rec) = lots::resolve_rec(p, s, snap, &h.bbl) else { continue };
        // the apartments' free weeks are part of every month's rent, not a lease's opening months
        let mut v = HoldView::of(h);
        v.res_free = None;
        mo += share * (operating_statement(&rec, &s.econ, &v, f64::INFINITY).noi - operating_statement(&rec, &s.econ, &v, m).noi) / 12.0;
        left += share * remaining_abatement(&v, m);
        until = max(until, last);
    }
    (mo, left, until)
}
/// Your share of a deed's cash flow: none of the fund's (it reaches you as the fee and in the fund's payouts), your part
/// of a building the fund or a partner owns with you.
fn your_share(s: &GameState, h: &Holding) -> f64 {
    if super::credit::fund_purse(s, Some(h)) { return 0.0; }
    let co = super::fund::co_share_on(s, h);
    if co > 0.0 { 1.0 - co } else { 1.0 - super::sale::partner_share(s, h) }
}
/// sim.ts portfolioMonthlyCF: your share of the deeds' cash flow and the fee your fund pays you, less the facility and
/// the line's interest. A construction loan's interest is drawn from the loan, whose lender adds to
/// the reserve when it runs out, so it takes no cash until the job is repudiated (devmonth.rs).
pub fn portfolio_monthly_cf(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> f64 {
    let mut cf = portfolio_property_monthly_cf(s, p, snap);
    for d in s.developments.0.iter().map(|(_, d)| d).filter(|d| d.repudiatedM.is_some()) {
        let share = s.holdings.get(&d.bbl).map_or(1.0, |h| your_share(s, h));
        if share > 0.0 { cf -= share * (d.loanBalance.0 * d.ratePct.0) / 100.0 / 12.0; }
    }
    cf += super::fund::fee_monthly(s);
    if let Some(f) = &s.facility { cf -= f.monthlyPmt.0; }
    if s.loc.balance.0 > 0.0 { cf -= (s.loc.balance.0 * super::pricing::loc_rate(s)) / 100.0 / 12.0; }
    cf
}

// ---------------------------------------------------------------- goals.ts

/// What a standing goal asks for, as its line says (stories.rs GOALS): net worth, deliveries, square feet leased.
pub fn asks(id: GoalId) -> f64 {
    match id { GoalId::Nw100 => 100e6, GoalId::Nw500 => 500e6, GoalId::Builder => 5.0, GoalId::Developer => 15.0, GoalId::Landlord => 500_000.0, _ => 0.0 }
}
/// The space leased across your own buildings, your part of each.
pub fn let_sf(s: &GameState, p: Option<&JsMap<ParcelRecord>>, mut snap: Option<&mut TownSnap>) -> f64 {
    let mut let_ = 0.0;
    for h in s.holdings.0.iter().map(|(_, h)| h) {
        if super::sale::purse_is_fund(s, h) { continue; }
        let mut sf = h.tenants.iter().fold(0.0, |a, t| a + t.sf.0);
        let rec = match (p, snap.as_deref_mut()) { (Some(p), Some(sn)) => lots::resolve_rec(p, s, sn, &h.bbl), _ => None };
        let occ = h.occ.map_or(0.0, |v| v.0);
        if let Some(rec) = rec { if occ > 0.0 { sf += lots::use_rentable_sf(&rec, "multifamily") * occ; } }
        let_ += sf * (1.0 - super::sale::partner_share(s, h));
    }
    let_
}
/// goals.ts goalProgress: the 0..1 share of the goal met and the line printed; None with no goal.
pub fn goal_progress(s: &GameState, p: Option<&JsMap<ParcelRecord>>, snap: Option<&mut TownSnap>) -> Option<(f64, String)> { progress_of(s, s.goal.as_ref()?, p, snap) }
/// goal_progress on a goal not (or not yet) the run's own.
pub fn progress_of(s: &GameState, g: &Goal, p: Option<&JsMap<ParcelRecord>>, snap: Option<&mut TownSnap>) -> Option<(f64, String)> {
    let last_nw = || s.nwHistory.last().map_or(0.0, |v| v.0);
    Some(match g.id {
        GoalId::Street => {
            let m = s.yearMarks.iter().flatten().filter(|x| x.y.0 >= 0.0).last();
            let Some(m) = m else { return Some((0.0, "no year closed yet".into())) };
            // from the place you held when you picked it
            let was = s.yearMarks.iter().flatten().filter(|x| x.m.0 <= g.setM.0).last().map_or(m.of.0, |x| x.rank.0);
            (if m.rank.0 == 1.0 { 1.0 } else { super::towngoals::way(-was, -m.rank.0, -1.0) },
             format!("{} of {} in {}", number_to_string(m.rank.0), number_to_string(m.of.0), super::econ::month_label(m.m.0)))
        }
        GoalId::Nw100 | GoalId::Nw500 => {
            let (cap, word) = (asks(g.id), if g.id == GoalId::Nw100 { "$100M" } else { "$500M" });
            let nw = last_nw();
            (super::towngoals::way(super::towngoals::began(s, g), nw, cap), format!("${}M of {word}", to_fixed(nw / 1e6, 1)))
        }
        GoalId::Beat | GoalId::Block | GoalId::Double | GoalId::Firm | GoalId::Space => super::towngoals::progress(s, g, p),
        GoalId::Builder | GoalId::Developer => {
            let want = asks(g.id);
            let n = max(0.0, s.delivered.map_or(0.0, |v| v.0) - g.base.map_or(0.0, |v| v.0));
            (min(1.0, n / want), format!("{} of {} delivered", number_to_string(n), number_to_string(want)))
        }
        GoalId::Manager => {
            let f = s.fund.as_ref().and_then(|f| f.val()).filter(|f| f.raisedM.0 >= g.setM.0);
            let Some(f) = f else {
                let old = s.fund.as_ref().and_then(|f| f.val()).is_some_and(|f| f.settled != Some(true));
                return Some((0.0, if old { "only a fund raised after you picked this counts" } else { "no fund raised yet" }.into()))
            };
            if f.settled == Some(true) {
                let in_kind = f.inKind.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan());
                return Some(if f.failed == Some(true) || in_kind {
                    (0.0, (if f.failed == Some(true) { "fund wound up short, raise another" } else { "fund paid out in buildings, not cash, raise another" }).into())
                } else { (1.0, "returned".into()) });
            }
            let dpi = if f.called.0 > 0.0 { f.distributed.0 / f.called.0 } else { 0.0 };
            (0.5, format!("raised · DPI {}x", to_fixed(dpi, 2)))
        }
        GoalId::Landlord => {
            let let_ = let_sf(s, p, snap);
            (super::towngoals::way(g.base.map_or(0.0, |v| v.0), let_, asks(g.id)), format!("{} of 500,000 sf leased", to_locale_string(round(let_))))
        }
    })
}
/// goals.ts goalVerdict: "done" when the goal has just been met, "failed" in the month it is due, None otherwise.
pub fn goal_verdict(s: &GameState, p: Option<&JsMap<ParcelRecord>>, snap: Option<&mut TownSnap>) -> Option<&'static str> { verdict_of(s, s.goal.as_ref()?, p, snap) }
/// goal_verdict on a goal not (or not yet) the run's own.
pub fn verdict_of(s: &GameState, g: &Goal, p: Option<&JsMap<ParcelRecord>>, snap: Option<&mut TownSnap>) -> Option<&'static str> {
    if g.doneM.is_some() || g.failedM.is_some() { return None; }
    let share = progress_of(s, g, p, snap).map(|x| x.0);
    let met = if g.id == GoalId::Street {
        s.yearMarks.iter().flatten().any(|m| m.y.0 >= 0.0 && m.m.0 >= g.setM.0 && m.rank.0 == 1.0)
    } else {
        // `(p?.share ?? 0) >= 1`: a NaN share stays NaN
        share.unwrap_or(0.0) >= 1.0
    };
    // a race over so many years is won or lost at the end of them
    let met = met || g.id == GoalId::Beat && s.month.0 >= g.deadlineM.0 && super::towngoals::ahead(s, g);
    if met { return Some("done"); }
    if s.month.0 >= g.deadlineM.0 { return Some("failed"); }
    None
}

// ---------------------------------------------------------------- standing.ts

/// standing.ts ordinal: 1st, 2nd, 3rd, 4th, 11th, 12th, 13th, 21st.
pub fn ordinal(n: f64) -> String {
    let v = n % 100.0;
    let ns = number_to_string(n);
    if v >= 11.0 && v <= 13.0 { return format!("{ns}th"); }
    // `["th", "st", "nd", "rd"][n % 10] ?? "th"`: an index that is not 0..3 reads undefined
    let i = n % 10.0;
    let suf = if i == 0.0 { "th" } else if i == 1.0 { "st" } else if i == 2.0 { "nd" } else if i == 3.0 { "rd" } else { "th" };
    format!("{ns}{suf}")
}

/// standing.ts YearReview, field for field.
#[derive(serde::Serialize)]
#[allow(non_snake_case)]
pub struct YearReview {
    pub y: f64, pub year: f64,
    pub nw0: f64, pub nw1: f64, pub nwPct: f64,
    pub rank0: f64, pub rank1: f64, pub of: f64,
    pub streetPct: f64,
    pub cashFromBuildings: f64,
    pub overhead: f64,
    pub taxes: f64,
    pub bought: f64, pub sold: f64,
    pub deedsIn: f64, pub deedsOut: f64,
    pub leases: f64,
    pub milestones: Vec<String>,
    pub next: Option<NextMilestone>,
    pub verdict: String,
    pub passed: Option<String>,
    pub passedBy: Option<String>,
    pub tier0: Option<String>,
    pub tier1: Option<String>,
    pub star: Option<Star>,
    pub worry: Option<Worry>,
    pub street: StreetYear,
}
#[derive(serde::Serialize)]
pub struct NextMilestone { pub label: String }
#[derive(serde::Serialize)]
pub struct Star { pub bbl: String, pub noi0: f64, pub noi1: f64 }
#[derive(serde::Serialize)]
pub struct Worry { pub bbl: String, pub occ0: f64, pub occ1: f64 }
#[derive(serde::Serialize)]
pub struct StreetDeal { pub buyer: String, pub address: String, pub price: f64 }
#[derive(serde::Serialize)]
pub struct StreetYear { pub deal: Option<StreetDeal>, pub failed: Vec<String>, pub raised: Vec<String> }

/// A milestone of the list yearReview is handed (`{ id, label }`).
#[derive(serde::Deserialize)]
pub struct Milestone { pub id: String, pub label: String }

fn tier_label(t: Option<JsNum>) -> Option<String> {
    // `start.tier !== undefined ? TIER_LABEL[start.tier] ?? null : null`: an index off the list reads null
    let t = t?.0;
    super::tables::TIER_LABEL.iter().enumerate().find(|(i, _)| *i as f64 == t).map(|(_, l)| l.to_string())
}

/// standing.ts yearReview: the closed year `y` told back; None until it has closed (or with no mark before it).
pub fn year_review(s: &GameState, y: f64, milestone_list: &[Milestone], start_year: f64) -> Option<YearReview> {
    let marks: &[YearMark] = s.yearMarks.as_deref().unwrap_or(&[]);
    let end = marks.iter().find(|x| x.y.0 == y);
    let mut before: Vec<&YearMark> = marks.iter().filter(|x| x.y.0 < y).collect();
    super::firmops::js_sort_by(&mut before, |a, b| b.y.0 - a.y.0);
    let start = before.first().copied();
    let (Some(end), Some(start)) = (end, start) else { return None };
    let b = s.books.iter().find(|e| e.yr.0 == y);
    let lo = y * 12.0;
    let hi = lo + 11.0;
    let in_yr = |m: Option<f64>| m.is_some_and(|m| m >= lo && m <= hi);
    let deeds_in = (s.holdings.0.iter().map(|(_, h)| h).filter(|h| in_yr(Some(h.boughtM.0))).count() + s.exits.iter().filter(|e| in_yr(Some(e.boughtM.0))).count()) as f64;
    let deeds_out = s.exits.iter().filter(|e| in_yr(Some(e.soldM.0))).count() as f64;
    let mut leases = 0.0;
    for h in s.holdings.0.iter().map(|(_, h)| h) { for t in &h.tenants { if in_yr(Some(t.startM.0)) && t.startM.0 > h.boughtM.0 { leases += 1.0; } } }
    let mile = |id: &str| s.milestones.get(id).map(|v| v.0);
    let got: Vec<String> = milestone_list.iter().filter(|m| in_yr(mile(&m.id))).map(|m| m.label.clone()).collect();
    let next_m = milestone_list.iter().find(|m| mile(&m.id).is_none());
    let mut star: Option<Star> = None;
    let mut worry: Option<Worry> = None;
    let at = |r: &Vec<JsNum>, i: usize| r.get(i).map_or(f64::NAN, |v| v.0);
    for h in s.holdings.0.iter().map(|(_, h)| h) {
        let rows: Vec<&Vec<JsNum>> = h.hist.iter().flatten().filter(|r| at(r, 0) >= lo - 3.0 && at(r, 0) <= hi).collect();
        if rows.len() < 2 { continue; }
        let (a, z) = (rows[0], rows[rows.len() - 1]);
        if at(z, 0) - at(a, 0) < 6.0 { continue; }
        let d_noi = at(z, 3) - at(a, 3);
        if d_noi > 0.0 && star.as_ref().map_or(true, |st| d_noi > st.noi1 - st.noi0) { star = Some(Star { bbl: h.bbl.clone(), noi0: at(a, 3), noi1: at(z, 3) }); }
        let d_occ = (at(z, 1) - at(a, 1)) / 1000.0;
        if d_occ <= -0.05 && worry.as_ref().map_or(true, |w| d_occ < w.occ1 - w.occ0) { worry = Some(Worry { bbl: h.bbl.clone(), occ0: at(a, 1) / 1000.0, occ1: at(z, 1) / 1000.0 }); }
    }
    let nw_pct = if start.nw.0 > 0.0 { (end.nw.0 / start.nw.0 - 1.0) * 100.0 } else { 0.0 };
    let street_pct = if start.medianRival.0 > 0.0 { (end.medianRival.0 / start.medianRival.0 - 1.0) * 100.0 } else { 0.0 };
    let cash = b.map_or(0.0, |b| round(b.noi.0 - b.leasing.0 - b.capex.0 - b.debtSvc.0));
    let up = start.rank.0 - end.rank.0;
    let beat = nw_pct - street_pct;
    let ns = number_to_string;
    let verdict = if end.nw.0 <= 0.0 { "Net worth is below zero.".to_string() }
        else if up > 0.0 { format!("{} to {} of {}. {}.", if up == 1.0 { "Up 1 place".to_string() } else { format!("Up {} places", ns(up)) }, ordinal(end.rank.0), ns(end.of.0),
            if beat >= 0.0 { "Grew faster than the median competitor" } else { "Median competitor grew faster" }) }
        else if up < 0.0 { format!("{} to {} of {}. {}.", if up == -1.0 { "Down 1 place".to_string() } else { format!("Down {} places", ns(-up)) }, ordinal(end.rank.0), ns(end.of.0),
            if beat >= 0.0 { "Grew faster than the median competitor" } else { "Median competitor grew faster" }) }
        else if end.rank.0 == 1.0 { format!("Largest firm in the city. {}.", if beat >= 0.0 { "Grew faster than the median competitor" } else { "Median competitor grew faster" }) }
        else { format!("Holding {} of {}. {}.", ordinal(end.rank.0), ns(end.of.0),
            if beat.abs() < 2.0 { "In line with the median competitor" } else if beat > 0.0 { "Grew faster than the median competitor" } else { "Median competitor grew faster" }) };
    let truthy_s = |x: &Option<String>| x.as_deref().is_some_and(|v| !v.is_empty());
    Some(YearReview {
        y, year: start_year + y,
        nw0: start.nw.0, nw1: end.nw.0, nwPct: nw_pct,
        rank0: start.rank.0, rank1: end.rank.0, of: end.of.0,
        streetPct: street_pct,
        cashFromBuildings: cash,
        overhead: b.map_or(0.0, |b| round(b.ga.0)),
        taxes: b.map_or(0.0, |b| round(b.taxes.0)),
        bought: b.map_or(0.0, |b| round(b.bought.0)),
        sold: b.map_or(0.0, |b| round(b.sold.0)),
        deedsIn: deeds_in, deedsOut: deeds_out, leases,
        milestones: got,
        next: next_m.map(|m| NextMilestone { label: m.label.clone() }),
        verdict,
        passed: if up > 0.0 && truthy_s(&start.above) && start.above != end.above { start.above.clone() } else { None },
        passedBy: if up < 0.0 && truthy_s(&end.above) && end.above != start.above { end.above.clone() } else { None },
        tier0: tier_label(start.tier),
        tier1: tier_label(end.tier),
        star, worry,
        street: competitor_year(s, start.m.0, end.m.0),
    })
}
/// standing.ts competitorYear: the firms' biggest purchase in (m0, m1], the firms that went under and the ones raised.
fn competitor_year(s: &GameState, m0: f64, m1: f64) -> StreetYear {
    let firms: std::collections::HashSet<&str> = s.rivals.iter().map(|r| r.name.as_str()).collect();
    let mut deal: Option<StreetDeal> = None;
    for c in s.comps.iter().flatten() {
        if c.m.0 <= m0 || c.m.0 > m1 || !firms.contains(c.buyer.as_str()) { continue; }
        if deal.as_ref().map_or(true, |d| c.price.0 > d.price) { deal = Some(StreetDeal { buyer: c.buyer.clone(), address: c.address.clone(), price: c.price.0 }); }
    }
    let failed = s.rivals.iter().filter(|r| r.failedM.is_some_and(|f| f.0 > m0 && f.0 <= m1)).map(|r| r.name.clone()).collect();
    let raised = s.rivals.iter().filter(|r| r.bornM.0 > m0 && r.bornM.0 <= m1).map(|r| r.name.clone()).collect();
    StreetYear { deal, failed, raised }
}

/// standing.ts PeriodRecap.
#[derive(serde::Serialize)]
#[allow(non_snake_case)]
pub struct PeriodRecap { pub months: f64, pub dCash: f64, pub nw0: f64, pub nw1: f64, pub leases: f64, pub bought: f64, pub sold: f64, pub delivered: f64 }
/// standing.ts periodRecap: what the months between two states of one campaign did.
/// Of the earlier state: its month, its cash, its last net worth and its delivered count.
pub fn period_recap(a_month: f64, a_cash: f64, a_nw: f64, a_delivered: f64, b: &GameState) -> PeriodRecap {
    let lo = a_month + 1.0;
    let hi = b.month.0;
    let inside = |m: f64| m >= lo && m <= hi;
    let mut leases = 0.0;
    for h in b.holdings.0.iter().map(|(_, h)| h) { for t in &h.tenants { if inside(t.startM.0) && t.startM.0 > h.boughtM.0 { leases += 1.0; } } }
    let bought = (b.holdings.0.iter().map(|(_, h)| h).filter(|h| inside(h.boughtM.0)).count() + b.exits.iter().filter(|e| inside(e.boughtM.0)).count()) as f64;
    let sold = b.exits.iter().filter(|e| inside(e.soldM.0)).count() as f64;
    PeriodRecap {
        months: max(0.0, hi - a_month),
        dCash: b.cash.0 - a_cash,
        nw0: a_nw,
        nw1: b.nwHistory.last().map_or(0.0, |v| v.0),
        leases, bought, sold,
        delivered: max(0.0, b.delivered.map_or(0.0, |v| v.0) - a_delivered),
    }
}
