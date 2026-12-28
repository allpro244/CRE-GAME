//! THE DESK'S PLAN FOR A JOB (dev.ts `planDevelopment`, `underwriteDevelopment`;
//! RUST_PORT_PLAN.md phase 3 item 5), on the land kernel's pro forma
//! (`land::pro_forma_ext`): the construction lender's own desk quote
//! (`constructionQuotes`), a build-to-suit the scheme is drawn around, the land
//! basis, and the hurdle. Spec 0.5, a guaranteed maximum price and the town's
//! underwriting rents, as every caller in the month asks. A product (products.ts)
//! is priced on the kernel's product scheme, with its anchor's trade draw.
use crate::fmath::exp;
use crate::jsnum::{fixed, max, round};
use crate::land::{self, value as lv, Bts, Ctx, Desk, Ext, Scheme};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::tables as T;

/// The plan's numbers (DevPlan), with what sized the advance and whose desk it is.
#[derive(Clone, Debug)]
pub struct Plan {
    pub sf: f64, pub net: f64, pub rentable: f64, pub floors: f64, pub coverage: f64, pub mix: JsMap<JsNum>, pub far: f64, pub far_max: f64,
    pub hard_cost: f64, pub soft_cost: f64, pub contingency: f64, pub demo: f64, pub lease_up: f64, pub lease_up_forgone: f64, pub lease_up_tau_m: f64,
    pub market_share: f64, pub lease_up_covered: f64, pub cost_total: f64, pub land_basis: f64, pub land_carry: f64, pub basis_total: f64,
    pub stab_noi: f64, pub exit_yield: f64, pub tax_yr1: f64, pub market_cap: f64, pub cap_today: f64, pub tax_load_pct: f64,
    pub ltc: f64, pub ltc_max: f64, pub ltc_sized_by: u8, pub commitment: f64, pub interest_reserve: f64, pub rate_pct: f64, pub lender: &'static str,
    pub points: f64, pub points_cost: f64, pub equity: f64, pub equity_at_close: f64, pub months: f64, pub yield_on_cost: f64, pub yield_on_cost_ex_land: f64,
    pub exit_cap: f64, pub required_yield: f64, pub hurdle_ratio: f64, pub spec: f64, pub bts_share: f64,
    /// propmarket.ts schemeUpkeep on the building as built (DevPlan.upkeep)
    pub upkeep: super::firmplans::Upkeep,
    /// its capital plan, $/yr (DevPlan.upkeep.cx)
    pub upkeep_cx: f64,
    /// the product (products.ts) and the trade draw its anchor pulls from (DevPlan.product's key and draw)
    pub product: Option<(usize, Option<f64>)>,
    /// the grades it is built to, part by part (DevPlan.grades), when the studio set them
    pub grades: Option<BuildGrades>,
    /// the tender the hard cost is struck on (DevPlan.bid): the contractor's id, its name, its markup
    pub bid: Option<(f64, String, f64)>,
    /// the scheme as it would stand (the pro forma's asBuilt), for the plan's per-use lines (use_lines)
    pub built: Option<lv::Built>,
    /// the market part's stabilised NOI (DevPlan.noiLines.noi; 0 where a plan carries none, as a conversion's)
    pub market_noi: f64,
    /// the build-to-suit's feet as the plan holds it (DevPlan.bts.sf: the commitment's, held to its use's share)
    pub bts_sf: Option<f64>,
    /// a product's anchor leases (DevPlan.product.anchors), unnamed until the close names them
    pub anchors: Vec<crate::land::AnchorLease>,
    /// the market part's stack (DevPlan.noiLines: rentable, gpr, vacancy, recovered, egi, opex, mgmt, noi)
    pub noi_lines: [f64; 8],
    /// LtcSizedBy's value (the value test) and letShare (the takeout test)
    pub sized_value: f64, pub let_at_takeout: f64,
    /// DevPlan.taxAbate: (pct, years)
    pub abate: Option<(f64, f64)>,
    /// DevPlan.product.site
    pub site: Option<crate::land::products::Site>,
    /// the opening condition index the plan's rents are read at (DevPlan.useLines' street)
    pub open_idx: f64,
}
/// A plan of zeros at the market spec, the construction lender's: a base for a caller (or a replay) that fills
/// only the fields it reads, so a new field does not break it (`Plan { ltc: .., ..Plan::default() }`).
impl Default for Plan {
    fn default() -> Plan {
        Plan { sf: 0.0, net: 0.0, rentable: 0.0, floors: 0.0, coverage: 0.0, mix: JsMap::new(), far: 0.0, far_max: 0.0, hard_cost: 0.0, soft_cost: 0.0, contingency: 0.0, demo: 0.0, lease_up: 0.0, lease_up_forgone: 0.0, lease_up_tau_m: 0.0, market_share: 0.0, lease_up_covered: 0.0, cost_total: 0.0, land_basis: 0.0, land_carry: 0.0, basis_total: 0.0, stab_noi: 0.0, exit_yield: 0.0, tax_yr1: 0.0, market_cap: 0.0, cap_today: 0.0, tax_load_pct: 0.0, ltc: 0.0, ltc_max: 0.0, ltc_sized_by: 0, commitment: 0.0, interest_reserve: 0.0, rate_pct: 0.0, lender: T::CONSTRUCTION_LENDER, points: 0.0, points_cost: 0.0, equity: 0.0, equity_at_close: 0.0, months: 0.0, yield_on_cost: 0.0, yield_on_cost_ex_land: 0.0, exit_cap: 0.0, required_yield: 0.0, hurdle_ratio: 0.0, spec: 0.5, bts_share: 0.0, upkeep: super::firmplans::Upkeep { lease_share: 0.0, load: 0.0, loc_g: 0.0 }, upkeep_cx: 0.0, product: None, grades: None, bid: None, built: None, market_noi: 0.0, bts_sf: None, anchors: Vec::new(), noi_lines: [0.0; 8], sized_value: 0.0, let_at_takeout: 0.0, abate: None, site: None, open_idx: 0.0 }
    }
}
impl Plan {
    /// Every number the plan carries, in DevPlan's order (the replay's reader).
    pub fn numbers(&self) -> Vec<f64> {
        vec![self.sf, self.rentable, self.floors, self.coverage, self.far, self.far_max, self.hard_cost, self.soft_cost, self.contingency, self.demo, self.lease_up,
            self.lease_up_forgone, self.lease_up_tau_m, self.market_share, self.lease_up_covered, self.cost_total, self.land_basis, self.land_carry, self.basis_total,
            self.stab_noi, self.exit_yield, self.tax_yr1, self.market_cap, self.cap_today, self.tax_load_pct, self.ltc, self.ltc_max, self.ltc_sized_by as f64,
            self.commitment, self.interest_reserve, self.rate_pct, self.points, self.points_cost, self.equity, self.equity_at_close, self.months,
            self.yield_on_cost, self.yield_on_cost_ex_land, self.exit_cap, self.required_yield, self.hurdle_ratio, self.spec, self.bts_share]
    }
}

/// value.ts siteCostMult: one draw per site and season (dev.ts projectCostMult).
pub fn site_cost_mult(s: &GameState, bbl: &str, ground: f64) -> f64 {
    // a signed site keeps the cost it was signed on: the builder studies the ground and takes its prices before it signs
    let at = s.cityPlans.iter().flatten().find(|pl| pl.bbl == bbl).map_or(s.month.0, |pl| pl.decidedM.0);
    let epoch = super::contractors::site_season(bbl, at);
    let key = format!("{bbl}|{}|{}", crate::fmt::number_to_string(epoch), crate::fmt::number_to_string(s.seed.0));
    ground * exp(T::SITE_COST_SIGMA * super::tenant::hash_normal(&key))
}
pub(crate) fn class_ix(u: &str) -> usize {
    if u == "mixed" { return crate::land::MIXED; }
    super::appr::BUILT_CLASSES.iter().position(|c| *c == u).unwrap_or_else(|| panic!("devplan: a use the kernel has not got ({u})"))
}
/// proforma.ts normalizeMix: legs under 3% dropped, the rest to one, four places; the street's stack when nothing is left.
pub fn normalize_mix(m: &JsMap<JsNum>) -> JsMap<JsNum> {
    let keys: Vec<&String> = m.0.iter().filter(|(_, v)| v.0 >= 0.03).map(|(k, _)| k).collect();
    let tot: f64 = keys.iter().map(|k| m.get(k).unwrap().0).sum();
    let mut out = JsMap::new();
    if keys.is_empty() || tot <= 0.0 { out.set("retail", JsNum(0.15)); out.set("office", JsNum(0.45)); out.set("multifamily", JsNum(0.40)); return out; }
    for k in keys { out.set(k, JsNum(fixed(m.get(k).unwrap().0 / tot, 4))); }
    out
}

/// proforma.ts gradesCostMult: five equal grades are that grade's multiplier; otherwise each part's at its hard-cost share.
pub fn grades_cost_mult(g: &BuildGrades) -> f64 {
    let v = [g.bones.0, g.roof.0, g.facade.0, g.mech.0, g.lobby.0];
    let k = |x: f64| 1.0 + 0.62 * (crate::land::value::clamp01(x) - 0.5);
    if v[0] == v[1] && v[1] == v[2] && v[2] == v[3] && v[3] == v[4] { return k(v[0]); }
    let mut a = 0.0;
    for (i, key) in ["bones", "roof", "facade", "mech", "lobby"].iter().enumerate() { a += T::get(T::GRADE_SHARE, key).unwrap_or(0.0) * k(v[i]); }
    a
}

/// What a plan is asked (planDevelopment's arguments, as the month's callers pass them).
pub struct Ask { pub use_: String, pub floors: f64, pub coverage: f64, pub cost_mult: Option<f64>, pub bts: Option<Bts>, pub land_basis: Option<f64>, pub lead_m: f64, pub ltc_wanted: Option<f64>, pub product: Option<String>, pub spec: f64, pub grades: Option<BuildGrades>,
    /// custom.mix (read for a "mixed" use: devMix("mixed", mix)) and custom.shell (the massing is a standing structure)
    pub mix: Option<JsMap<JsNum>>, pub shell: bool,
    /// what the player's desk asks beyond a firm's (None: the construction lender, gmp, shops where the street
    /// carries them, the plain block)
    pub player: Option<PlayerAsk> }
/// The player's own asks of planDevelopment: the desk chosen (`lender`, the construction lender's when it quotes
/// none), the contract, custom.groundRetail, custom.form.
#[derive(Clone, Debug, Default)]
pub struct PlayerAsk { pub lender: Option<String>, pub cost_plus: bool, pub ground_retail: Option<bool>, pub form: Option<(f64, f64)> }

/// WHEN A NEW BUILDING IS LET. `lease_up_tau_m` is how long the market takes to let a space, on average, so the space of a
/// large building is 95% let after three of them (e^-3 of it is empty). A building lets whole spaces: a shop of one space is
/// let when that one is, not three times later, and it may as well be a month as two years. So the building is taken as the
/// spaces a tenant of its use usually takes (`spaces`), each let on its own at that pace: the time until 95% of them are is
/// tau times `mean`, and half of all such buildings are there between tau times `lo` and tau times `hi`. The rent lost on
/// the way does not change with it: a space is empty for tau on average however many there are.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LetBy { pub spaces: f64, pub mean: f64, pub lo: f64, pub hi: f64 }
pub fn let_by(spaces: f64) -> LetBy {
    let n = crate::jsnum::max(1.0, round(spaces));
    // (past this many the last few spaces no longer show: the answer is the large building's)
    if !(n <= 400.0) { return LetBy { spaces: n, mean: 3.0, lo: 3.0, hi: 3.0 }; }
    let all = n as usize;
    let need = (0.95 * n - 1e-9).ceil() as usize;
    // the spaces go one at a time: with i left the next is let in tau / i
    let mean = (all - need + 1..=all).fold(0.0, |t, i| t + 1.0 / i as f64);
    // the chance that no more than the last few spaces are still empty at tau times t
    let done = |t: f64| {
        let empty = exp(-t);
        let mut term = crate::fmath::pow(1.0 - empty, n);
        let mut sum = term;
        for k in 0..all - need { term *= (all - k) as f64 / (k + 1) as f64 * empty / (1.0 - empty); sum += term; }
        sum
    };
    let at = |share: f64| {
        let (mut a, mut b) = (0.0, 12.0);
        for _ in 0..40 { let m = (a + b) / 2.0; if done(m) < share { a = m } else { b = m } }
        (a + b) / 2.0
    };
    LetBy { spaces: n, mean, lo: at(0.25), hi: at(0.75) }
}
/// The spaces of a building as planned, less what is signed for before it opens.
pub fn spaces_of(b: &lv::Built, market_share: f64) -> f64 {
    let plate = b.bldg_area * b.net / crate::jsnum::max(1.0, b.floors);
    b.mix.iter().filter(|(_, v)| *v > 0.0).fold(0.0, |t, (u, _)| t + lv::use_rentable_sf(b, u) / super::lots::market_norm_suite_sf(super::land::class_of(u), plate)) * market_share
}

/// dev.ts planDevelopment (lender undefined: the construction lender's desk).
pub fn plan_development(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str, a: &Ask) -> Option<Plan> {
    plan_site(s, p, &super::lots::resolve_rec(p, s, &mut super::lots::TownSnap::new(s, p), bbl)?, a)
}
/// plan_development on a site already resolved (one that would be assembled first, as it would stand).
fn plan_site(s: &GameState, p: &JsMap<ParcelRecord>, rec: &ParcelRecord, a: &Ask) -> Option<Plan> {
    let bbl = rec.bbl.as_str();
    if rec.lotArea.0 == 0.0 || rec.lotArea.0.is_nan() { return None; }
    if !a.floors.is_finite() || !a.coverage.is_finite() { return None; }
    let cost_mult = a.cost_mult.unwrap_or_else(|| {
        let ground = rec.siteAt.as_ref().and_then(|x| x.ground).map(|g| g.0).unwrap_or_else(|| super::lots::site_ground_mult(p, bbl));
        site_cost_mult(s, bbl, ground)
    });
    let e = &s.econ;
    let mk = super::land::market_kept(e).unwrap_or_else(|| panic!("devplan: the land market cannot be read here"));
    let kr = super::land::rec_of(rec, e).unwrap_or_else(|| panic!("devplan: a lot the land kernel will not take"));
    let bid = |gsf: f64| super::contractors::tender_ratio(s, bbl, gsf);
    // a mixed programme travels through devMix("mixed", custom): the custom split normalised, else the street's stack
    let mix = if a.use_ == "mixed" {
        let m = match &a.mix { Some(c) => normalize_mix(c), None => normalize_mix(&JsMap::new()) };
        let mut km = lv::Mix::empty();
        for (k, v) in m.0.iter() { km.set(class_ix(k), v.0); }
        Some(km)
    } else { None };
    let pa = a.player.clone().unwrap_or_default();
    let desk = Desk { mix, shell: a.shell, demo: super::value::wreck_cost(rec.bldgArea.0, e.costIdx.0), bid_of: Some(&bid),
        cost_plus: pa.cost_plus, ground_retail: pa.ground_retail, form: pa.form };
    // the chosen desk's quote, else the construction lender's
    let want = pa.lender.clone();
    // (every desk quotes, so a desk named is the desk that lends; any other name is the construction lender's)
    let lender: &'static str = want.as_deref().and_then(|w| super::devdesk::DESKS.iter().find(|d| d.0 == w)).map_or(T::CONSTRUCTION_LENDER, |d| d.0);
    let quote = |mix: &lv::Mix, pre_reserve: f64| -> lv::Quote {
        let mut m = JsMap::new();
        for (k, v) in mix.iter() { m.set(super::land::class_of(k), JsNum(v)); }
        let qs = super::devdesk::construction_quotes(s, &m, pre_reserve);
        let q = want.as_deref().and_then(|w| qs.iter().find(|q| q.lender == w)).or_else(|| qs.iter().find(|q| q.lender == T::CONSTRUCTION_LENDER)).unwrap();
        lv::Quote { rate_pct: q.rate_pct, ltc_max: q.ltc_max, points: q.points, open: q.open }
    };
    // built part by part: the spec is the grades' cost-weighted mean, and the hard cost is priced part by part
    let spec = a.grades.as_ref().map_or(a.spec, super::lots::spec_of_grades);
    let ext = Ext { quote: Some(&quote), bts: a.bts.clone(), ltc_wanted: a.ltc_wanted, spec: Some(spec), spec_k: a.grades.as_ref().map(grades_cost_mult) };
    // A product reads the trade area its anchor would pull from (tradeAreaDemand); an unknown key is no product
    let product = a.product.as_deref().and_then(crate::land::products::index_of).map(|i| {
        let pt = &crate::land::products::PRODUCTS[i];
        let draw = match pt.trade_radius_m {
            Some(r) if r != 0.0 && !pt.anchors.is_empty() => Some(rec.tradeDraw.as_ref().and_then(|t| t.get(&crate::fmt::number_to_string(r))).map(|v| v.0)
                .unwrap_or_else(|| super::lots::trade_area_demand(&mut super::lots::TownSnap::new(s, p), p, bbl, r))),
            _ => None,
        };
        (i, draw)
    });
    let sc = Scheme { use_: class_ix(&a.use_), floors: a.floors, coverage: a.coverage, envelope_far: lv::far_limit(&kr), product, cost_mult, lead_m: a.lead_m };
    let pf = land::pro_forma_ext(&kr, &Ctx::new(&mk), &sc, &desk, &ext)?;
    // the land basis: what was paid, else the owner's ask on dirt nobody holds, else the land's value
    let lp = super::value::LandPx::new(e, Some(&*mk));
    let land_basis = round(match a.land_basis {
        Some(v) => v,
        None => match s.holdings.get(bbl) {
            Some(h) => super::credit::cost_paid(h),
            None if rec.class == AssetClass::Land && !crate::state::firm_of(&s.rivals, bbl).is_some() => {
                let belief = match (e.landMkt, e.landBelief) { (Some(m), Some(b)) if m.0 != 0.0 && !m.0.is_nan() && b.0 != 0.0 && !b.0.is_nan() => b.0 / m.0, _ => 1.0 };
                lp.psf(rec) * belief * exp(0.15 * super::tenant::hash_normal(bbl)) * rec.lotArea.0
            }
            None => lp.value(rec),
        },
    });
    // (your own site is carried from today: through the months the city still takes to answer, then the building's)
    let carry_rate = if a.player.is_some() && a.lead_m > 0.0 { lv::land_carry_factor(a.lead_m + pf.months, &mk) } else { pf.land_carry_rate };
    let land_carry = round(land_basis * carry_rate);
    let project_cost = pf.cost_total + pf.interest_reserve;
    let basis_total = pf.non_land_basis + land_basis + land_carry;
    let yoc = if basis_total > 0.0 { (pf.stab_noi / (basis_total + pf.lease_up_forgone)) * 100.0 } else { 0.0 };
    let build_basis = max(0.0, pf.non_land_basis + pf.lease_up_forgone);
    let yoc_ex = if build_basis > 0.0 { (pf.stab_noi / build_basis) * 100.0 } else { 0.0 };
    let required = pf.exit_yield_pct * (1.0 + lv::DEV_MARGIN);
    let hurdle = yoc / max(1e-6, required);
    let (lease_share, load, loc_g, upkeep_cx) = super::land::scheme_upkeep_of(e, super::land::as_built(rec, &pf.built), pf.stab_noi, s.month.0);
    let upkeep = super::firmplans::Upkeep { lease_share, load, loc_g };
    let mut mix = JsMap::new();
    for (k, v) in pf.built.mix.iter() { mix.set(super::land::class_of(k), JsNum(v)); }
    let plan = Plan {
        sf: pf.gsf, net: pf.built.net, rentable: pf.rentable, floors: pf.floors, coverage: pf.coverage, mix, far: fixed(pf.gsf / rec.lotArea.0, 1), far_max: kr.frozen_far.unwrap_or_else(|| fixed(pf.coverage * crate::land::max_floors_for(&kr, pf.coverage, class_ix(&a.use_)), 1)),
        hard_cost: pf.hard_cost, soft_cost: pf.soft_cost, contingency: pf.contingency, demo: pf.demo, lease_up: pf.lease_up, lease_up_forgone: pf.lease_up_forgone,
        lease_up_tau_m: pf.lease_up_tau_m, market_share: pf.market_share, lease_up_covered: pf.lease_up_covered, cost_total: pf.cost_total, land_basis, land_carry, basis_total,
        stab_noi: pf.stab_noi, exit_yield: pf.exit_yield_pct, tax_yr1: pf.tax_yr1, market_cap: pf.exit_cap, cap_today: pf.exit_cap, tax_load_pct: pf.exit_yield_pct - pf.exit_cap,
        ltc: pf.ltc, ltc_max: pf.ltc_max, ltc_sized_by: pf.ltc_sized_by, commitment: pf.commitment, interest_reserve: pf.interest_reserve, rate_pct: pf.rate_pct,
        lender, points: pf.points, points_cost: pf.points_cost, equity: project_cost - pf.commitment, equity_at_close: round((project_cost - pf.commitment) * 0.55),
        months: pf.months, yield_on_cost: yoc, yield_on_cost_ex_land: yoc_ex, exit_cap: pf.exit_yield_pct, required_yield: required, hurdle_ratio: hurdle, spec: crate::jsnum::max(0.0, crate::jsnum::min(1.0, spec)), bts_share: pf.bts_share, upkeep, upkeep_cx, product, grades: a.grades.clone(),
        bid: super::contractors::tender_quote(s, bbl, pf.gsf).map(|(g, n, m, _)| (g, n, m)),
        built: Some(pf.built.clone()),
        market_noi: pf.market_stab_noi,
        bts_sf: pf.bts_sf,
        anchors: pf.anchors.clone(),
        noi_lines: pf.noi_lines, sized_value: pf.sized_value, let_at_takeout: pf.let_at_takeout, abate: pf.abate, site: pf.site.clone(), open_idx: pf.open_idx,
    };
    // `for (const k in plan) if (typeof v === "number" && !Number.isFinite(v)) return null`
    if plan.numbers().iter().any(|v| !v.is_finite()) { return None; }
    Some(plan)
}

/// dev.ts underwriteDevelopment: the plan at the site's cost draw, whether a desk funds it and whether it clears.
pub struct Underwriting { pub plan: Plan, pub clears: bool, pub financeable: bool, pub appetite: f64 }
pub fn underwrite_development(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str, use_: &str, floors: f64, coverage: f64, land_basis: Option<f64>, lead_m: f64, product: Option<&str>, spec: f64, ltc_wanted: Option<f64>) -> Option<Underwriting> {
    let rec = super::lots::resolve_rec(p, s, &mut super::lots::TownSnap::new(s, p), bbl)?;
    underwrite_site(s, p, &rec, use_, floors, coverage, land_basis, lead_m, product, spec, ltc_wanted)
}
/// underwrite_development on a site already resolved (as `plan_site`).
#[allow(clippy::too_many_arguments)]
pub(super) fn underwrite_site(s: &GameState, p: &JsMap<ParcelRecord>, rec: &ParcelRecord, use_: &str, floors: f64, coverage: f64, land_basis: Option<f64>, lead_m: f64, product: Option<&str>, spec: f64, ltc_wanted: Option<f64>) -> Option<Underwriting> {
    let bbl = rec.bbl.as_str();
    let ground = super::lots::site_ground_mult(p, bbl);
    let ask = Ask { use_: use_.into(), floors, coverage, cost_mult: Some(site_cost_mult(s, bbl, ground)), bts: None, land_basis, lead_m, ltc_wanted, product: product.map(String::from), spec, grades: None, mix: None, shell: false, player: None };
    let plan = plan_site(s, p, rec, &ask)?;
    let financeable = plan.ltc_max > 0.0 && plan.commitment > 0.0;
    let clears = financeable && plan.hurdle_ratio >= 1.0;
    let appetite = if clears { crate::jsnum::min(3.0, crate::fmath::pow(plan.hurdle_ratio, 1.2)) } else { 0.0 };
    Some(Underwriting { plan, clears, financeable, appetite })
}

// ---------------------------------------------------------------- build-to-suit

pub(crate) fn bts_term_y(y: Option<f64>) -> f64 { let t = round(match y { Some(v) if v.is_finite() => v, _ => 20.0 }); max(15.0, crate::jsnum::min(50.0, t)) }
/// dev.ts btsFitOut: (tiPsf, recovery).
fn bts_fit_out(use_: &str) -> (f64, &'static str) { (if use_ == "office" { 35.0 } else if use_ == "retail" { 24.0 } else { 8.0 }, if use_ == "office" { "base" } else { "nnn" }) }

/// dev.ts btsRentRead: (market, ceiling, need, sf) — what the shell needs to clear its hurdle against what the tenant would pay.
pub fn bts_rent_read(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str, use_: &str, floors: f64, coverage: f64, credit: f64, term_y: f64) -> Option<(f64, f64, f64, f64)> {
    let base = Ask { use_: use_.into(), floors, coverage, cost_mult: None, bts: None, land_basis: None, lead_m: 0.0, ltc_wanted: None, product: None, spec: 0.5, grades: None, mix: None, shell: false, player: None };
    let plan = plan_development(s, p, bbl, &base)?;
    let mut snap = super::lots::TownSnap::new(s, p);
    let rec = super::lots::resolve_rec(p, s, &mut snap, bbl)?;
    let mut built = rec.clone();
    built.class = AssetClass::from_js(use_).unwrap();
    let mut mx = JsMap::new(); mx.set(use_, JsNum(1.0)); built.mix = Some(mx);
    built.bldgArea = JsNum(plan.sf);
    built.floors = JsNum(plan.floors);
    let market = super::value::market_rent_psf_yr(&built, &s.econ, "good", None);
    if !(market > 0.0) { return None; }
    let sf = (plan.rentable * plan.mix.get(use_).map_or(1.0, |v| v.0)).floor();
    if sf <= 0.0 { return None; }
    let ceiling = market * (1.0 + 0.10);
    let (ti, _) = bts_fit_out(use_);
    let hurdle_at = |rent: f64| -> f64 {
        let ask = Ask { use_: use_.into(), floors, coverage, cost_mult: None, land_basis: None, lead_m: 0.0, ltc_wanted: None, product: None, spec: 0.5, grades: None, mix: None, shell: false, player: None,
            bts: Some(Bts { use_: class_ix(use_), credit, sf, rent_psf: rent, term_m: bts_term_y(Some(term_y)) * 12.0, ti_psf: ti }) };
        plan_development(s, p, bbl, &ask).map_or(0.0, |x| x.hurdle_ratio)
    };
    let (mut lo, mut hi) = (0.0, market * 4.0);
    if hurdle_at(hi) < 1.0 { return Some((market, ceiling, f64::INFINITY, sf)); }
    let mut i = 0;
    while i < 24 && hi - lo > 0.005 {
        let mid = (lo + hi) / 2.0;
        if hurdle_at(mid) >= 1.0 { hi = mid; } else { lo = mid; }
        i += 1;
    }
    Some((market, ceiling, (hi * 100.0).ceil() / 100.0, sf))
}

enum Minted { Bts(BtsCommitment), Walked(String, f64, f64) }
/// dev.ts mintBtsCommitment: a named tenant reads the shell's rent; it signs at the market (or what the shell needs) or walks.
fn mint_bts(s: &mut GameState, names: &mut super::draws::Names, p: &JsMap<ParcelRecord>, bbl: &str, use_: &str, floors: f64, coverage: f64, term_years: f64) -> Option<Minted> {
    let base = Ask { use_: use_.into(), floors, coverage, cost_mult: None, bts: None, land_basis: None, lead_m: 0.0, ltc_wanted: None, product: None, spec: 0.5, grades: None, mix: None, shell: false, player: None };
    let plan0 = plan_development(s, p, bbl, &base)?;
    let sf0 = (plan0.rentable * plan0.mix.get(use_).map_or(1.0, |v| v.0)).floor();
    let credit = if matches!(use_, "office" | "retail" | "industrial") && super::leasereads::credit_of_size(use_, sf0) == 2.0 { 2.0 } else { 1.0 };
    let ind = super::draws::town_trade(s, use_);
    let sector = super::draws::sector_of(ind);
    let name = names.pick_name(s, ind);
    let term_y = bts_term_y(Some(term_years));
    let (market, ceiling, need, sf) = bts_rent_read(s, p, bbl, use_, floors, coverage, credit, term_y)?;
    if need > ceiling { return Some(Minted::Walked(name, need, fixed(ceiling, 2))); }
    let (ti, recovery) = bts_fit_out(use_);
    let month = s.month.0;
    Some(Minted::Bts(BtsCommitment { name, sector: Sector::from_js(sector).unwrap(), ind: Some(JsNum(ind as f64)), credit: JsNum(credit), r#use: BuiltClass::from_js(use_).unwrap(), sf: JsNum(sf),
        rentPsf: JsNum(fixed(max(market, need), 2)), termM: JsNum(term_y * 12.0), tiPsf: JsNum(ti), recovery: BtsCommitmentRecovery::from_js(recovery).unwrap(), signedM: JsNum(month),
        bumpPct: Some(JsNum(if credit == 2.0 { 2.0 } else { 2.5 })), floors: Some(JsNum(floors)), coverage: Some(JsNum(coverage)), startByM: Some(JsNum(start_by(s, bbl))) }))
}
/// How long the city takes over the plans of a new building, for every builder (tables.rs PLAN_LEAD_M, the same for each use).
pub fn approvals_m() -> f64 { T::get(T::PLAN_LEAD_M, "office").unwrap() }
/// A tenant that signs for a building waits a year past the day ground may break: it knows the city has to answer first.
fn start_by(s: &GameState, bbl: &str) -> f64 {
    let answer = s.holdings.get(bbl).and_then(|h| h.plansM).map_or(s.month.0 + approvals_m(), |m| m.0);
    max(s.month.0, answer) + 12.0
}
pub(crate) fn drop_bts_prospect(s: &mut GameState, bbl: &str) {
    let Some(m) = s.btsProspects.as_mut() else { return };
    if m.get(bbl).is_none() { return; }
    m.remove(bbl);
    if m.is_empty() { s.btsProspects = None; }
}
fn deal_news(s: &mut GameState, text: String) {
    let q = s.month;
    s.news.insert(0, NewsItem { q, kind: NewsItemKind::from_js("deal").unwrap(), text, bbl: None, why: None, lease: None });
}

/// dev.ts tickBuildToSuit: prospects that never broke ground walk; listed sites draw tenants on a schedule, who sign or walk.
pub fn tick_build_to_suit(s: &mut GameState) {
    super::lots::with_parcels(|p| {
        let month = s.month.0;
        let entries: Vec<(String, BtsCommitment)> = s.btsProspects.as_ref().map_or(vec![], |m| m.0.iter().map(|(k, v)| (k.clone(), v.clone())).collect());
        for (bbl, bts) in entries {
            let gone = s.holdings.get(&bbl).is_none() || s.merged.as_ref().is_some_and(|m| m.get(&bbl).is_some()) || s.groundLeases.as_ref().is_some_and(|g| g.get(&bbl).is_some());
            if gone { drop_bts_prospect(s, &bbl); continue; }
            if let Some(by) = bts.startByM.filter(|b| month > b.0) {
                drop_bts_prospect(s, &bbl);
                let addr = { let mut snap = super::lots::TownSnap::new(s, p); super::lots::resolve_rec(p, s, &mut snap, &bbl).map_or(bbl.clone(), |r| r.address) };
                deal_news(s, format!("{} walked from the build-to-suit at {addr}: construction did not start by {}. The project is back to spec.", bts.name, super::econ::month_label(by.0)));
            }
        }
        let answered: Vec<String> = s.holdings.0.iter().filter(|(b, h)| h.plansM.is_some_and(|m| m.0 == month) && s.developments.get(b).is_none()).map(|(b, _)| b.clone()).collect();
        for b in answered {
            let addr = { let mut snap = super::lots::TownSnap::new(s, p); super::lots::resolve_rec(p, s, &mut snap, &b).map_or(b.clone(), |r| r.address) };
            let q = s.month;
            let closed = s.holdings.get(&b).and_then(|h| crate::actions::dev::fund_starts_by(s, h)).is_some_and(|end| month > end);
            s.news.insert(0, NewsItem { q, kind: NewsItemKind::from_js("deal").unwrap(), text: format!("Plans approved · {addr}. {}", if closed { "Your fund's buying years are over and it cannot start a job." } else { "You can break ground now." }), bbl: Some(b), why: None, lease: None });
        }
        let mut names = super::draws::Names::default();
        let keys: Vec<String> = s.holdings.0.iter().map(|(k, _)| k.clone()).collect();
        for key in keys {
            let h = s.holdings.get(&key).unwrap();
            let Some(offer) = h.btsOffer.clone() else { continue };
            let bbl = h.bbl.clone();
            let rec = { let mut snap = super::lots::TownSnap::new(s, p); super::lots::resolve_rec(p, s, &mut snap, &bbl) };
            let blocked = match &rec {
                None => true,
                Some(r) => r.class != AssetClass::Land || r.bldgArea.0 > 0.0 || s.developments.get(&bbl).is_some() || s.merged.as_ref().is_some_and(|m| m.get(&bbl).is_some())
                    || h.sale.is_some() || h.groundOffer.is_some() || s.groundLeases.as_ref().is_some_and(|g| g.get(&bbl).is_some())
                    || s.btsProspects.as_ref().is_some_and(|m| m.get(&bbl).is_some()) || s.built.get(&bbl).is_some_and(|b| b.bldgArea.0 > 0.0),
            };
            if blocked { s.holdings.get_mut(&key).unwrap().btsOffer = None; continue; }
            let rec = rec.unwrap();
            let use_ = offer.r#use.as_str();
            let ask = Ask { use_: use_.into(), floors: offer.floors.0, coverage: offer.coverage.0, cost_mult: None, bts: None, land_basis: None, lead_m: 0.0, ltc_wanted: None, product: None, spec: 0.5, grades: None, mix: None, shell: false, player: None };
            let Some(plan) = plan_development(s, p, &bbl, &ask) else { s.holdings.get_mut(&key).unwrap().btsOffer = None; continue };
            // the resolved record's score already carries its block's drift (lots.rs resolve_rec): moving it again counted a
            // rising corner's gain, or a falling one's loss, twice
            let demand = rec.demandScore.0 / 100.0;
            let size_hard = max(0.55, crate::jsnum::min(2.4, plan.sf / 90_000.0));
            let phase_hit = max(0.45, crate::jsnum::min(1.1, exp(30.0 * super::market::payroll_growth12(&s.econ))));
            let pr = crate::jsnum::min(0.09, (0.004 + 0.045 * demand) * phase_hit / size_hard);
            let acc0 = offer.lookAcc.map_or_else(|| super::demand::hash01(&format!("{}:bts:{bbl}", crate::fmt::number_to_string(s.seed.0))), |v| v.0);
            let mut acc = acc0 + pr;
            if acc < 1.0 { s.holdings.get_mut(&key).unwrap().btsOffer.as_mut().unwrap().lookAcc = Some(JsNum(acc)); continue; }
            acc -= 1.0;
            s.holdings.get_mut(&key).unwrap().btsOffer.as_mut().unwrap().lookAcc = Some(JsNum(acc));
            let Some(met) = mint_bts(s, &mut names, p, &bbl, use_, offer.floors.0, offer.coverage.0, bts_term_y(offer.termY.map(|v| v.0))) else { continue };
            match met {
                Minted::Walked(name, need, ceiling) => {
                    s.holdings.get_mut(&key).unwrap().btsOffer.as_mut().unwrap().lastWalk = Some(HoldingBtsOfferLastWalk { m: JsNum(month), name: name.clone(), needPsf: JsNum(need), ceilingPsf: JsNum(ceiling) });
                    let need_s = if need.is_finite() { format!("${}/sf", crate::fmt::to_fixed(need, 2)) } else { "more rent than any tenant pays".into() };
                    deal_news(s, format!("{name} passed on the build-to-suit at {}. The building needs {need_s} to justify construction; they will pay at most ${}/sf for new {use_} here. It stays listed.",
                        rec.address, crate::fmt::to_fixed(ceiling, 2)));
                }
                Minted::Bts(bts) => {
                    s.holdings.get_mut(&key).unwrap().btsOffer = None;
                    s.btsProspects.get_or_insert_with(JsMap::new).set(&bbl, bts.clone());
                    let waited = max(1.0, month - offer.sinceM.0);
                    let when = if waited >= 24.0 { format!("{} years", crate::fmt::number_to_string(round(waited / 12.0))) } else { format!("{} month{}", crate::fmt::number_to_string(waited), if waited == 1.0 { "" } else { "s" }) };
                    deal_news(s, format!("Build-to-suit signed · {} · {} sf of {} at {} for {} years from delivery at ${}/sf, {}% a year (credit {}), after {when} listed. Start the {}-story shell by {} or they walk. You can also decline and build it for any tenant.",
                        bts.name, crate::fmt::to_locale_string(round(bts.sf.0)), T::get(T::USE_WORD, bts.r#use.as_str()).unwrap_or(bts.r#use.as_str()), rec.address, crate::fmt::number_to_string(round(bts.termM.0 / 12.0)), crate::fmt::to_fixed(bts.rentPsf.0, 2),
                        crate::fmt::number_to_string(bts.bumpPct.unwrap().0), if bts.credit.0 == 2.0 { "strong" } else { "solid" }, crate::fmt::number_to_string(offer.floors.0), super::econ::month_label(bts.startByM.unwrap().0)));
                }
            }
        }
    });
}

/// What a conversion's hard cost runs to against building the same flats new: 0.73 in Washington (2024, $200 a foot against
/// $275; George Mason University), 0.64 in Manhattan (2024, $300-400 against $500-600; Commercial Observer), about 0.70
/// (Gensler), 0.70-0.85 (Ware Malcomb, 2026) [S]. Buildings that need a new facade or a seismic frame reach 1.0 (HR&A for San
/// Francisco, 2023). It was 0.58, with no source.
pub(super) const REUSE_HARD: f64 = 0.72;
/// dev.ts planReuseAt: the conversion of the standing shell to `target` (reuseMixFor), priced on the ground-up desk with
/// the shell kept, then cut to what a conversion replaces (interiors, risers, services, life safety), with the shell's
/// value as the opportunity cost carried through a shorter schedule.
pub fn plan_reuse_at(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str, opportunity: f64, target: &str, custom_mix: Option<&JsMap<JsNum>>) -> Option<Plan> {
    let mut snap = super::lots::TownSnap::new(s, p);
    let rec = super::lots::resolve_rec(p, s, &mut snap, bbl)?;
    if rec.bldgArea.0 == 0.0 || rec.bldgArea.0.is_nan() { return None; }
    let coverage = crate::jsnum::max(0.08, crate::jsnum::min(0.9, rec.bldgArea.0 / crate::jsnum::max(1.0, rec.lotArea.0 * rec.floors.0)));
    // reuseMixFor: the caller's split, else the target's
    let mut mix = JsMap::new();
    if let Some(c) = custom_mix { mix = c.clone(); }
    else if target == "multifamily" { mix.set("multifamily", JsNum(0.95)); mix.set("retail", JsNum(0.05)); }
    else { mix.set("multifamily", JsNum(0.70)); mix.set("office", JsNum(0.20)); mix.set("retail", JsNum(0.10)); }
    let ask = Ask { use_: "mixed".into(), floors: rec.floors.0, coverage, cost_mult: None, bts: None, land_basis: Some(opportunity), lead_m: 0.0, ltc_wanted: None,
        product: None, spec: 0.5, grades: None, mix: Some(mix), shell: true, player: None };
    let base = plan_development(s, p, bbl, &ask)?;
    let hard_cost = round(base.hard_cost * REUSE_HARD);
    let soft_cost = round(base.soft_cost * 0.70);
    let demo = round(base.demo * 0.30);
    let contingency = round((hard_cost + soft_cost) * T::CONTINGENCY);
    let cost_total = hard_cost + soft_cost + demo + contingency + base.lease_up;
    let scale = cost_total / crate::jsnum::max(1.0, base.cost_total);
    let commitment = round(base.commitment * scale);
    let interest_reserve = round(base.interest_reserve * scale);
    let points_cost = round(base.points_cost * scale);
    let equity = crate::jsnum::max(0.0, cost_total + interest_reserve - commitment);
    let months = crate::jsnum::max(9.0, round(base.months * 0.70));
    let mk = super::land::market_kept(&s.econ)?;
    let land_carry = round(opportunity * lv::land_carry_factor(months, &mk));
    let basis_total = opportunity + land_carry + cost_total + interest_reserve + points_cost;
    let yoc = base.stab_noi / crate::jsnum::max(1.0, basis_total + base.lease_up_forgone) * 100.0;
    let build = cost_total + interest_reserve + points_cost + base.lease_up_forgone;
    let yoc_ex = if build > 0.0 { base.stab_noi / build * 100.0 } else { 0.0 };
    let required = base.exit_yield * (1.0 + lv::DEV_MARGIN);
    let hurdle = yoc / crate::jsnum::max(1e-6, required);
    Some(Plan { hard_cost, soft_cost, demo, contingency, cost_total, commitment, interest_reserve, points_cost, equity, equity_at_close: round(equity * 0.55),
        land_carry, basis_total, yield_on_cost: yoc, yield_on_cost_ex_land: yoc_ex, required_yield: required, hurdle_ratio: hurdle, months, ..base })
}

/// proforma.ts useLinesOf and yourStudy.ts usesOf: the plan's uses (BUILT_CLASSES' order) with feet, as (use, rentable
/// feet, operating cost $/yr at today's indices and the scheme's location, the share of it recovered). `rec` is the lot
/// the plan was drawn on.
pub fn use_lines(rec: &ParcelRecord, e: &Econ, plan: &Plan) -> Vec<(&'static str, f64, f64, f64)> {
    let Some(b) = plan.built.as_ref() else { return Vec::new() };
    let built = super::land::as_built(rec, b);
    let mut out = Vec::new();
    for u in ["office", "retail", "multifamily", "industrial"] {
        if !(b.mix.get(class_ix(u)).unwrap_or(0.0) > 0.0) { continue; }
        let sf = super::lots::use_rentable_sf(&built, u);
        if !(sf > 0.0) { continue; }
        let opex = sf * super::value::opex_psf(u, e) * super::value::loc_opex_mult(&built, e, u);
        out.push((u, sf, opex, crate::month::tables::RECOVERY_RATE.iter().find(|x| x.0 == u).map_or(0.0, |x| x.1)));
    }
    out
}
