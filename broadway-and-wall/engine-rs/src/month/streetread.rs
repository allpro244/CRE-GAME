//! THE STREET'S READ OF A SCHEME (RUST_PORT_PLAN.md phase 3, item 6; item 5's
//! feasibility and city growth read it): rivals.ts `streetRead` — the best
//! hurdle among the firms that would and could build it — with `firmHurdle`,
//! `hurdleAt`, `outlookMult`, `buildsWithoutBank`, `boxBuilds`,
//! `canCarryAnother`, devTeam.ts `hasFreeSlot`, plans.ts `builderMargin`, and
//! dev.ts `equityStretch`, which keeps the market's usual construction leverage
//! on the economy once a month (a write: so this is a step, not a reader).

use crate::fmath::pow;
use crate::jsnum::{fixed, max, min};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::firmplans::{self, Upkeep};
use super::maturities::Town;
use super::tables as T;
use super::{beliefs, mind, room};

const REVERT_PER_YR: f64 = 0.20;
const LTC_MEMORY_M: f64 = 36.0;

/// The scheme a start is tested on (rivals.ts StartPlan): yield on cost and exit cap (%), months, sf, tax load (%), upkeep.
#[derive(Clone, Copy, Debug)]
pub struct StartPlan { pub yield_on_cost: f64, pub exit_cap: f64, pub months: f64, pub sf: f64, pub tax_load_pct: f64, pub upkeep: Option<Upkeep> }

fn capital_str(m: &FirmMind) -> String { serde_json::to_value(m.capital).unwrap().as_str().unwrap().to_string() }

/// rivals.ts buildsWithoutBank: a builder whose money takes no leverage.
pub fn builds_without_bank(s: &GameState, r: &Rival) -> bool {
    let m = mind::mind_of(s, r);
    m.build != BuildMode::None && T::get(T::CAPITAL_LTV, &capital_str(&m)).unwrap()[0] == 0.0
}
/// rivals.ts boxBuilds
pub fn box_builds(s: &GameState, r: &Rival, use_: &str) -> bool {
    let k = if use_ == "mixed" { "multifamily" } else { use_ };
    let m = mind::mind_of(s, r);
    let classes: Option<Vec<String>> = match &m.r#box.classes { crate::state::Nullable::Val(c) => Some(c), _ => None }.map(|c| c.iter().map(|x| serde_json::to_value(x).unwrap().as_str().unwrap().to_string()).collect());
    if m.capital == CapitalSource::OwnerUser { return classes.is_none_or(|c| c.iter().any(|x| x == k)); }
    let land_never = serde_json::to_value(m.r#box.land).unwrap().as_str() == Some("never");
    match classes { None => true, Some(_) if !land_never => true, Some(c) => c.iter().any(|x| x == k) }
}
/// rivals.ts outlookMult (leanMult): the firm's extrapolation of its belief over the scheme's horizon, 0.7..1.4.
pub fn outlook_mult(s: &GameState, r: &Rival, use_: &str, months: f64) -> f64 {
    let lean = mind::mind_of(s, r).outlook.extrapolation.0;
    if lean == 0.0 { return 1.0; }
    let k = if use_ == "mixed" { "multifamily" } else { use_ };
    let (g, dev) = beliefs::belief_of(s, Some(&r.id), k);
    let h = max(1.0, months / 12.0 + 1.0);
    let m = if lean > 0.0 { pow(1.0 + lean * g, h) } else { 1.0 + (-lean) * (1.0 / (1.0 + dev) - 1.0) * (1.0 - pow(1.0 - REVERT_PER_YR, h)) };
    max(0.7, min(1.4, m))
}
/// dev.ts equityStretch: today's construction leverage against the market's usual (a 36-month memory, struck once a month).
pub fn equity_stretch(s: &mut GameState) -> f64 {
    let month = s.month.0;
    if s.econ.ltcUsualM.map(|v| v.0) != Some(month) {
        // proforma.ts marketConstructionQuote on an office job: the town's construction lender at the market's appetite
        let d = super::devdesk::DESKS.iter().find(|d| d.0 == T::CONSTRUCTION_LENDER).unwrap();
        let mut mix = JsMap::new(); mix.set("office", JsNum(1.0));
        let base = super::devdesk::construction_ltc(&mix, s.econ.creditIdx.0, s.econ.constructionAppetite.map_or(1.0, |v| v.0));
        let now = fixed(max(0.0, min(d.4, base * d.3)), 3);
        if now.is_finite() {
            s.econ.ltcNow = Some(JsNum(now));
            s.econ.ltcUsual = Some(JsNum(match s.econ.ltcUsual { None => now, Some(u) => u.0 + (now - u.0) / LTC_MEMORY_M }));
        }
        s.econ.ltcUsualM = Some(s.month);
    }
    match (s.econ.ltcNow, s.econ.ltcUsual) {
        (Some(n), Some(u)) if u.0 < 0.98 => max(0.5, min(2.5, (1.0 - n.0) / (1.0 - u.0))),
        _ => 1.0,
    }
}
/// rivals.ts firmHurdle: the scheme's yield on cost over what this firm needs of it (1 clears).
pub fn firm_hurdle(s: &mut GameState, i: usize, plan: &StartPlan, use_: &str, with_outlook: bool, stretch_in: Option<f64>) -> f64 {
    let stretch = if builds_without_bank(s, &s.rivals[i]) { 1.0 } else { match stretch_in { Some(x) => x, None => equity_stretch(s) } };
    hurdle_at(s, &s.rivals[i], plan, use_, with_outlook, stretch)
}
/// firm_hurdle with the month's equity stretch already struck: it reads the state only.
fn hurdle_at(s: &GameState, r: &Rival, plan: &StartPlan, use_: &str, with_outlook: bool, stretch: f64) -> f64 {
    let m = mind::mind_of(s, r);
    let up = plan.upkeep.unwrap_or(Upkeep { lease_share: 0.0, load: 0.0, loc_g: 0.0 });
    let ra = firmplans::asset_rate(s, r, &m);
    let margin = firmplans::margin_at(s, r, &m, ra, use_, plan.months / 12.0, plan.exit_cap / 100.0, plan.tax_load_pct / 100.0, &up);
    let h = hurdle(plan, margin, stretch);
    h * if with_outlook { outlook_mult(s, r, use_, plan.months) } else { 1.0 }
}
/// WHAT A SITE IS WORTH TO THIS FIRM, $: one sum, read when it signs and again when it starts. Signing used the market
/// scheme's sum (firmplans.rs scheme_at: the ground's cost, the firm's own crews, the kernel's income) and the start
/// another (this plan, with the site's own cost and no crews), so four contracts in ten failed the start's on the day
/// they were signed. Both are now the plan's own lines: its stabilised value to this firm (the hurdle times what the
/// scheme ties up), less what it costs this firm to build and the rent given up while it lets, carried to today.
/// At a hurdle of 1 with no crews of its own it is exactly the land basis. `wait`: the months the firm holds the land
/// before it can start, at the land's own carry: the site is bought within a contract's window, the approvals take longer.
pub fn site_worth(s: &GameState, r: &Rival, plan: &super::devplan::Plan, use_: &str, mk: &crate::land::market::Market, stretch: f64, wait: f64) -> f64 {
    let stretch = if builds_without_bank(s, r) { 1.0 } else { stretch };
    let h = hurdle_at(s, r, &super::devfeas::start_plan(plan), use_, true, stretch);
    if !h.is_finite() { return f64::NEG_INFINITY; }
    let non_land = plan.basis_total - plan.land_basis - plan.land_carry;
    let hard_share = 1.0 / ((1.0 + T::SOFT_COST) * (1.0 + T::CONTINGENCY));
    let own_non_land = non_land * (1.0 - hard_share * (1.0 - mind::mind_of(s, r).edge.buildCost.0));
    let value = h * (plan.basis_total + plan.lease_up_forgone);
    (value - own_non_land - plan.lease_up_forgone) / (1.0 + crate::land::value::land_carry_factor(wait + plan.months, mk))
}
/// rivals.ts canCarryAnother: free cash (less what its jobs and contracts still need) and its callable money.
fn can_carry_another(s: &GameState, town: &Town, r: &Rival) -> bool {
    let mut owed = 0.0;
    for j in s.cityJobs.as_deref().unwrap_or(&[]) { if j.firmId.as_deref() == Some(r.id.as_str()) && j.orphaned != Some(true) { owed += max(0.0, j.equityLeft.map_or(0.0, |v| v.0)); } }
    let contracted = town.read(s, |_, recs, _| room::contracted_equity(s, recs, r, None));
    r.cash.0 - owed - contracted + r.uncalled.map_or(0.0, |v| v.0) > 0.0
}
fn eligible(s: &GameState, town: &Town, r: &Rival, use_: &str, financeable: bool) -> bool {
    if r.failedM.is_some() { return false; }
    if mind::mind_of(s, r).build == BuildMode::None { return false; }
    if !financeable && !builds_without_bank(s, r) { return false; }
    if !box_builds(s, r, use_) { return false; }
    if r.stressMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) || !(r.cash.0 > 0.0) { return false; }
    if !can_carry_another(s, town, r) { return false; }
    if !(room::dev_room(s, r, s.month.0, None) > 0.0) { return false; }
    true
}

/// rivals.ts streetRead: the best hurdle among the firms that would and could build this, and who (-Infinity, None with none).
pub fn street_read(s: &mut GameState, town: &Town, plan: &StartPlan, use_: &str, financeable: bool, with_outlook: bool, stretch: Option<f64>) -> (f64, Option<String>) {
    let (mut best, mut who) = (f64::NEG_INFINITY, None);
    for i in 0..s.rivals.len() {
        if !eligible(s, town, &s.rivals[i], use_, financeable) { continue; }
        let h = firm_hurdle(s, i, plan, use_, with_outlook, stretch);
        if h > best { who = Some(s.rivals[i].name.clone()); }
        best = max(best, h);
    }
    (best, who)
}

fn hurdle(plan: &StartPlan, margin: f64, stretch: f64) -> f64 {
    plan.yield_on_cost / max(1e-6, plan.exit_cap * (1.0 + margin * stretch))
}

struct Builder {
    index: usize,
    rate: f64,
    stretch: f64,
    costs: crate::fxhash::FxMap<u64, f64>,
}

/// The annual survey changes no jobs, contracts, credit terms or firms.
/// Its only intervening write is the monthly leverage observation. Keep
/// that lazy, at the first qualifying bank-financed builder as before.
#[derive(Default)]
pub(super) struct Survey {
    groups: crate::fxhash::FxMap<(&'static str, bool), Vec<Builder>>,
}

impl Survey {
    pub(super) fn best(&mut self, s: &mut GameState, town: &Town, plan: &StartPlan, use_: &'static str, financeable: bool) -> f64 {
        let builders = self.groups.entry((use_, financeable)).or_insert_with(|| {
            let mut group = Vec::new();
            for index in 0..s.rivals.len() {
                if !eligible(s, town, &s.rivals[index], use_, financeable) { continue; }
                let stretch = if builds_without_bank(s, &s.rivals[index]) { 1.0 } else { equity_stretch(s) };
                let rate = firmplans::firm_asset_rate(s, &s.rivals[index]);
                group.push(Builder { index, rate, stretch, costs: Default::default() });
            }
            group
        });
        let years = plan.months / 12.0;
        let up = plan.upkeep.unwrap_or(Upkeep { lease_share: 0.0, load: 0.0, loc_g: 0.0 });
        let mut best = f64::NEG_INFINITY;
        for builder in builders {
            let r = &s.rivals[builder.index];
            let m = mind::mind_of(s, r);
            let rate = builder.rate;
            let cost = *builder.costs.entry(years.to_bits()).or_insert_with(|| firmplans::build_margin(s, r, &m, rate, years));
            // Keep every site's tax, growth, upkeep and exit yield distinct.
            let margin = firmplans::margin_from_cost(s, r, &m, rate, use_, cost, plan.exit_cap / 100.0, plan.tax_load_pct / 100.0, &up);
            best = max(best, hurdle(plan, margin, builder.stretch));
        }
        best
    }
}
