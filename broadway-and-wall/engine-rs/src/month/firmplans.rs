//! The plan library's income plans (plans.ts): what a building is worth to a
//! firm kept let or with its empty space let — `planValues` with `income`
//! set, as a cap-rate survey asks it — on the firm's own rate, leverage,
//! horizon, growth and exit-cap view: `assetRateOf`, `ratesOf`, `streamOf`,
//! `noiPath`, `gapYears`, `solve`, `compsCapRead`, `ownCapRead`,
//! `exitCapOf`, `sellYears`, `inputsOf`, `label`; with
//! rivals.ts `streetSaleCost`.
//!
//! The TypeScript memoises the comps read on the state and the month; here
//! it is read afresh (it is pure).

use crate::fmath::{exp, log, Powers};
use super::pows::pow;
use crate::fmt::to_fixed;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::Nullable;
use super::beliefs;
use super::bidder::record_spread;
use super::dealview::{self, DealView};
use super::mind;
use super::rent;
use super::tables as T;
use super::value;
use super::workout::growth_belief;

/// plans.ts KEEP_YEARS: a firm that keeps a building underwrites ten years of explicit flows.
const KEEP_YEARS: f64 = 10.0;
/// plans.ts COMP_WINDOW_M (not in the bundle: tenantMarket.ts exports a name the same).
const COMP_WINDOW_M: f64 = 12.0;
/// rivals.ts STREET_SALE_COST: the broker and the seller's legal, a share of the price.
const STREET_SALE_COST: f64 = 0.015 + 0.012;

/// PlanOpts, as an income plan reads it.
#[derive(Clone, Debug, Default)]
pub struct PlanOpts { pub owner: bool, pub held_m: Option<f64>, pub end_m: Option<f64>, pub exit_px: Option<f64>,
    /// income plans only (plans.ts PlanOpts.income: what a cap-rate survey asks, and windDown's keep)
    pub income: bool }

impl PlanOpts {
    /// What a buyer whose plan is worth `worth` with the building in hand would pay for it: that less the closing costs and
    /// its own people's time (staff.rs). An owner has paid both.
    fn price(&self, s: &GameState, r: &Rival, worth: f64) -> f64 {
        if self.owner { worth } else { (worth - super::closingcost::bill(s) - super::staff::next_closing(s, r)) / (1.0 + T::BUY_CLOSING_SHARE) }
    }
}
/// PlanInputs.
#[derive(Clone, Debug)]
pub struct PlanInputs {
    pub target: f64, pub basis: &'static str, pub ltv: f64, pub rate: f64, pub years: Option<f64>,
    pub growth: f64, pub let_months: f64, pub capex: f64, pub noi: f64, pub exit_cap: Option<f64>,
    /// a scheme it would build: use and size, the margin its money needs, and its cost past the price
    pub scheme: Option<String>, pub margin: Option<f64>, pub build: Option<f64>,
    /// the jobs on its parts a repositioning would do (dealview::works_on)
    pub works: Option<super::dealview::Works>,
}
/// PlanValue.
#[derive(Clone, Debug)]
pub struct PlanValue { pub plan: &'static str, pub value: f64, pub label: String, pub inputs: PlanInputs }

/// rivals.ts spreadAdj: the firm's own file at the desk, points.
pub fn spread_adj(s: &GameState, r: &Rival) -> f64 { record_spread(s, r.creditRec.as_ref()) }
/// citygov.ts transferTaxRate.
pub fn transfer_tax_rate(s: &GameState) -> f64 { s.econ.gov.as_ref().map_or(T::TRANSFER_TAX, |g| g.policy.transferRate.0) }
/// rivals.ts streetSaleCost.
pub fn street_sale_cost(price: f64, s: &GameState) -> f64 { round(max(0.0, price) * (STREET_SALE_COST + transfer_tax_rate(s))) }
/// What a long loan costs a firm at a leverage: the cheapest open lender's, on the ten-year's clock.
pub fn street_perm_rate_pct(s: &GameState, ltv: f64) -> f64 { super::quote::going_rate_pct(s, ltv) }

fn cond_grade(idx: f64) -> &'static str {
    for &(g, lo) in T::COND_BANDS { if idx >= lo { return g; } }
    "obsolete"
}

// ── the firm's numbers ──────────────────────────────────────────────────

#[derive(Clone, Copy)]
struct Rates { r: f64, rd: f64, a: f64, debt_cap: f64, target: f64 }

/// Modigliani & Miller II.
fn relever(ra: f64, rd: f64, a: f64) -> f64 { ra + (ra - rd) * a / (1.0 - a) }

/// assetRateOf (no room).
pub fn asset_rate_of(s: &GameState, capital: &str, basis: TargetBasis, premium_pp: f64, spread_pp: &dyn Fn() -> f64) -> f64 {
    // the price of risk is on the whole building, borrowed money and all (dealview.rs risk_ask)
    let risk = dealview::risk_ask(&s.econ) / 100.0;
    let target = (dealview::bent_index(s.econ.indexRate.0) + premium_pp) / 100.0;
    if basis != TargetBasis::LeveredIrr { return target + risk; }
    let row = T::get(T::CAPITAL_LTV, capital).unwrap();
    let l_row = (row[0] + row[1]) / 2.0;
    if !(l_row > 0.0 && l_row < 1.0) { return target + risk; }
    let perm = street_perm_rate_pct(s, l_row);
    let rd_row = (perm + spread_pp()) / 100.0;
    (1.0 - l_row) * target + l_row * rd_row + risk
}
/// plans.ts firmAssetRate: the firm's own unlevered rate.
pub fn firm_asset_rate(s: &GameState, r: &Rival) -> f64 { asset_rate(s, r, &mind::mind_of(s, r)) }
pub fn asset_rate(s: &GameState, r: &Rival, m: &FirmMind) -> f64 {
    asset_rate_of(s, m.capital.as_str(), m.basis, m.premiumPp.0, &|| spread_adj(s, r))
}

/// WHAT AN INSTITUTION ASKS OVER ITS USUAL RETURN ON A BUILDING THAT IS NOT INSTITUTIONAL GRADE, points a year. The
/// returns these investors are held to here (CAPITAL_PREMIUM) were measured on the buildings institutions own (NCREIF), and
/// were asked of every building alike, so a pension account priced a worn 6,000 sf shop as it would a new tower, over what
/// anyone else in town would pay, and kept it for good. The same investors, asked in the PwC Real Estate Investor Survey (4Q
/// 2017, "Institutional-Grade vs. Noninstitutional-Grade Property Rates"), want this much more a year on the rest
/// (tables.rs OFF_GRADE_PP), and many would not buy it at all. Institutional grade is read as Class A ("usually considered
/// 'Class A' product": https://gowercrowd.com/real-estate-investing/the-benefits-of-investing-in-institutional-quality-real-estate),
/// off the score on the building's card, which you see too. The survey gives a range and an average, not a scale: a building
/// `short` points under Class A is taken to ask the average at the middle of Class B, in proportion on the way there and past
/// it, and never more than the survey's highest answer. (A step at the line had an institution buy a building a point over it
/// as Class A for good, and put it up for sale a year later when it had aged a point.) `taste`: where a firm stands between the
/// least and the most of the answers, drawn at its founding, 0 to 1 (the curve gives them the survey's average); None asks the average.
pub fn off_grade(capital: &str, taste: Option<f64>, k: &str, short: f64) -> f64 {
    if !(short > 0.0) || !T::INSTITUTIONAL.contains(&capital) { return 0.0; }
    let Some(pp) = T::get(T::OFF_GRADE_PP, k) else { return 0.0 };
    let mid = taste.map_or(pp[0], |u| pp[2] + (pp[1] - pp[2]) * pow(u, (pp[1] - pp[2]) / (pp[0] - pp[2]) - 1.0));
    min(pp[1], mid * short / ((rent::CLASS_A - rent::CLASS_B) / 2.0)) / 100.0
}

/// ratesOf. With no building named, or one it would build, the firm's own rate alone.
fn rates_of(s: &GameState, r: &Rival, m: &FirmMind, v: Option<&DealView>) -> Rates {
    let ra = asset_rate(s, r, m) + v.map_or(0.0, |v| off_grade(m.capital.as_str(), m.r#box.grade.map(|v| v.0), v.k, v.short_a));
    let none = Rates { r: ra, rd: ra, a: 0.0, debt_cap: 0.0, target: ra };
    let Some(v) = v else { return none };
    if m.basis != TargetBasis::LeveredIrr || !(v.debt_a > 0.0) { return none; }
    let (a, rd) = dealview::cheapest_mix(v, m.ltvTarget.0, spread_adj(s, r), (dealview::equity_base(&s.econ) + m.premiumPp.0) / 100.0);
    if !(a > 0.0 && a < 1.0) || !(rd < ra) { return none; }
    let re = relever(ra, rd, a);
    Rates { r: ra, rd, a, debt_cap: v.whole_debt_cap(), target: re }
}

// ── the cash flows ──────────────────────────────────────────────────────

struct Stream<'a> {
    noi_pre: f64, stab_pre: f64, vac: f64, let_y: f64,
    leases: Option<&'a [(f64, f64)]>, flat_gap: f64, flat_k: f64,
    lease_cap: f64, bills: f64, prem: f64, tau: f64, vs: f64, t_r: f64, upfront: f64, abate: f64,
    g_base: f64, b0: f64,
    /// what it adds to what the firm keeps of its buildings' management fees (manage.rs), a year: the firm's own while it
    /// holds the building, never the next buyer's
    own: f64,
    /// what a buyer pays at the closing whatever the price: the reports and the lawyer (closingcost.rs), and its people's time
    bill: f64,
    /// plans.ts Stream.cp: the class, the price of the market's risk, the roll's leases and the ordinary roll's rent (none where no roll is read or the plan does not keep it)
    cp: Option<(&'static str, f64, &'a [(f64, f64)], f64)>,
}

impl Stream<'_> {
    /// Whether two plans of one building for one firm are to the last digit the same, so that one price does for both. (Only
    /// what `stream_of` sets from the plan is asked: the rest is the building's and the firm's.)
    fn same(&self, o: &Stream) -> bool {
        [self.stab_pre, self.vac, self.let_y, self.vs, self.upfront, self.own].map(f64::to_bits) == [o.stab_pre, o.vac, o.let_y, o.vs, o.upfront, o.own].map(f64::to_bits)
            && self.cp.is_some() == o.cp.is_some()
    }
}

/// plans.ts signedOf: what the leases in place are worth over an ordinary roll at `r` (value.ts contractPremiumAt).
fn signed_of(st: &Stream, r: f64) -> f64 {
    st.cp.as_ref().map_or(0.0, |(k, p, l, o)| value::contract_premium_at(k, *p, l, *o, r))
}

/// streamOf's `over`: the stabilised income and the empty space's share, each in place of the view's.
#[derive(Default)]
struct Over { stab_pre: Option<f64>, vac: Option<f64> }

/// streamOf.
#[allow(clippy::too_many_arguments)]
fn stream_of<'a>(s: &GameState, rec: &ParcelRecord, v: &'a DealView, g_base: f64, b0: f64, let_y: f64, q: f64, works: f64, over: &Over, lease_rent: f64) -> Stream<'a> {
    let stab_pre = over.stab_pre.unwrap_or(v.stab_pre);
    let g_f = v.roll.as_ref().map_or(0.0, |r| r.flat_gap);
    let vac_raw = match (v.vac_gap, v.to_let_y) {
        (Some(gap), Some(_)) => min(gap, max(0.0, v.stab_pre - v.noi_pre + g_f)),
        _ => 0.0,
    };
    let vac0 = lease_rent * vac_raw;
    let vac = over.vac.unwrap_or(vac0);
    // the commission to let the empty space, at the rent this plan lets it at (plans.ts streamOf `fill`)
    let fill = if let_y > 0.0 && vac > 0.0 && vac_raw > 0.0 { v.fill.unwrap_or(0.0) * vac / vac_raw } else { 0.0 };
    debug_assert_eq!(v.site.at(q).to_bits(), value::cap_rate_for(rec, &s.econ, cond_grade(q), Some(q)).to_bits());
    let cap_now = v.site.at(q) / 100.0 + v.prod / 100.0;
    let per = 12.0 * T::REVAL_YEARS;
    let month = s.month.0;
    Stream {
        noi_pre: v.noi_pre, stab_pre,
        vac, let_y,
        leases: v.roll.as_ref().filter(|r| !r.leases.is_empty()).map(|r| r.leases.as_slice()),
        flat_gap: g_f, flat_k: v.roll.as_ref().map_or(T::GAP_CLOSE_YR, |r| r.flat_k),
        lease_cap: v.lease_cap + v.cx, bills: v.tau, prem: v.prod / 100.0 + v.loc_prem / 100.0, tau: v.tau,
        vs: stab_pre / max(0.01, cap_now + v.tau), t_r: (((month + 1.0) / per).ceil() * per - month) / 12.0,
        upfront: works + fill, abate: v.abate.unwrap_or(0.0),
        g_base, b0, own: 0.0, bill: 0.0,
        // the leases kept: holding the roll (TS `over` absent: every field None here) or repositioning around it (stab_pre given)
        cp: match &v.roll {
            Some(t) if over.stab_pre.is_some() || over.vac.is_none() =>
                Some((v.k, value::contract_risk_price(&s.econ, v.k), t.leases.as_slice(), v.ord_rent.unwrap_or(0.0))),
            _ => None,
        },
    }
}

/// How much of a growth belief is left in year t of a plan, `exp(-GROWTH_DECAY * (t - 2))`: every plan asks the same years.
fn growth_left(t: usize) -> f64 {
    static KEPT: std::sync::LazyLock<[f64; 80]> = std::sync::LazyLock::new(|| std::array::from_fn(|t| exp(-T::GROWTH_DECAY * (t as f64 - 2.0))));
    KEPT.get(t).copied().unwrap_or_else(|| exp(-T::GROWTH_DECAY * (t as f64 - 2.0)))
}
/// How much of the gap to the market's rent is still open in year t of a plan with no leases to read.
fn gap_left(t: usize) -> f64 {
    static KEPT: std::sync::LazyLock<[f64; 104]> = std::sync::LazyLock::new(|| std::array::from_fn(|t| pow(1.0 - T::GAP_CLOSE_YR, t as f64 - 1.0)));
    KEPT.get(t).copied().unwrap_or_else(|| pow(1.0 - T::GAP_CLOSE_YR, t as f64 - 1.0))
}
/// noiPath: year t's NOI before tax (t = 1..years) and the growth index, side by side.
fn noi_path(st: &Stream, years: usize) -> Vec<(f64, f64)> {
    let mut out = Vec::with_capacity(years + 1);
    out.push((0.0, 0.0));
    let mut g = 1.0;
    let g_c = st.noi_pre - st.stab_pre + st.vac - st.flat_gap;
    let w_sum = st.leases.as_ref().map_or(0.0, |l| l.iter().fold(0.0, |a, x| a + x.0));
    // (with no gap in the flats' rents, how fast it closes is nothing to any year)
    let flat = (st.flat_gap != 0.0 || !(st.flat_k > 0.0 && st.flat_k < 1.0)).then(|| Powers::of(1.0 - st.flat_k));
    for t in 1..=years {
        let tf = t as f64;
        if t > 1 { g *= 1.0 + st.g_base + st.b0 * growth_left(t); }
        let f_let = max(0.0, min(1.0, st.let_y - (tf - 1.0)));
        let f_lease = match &st.leases {
            Some(l) if w_sum > 0.0 => l.iter().fold(0.0, |a, x| a + x.0 * max(0.0, min(1.0, x.1 - (tf - 1.0)))) / w_sum,
            _ => gap_left(t),
        };
        let f_flat = flat.map_or(1.0, |p| p.at(tf - 1.0));
        out.push((g * (st.stab_pre - st.vac * f_let + g_c * f_lease + st.flat_gap * f_flat), g));
    }
    out
}

/// gapYears.
fn gap_years(st: &Stream, n: f64) -> f64 {
    let turn = |k: f64| if k > 0.0 && k < 1.0 { log(0.01) / log(1.0 - k) } else { 0.0 };
    let leases = match &st.leases { Some(l) => l.iter().fold(0.0, |a, x| max(a, x.1)), None => turn(T::GAP_CLOSE_YR) };
    let flat = if st.flat_gap != 0.0 { turn(st.flat_k) } else { 0.0 };
    let h = max(max(st.let_y, leases), flat) - n;
    min(max(0.0, h).ceil(), 60.0)
}

/// (`exit`: of what the building is worth then, what selling it will cost one day: keep_exit)
enum Terminal { Sell { cap: f64, cost: f64, px: Option<f64> }, Keep { exit: f64 } }
/// A LONG VIEW IS WORTH MONEY. A firm with no date to sell by still sells in the end, and the sale costs it the broker and the
/// transfer tax, as it costs a fund. One that keeps a building 4 years pays that soon and one that keeps it 19 years hardly
/// counts it, so the patient owner can pay more for the same building (Amihud and Mendelson, Journal of Financial Economics 17,
/// 1986: who holds longest holds what costs most to trade, and pays the most for it). None of them counted it before.
/// `from`: the year of the keeping its value is read at.
fn keep_exit(s: &GameState, m: &FirmMind, r: f64, g: f64, from: f64) -> f64 {
    street_sale_cost(1_000_000.0, s) / 1_000_000.0 * pow((1.0 + g) / (1.0 + max(r, g)), super::mind::keeps_yr(m) - from)
}

/// The most years a plan's powers are worked out side by side for; a longer one asks for them on the heap.
const YEARS_MOST: usize = 32;
/// `f` on the powers 1 to `n` of a plan's rate, or -1 to -n where `down` (Powers::years).
#[inline]
fn discounts<R>(of: &Powers, down: bool, room: &mut [f64; YEARS_MOST], n: usize, f: impl FnOnce(&[f64]) -> R) -> R {
    if n <= YEARS_MOST { of.years(down, &mut room[..n]); return f(&room[..n]); }
    let mut v = vec![0.0; n];
    of.years(down, &mut v);
    f(&v)
}
/// solve: the price that earns the target.
fn solve(st: &Stream, rr: &Rates, years: f64, terminal: &Terminal, o: &PlanOpts) -> f64 {
    let h = gap_years(st, years);
    // (each year's income, and the growth index)
    let path = noi_path(st, (years + 1.0 + h) as usize);
    let yi = years as usize;
    let next = path[yi + 1].1;
    let g_long = st.g_base + st.b0 * exp(-T::GROWTH_DECAY * years);
    let gap_pv = |rate: f64| {
        let mut up = [0.0; YEARS_MOST];
        discounts(&Powers::of(1.0 + rate), false, &mut up, h as usize + 1, |up| path[yi + 1..].iter().zip(up).fold(0.0, |x, (p, u)| x + (p.0 - st.stab_pre * p.1) / u))
    };
    let tv = match terminal {
        Terminal::Sell { cost, px: Some(px), .. } => max(0.0, *px) * (1.0 - cost),
        Terminal::Sell { cap, cost, px: None } =>
            (st.stab_pre * next / max(0.01, cap + st.tau) + gap_pv(max(0.01, cap + g_long))) * (1.0 - cost),
        Terminal::Keep { exit } => ((st.stab_pre + st.own - st.lease_cap) * next / max(0.01, rr.r - g_long + st.bills + st.prem) + gap_pv(max(0.01, rr.r))) * (1.0 - exit),
    };
    let c = if o.owner { 0.0 } else { T::BUY_CLOSING_SHARE };
    // (the loan's points are in its rate: quote::carried_cost)
    // a signed lease is worth more than the market's rent, at the asset's own rate (plans.ts solve)
    let signed = signed_of(st, rr.r);
    let sums = |r_disc: f64| {
        let (up, mut each) = (Powers::of(1.0 + r_disc), [0.0; YEARS_MOST]);
        let (mut a, mut b, mut k) = (-st.upfront - st.abate - st.bill + signed, 0.0, 0.0);
        discounts(&up, true, &mut each, yi, |each| for (i, (&(noi, g), &d)) in path[1..].iter().zip(each).enumerate() {
            a += (noi + (st.own - st.lease_cap) * g) * d;
            if (i as f64) < st.t_r { b += st.bills * g * d; } else { a -= st.bills * st.vs * g * d; }
            b += st.prem * g * d;
            k += rr.rd * d;
        });
        let dn = up.at(-years);
        (a + tv * dn, b, k + dn)
    };
    let unlev = || { let (a, b, _) = sums(rr.r); a / (1.0 + c + b) };
    if !(rr.a > 0.0) { return unlev(); }
    let (mut a_cur, mut p) = (rr.a, 0.0);
    for _ in 0..8 {
        let (aa, b, k) = sums(relever(rr.r, rr.rd, a_cur));
        let lev = 1.0 - k;
        if !(lev > 0.0) { return unlev(); }
        p = aa / (1.0 + c + b - rr.a * lev);
        let mut l = rr.a * p;
        if l > rr.debt_cap { l = rr.debt_cap; p = (aa + l * lev) / (1.0 + c + b); }
        let a_eff = max(0.0, min(rr.a, l / max(1.0, p * (1.0 + c) + st.upfront + st.abate + st.bill)));
        if (a_eff - a_cur).abs() < 1e-4 { break; }
        a_cur = a_eff;
    }
    p
}

// ── the comps it has seen ───────────────────────────────────────────────

fn grid_adj(b: Option<&(crate::state::JsNum, crate::state::JsNum, crate::state::JsNum)>, x: [f64; 3]) -> f64 {
    let Some(b) = b else { return 0.0 };
    b.0 .0 * (x[0] - T::CAP_REF_X[0]) + b.1 .0 * (x[1] - T::CAP_REF_X[1]) + b.2 .0 * (x[2] - T::CAP_REF_X[2])
}

/// compsCapRead: (effective prints, mean, variance of the mean), None under two prints. A party is asked it of every
/// building it prices: remembered in a scope (room.rs comps_seen).
pub fn comps_cap_read(s: &GameState, id: &str, name: Option<&str>, k: &str) -> Option<(f64, f64, f64)> {
    super::room::comps_seen(s, id, BuiltClass::from_js(k)?, || comps_cap_fresh(s, id, name, k))
}
/// A FIRM KNOWS THE DISTRICTS IT WORKS IN: it hears of every sale where it runs a building, besides its broker's and its own
/// (FIRM_CHARACTER_PLAN.md step 1). It heard of a third of them, its broker's, even next door to what it owns. You see them
/// all. Buyers from outside paid more for Phoenix apartments (Lambson, McQueen and Slade, Real Estate Economics 32, 2004), and an
/// owner knows its home market best (Ling, Naranjo and Scheick, Real Estate Economics 49, 2021). Nobody is given a premium
/// here: a firm with fewer sales to go by leans harder on the survey.
fn comps_cap_fresh(s: &GameState, id: &str, name: Option<&str>, k: &str) -> Option<(f64, f64, f64)> {
    let month = s.month.0;
    let shop = beliefs::shop_ix(s, id);
    let mut mine: Vec<(&str, f64)> = Vec::new();
    if let Some(nm) = name.filter(|n| !n.is_empty()) {
        for c in s.comps.iter().flatten() {
            if c.m.0 >= month - COMP_WINDOW_M && (c.buyer == nm || c.seller == nm) { mine.push((c.bbl.as_str(), c.m.0)); }
        }
    }
    let kind = BuiltClass::from_js(k)?;
    let run = if super::room::played(s) { s.rivals.iter().find(|r| r.id == id).and_then(|r| r.run.as_ref()) } else { None };
    let (mut w_s, mut w2, mut sum, mut ss) = (0.0, 0.0, 0.0, 0.0);
    super::room::prints_seen(s, kind, || sale_prints(s, kind), |prints| for p in prints {
        let hears = p.broker == shop || mine.iter().any(|(b, m)| *m == p.m && *b == s.capTape.as_ref().unwrap()[p.at].bbl)
            || run.is_some_and(|run| p.district.as_ref().is_some_and(|d| run.get(d).is_some()));
        if !hears { continue; }
        w_s += p.w; w2 += p.w * p.w; sum += p.w * p.base; ss += p.w * p.base * p.base;
    });
    let n = if w2 > 0.0 { (w_s * w_s) / w2 } else { 0.0 };
    if !(n >= 2.0) { return None; }
    let mean = sum / w_s;
    let v = max(0.0, ss / w_s - mean * mean) * n / max(1.0, n - 1.0);
    Some((n, mean, v / n))
}
/// A sale of the last year on the cap tape as every party that hears of it reads it: its place on the tape, its month and
/// broker, the building's district, its cap net of its own place and grade, and its weight by age.
#[derive(Clone, Debug, PartialEq)]
pub(super) struct SalePrint { at: usize, m: f64, broker: u8, district: Option<String>, base: f64, w: f64 }
/// The last year's sales of a class, the newest first.
fn sale_prints(s: &GameState, kind: BuiltClass) -> Vec<SalePrint> {
    let (tape, month) = (s.capTape.as_deref().unwrap_or(&[]), s.month.0);
    let b = s.econ.capFit.as_ref().and_then(|f| f.get(kind.as_str()));
    // (only a firm that runs buildings knows districts)
    let runs = super::room::played(s) && s.rivals.iter().any(|r| r.run.is_some());
    let mut out = Vec::new();
    for (at, p) in tape.iter().enumerate().rev() {
        if month - p.m.0 > COMP_WINDOW_M { break; }
        if p.k != kind || p.kind != CapPrintKind::T || !(p.c.0 > 0.0) { continue; }
        let base = (p.c.0 - p.lp.map_or(0.0, |x| x.0)) * exp(-grid_adj(b, [p.x.0 .0, p.x.1 .0, p.x.2 .0]));
        if !(base > 0.0) { continue; }
        let district = if runs { super::lots::with_parcels(|p2| p2.get(&p.bbl).map(|x| x.district.clone())) } else { None };
        out.push(SalePrint { at, m: p.m.0, broker: beliefs::broker_ix(s, &p.bbl), district, base, w: p.w.0 * pow(0.5, (month - p.m.0) / T::SURVEY_LAG_M) });
    }
    out
}

/// What a party's cap read takes of the party and the class, whatever the building: the street's belief, its own, the
/// comps it has seen.
struct CapSeen { street: f64, own: f64, comps: Option<(f64, f64, f64)> }
fn cap_seen(s: &GameState, id: &str, name: Option<&str>, k: &str) -> CapSeen {
    CapSeen { street: beliefs::belief_cap(s, None, k), own: beliefs::belief_cap(s, Some(id), k), comps: comps_cap_read(s, id, name, k) }
}
/// ownCapRead: this party's cap for the building at grade q, decimal.
pub fn own_cap_read(s: &GameState, id: &str, name: Option<&str>, rec: &ParcelRecord, k: &str, q: f64) -> f64 {
    debug_assert_eq!(k, rec.class.as_str());
    own_cap_at(&cap_seen(s, id, name, k), &value::CapSite::of(rec, &s.econ), q)
}
fn own_cap_at(seen: &CapSeen, site: &value::CapSite, q: f64) -> f64 {
    let (street, own) = (seen.street, seen.own);
    let ratio = if street > 0.0 && own > 0.0 { own / street } else { 1.0 };
    let Some((_, mean, var_mean)) = seen.comps else { return site.at(q) * ratio / 100.0 };
    let (cap, comps) = site.with_prints(q, Some(mean));
    let prior = cap * ratio;
    let v_p = pow(100.0 * T::FORECAST_SD_CAP, 2.0);
    let v_c = max(1e-6, var_mean);
    ((prior / v_p + comps / v_c) / (1.0 / v_p + 1.0 / v_c)) / 100.0
}

/// What exitCapOf reads of the firm, the class and the years, whatever the grade: its cap read and the cycle's reversion
/// (plan_values makes it once for the plans that sell or keep the building at one grade or another).
struct ExitSeen { cap: CapSeen, cyc: f64 }
fn exit_seen(s: &GameState, r: &Rival, k: &str, years: f64) -> ExitSeen {
    let cap = cap_seen(s, &r.id, Some(&r.name), k);
    let cyc = exp(beliefs::cap_reversion_ln(s, k, if cap.own > 0.0 { cap.own } else { cap.street }, years));
    ExitSeen { cap, cyc }
}
/// exitCapOf.
fn exit_cap_of(s: &GameState, seen: &ExitSeen, m: &FirmMind, rec: &ParcelRecord, v: &DealView, q: f64, years: f64) -> f64 {
    let q_exit = min(q, rent::cond_ceiling(rec, s.month.0 + round(12.0 * years)));
    let own = own_cap_at(&seen.cap, &v.site, q_exit);
    max(0.01, own * seen.cyc + v.prod / 100.0 - m.outlook.optimism.0 * T::FORECAST_SD_CAP)
}

/// The fund's end, for a closed-end mind.
fn horizon_end(m: &FirmMind) -> Option<f64> {
    if m.horizon.get("kind").and_then(|k| k.as_str()) != Some("closed_end") { return None; }
    m.horizon.get("endM").and_then(|x| x.as_f64())
}

/// sellYears.
fn sell_years(s: &GameState, m: &FirmMind, held_m: f64, end_m: Option<f64>, forced: bool) -> Option<f64> {
    let month = s.month.0;
    let Nullable::Val(hold) = &m.holdYears else {
        return if forced && end_m.is_some() { Some(max(1.0, ((end_m.unwrap() - month) / 12.0).floor())) } else { None };
    };
    let mut y = round(hold.0 - max(0.0, held_m) / 12.0);
    if let Some(e) = end_m { y = min(y, ((e - month) / 12.0).floor()); }
    Some(max(1.0, y))
}

// ── the plans ───────────────────────────────────────────────────────────

fn label(plan: &str, s: &GameState, inp: &PlanInputs) -> String {
    let yr = match inp.years { Some(y) => format!(" in {}", crate::fmt::number_to_string(T::START_YEAR + ((s.month.0 + 12.0 * y) / 12.0).floor())), None => String::new() };
    let at = match (inp.exit_cap, inp.years) { (Some(c), Some(_)) => format!(" at a cap rate of {}%", to_fixed(c, 1)), _ => String::new() };
    let word = match inp.basis { "unlevered" => "unlevered return", "levered_irr" => "levered return", _ => "cost of space" };
    let tgt = format!(" · target {}% {word}", to_fixed(inp.target, 1));
    match plan {
        "hold" => (if inp.years.is_some() { format!("hold and sell{yr}{at}") } else { "hold for income".into() }) + &tgt,
        "lease_up_hold" => format!("let the empty space in {} month{} and hold", crate::fmt::number_to_string(round(inp.let_months)), if round(inp.let_months) == 1.0 { "" } else { "s" }) + &tgt,
        "lease_up_sell" => format!("lease up and sell{yr}{at}") + &tgt,
        "reposition" => format!("reposition (${}M of work){}", to_fixed(inp.capex / 1e6, 1), if inp.years.is_some() { format!(", sell{yr}{at}") } else { ", hold".into() }) + &tgt,
        "occupy" => "move its own business in".to_string() + &tgt,
        "land_bank" => "bank the land for a builder".to_string() + &tgt,
        "convert" => format!("convert to {}", inp.scheme.as_deref().unwrap_or("apartments")) + &tgt,
        "redevelop" => format!("tear down and build {}", inp.scheme.as_deref().unwrap_or("")).trim().to_string() + &tgt,
        _ => unreachable!("a plan this port prices"),
    }
}

fn has(m: &FirmMind, o: &PlanOpts, p: PlanKind) -> bool { m.r#box.plans.contains(&p) || (o.owner && p == PlanKind::Hold) }

// ── building on a lot ───────────────────────────────────────────────────

/// plans.ts CLEAR_LET_MAX: the share of its feet a building may still have let and be taken down.
const CLEAR_LET_MAX: f64 = 0.2;

/// proforma.ts constructionRatePct (the construction lender's desk, no relationship).
pub fn construction_rate_pct(e: &Econ) -> f64 {
    let name = T::CONSTRUCTION_LENDER;
    let spread = match e.deskPx.as_ref().and_then(|d| d.get(name)) {
        Some(px) => super::pricing::live_spread(px, "construction", None),
        None => T::get(T::CONSTRUCTION_DESK_SPREAD, name).unwrap(),
    };
    super::pricing::bank_rate_pct(e.indexRate.0, spread, 0.0, 0.0, 0.0)
}

/// buildMargin: the margin on cost its equity needs over the years the money is out.
pub(super) fn build_margin(s: &GameState, r: &Rival, m: &FirmMind, ra: f64, years: f64) -> f64 {
    let ltc = max(0.0, min(m.ltvTarget.0, 0.9));
    // Money out on a building not yet up is a builder's risk: a firm that builds only through an arm it opened (devarm.rs)
    // asks for it, while the works run, what a developer that keeps its buildings asks. Once finished it is kept at the
    // firm's own rate, which is why such money builds to keep.
    let kept_at = ra;
    let ra = if super::devarm::by_an_arm(m.capital) {
        let p = T::get(T::CAPITAL_PREMIUM, "developer_owner").unwrap();
        max(ra, asset_rate_of(s, "developer_owner", TargetBasis::Unlevered, (p[0] + p[1]) / 2.0, &|| 0.0))
    } else { ra };
    let rd_c = (construction_rate_pct(&s.econ) + spread_adj(s, r)) / 100.0;
    let re = if ltc > 0.0 { max(0.0, relever(ra, rd_c, ltc)) } else { ra };
    let margin = (1.0 - ltc) * (pow(1.0 + re, max(0.0, years)) - 1.0);
    // (margin_from_cost takes the sale of a building put up to sell)
    if m.build == BuildMode::ToSell { return margin; }
    // one it keeps is sold in the end too, as the one it bought is: what it puts up is weighed against what stands there
    let exit = keep_exit(s, m, kept_at, dealview::underwritten_growth_pct(&s.econ) / 100.0, 0.0);
    (1.0 + margin) / max(0.01, 1.0 - exit) - 1.0
}

/// What keeping a finished scheme costs (propmarket.ts Upkeep): leaseShare, load, locG.
#[derive(Clone, Copy, Debug)]
pub struct Upkeep { pub lease_share: f64, pub load: f64, pub loc_g: f64 }

/// marginAt: the margin on market value this firm needs to build a scheme.
#[allow(clippy::too_many_arguments)]
pub fn margin_at(s: &GameState, r: &Rival, m: &FirmMind, ra: f64, use_: &str, years: f64, exit_yield: f64, tax: f64, up: &Upkeep) -> f64 {
    let margin = build_margin(s, r, m, ra, years);
    margin_from_cost(s, r, m, ra, use_, margin, exit_yield, tax, up)
}

#[allow(clippy::too_many_arguments)]
pub(super) fn margin_from_cost(s: &GameState, r: &Rival, m: &FirmMind, ra: f64, use_: &str, margin: f64, exit_yield: f64, tax: f64, up: &Upkeep) -> f64 {
    if m.build == BuildMode::ToSell {
        let sale_cost = street_sale_cost(1_000_000.0, s) / 1_000_000.0;
        return (1.0 + margin) / max(0.01, 1.0 - sale_cost) - 1.0;
    }
    let k = if use_ == "mixed" { "multifamily" } else { use_ };
    let g_base = dealview::underwritten_growth_pct(&s.econ) / 100.0;
    let y0 = max(0.01, ra - g_base);
    let g = g_base + (y0 / (y0 + T::GROWTH_DECAY)) * growth_belief(s, r, m, k, up.loc_g);
    let own = max(0.01, ra - g + tax + up.load) / max(0.01, 1.0 - up.lease_share);
    (1.0 + margin) * own / max(0.01, exit_yield) - 1.0
}

/// SchemeOnSite.
#[derive(Clone, Debug)]
pub struct SchemeOnSite { pub site: f64, pub start: f64, pub margin: f64, pub years: f64, pub use_: &'static str, pub gsf: f64, pub noi: f64, pub let_m: f64, pub non_land: f64 }

/// schemeAt: one scheme's worth to this firm on the cleared site today.
#[allow(clippy::too_many_arguments)]
pub(super) fn scheme_at(s: &GameState, r: &Rival, m: &FirmMind, ra: f64, rec: &ParcelRecord, use_: &'static str, usable: f64, cost_psf: f64, w: &crate::land::Work, up: &Upkeep) -> Option<SchemeOnSite> {
    let gsf = usable * rec.lotArea.0;
    let mkt = w.stab_noi / (w.exit_yield_pct / 100.0);
    let vac = s.econ.cityVac.get(use_).map_or(0.08, |v| v.0);
    let let_m = super::econ::lease_up_months_of(&s.econ, use_, gsf, 0.0, vac, true);
    let years = w.months / 12.0;
    let margin = margin_at(s, r, m, ra, use_, years, w.exit_yield_pct / 100.0, w.tax_pct / 100.0, up);
    let hard_share = 1.0 / ((1.0 + T::SOFT_COST) * (1.0 + T::CONTINGENCY));
    let non_land = cost_psf * gsf * (1.0 - hard_share * (1.0 - m.edge.buildCost.0));
    let now = mkt / (1.0 + margin) - non_land - w.forgone;
    if !(now > 0.0) { return None; }
    Some(SchemeOnSite { site: w.queue * now / (1.0 + w.carry), start: now / (1.0 + w.carry), margin, years, use_, gsf, noi: w.stab_noi, let_m, non_land })
}

/// What every firm pricing one lot reads the same (plans.ts Room): the lot as the land kernel reads it,
/// its market scheme (landRead's) with its upkeep, and the residual's picks (a rent sensitivity's programmes).
/// Each is worked out when a firm first asks (most lots are priced by firms that would neither build nor bank them),
/// and is a function of the lot's record, the market and the econ, none written while a lot is in hand.
pub struct Lot<'a> {
    pub mk: &'a crate::land::market::Market, pub kr: crate::land::market::Rec,
    read: std::sync::OnceLock<LotRead>, up: std::sync::OnceLock<Option<Upkeep>>,
    /// the shell's conversion (plans.ts reuseScheme)
    pub reuse: std::sync::OnceLock<Option<Reuse>>,
}
/// residual_full's read of a lot: `lot.sc` and `lot.picks`.
pub struct LotRead { pub sc: Option<crate::land::ResidualScheme>, pub picks: Vec<crate::land::Scheme> }
impl std::ops::Deref for Lot<'_> {
    type Target = LotRead;
    fn deref(&self) -> &LotRead {
        self.read.get_or_init(|| { let (sc, picks) = crate::land::residual_full(&self.kr, &crate::land::Ctx::new(self.mk)); LotRead { sc, picks } })
    }
}
/// The lot's shared read: None where the land kernel will not take the lot.
pub fn lot_of<'a>(s: &GameState, rec: &ParcelRecord, mk: &'a crate::land::market::Market) -> Option<Lot<'a>> {
    Some(Lot { mk, kr: super::land::rec_of(rec, &s.econ)?, read: Default::default(), up: Default::default(), reuse: Default::default() })
}
/// The upkeep of the lot's scheme (schemeUpkeep): the leasing's share of its income, its capital load, its growth.
fn lot_upkeep<'l>(s: &GameState, rec: &ParcelRecord, lot: &'l Lot) -> Option<&'l Upkeep> {
    lot.up.get_or_init(|| lot.sc.as_ref().map(|sc| {
        let u = super::land::scheme_upkeep_of(&s.econ, super::land::as_built(rec, &sc.built), sc.work.stab_noi, s.econ.m.map_or(0.0, |m| m.0));
        Upkeep { lease_share: u.0, load: u.1, loc_g: u.2 }
    })).as_ref()
}

/// A lot whose residual_full has been read already.
pub(super) fn finish_lot<'a>(_: &GameState, _: &ParcelRecord, mk: &'a crate::land::market::Market,
    kr: crate::land::market::Rec, sc: Option<crate::land::ResidualScheme>, picks: Vec<crate::land::Scheme>) -> Lot<'a> {
    Lot { mk, kr, read: LotRead { sc, picks }.into(), up: Default::default(), reuse: Default::default() }
}

// ── converting a shell ──────────────────────────────────────────────────

/// What a firm's convert plan reads of dev.ts planReuseAt's plan.
#[derive(Clone, Debug)]
pub struct Reuse {
    pub stab_noi: f64, pub exit_yield: f64, pub tax_load_pct: f64, pub months: f64,
    pub hard_cost: f64, pub cost_total: f64, pub interest_reserve: f64, pub points_cost: f64,
    pub lease_up_forgone: f64, pub up: Upkeep,
    /// landCarryFactor over the conversion's months
    pub carry: f64,
}

/// dev.ts projectCostMult (value.ts siteCostMult): the site's ground times the builder's and the season's draw.
fn project_cost_mult(s: &GameState, bbl: &str, ground: f64) -> f64 {
    let epoch = super::contractors::site_season(bbl, s.month.0);
    let key = format!("{bbl}|{}|{}", crate::fmt::number_to_string(epoch), crate::fmt::number_to_string(s.seed.0));
    ground * exp(T::SITE_COST_SIGMA * super::tenant::hash_normal(&key))
}

/// plans.ts reuseScheme: dev.ts planReuseAt(s, parcels, bbl, 0, "multifamily", undefined, MARKET_QUOTE), the
/// conversion to flats on the market's construction terms, on planDevelopment's pro forma. None where it
/// cannot be planned.
pub fn reuse_scheme(s: &GameState, rec: &ParcelRecord, mk: &crate::land::market::Market, kr: &crate::land::market::Rec) -> Option<Reuse> {
    use crate::land::{value as lv, Ctx, Desk, Scheme, MIXED};
    if !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { return None; }
    let coverage = max(0.08, min(0.9, rec.bldgArea.0 / max(1.0, rec.lotArea.0 * rec.floors.0)));
    // planDevelopment(s, parcels, bbl, "mixed", rec.floors, coverage, "gmp", undefined, { mix, shell: true, player: None }, MARKET_QUOTE, 0.5, 0)
    if !(rec.lotArea.0 != 0.0 && !rec.lotArea.0.is_nan()) { return None; }
    if !rec.floors.0.is_finite() || !coverage.is_finite() { return None; }
    let ground = match rec.siteAt.as_ref().and_then(|x| x.ground) { Some(g) => g.0, None => super::lots::with_parcels(|p| super::lots::site_ground_mult(p, &rec.bbl)) };
    let cost_mult = project_cost_mult(s, &rec.bbl, ground);
    // reuseMixFor("multifamily"), through devMix("mixed", ·): already normalised
    let mut mix = lv::Mix::empty();
    mix.set(crate::land::market::MULTIFAMILY, 0.95);
    mix.set(crate::land::market::RETAIL, 0.05);
    let bid = |gsf: f64| super::contractors::tender_ratio(s, &rec.bbl, gsf);
    let desk = Desk { mix: Some(mix), shell: true, demo: value::wreck_cost(rec.bldgArea.0, s.econ.costIdx.0), bid_of: Some(&bid), ..Default::default() };
    let sc = Scheme { use_: MIXED, floors: rec.floors.0, coverage, envelope_far: f64::INFINITY, product: None, cost_mult, lead_m: 0.0 };
    let pf = crate::land::pro_forma_desk(kr, &Ctx::new(mk), &sc, &desk)?;
    // the plan's numbers (the land basis is the opportunity, 0); a plan with one that is not a number is none
    let basis_total = pf.non_land_basis;
    let yoc = if basis_total > 0.0 { (pf.stab_noi / (basis_total + pf.lease_up_forgone)) * 100.0 } else { 0.0 };
    let hurdle = yoc / max(1e-6, pf.exit_yield_pct * (1.0 + lv::DEV_MARGIN));
    if ![pf.stab_noi, pf.exit_yield_pct, pf.exit_cap, pf.cost_total, pf.commitment, pf.interest_reserve, pf.points_cost, pf.lease_up_forgone, pf.months, yoc, hurdle]
        .iter().all(|x| x.is_finite()) { return None; }
    let u = super::land::scheme_upkeep(&s.econ, &super::land::as_built(rec, &pf.built), pf.stab_noi, s.month.0);
    // planReuseAt: the shell keeps its structure; interiors, services and life safety are replaced
    let hard_cost = round(pf.hard_cost * super::devplan::REUSE_HARD);
    let soft_cost = round(pf.soft_cost * 0.70);
    let demo = round(pf.demo * 0.30);
    let contingency = round((hard_cost + soft_cost) * T::CONTINGENCY);
    let cost_total = hard_cost + soft_cost + demo + contingency + pf.lease_up;
    let scale = cost_total / max(1.0, pf.cost_total);
    let months = max(9.0, round(pf.months * 0.70));
    Some(Reuse {
        carry: lv::land_carry_factor(months, mk),
        stab_noi: pf.stab_noi, exit_yield: pf.exit_yield_pct, tax_load_pct: pf.exit_yield_pct - pf.exit_cap,
        months,
        hard_cost, cost_total,
        interest_reserve: round(pf.interest_reserve * scale), points_cost: round(pf.points_cost * scale),
        lease_up_forgone: pf.lease_up_forgone,
        up: Upkeep { lease_share: u.0, load: u.1, loc_g: u.2 },
    })
}

// ── banking land ────────────────────────────────────────────────────────

/// propmarket.ts BANK_HORIZONS: the years a banker weighs selling to a builder in.
const BANK_HORIZONS: [f64; 8] = [0.0, 1.0, 2.0, 3.0, 5.0, 7.0, 10.0, 15.0];
/// propmarket.ts GH_Z, GH_W: three-point Gauss-Hermite nodes and weights.
const GH_Z: [f64; 3] = [0.0, -1.7320508, 1.7320508];
const GH_W: [f64; 3] = [2.0 / 3.0, 1.0 / 6.0, 1.0 / 6.0];

/// propmarket.ts rentVol: a class's sd of the twelve-month log change in real rent.
pub fn rent_vol(e: &Econ, k: &str) -> f64 {
    let h = &e.history;
    let real = |p: &EconHistoryPoint| -> f64 {
        let r = p.rent.as_ref().and_then(|m| m.get(k)).map_or(0.0, |v| v.0);
        let cpi = p.cpi.map_or(1.0, |c| c.0);
        if r != 0.0 && !r.is_nan() && cpi > 0.0 { r / cpi } else { f64::NAN }
    };
    let mut xs: Vec<f64> = Vec::new();
    let n = h.len();
    let mut i = max(12.0, n as f64 - 240.0) as usize;
    while i < n {
        let (a, b) = (real(&h[i]), real(&h[i - 12]));
        if a > 0.0 && b > 0.0 { xs.push(log(a / b)); }
        i += 1;
    }
    if xs.len() < 36 { return T::get(RENT_VOL_PRIOR, k).unwrap(); }
    let m = xs.iter().fold(0.0, |a, x| a + x) / xs.len() as f64;
    (xs.iter().fold(0.0, |a, x| a + pow(x - m, 2.0)) / xs.len() as f64).sqrt()
}
/// propmarket.ts RENT_VOL_PRIOR.
const RENT_VOL_PRIOR: &[(&str, f64)] = &[("office", 0.06), ("industrial", 0.05), ("retail", 0.04), ("multifamily", 0.03)];

/// propmarket.ts BankerView.own: a firm pricing the wait on its own numbers.
pub struct OwnView<'a> { pub rate: f64, pub growth: &'a dyn Fn(&str) -> f64, pub max_t: Option<f64> }
/// propmarket.ts BankerView.
pub struct BankerView<'a> { pub id: &'a str, pub lean: f64, pub eq_prem: f64, pub ltv_cap: f64, pub file_spread: f64, pub own: Option<OwnView<'a>> }

/// propmarket.ts holdValueFor: the lot's worth to a holder who waits for a builder, $.
pub fn hold_value_for(s: &GameState, bv: &BankerView, rec: &ParcelRecord, lot: &Lot, wait_only: bool) -> f64 {
    if !(rec.lotArea.0 > 0.0) { return 0.0; }
    let e = &s.econ;
    let scheme_at = |mult: f64| -> f64 {
        if mult == 1.0 { return lot.sc.as_ref().map_or(0.0, |x| x.psf); }
        crate::land::scheme_at_rents(&lot.kr, lot.mk, &lot.picks, mult).unwrap_or(0.0)
    };
    // the lot's natural use: today's best scheme (one that pays is the only one residualSchemeLive reports)
    let k = match &lot.sc { Some(x) if x.psf > 0.0 => super::land::class_of(x.use_), _ => "multifamily" };
    let mut belief = dealview::class_growth(e, k);
    if let Some(o) = &bv.own { belief = (o.growth)(k); }
    else if bv.lean != 0.0 {
        let (g, dev) = beliefs::belief_of(s, Some(bv.id), k);
        belief += if bv.lean > 0.0 { bv.lean * g } else { -bv.lean * (1.0 / (1.0 + dev) - 1.0) * T::GAP_CLOSE_YR };
    }
    belief = max(-0.06, min(0.06, belief));
    let re = (dealview::bent_index(e.indexRate.0) + bv.eq_prem) / 100.0;
    let kd = match &bv.own {
        Some(o) => o.rate,
        None => {
            let land = dealview::street_refi_proceeds(s, 1_000_000.0, 0.0, 0.95, None, None);
            let w = min(bv.ltv_cap, land.principal / 1_000_000.0);
            let rd = (land.rate_pct + bv.file_spread) / 100.0;
            w * rd + (1.0 - w) * re + dealview::risk_ask(e) / 100.0
        }
    };
    let infl = e.nat.as_ref().map_or(0.02, |n| n.inflExp.0);
    let kr = max(0.01, (1.0 + kd) / (1.0 + infl) - 1.0);
    let tax_yr = value::tax_rate(e) * (rec.lotArea.0 * crate::land::land_psf(&lot.kr, &crate::land::Ctx::new(lot.mk)));
    let dividend_yr = crate::land::value::interim_use_psf_yr(&lot.kr, lot.mk) * rec.lotArea.0;
    let vol = rent_vol(e, k);
    let phi = 1.0 - T::GAP_CLOSE_YR;
    let sig_x = vol / (2.0 * (1.0 - phi)).sqrt();
    let mut best = (dividend_yr - tax_yr) / kr;
    let max_t = bv.own.as_ref().and_then(|o| o.max_t);
    for t in BANK_HORIZONS {
        if wait_only && t == 0.0 { continue; }
        if max_t.is_some_and(|m| t > m) { break; }
        let g = if t == 0.0 { 0.0 } else { belief * (1.0 - exp(-T::GROWTH_DECAY * t)) / T::GROWTH_DECAY };
        let sd = sig_x * (1.0 - pow(phi, 2.0 * t)).sqrt();
        let mut ev = 0.0;
        for q in 0..GH_Z.len() {
            if t == 0.0 && q > 0 { break; }
            let psf = scheme_at(exp(g - 0.5 * sd * sd + sd * GH_Z[q]));
            if psf > 0.0 { ev += (if t == 0.0 { 1.0 } else { GH_W[q] }) * psf; }
        }
        if !(ev > 0.0) { continue; }
        let carry = if t == 0.0 { 0.0 } else { (tax_yr - dividend_yr) * (1.0 - pow(1.0 + kr, -t)) / kr };
        let v = ev * rec.lotArea.0 / pow(1.0 + kr, t) - carry;
        if v > best { best = v; }
    }
    max(0.0, round(best))
}

/// schemeOnSite.
fn scheme_on_site(s: &GameState, r: &Rival, m: &FirmMind, ra: f64, rec: &ParcelRecord, lot: Option<&Lot>) -> Option<SchemeOnSite> {
    if m.build == BuildMode::None { return None; }
    let ls = lot?;
    let sc = ls.sc.as_ref()?;
    if !(sc.psf > 0.0) || !(rec.lotArea.0 > 0.0) || !(sc.work.exit_yield_pct > 0.0) { return None; }
    let use_ = super::land::class_of(sc.use_);
    if let Nullable::Val(c) = &m.r#box.classes { if !c.iter().any(|x| x.as_str() == use_) { return None; } }
    if m.build == BuildMode::OwnUse && use_ != "office" && use_ != "industrial" { return None; }
    scheme_at(s, r, m, ra, rec, use_, sc.usable, sc.cost_psf, &sc.work, lot_upkeep(s, rec, ls)?)
}

/// What this firm's own scheme for a lot costs it past the ground (None: it would build nothing there today).
pub fn cost_to_build(s: &GameState, r: &Rival, rec: &ParcelRecord, mk: &crate::land::market::Market) -> Option<f64> {
    let m = mind::mind_of(s, r);
    scheme_on_site(s, r, &m, asset_rate(s, r, &m), rec, lot_of(s, rec, mk).as_ref()).map(|b| b.non_land)
}

/// clearedSite: what a site under a let building is worth to a firm that would clear it.
fn cleared_site(v: &DealView, ra: f64, site: f64) -> f64 {
    if !(v.occ > CLEAR_LET_MAX) { return site; }
    let buyout = site - v.clearing;
    let Some(ls) = v.roll.as_ref().map(|r| &r.leases).filter(|l| !l.is_empty()) else { return buyout };
    let w_sum = ls.iter().fold(0.0, |a, l| a + l.0);
    if !(w_sum > 0.0) { return buyout; }
    let left_at = |t: f64| v.occ * ls.iter().fold(0.0, |a, l| a + if l.1 > t { l.0 } else { 0.0 }) / w_sum;
    let mut yrs: Vec<f64> = Vec::new();
    for l in ls { if !yrs.iter().any(|y| *y == l.1 || (y.is_nan() && l.1.is_nan())) { yrs.push(l.1); } }
    yrs.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let mut tw = 1.0;
    for &y in &yrs { if left_at(y) <= CLEAR_LET_MAX { tw = max(1.0, y); break; } tw = max(1.0, y); }
    let mut income = 0.0;
    let mut t = 1.0;
    while t <= tw.ceil() {
        let share = ls.iter().fold(0.0, |a, l| a + l.0 * max(0.0, min(1.0, l.1 - (t - 1.0)))) / w_sum;
        income += v.noi_pre * share / pow(1.0 + ra, t);
        t += 1.0;
    }
    max(buyout, income + site / pow(1.0 + ra, tw))
}

/// What looking after a building it finishes in `years` and keeps will cost a firm in its people's time, today (staff.rs): the
/// bill a building that stands has too. `had`: it has one there now.
fn new_building_staff(s: &GameState, r: &Rival, ra: f64, years: f64, had: bool) -> f64 {
    let g = dealview::underwritten_growth_pct(&s.econ) / 100.0;
    super::staff::one_building_yr(s, r, had) / max(0.01, ra - g) * pow((1.0 + g) / (1.0 + ra), years)
}

/// buildPlan: the scheme as a plan, less clearing the building and its demolition, net of what buying costs.
#[allow(clippy::too_many_arguments)]
fn build_plan(s: &GameState, r: &Rival, m: &FirmMind, rec: &ParcelRecord, rr: &Rates, v: Option<&DealView>, demo: f64, o: &PlanOpts, lot: Option<&Lot>) -> Option<PlanValue> {
    let b = scheme_on_site(s, r, m, rr.r, rec, lot)?;
    // It builds now, so the lot is worth what it is to a builder who starts now. `b.site` marks it down for the lots that
    // would build first (queue_factor): the wait a lot faces with no builder on it, which a firm that waits prices itself
    // (hold_value_for).
    let site = match v { Some(v) => cleared_site(v, rr.r, b.start), None => b.start };
    let keeps = if m.build == BuildMode::ToSell { 0.0 } else { new_building_staff(s, r, rr.r, b.years, o.owner && v.is_some()) };
    let value = o.price(s, r, site - demo - keeps);
    if !(value > 0.0) { return None; }
    let inputs = PlanInputs {
        target: rr.target * 100.0,
        basis: if m.basis == TargetBasis::LeveredIrr && !(rr.a > 0.0) { "unlevered" } else { m.basis.as_str() },
        ltv: rr.a, rate: rr.rd * 100.0, years: if m.build == BuildMode::ToSell { Some(b.years) } else { None },
        growth: 0.0, let_months: b.let_m,
        capex: demo + if v.is_some_and(|v| v.occ > CLEAR_LET_MAX) { b.start - site } else { 0.0 },
        noi: b.noi, exit_cap: None,
        scheme: Some(format!("{}, {}k sf", if b.use_ == "multifamily" { "apartments" } else { b.use_ }, crate::fmt::number_to_string(round(b.gsf / 1000.0)))),
        margin: Some(b.margin), build: Some(demo + b.non_land), works: None,
    };
    Some(PlanValue { plan: "redevelop", value, label: String::new(), inputs })
}

/// plans.ts locked: a landmark (or one calendared), or a building on ground somebody else owns.
fn locked(s: &GameState, bbl: &str) -> bool {
    s.landmarks.as_ref().is_some_and(|l| l.get(bbl).is_some())
        || s.landmarkCalendar.as_ref().is_some_and(|l| l.get(bbl).is_some())
        || s.groundLeases.as_ref().is_some_and(|l| l.get(bbl).is_some())
        || s.holdings.get(bbl).is_some_and(|h| h.groundLeased == Some(true))
        || super::appraise::land_lease_of(s, bbl).is_some()
}

/// planValues(s, parcels, r, rec, view, o) with the deal's view given (None for a lot): `income` asks only
/// the income plans (a cap survey); without it the use plans are asked too. `lot` is the lot's market scheme
/// (landRead's, `lot_scheme`), read by a plan that builds or converts.
/// plans.ts landGate: (build, bank).
fn land_gate(m: &FirmMind, o: &PlanOpts) -> (bool, bool) {
    if m.r#box.land == BoxLand::Never { return (false, false); }
    (m.r#box.land == BoxLand::ToBuild && (has(m, o, PlanKind::Redevelop) || m.build == BuildMode::OwnUse),
     m.r#box.land == BoxLand::ToBank || has(m, o, PlanKind::LandBank))
}
struct Gate { holds: bool, repos: bool, converts: bool, builds: bool, occupies: bool, empty: bool }
/// plans.ts buildingGate: which plans it can have on a building, asked before anything is priced.
fn building_gate(s: &GameState, m: &FirmMind, rec: &ParcelRecord, v: &DealView, o: &PlanOpts, income: bool) -> Gate {
    let k = rec.class.as_str();
    let worn = v.cond == "worn" || v.cond == "obsolete";
    let in_box = match &m.r#box.classes { Nullable::Val(c) => c.iter().any(|x| x.as_str() == k), Nullable::Null => true };
    let standing = o.owner || (in_box && (m.r#box.worn || !worn));
    let empty = v.vac_gap.unwrap_or(0.0) > 0.0;
    // core money buys let buildings (plans.ts buildingGate: NFI-ODCE's 75% leased, deal by deal)
    let core = matches!(m.capital, CapitalSource::PensionSma | CapitalSource::CoreOpenEnd | CapitalSource::ReitNontraded | CapitalSource::CrossBorder);
    let core_off = !o.owner && core && !(v.occ >= value::CORE_LEASED_MIN);
    let holds = standing && !core_off && (has(m, o, PlanKind::Hold) || ((has(m, o, PlanKind::LeaseUpHold) || has(m, o, PlanKind::LeaseUpSell)) && empty));
    let repos = !income && standing && has(m, o, PlanKind::Reposition);
    let converts = !income && has(m, o, PlanKind::Convert) && k != "multifamily" && !locked(s, &rec.bbl) && !(v.occ > CLEAR_LET_MAX)
        && match &m.r#box.classes { Nullable::Val(c) => c.iter().any(|x| x.as_str() == "multifamily"), Nullable::Null => true };
    let builds = !income && has(m, o, PlanKind::Redevelop) && !locked(s, &rec.bbl);
    let occupies = !income && standing && has(m, o, PlanKind::Occupy) && (k == "office" || k == "industrial") && empty;
    Gate { holds, repos, converts, builds, occupies, empty }
}
/// plans.ts boxAdmits: whether the firm's mandate has any plan for this deed (a building with no view is not screened).
pub fn box_admits(s: &GameState, r: &Rival, rec: &ParcelRecord, v: Option<&DealView>, o: &PlanOpts) -> bool {
    let m = mind::mind_of(s, r);
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { let (b, k) = land_gate(&m, o); return b || k; }
    let Some(v) = v else { return true };
    let g = building_gate(s, &m, rec, v, o, false);
    g.holds || g.repos || g.converts || g.builds || g.occupies
}
pub(super) fn market_view(s: &GameState, lp: &value::LandPx, rec: &ParcelRecord) -> Option<DealView> {
    if s.holdings.get(&rec.bbl).is_some() { panic!("not ported: value.ts ownedHoldingValueFromRec (planValues with no view, on a deed of yours)"); }
    let mark = super::tape::market_appraisal_as(s, lp, rec, &rec.bbl, None);
    dealview::deal_view(s, lp, rec, &rec.bbl, mark, None, None, false, false, false, false)
}

pub fn plan_values(s: &GameState, r: &Rival, rec: &ParcelRecord, v: Option<&DealView>, o: &PlanOpts, income: bool, lot: Option<&Lot>) -> Vec<PlanValue> {
    let mut out = plans_priced(s, r, rec, v, o, income, lot);
    for p in out.iter_mut() { p.label = label(p.plan, s, &p.inputs); }
    out
}
/// plan_values before its labels are written: a firm's limit takes one plan of them and words only that.
fn plans_priced(s: &GameState, r: &Rival, rec: &ParcelRecord, v: Option<&DealView>, o: &PlanOpts, income: bool, lot: Option<&Lot>) -> Vec<PlanValue> {
    let m = mind::mind_of(s, r);
    let mut out: Vec<PlanValue> = Vec::new();
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) {
        let (build, bank) = land_gate(&m, o);
        if !build && !bank { return out; }
        let rr = rates_of(s, r, &m, None);
        if build {
            if let Some(b) = build_plan(s, r, &m, rec, &rr, None, 0.0, o, lot) { out.push(b); }
        }
        if bank {
            // the option to wait for a builder on this firm's own rate, growth view and horizon, net of what buying the lot costs
            let n = sell_years(s, &m, o.held_m.unwrap_or(0.0), o.end_m.or_else(|| horizon_end(&m)), o.exit_px.is_some());
            let growth = |k: &str| growth_belief(s, r, &m, k, 0.0);
            let id = format!("{}:mind", r.id);
            let bv = BankerView { id: &id, lean: 0.0, eq_prem: m.premiumPp.0, ltv_cap: 0.0, file_spread: spread_adj(s, r),
                own: Some(OwnView { rate: rr.r, growth: &growth, max_t: n }) };
            let v = o.price(s, r, match lot { Some(l) => hold_value_for(s, &bv, rec, l, false), None => f64::NAN });
            if v > 0.0 {
                let inputs = PlanInputs {
                    target: rr.target * 100.0,
                    basis: if m.basis == TargetBasis::LeveredIrr && !(rr.a > 0.0) { "unlevered" } else { m.basis.as_str() },
                    ltv: rr.a, rate: rr.rd * 100.0, years: n, growth: 0.0, let_months: 0.0, capex: 0.0, noi: 0.0, exit_cap: None,
                    scheme: None, margin: None, build: None, works: None,
                };
                out.push(PlanValue { plan: "land_bank", value: v, label: String::new(), inputs });
            }
        }
        out.sort_by(|a, b| b.value.partial_cmp(&a.value).unwrap_or(std::cmp::Ordering::Equal));
        return out;
    }
    // no view of the deal: the building read at its market appraisal (planValues with a parcel table)
    let read_v;
    let v = match v {
        Some(v) => v,
        None => {
            let mk = super::land::market_of(&s.econ);
            let lp = value::LandPx::new(&s.econ, mk.as_ref());
            read_v = market_view(s, &lp, rec);
            match read_v.as_ref() { Some(v) => v, None => return out }
        }
    };
    let k = rec.class.as_str();
    let Gate { holds, repos, converts, builds, occupies, empty } = building_gate(s, &m, rec, v, o, income);
    if !holds && !repos && !converts && !builds && !occupies { return out; }
    let rr = rates_of(s, r, &m, Some(v));
    // what it builds, guts to make flats of or brings nearer Class A is priced as what it will be
    let grade_at = |short: f64| { let at = |short: f64| off_grade(m.capital.as_str(), m.r#box.grade.map(|v| v.0), k, short); let d = at(v.short_a) - at(short); Rates { r: rr.r - d, target: rr.target - d, ..rr } };
    let better = grade_at(0.0);
    // a plan prices the land and the building: on leased land the buyer has the building alone, and the land would cost it this
    let ground = v.ground.pv;
    let g_base = dealview::underwritten_growth_pct(&s.econ) / 100.0;
    let b0 = growth_belief(s, r, &m, k, v.loc_g);
    let let_y = v.let_years(m.edge.leaseMonths.0);
    let n = sell_years(s, &m, o.held_m.unwrap_or(0.0), o.end_m.or_else(|| horizon_end(&m)), o.exit_px.is_some());
    let sells = n.is_some();
    let years = n.unwrap_or(KEEP_YEARS);
    let sale_cost = street_sale_cost(1_000_000.0, s) / 1_000_000.0;
    let inputs_of = |rr: &Rates, n: Option<f64>, st: &Stream, exit_cap: Option<f64>| PlanInputs {
        target: rr.target * 100.0,
        basis: if m.basis == TargetBasis::LeveredIrr && !(rr.a > 0.0) { "unlevered" } else { m.basis.as_str() },
        ltv: rr.a, rate: rr.rd * 100.0, years: n,
        growth: (st.g_base + st.b0) * 100.0, let_months: st.let_y * 12.0, capex: st.upfront, noi: st.stab_pre, exit_cap,
        scheme: None, margin: None, build: None, works: None,
    };
    let exit = keep_exit(s, &m, rr.r, g_base, KEEP_YEARS);
    let terminal = |cap: f64| if sells { Terminal::Sell { cap, cost: sale_cost, px: o.exit_px } } else { Terminal::Keep { exit } };

    let own = if holds || repos { super::manage::adds_yr(r.run.as_ref(), rec, v.fee, o.owner) - super::staff::one_building_yr(s, r, o.owner) } else { 0.0 };

    let bill = if o.owner { 0.0 } else { super::closingcost::bill(s) + super::staff::next_closing(s, r) };

    let mut seen: Option<ExitSeen> = None;
    // the building kept as it stands, with what it leaves the firm to pay: the plan with no work in it is the same one
    let (mut kept, rates): (Option<(Stream, f64, f64)>, _) = (None, (rr.r.to_bits(), rr.target.to_bits()));
    // HOLD / LEASE UP
    if holds {
        // It keeps the building as it stands, at the rent it gets so, and spends nothing on the wear it bought: no holding
        // plan does that work. The one that does is the next (REPOSITION), which pays for it and earns the better rent.
        let st = Stream { own, bill, ..stream_of(s, rec, v, g_base, b0, let_y, v.cond_idx, 0.0, &Over::default(), m.edge.leaseRent.0) };
        let cap = exit_cap_of(s, seen.get_or_insert_with(|| exit_seen(s, r, v.k, years)), &m, rec, v, v.cond_idx, years);
        let p = solve(&st, &rr, years, &terminal(cap), o) - ground;
        kept = Some((st, cap, p));
        let st = &kept.as_ref().unwrap().0;
        let plan = if sells {
            if has(&m, o, PlanKind::LeaseUpSell) && (empty || !has(&m, o, PlanKind::Hold)) { "lease_up_sell" } else { "hold" }
        } else if empty && has(&m, o, PlanKind::LeaseUpHold) { "lease_up_hold" } else { "hold" };
        if p > 0.0 {
            let inputs = inputs_of(&rr, n, st, if sells { Some(cap * 100.0) } else { None });
            out.push(PlanValue { plan, value: p, label: String::new(), inputs });
        }
    }

    // REPOSITION: replace the parts it pays this buyer to replace, all four or fewer (dealview::works_on), as the building's
    // appraisal and its seller count them
    if repos {
        let (sets, all) = v.works(&s.econ);
        let plan_of = |seen: &mut Option<ExitSeen>, q: f64, stab_new: f64, works: super::dealview::Works, short: f64| {
            let rr = &grade_at(short);
            let vac0 = match (v.vac_gap, v.to_let_y) {
                (Some(gap), Some(_)) => min(gap, max(0.0, v.stab_pre - v.noi_pre + v.roll.as_ref().map_or(0.0, |r| r.flat_gap))),
                _ => 0.0,
            };
            let over = Over { stab_pre: Some(stab_new), vac: Some(m.edge.leaseRent.0 * vac0 * stab_new / max(1.0, v.stab_pre)) };
            let st = Stream { own, bill, ..stream_of(s, rec, v, g_base, b0, let_y, q, round(works.cost), &over, 1.0) };
            let cap = exit_cap_of(s, seen.get_or_insert_with(|| exit_seen(s, r, v.k, years)), &m, rec, v, q, years);
            let p = match &kept {
                Some((as_is, at, p)) if at.to_bits() == cap.to_bits() && rates == (rr.r.to_bits(), rr.target.to_bits()) && as_is.same(&st) => {
                    debug_assert_eq!(p.to_bits(), (solve(&st, rr, years, &terminal(cap), o) - ground).to_bits());
                    *p
                }
                _ => solve(&st, rr, years, &terminal(cap), o) - ground,
            };
            (p, PlanInputs { works: Some(works), ..inputs_of(rr, n, &st, if sells { Some(cap * 100.0) } else { None }) })
        };
        if !sets.is_empty() {
            // (the building left as it stands is this plan with no work in it, which is no plan of its own)
            let none = plan_of(&mut seen, v.cond_idx, v.stab_pre, Default::default(), v.short_a);
            let (p, inputs) = dealview::best_of_works(none, sets, v.let_value(), |x| x.0, |k, w| plan_of(&mut seen, w.cond_idx, v.stab_with(&s.econ, &all[k]), *w, v.short_a_with(&s.econ, &all[k])));
            // (money that never just holds a building has this plan or none for it: at the likeliest jobs, whatever they are worth)
            let idle = inputs.works.is_none_or(|w| !(w.cost > 0.0));
            let (p, inputs) = if idle && !holds { plan_of(&mut seen, sets[0].works.cond_idx, v.stab_with(&s.econ, &all[0]), sets[0].works, v.short_a_with(&s.econ, &all[0])) } else { (p, inputs) };
            if p > 0.0 && (!idle || !holds) { out.push(PlanValue { plan: "reposition", value: p, label: String::new(), inputs }); }
        }
    }

    // CONVERT: an empty shell turned into flats (the desk's own conversion), only where the desk would let it start
    if converts {
        let p = match lot {
            Some(l) => l.reuse.get_or_init(|| reuse_scheme(s, rec, l.mk, &l.kr)).clone(),
            None => super::land::market_of(&s.econ).and_then(|mk| super::land::rec_of(rec, &s.econ).and_then(|kr| reuse_scheme(s, rec, &mk, &kr))),
        };
        if let Some(p) = p.filter(|p| p.stab_noi > 0.0 && p.exit_yield > 0.0) {
            let yrs = p.months / 12.0;
            let margin = margin_at(s, r, &m, better.r, "multifamily", yrs, p.exit_yield / 100.0, p.tax_load_pct / 100.0, &p.up);
            let mkt = p.stab_noi / (p.exit_yield / 100.0);
            let cost = p.cost_total + p.interest_reserve + p.points_cost;
            let save = p.hard_cost * (1.0 - m.edge.buildCost.0);
            // the shell is held through the conversion at the land rate, as dirt is through a build
            let shell = (mkt / (1.0 + margin) - (cost - save) - p.lease_up_forgone) / (1.0 + p.carry);
            let keeps = if m.build == BuildMode::ToSell || sells { 0.0 } else { new_building_staff(s, r, better.r, yrs, o.owner) };
            let value = o.price(s, r, shell - keeps);
            if value > 0.0 {
                let inputs = PlanInputs {
                    target: better.target * 100.0,
                    basis: if m.basis == TargetBasis::LeveredIrr && !(rr.a > 0.0) { "unlevered" } else { m.basis.as_str() },
                    ltv: rr.a, rate: rr.rd * 100.0, years: if m.build == BuildMode::ToSell || sells { Some(yrs) } else { None },
                    growth: 0.0, let_months: 0.0, capex: cost - save, noi: p.stab_noi, exit_cap: None,
                    scheme: Some("apartments".to_string()), margin: Some(margin), build: None, works: None,
                };
                out.push(PlanValue { plan: "convert", value, label: String::new(), inputs });
            }
        }
    }

    // TEAR DOWN AND BUILD
    if builds {
        let demo = value::wreck_cost(rec.bldgArea.0, s.econ.costIdx.0);
        if let Some(b) = build_plan(s, r, &m, rec, &better, Some(v), demo, o, lot) { out.push(b); }
    }

    // OCCUPY
    if occupies {
        let vac_sf = super::lots::rentable_sf(rec) * max(0.0, value::stabilised_occupancy(rec, &s.econ) - v.occ);
        let (lo, hi) = T::TI_ASK.iter().find(|r| r.0 == k).or_else(|| T::TI_ASK.iter().find(|r| r.0 == "office")).map(|r| (r.1, r.2)).unwrap();
        let fit_out = vac_sf * ((lo + hi) / 2.0) * KEEP_YEARS * s.econ.costIdx.0;
        let st = Stream { bill, ..stream_of(s, rec, v, g_base, b0, 0.0, v.cond_idx, fit_out, &Over::default(), 1.0) };
        let p = solve(&st, &rr, KEEP_YEARS, &Terminal::Keep { exit }, o) - ground;
        if p > 0.0 {
            let inputs = inputs_of(&rr, None, &st, None);
            out.push(PlanValue { plan: "occupy", value: p, label: String::new(), inputs });
        }
    }
    // best first (a stable sort, as Array.prototype.sort is)
    out.sort_by(|a, b| b.value.partial_cmp(&a.value).unwrap_or(std::cmp::Ordering::Equal));
    out
}

/// planValues(s, parcels, r, rec, view, { ...o, income: true }) on a building, with the deal's view given.
pub fn income_plans(s: &GameState, r: &Rival, rec: &ParcelRecord, v: &DealView, o: &PlanOpts) -> Vec<PlanValue> { plan_values(s, r, rec, Some(v), o, true, None) }

// ── the firm's number on a deed ─────────────────────────────────────────

/// propmarket.ts Underwriting: the bid's value with its closing and points, its rates, leverage and growth.
#[derive(Clone, Debug)]
pub struct Underwriting { pub v: f64, pub r: f64, pub re: f64, pub rd: f64, pub w: f64, pub g: f64 }
/// plans.ts Limit: the most this firm would pay, its plan and the underwriting its bid carries.
#[derive(Clone, Debug)]
pub struct Limit { pub max: f64, pub uw: Underwriting, pub plan: PlanValue }

/// plans.ts fundablePlan: the firm's best plan it can fund. A plan that clears and builds needs the scheme's
/// equity in hand after the closing (buildEquityOf against equityRoom); an owner weighing its own deed is not buying.
#[allow(clippy::too_many_arguments)]
pub fn fundable_plan(s: &GameState, lp: &value::LandPx, recs: super::room::Recs, r: &Rival, rec: &ParcelRecord, v: Option<&DealView>, o: &PlanOpts, lot: Option<&Lot>) -> Option<PlanValue> {
    let mut p = fundable(s, lp, recs, r, rec, v, o, lot)?;
    p.label = label(p.plan, s, &p.inputs);
    Some(p)
}
/// fundable_plan before its label is written: what reads the plan's numbers alone.
#[allow(clippy::too_many_arguments)]
pub fn fundable(s: &GameState, lp: &value::LandPx, recs: super::room::Recs, r: &Rival, rec: &ParcelRecord, v: Option<&DealView>, o: &PlanOpts, lot: Option<&Lot>) -> Option<PlanValue> {
    let pv = plans_priced(s, r, rec, v, o, o.income, lot);
    let mut room: Option<f64> = None;
    pv.into_iter().find(|p| {
        let build = p.inputs.build.unwrap_or(0.0);
        if o.owner || !(build > 0.0) { return true; }
        let rm = *room.get_or_insert_with(|| super::room::equity_room(s, lp, recs, r, Some(&rec.bbl)));
        rm >= super::room::build_keep(s, lp, recs, r, build, &rec.bbl)
    })
}

/// plans.ts firmLimit: its best fundable plan's value, with the loan it would put on the deed and its rates.
#[allow(clippy::too_many_arguments)]
pub fn firm_limit(s: &GameState, lp: &value::LandPx, recs: super::room::Recs, r: &Rival, rec: &ParcelRecord, v: Option<&DealView>, o: &PlanOpts, lot: Option<&Lot>) -> Option<Limit> {
    let mut l = limit_of(s, lp, recs, r, rec, v, o, lot)?;
    l.plan.label = label(l.plan.plan, s, &l.plan.inputs);
    Some(l)
}
/// firm_limit before its plan's label is written: what reads the limit's numbers alone.
#[allow(clippy::too_many_arguments)]
pub fn limit_of(s: &GameState, lp: &value::LandPx, recs: super::room::Recs, r: &Rival, rec: &ParcelRecord, v: Option<&DealView>, o: &PlanOpts, lot: Option<&Lot>) -> Option<Limit> {
    let p = fundable(s, lp, recs, r, rec, v, o, lot)?;
    if !(p.value > 0.0) { return None; }
    let inp = &p.inputs;
    let g = inp.growth / 100.0;
    let v_in = if o.owner { p.value } else { super::closingcost::all_in(s, p.value) };
    if inp.basis == "levered_irr" && inp.ltv > 0.0 {
        let (w, rd, re) = (inp.ltv, inp.rate / 100.0, inp.target / 100.0);
        let uw = Underwriting { v: v_in, r: w * rd + (1.0 - w) * re, re, rd, w, g };
        return Some(Limit { max: p.value, uw, plan: p });
    }
    let tgt = inp.target / 100.0;
    let w = match v { Some(v) if v.debt_a > 0.0 => min(v.debt_a, super::room::deal_ltv_cap(s, r)), _ => 0.0 };
    let rd = match v { Some(v) if w > 0.0 => (dealview::rd_at(v, w) + spread_adj(s, r)) / 100.0, _ => tgt };
    let uw = Underwriting { v: v_in, r: tgt, re: tgt, rd, w, g };
    Some(Limit { max: p.value, uw, plan: p })
}

/// plans.ts streetReader: a reader who is not a firm (a private holder, the player's counterparty): the street's
/// survey and growth view, no outlook, no edge, through the house shop its id hashes to.
pub fn street_reader(id: &str, name: Option<&str>) -> Rival {
    // every reader is this one, but for its id and its name
    static READER: std::sync::OnceLock<Rival> = std::sync::OnceLock::new();
    let one = READER.get_or_init(|| serde_json::from_str(
        r#"{"id":"","name":"","cash":0,"debt":0,"bbls":[],"targetLtv":0,"bornM":0,"quirks":[],"mind":{"v":1,"capital":"family_office","basis":"unlevered","premiumPp":0,"ltvTarget":0,"ltvMax":0,"holdYears":null,"horizon":{"kind":"indefinite"},"build":"none","box":{"classes":null,"land":"never","plans":["hold"],"worn":true},"edge":{"buildCost":1,"leaseMonths":1,"leaseRent":1},"outlook":{"optimism":0,"extrapolation":0},"people":[],"foundedM":0}}"#,
    ).expect("streetReader: the reader's own record"));
    Rival { id: id.to_string(), name: name.unwrap_or(id).to_string(), ..one.clone() }
}

/// plans.ts ownRead: what this party believes the market pays for a building, $ (0 with no view).
pub fn own_read(s: &GameState, r: &Rival, rec: &ParcelRecord, v: Option<&DealView>) -> f64 {
    let Some(v) = v else { return 0.0 };
    // (the better of leaving it so and replacing the parts worth replacing: dealview::value_to)
    v.at_best(&s.econ, |p| *p, |v, works| own_inputs(s, r, rec, v, works).price())
}

// Each buyer keeps its own beliefs, lease-up, cap read and discount rate.
// Only the immutable lease schedule is borrowed from the listing.
pub(super) struct OwnInputs<'a> { st: Stream<'a>, c: f64, y: f64, ground: f64 }
pub(super) fn own_inputs<'a>(s: &GameState, r: &Rival, rec: &ParcelRecord, v: &'a DealView, works: f64) -> OwnInputs<'a> {
    let m = mind::mind_of(s, r);
    let g_base = dealview::underwritten_growth_pct(&s.econ) / 100.0;
    let b0 = growth_belief(s, r, &m, v.k, v.loc_g);
    let let_y = v.let_years(m.edge.leaseMonths.0);
    let st = stream_of(s, rec, v, g_base, b0, let_y, v.cond_idx, works, &Over::default(), m.edge.leaseRent.0);
    let c = exit_cap_of(s, &exit_seen(s, r, v.k, 0.0), &m, rec, v, v.cond_idx, 0.0);
    let y = max(0.01, c + g_base + b0);
    OwnInputs { st, c, y, ground: v.ground.pv }
}
impl OwnInputs<'_> {
    pub(super) fn price(&self) -> f64 {
        let (st, c, y) = (&self.st, self.c, self.y);
        let h = gap_years(st, 0.0);
        let (path, mut up) = (noi_path(st, (h + 1.0) as usize), [0.0; YEARS_MOST]);
        let gap = discounts(&Powers::of(1.0 + y), false, &mut up, h as usize + 1, |up| path[1..].iter().zip(up).fold(0.0, |x, (p, u)| x + (p.0 - st.stab_pre * p.1) / u));
        max(0.0, st.stab_pre / max(0.01, c + st.tau) + gap - st.upfront - st.abate + signed_of(st, y) - self.ground)
    }
}
