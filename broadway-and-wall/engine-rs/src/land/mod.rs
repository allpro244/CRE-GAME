//! Phase 1 of RUST_PORT_PLAN.md: the land price (`landPsfNow`, value.ts),
//! everything under it, as one pure function of the lots and the market.
//!
//! readLand -> residualCoreOf -> developmentProForma, as the TypeScript does,
//! without its memos (each is pure, MEMO_CHECK proves it, so computing afresh
//! gives the same numbers). Only what the price reads is computed: the
//! scheme's `all`, `picks` and upkeep are left out because no price reads them.

pub mod lot;
pub mod market;
pub mod products;
pub mod value;

use lot::LotReads;
use market::*;
use products::{Product, PRODUCTS, GROCERY};
use value::*;
use crate::jsnum::{fixed, max, min, round};

/// The pro forma's lines the residual reads.
pub struct ProForma {
    pub stab_noi: f64,
    /// the market part's stabilised NOI on the underwritten rents (noiLines' noi): what a signed lease's income is
    /// counted beyond
    pub market_stab_noi: f64,
    /// a product's anchor leases (none on a plain scheme)
    pub anchors: Vec<AnchorLease>,
    pub exit_yield_pct: f64,
    pub non_land_basis: f64,
    pub lease_up_forgone: f64,
    pub land_carry_rate: f64,
    /// The building and its schedule (what a scheme's working reports, value.ts ResidualScheme).
    pub gsf: f64,
    pub floors: f64,
    pub coverage: f64,
    pub months: f64,
    pub exit_cap: f64,
    pub built: Built,
    /// The budget's lines (the desk's plan reads them: dev.ts planDevelopment, planReuseAt).
    pub hard_cost: f64,
    pub soft_cost: f64,
    pub demo: f64,
    pub lease_up: f64,
    pub cost_total: f64,
    pub commitment: f64,
    pub interest_reserve: f64,
    pub points_cost: f64,
    /// The lines the desk's plan reads beyond the residual's (dev.ts planDevelopment).
    pub rentable: f64,
    pub contingency: f64,
    pub anchor_cost: f64,
    pub ltc: f64,
    pub ltc_max: f64,
    /// what sized the advance: 0 cost, 1 value, 2 takeout, 3 lease
    pub ltc_sized_by: u8,
    pub rate_pct: f64,
    pub points: f64,
    pub market_share: f64,
    pub lease_up_covered: f64,
    pub lease_up_tau_m: f64,
    pub tax_yr1: f64,
    pub bts_share: f64,
    /// the build-to-suit as the scheme takes it (its feet held to the use's share)
    pub bts_sf: Option<f64>,
    /// the market part's stack, line by line (ProForma.noiLines: rentable, gpr, vacancy, recovered, egi, opex, mgmt, noi)
    pub noi_lines: [f64; 8],
    /// what the value test sized the advance on (LtcSizedBy.value), and the share let at the takeout (LtcSizedBy.letShare)
    pub sized_value: f64, pub let_at_takeout: f64,
    /// the abatement in force (ProForma.abate): (pct, years)
    pub abate: Option<(f64, f64)>,
    /// a product's site plan (ProForma.product.site)
    pub site: Option<products::Site>,
    /// the opening condition index the rents are read at (proforma.ts openIdx)
    pub open_idx: f64,
}

/// A build-to-suit lease a scheme is drawn around (BtsCommitment, as developmentProForma reads it).
/// A product's anchor lease as the pro forma signs it (proforma.ts `anchors`: unnamed until the close names it).
#[derive(Clone, Debug)]
pub struct AnchorLease { pub label: &'static str, pub sf: f64, pub rent_psf: f64, pub credit: f64, pub ti_psf: f64, pub term_m: f64, pub bump_pct: f64 }

#[derive(Clone, Debug)]
pub struct Bts { pub use_: usize, pub credit: f64, pub sf: f64, pub rent_psf: f64, pub term_m: f64, pub ti_psf: f64 }
/// What the desk's own plan asks beyond `Desk` (ProFormaInput.quote, custom.bts, ltcWanted).
#[derive(Default)]
pub struct Ext<'a> {
    /// the construction desk's quote on the programme and its pre-reserve cost (the market's when absent)
    pub quote: Option<&'a dyn Fn(&Mix, f64) -> Quote>,
    pub bts: Option<Bts>,
    /// the building's spec (proforma.ts `o.spec`; the market's 0.5 when absent)
    pub spec: Option<f64>,
    /// a building built part by part: its hard cost's multiplier (proforma.ts gradesCostMult), in place of the spec's
    pub spec_k: Option<f64>,
    pub ltc_wanted: Option<f64>,
}

/// A mixed programme's use (DevUse "mixed"): no class's coverage or height cap.
pub const MIXED: usize = 4;

/// What the desk asks of a scheme beyond the residual's (ProFormaInput.custom, asIfVacant):
/// its own programme, a shell that already stands, the building to clear, and its own tender.
#[derive(Default)]
pub struct Desk<'a> {
    /// devMix(use, custom.mix), normalised (with `use_` MIXED)
    pub mix: Option<Mix>,
    /// custom.shell: the massing is a structure already standing
    pub shell: bool,
    /// wreckCost of the building on the lot (0 as if vacant)
    pub demo: f64,
    /// custom.bidOf: this job's bid against the index for its gross feet (tenderQuote's ratio)
    pub bid_of: Option<&'a dyn Fn(f64) -> Option<f64>>,
    /// contract "costplus": the trade carries no GMP premium (CONTRACT_PREMIUM); gmp when false
    pub cost_plus: bool,
    /// custom.groundRetail: None "auto" (shops where the street carries them), Some(true) "on", Some(false) "off"
    pub ground_retail: Option<bool>,
    /// custom.form: a chosen building form's (floor area kept, facade per sf) against the plain block
    pub form: Option<(f64, f64)>,
}

/// What the residual asks of a scheme (ProFormaInput as residualCoreOf sets it).
#[derive(Clone, Debug)]
pub struct Scheme {
    pub use_: usize,
    pub floors: f64,
    pub coverage: f64,
    pub envelope_far: f64,
    /// a product and its trade draw
    pub product: Option<(usize, Option<f64>)>,
    pub cost_mult: f64,
    pub lead_m: f64,
}

/// What the market reads once per call: the underwriter's rents. A lot is worth what a building begun on it this month leaves for
/// the ground, whoever builds it.
pub struct Ctx<'a> {
    pub m: &'a Market,
    pub own: Rents,
    pub uw: Rents,
    /// made by `new`, at today's rents: a residual on it is the market's own, and is kept (`Found`)
    pub plain: bool,
}

impl<'a> Ctx<'a> {
    pub fn new(m: &'a Market) -> Ctx<'a> { Ctx { m, own: Rents::of(m), uw: underwriting_rents(m, 1.0), plain: true } }
}

/// groundFloorValuePsfOf (proforma.ts)
fn ground_floor_value_psf(l: &LotReads, u: usize) -> f64 {
    let m = l.m;
    // (the climb is the pro forma's own, at the address: the floor's shape is not known yet)
    let place = l.loc_rent(u);
    let climb = m.rentClimb.as_ref().and_then(|c| c.get(u)).map_or(1.0, |c| climb_mult(c.by, c.at, place));
    let rent = at(&m.effRentIdx, u).or(m.rentIdx.get(u).copied()).unwrap_or(0.0) * place * climb;
    let fwd = l.supply(u).forward_vacancy(0.0, (BUILD_MONTHS[u][0] + BUILD_MONTHS[u][1]) / 2.0);
    let noi = rent * (1.0 - max(fwd, l.turning(u)));
    let cap = max(0.5, m.capRate.get(u).copied().unwrap_or(7.0)) / 100.0;
    let stk = at(&m.stock, u).unwrap_or(0.0);
    let tau = if stk != 0.0 && !stk.is_nan() { l.letting(u).lease_up_months(0.0, 0.0, fwd) } else { 0.0 };
    if noi > 0.0 { max(0.0, noi * (1.0 / cap - tau / 12.0)) } else { 0.0 }
}

fn ground_floor_residual_psf(l: &LotReads, u: usize, floors: f64, plate: f64) -> f64 {
    let cost = HARD_COST_PSF[u] * construction_type_mult(u, floors) * l.size_cost(u, plate) * l.m.costIdx * (1.0 + SOFT_COST) * (1.0 + CONTINGENCY);
    l.ground_floor(u) / (1.0 + DEV_MARGIN) - cost
}

fn rest_of_mix(mix: &Mix, share: f64) -> Mix {
    let mut out = Mix::empty();
    out.set(RETAIL, fixed(share, 4));
    let rest = 1.0 - share;
    let mut tot = 0.0;
    for (k, v) in mix.iter() { if k != RETAIL { tot += v; } }
    if tot == 0.0 || tot.is_nan() { tot = 1.0; }
    for (k, v) in mix.iter() { if k != RETAIL { out.set(k, fixed((v / tot) * rest, 4)); } }
    out
}

fn max_retail_share(floors: f64) -> f64 { if floors > 0.0 { min(1.0, RETAIL_FLOORS_MAX / floors) } else { 1.0 } }

fn with_street_retail(mix: Mix, floors: f64, plate: f64, l: &LotReads, force: bool) -> Mix {
    let lead = dominant_of(&mix);
    if lead != OFFICE && lead != MULTIFAMILY { return mix; }
    if mix.get(RETAIL).unwrap_or(0.0) > 0.0 { return mix; }
    if floors < 2.0 { return mix; }
    let share = min(max_retail_share(floors), 1.25 / floors);
    // the owner's call (DevDraft.groundRetail "on"): shops whatever the street says
    if force { return rest_of_mix(&mix, share); }
    let alt = if lead == OFFICE { 0.0 } else { ground_floor_residual_psf(l, lead, floors, plate) };
    if !(ground_floor_residual_psf(l, RETAIL, floors, plate) > alt) { return mix; }
    rest_of_mix(&mix, share)
}

/// dev.ts tickCityGrowth's delivery programme: capRetail(withStreetRetail(mix)) (the city's ground floor too).
pub fn street_programme(mix: Mix, floors: f64, plate: f64, r: &Rec, m: &Market) -> Mix { cap_retail(with_street_retail(mix, floors, plate, &LotReads::new(m, r.loc(), r.filed_own, 0.5), false), floors) }

fn cap_retail(mix: Mix, floors: f64) -> Mix {
    let share = mix.get(RETAIL).unwrap_or(0.0);
    if share <= 0.0 || floors <= 0.0 { return mix; }
    let max_share = max_retail_share(floors);
    if share <= max_share { return mix; }
    let mut rest = 0.0;
    for (k, v) in mix.iter() { if k != RETAIL { rest += v; } }
    if rest <= 0.0 { return Mix::one(RETAIL); }
    let mut out = Mix::empty();
    out.set(RETAIL, fixed(max_share, 4));
    let scale = (1.0 - max_share) / rest;
    for (k, v) in mix.iter() { if k != RETAIL { out.set(k, fixed(v * scale, 4)); } }
    out
}

/// maxFloorsFor (proforma.ts)
pub fn max_floors_for(r: &Rec, coverage: f64, u: usize) -> f64 {
    let kept = max(1.0, (far_limit(r) / max(0.08, coverage)).ceil());
    let plate = r.lot_area * max(0.08, coverage);
    let physical = max(1.0, min(kept, physical_max_floors(plate, r.lot_front, r.lot_depth)));
    match u { RETAIL => min(physical, RETAIL_FLOORS_MAX), INDUSTRIAL => min(physical, INDUSTRIAL_FLOORS_MAX), _ => physical }
}

/// developmentProFormaOf (proforma.ts), as the land residual asks it: gmp,
/// spec 0.5, lean, as if vacant, no build-to-suit, no form, no bid.
pub fn pro_forma(r: &Rec, cx: &Ctx, o: &Scheme) -> Option<ProForma> { pro_forma_on(&LotReads::new(cx.m, r.loc(), r.filed_own, 0.5), r, cx, o) }
/// `pro_forma`, one of many on the lot: `l` is what they read alike.
fn pro_forma_on(l: &LotReads, r: &Rec, cx: &Ctx, o: &Scheme) -> Option<ProForma> { if o.product.is_none() { pro_forma_plain(l, r, cx, o) } else { pro_forma_full(l, r, cx, o, &Desk::default(), &Ext::default()) } }
/// `pro_forma_full` of a scheme with no product and nothing asked of it: the same lines, built with what it can't have left
/// out. Most schemes are such, some 40 a lot.
fn pro_forma_plain(l: &LotReads, r: &Rec, cx: &Ctx, o: &Scheme) -> Option<ProForma> { pro_forma_in(l, r, cx, &plain(o), &Desk::default(), &Ext::default()) }
/// ...and only the five numbers a height is judged by.
#[inline(never)]
fn plain_bid(l: &LotReads, r: &Rec, cx: &Ctx, o: &Scheme) -> Option<Bid> { pro_forma_in(l, r, cx, &plain(o), &Desk::default(), &Ext::default()).map(|pf| Bid::of(&pf)) }
#[inline(always)]
fn plain(o: &Scheme) -> Scheme { debug_assert!(o.product.is_none()); Scheme { product: None, ..*o } }
/// What a lot's residual reads of a scheme's pro forma.
#[derive(Clone, Copy)]
struct Bid { stab_noi: f64, exit_yield_pct: f64, non_land_basis: f64, lease_up_forgone: f64, land_carry_rate: f64 }
impl Bid {
    #[inline(always)]
    fn of(pf: &ProForma) -> Bid { Bid { stab_noi: pf.stab_noi, exit_yield_pct: pf.exit_yield_pct, non_land_basis: pf.non_land_basis, lease_up_forgone: pf.lease_up_forgone, land_carry_rate: pf.land_carry_rate } }
}

/// developmentProFormaOf (proforma.ts) with the desk's own asks (`Desk`): gmp, spec 0.5, no
/// build-to-suit, no form.
pub fn pro_forma_desk(r: &Rec, cx: &Ctx, o: &Scheme, d: &Desk) -> Option<ProForma> { pro_forma_ext(r, cx, o, d, &Ext::default()) }

/// `pro_forma_desk` with the plan's own asks (`Ext`): a named desk's quote, a build-to-suit, a wanted advance.
pub fn pro_forma_ext(r: &Rec, cx: &Ctx, o: &Scheme, d: &Desk, x: &Ext) -> Option<ProForma> { pro_forma_full(&LotReads::new(cx.m, r.loc(), r.filed_own, x.spec.unwrap_or(0.5)), r, cx, o, d, x) }
/// `l`: the lot's own reads, at `x`'s spec.
fn pro_forma_full(l: &LotReads, r: &Rec, cx: &Ctx, o: &Scheme, d: &Desk, x: &Ext) -> Option<ProForma> { pro_forma_in(l, r, cx, o, d, x) }
#[inline(always)]
fn pro_forma_in(l: &LotReads, r: &Rec, cx: &Ctx, o: &Scheme, d: &Desk, x: &Ext) -> Option<ProForma> {
    let m = cx.m;
    if r.lot_area == 0.0 || r.lot_area.is_nan() { return None; }
    let spec = x.spec.unwrap_or(0.5);
    if !o.floors.is_finite() || !o.coverage.is_finite() || !spec.is_finite() { return None; }
    let prod: Option<&Product> = o.product.map(|(i, _)| &PRODUCTS[i]);
    if let Some(p) = prod { if p.key == "grocery" || p.use_ != o.use_ { return None; } }
    let site = match prod { Some(p) => Some(products::layout(p, r.lot_area, Some(o.coverage))?), None => None };
    let raw = match (prod, &d.mix) { (Some(p), _) => Mix::one(p.use_), (None, Some(x)) => x.clone(), (None, None) => Mix::one(o.use_) };
    let cov = match &site {
        Some(s) => s.coverage,
        None if d.shell => max(0.08, min(0.9, o.coverage)),
        // (maxCoverageFor: a mixed programme's is the tightest of its uses')
        None => max(MIN_COVERAGE, min(if o.use_ == MIXED { raw.iter().filter(|(_, v)| *v > 0.0).fold(1.0, |c, (k, _)| min(c, MAX_COVERAGE[k])) } else { min(1.0, MAX_COVERAGE[o.use_]) }, o.coverage)),
    };
    let retail_only = raw.iter().all(|(k, v)| k == RETAIL || v == 0.0 || v.is_nan());
    let fl = if site.is_some() { 1.0 } else { max(1.0, min(round(o.floors), max_floors_for(r, cov, if retail_only { RETAIL } else { o.use_ }))) };
    // (a product's form is its site plan: no form, no facade multiplier)
    let (form_kept, form_skin) = match (&d.form, &site) {
        (Some((kept, skin)), None) => (max(0.05, min(1.0, *kept)), max(0.8, min(3.0, *skin))),
        _ => (1.0, 1.0),
    };
    let plate = r.lot_area * cov * form_kept;
    let envelope = r.lot_area * o.envelope_far;
    if let Some(s) = &site { if s.gsf > envelope + 1.0 { return None; } }
    let gsf = match &site { Some(s) => s.gsf, None => round(min(r.lot_area * cov * fl * form_kept, envelope) / 100.0) * 100.0 };
    let mix = if prod.is_some() { raw } else {
        match d.ground_retail { Some(false) => cap_retail(raw, fl), on => cap_retail(with_street_retail(raw, fl, plate, l, on == Some(true)), fl) }
    };
    let net = if d.shell || prod.is_some() { rentable_ratio(plate, fl) } else { new_rentable_share(plate, fl, &mix, m.tierCtx.as_ref().is_some_and(|t| t.month >= 1.0)) };
    let rentable = round((gsf * net) / 100.0) * 100.0;
    if rentable < 2000.0 { return None; }
    let pre_let = match prod { Some(p) => max(0.0, min(1.0, products::anchor_share(p))), None => 0.0 };
    // `prod?.anchors.length ? undefined : custom?.bts`, held to the use's share of the building
    let bts = match (&x.bts, prod) {
        (Some(b), p) if p.is_none_or(|p| p.anchors.is_empty()) && b.use_ != MULTIFAMILY && mix.get(b.use_).is_some() && b.sf > 0.0 =>
            Some(Bts { sf: min(rentable * mix.get(b.use_).unwrap_or(0.0), b.sf), ..b.clone() }),
        _ => None,
    };
    let bts_share = match &bts { Some(b) => max(0.0, min(1.0, b.sf / max(1.0, rentable))), None => pre_let };

    let spec_k = x.spec_k.unwrap_or_else(|| 1.0 + 0.62 * (clamp01(spec) - 0.5));
    let bid_k = match d.bid_of.and_then(|f| f(gsf)) { Some(b) => b, None => l.tender_ratio(gsf) };
    let cost_mult = o.cost_mult;
    let hard_cost = match (&site, prod) {
        (Some(s), Some(p)) => round(products::hard_cost_base(p, s) * m.costIdx * bid_k * (1.0 + if d.cost_plus { 0.0 } else { CONTRACT_PREMIUM_GMP }) * spec_k * cost_mult),
        // (a shape's narrower floors are in `form_skin` already: the width is the block's before the form cuts it)
        _ => round(gsf * (over_mix(&mix, |u| use_cost_sized(u, fl, l.size_cost(u, r.lot_area * cov), gsf)) + slender_steel_psf(plate, fl, r.lot_front, r.lot_depth)) * m.costIdx * bid_k
            * (1.0 + if d.cost_plus { 0.0 } else { CONTRACT_PREMIUM_GMP }) * spec_k * cost_mult * (1.0 + EXTERIOR_CLOSURE_SHARE * (form_skin - 1.0))),
    };
    let soft_cost = round(hard_cost * SOFT_COST);
    let demo = d.demo;
    let contingency = round((hard_cost + soft_cost) * CONTINGENCY);

    let draw = match (prod, o.product) { (Some(p), Some((_, d))) if p.trade_radius_m.is_some_and(|x| x != 0.0) && !p.anchors.is_empty() => d, _ => None };
    let built = Built {
        class: dominant_of(&mix), mix: mix.clone(), bldg_area: gsf, floors: fl, build_spec: spec,
        product: match prod { Some(_) => o.product.map(|(i, _)| i), None => r.product },
        retail_draw: match draw { Some(d) => Some(d), None => r.retail_draw },
        demand: r.demand, year_built: r.year_built, lot_front: r.lot_front, lot_depth: r.lot_depth, net,
    };
    // (a product draws its own trade to the lot)
    let drawn = draw.map(|_| LotReads::new(m, built.loc(), r.filed_own, spec));
    let lb = drawn.as_ref().unwrap_or(l);

    let open_sf = rentable;
    let ti_psf = match prod { Some(p) => p.ti_psf, None => 0.0 };
    let legs = lb.legs(&built);
    let rent_psf0 = rent_of_legs(&built, lb, &legs, &cx.uw);
    let lc_psf = match prod {
        Some(p) => rent_psf0 * p.lease_term_y * p.lc_pct,
        None => rent_psf0 * over_mix(&mix, |u| if u == MULTIFAMILY { 0.0 } else { (LEASE_TERM_M[u] / 12.0) * EXCLUSIVE_FEE / max(0.05, 1.0 - package_of(m, u)) }),
    };
    let schedule_class = dominant_of(&mix);
    let months = match prod { Some(p) => products::build_months(p, gsf), None => round(build_months(schedule_class, fl)) };

    let mut fwd_memo: [Option<f64>; 4] = [None; 4];
    let mut fwd_of = |u: usize| -> f64 {
        if let Some(v) = fwd_memo[u] { return v; }
        let fwd = l.supply(u).forward_vacancy(rentable * mix.get(u).unwrap_or(0.0), o.lead_m + months);
        let v = if m.bands.as_ref().and_then(|d| d.get(u)).is_none() { fwd } else {
            let tier = lb.score_vac(&built, u);
            let now = at(&m.cityVac, u).unwrap_or(OPENING_VAC[u]);
            max(0.0, min(1.0, 1.0 - (1.0 - tier) * (1.0 - fwd) / max(1e-6, 1.0 - now)))
        };
        fwd_memo[u] = Some(v);
        v
    };
    let lease_up_clock = over_mix(&mix, |u| l.letting(u).lease_up_months(rentable * mix.get(u).unwrap_or(0.0), pre_let, fwd_of(u)));
    let tau_m = max(1e-6, lease_up_clock);
    let decay_m = crate::fmath::exp(-1.0 / tau_m);
    let empty_months = (1.0 - clamp(pre_let, 0.0, 1.0)) / (1.0 - decay_m);
    let opex0 = over_mix(&mix, |u| l.opex(u) * l.loc_opex(u));
    let recovery0 = over_mix(&mix, |u| RECOVERY_RATE[u]);
    let mut stab_occ = [0.0f64; 4];
    for (u, _) in mix.iter() { stab_occ[u] = 1.0 - max(fwd_of(u), l.turning(u)); }
    let stab_occ_of = |u: usize| stab_occ[u];
    let stab_occ0 = over_mix(&mix, stab_occ_of);
    let pre_reserve = hard_cost + soft_cost + demo + contingency;

    let lender_occ = |u: usize| if u == MULTIFAMILY { min(stab_occ_of(u), 1.0 - LENDER_MIN_UW_VACANCY) } else { stab_occ_of(u) };
    let noi3 = dev_noi_triple(&built, lb, &legs, &cx.uw, &cx.own, stab_occ_of, lender_occ);
    let market_stab_noi = noi3.uw;
    let mut stab_noi = market_stab_noi;
    let mut market_share = 1.0;
    if let Some(b) = bts.as_ref().filter(|_| bts_share > 0.0) {
        market_share = 1.0 - bts_share;
        let opex = over_mix(&mix, |u| lb.opex(u) * lb.loc_opex(u));
        let recovery = over_mix(&mix, |u| RECOVERY_RATE[u]);
        let egi_psf = b.rent_psf + opex * recovery;
        let bts_noi = rentable * (egi_psf - opex - egi_psf * MGMT_FEE);
        stab_noi = market_stab_noi * (1.0 - bts_share) + bts_noi * bts_share;
    }

    // the anchors' leases (products)
    let mut anchors: Vec<AnchorLease> = Vec::new();
    let mut anchor_free = 0.0;
    if let (Some(p), Some(_)) = (prod, &site) {
        for a in p.anchors {
            let each = ((rentable * a.share) / a.n).floor();
            if each <= 0.0 { continue; }
            let rent_raw = rent_psf0 * a.rent_ratio;
            let mut i = 0.0;
            while i < a.n {
                anchors.push(AnchorLease { label: a.label, sf: each, rent_psf: fixed(rent_raw, 2), credit: a.credit, ti_psf: a.ti_psf, term_m: a.term_y * 12.0, bump_pct: a.bump_pct });
                anchor_free += rent_raw * each * a.free_m / 12.0;
                i += 1.0;
            }
        }
    }
    let anchor_sf = anchors.iter().fold(0.0, |t, x| t + x.sf);
    if anchor_sf > 0.0 {
        let opex = over_mix(&mix, |u| lb.opex(u) * lb.loc_opex(u));
        let recovery = over_mix(&mix, |u| RECOVERY_RATE[u]);
        let mut a_noi = 0.0;
        for x in &anchors {
            let egi_psf = x.rent_psf + opex * recovery;
            a_noi += x.sf * (egi_psf - opex - egi_psf * MGMT_FEE);
        }
        let inline_share = max(0.0, 1.0 - anchor_sf / max(1.0, rentable));
        stab_noi = market_stab_noi * inline_share + a_noi;
        market_share = inline_share;
    }
    let prod_spread = built.product.map(|i| PRODUCTS[i].cap_spread).unwrap_or(0.0);
    let exit_cap = lb.cap_rate(&built) + prod_spread;
    // taxBorneShare: 1 - blendBy(rec, (u) => RECOVERY_RATE[u] * (u === "multifamily" ? 0 : 1))
    let tax_borne = 1.0 - over_mix(&built.mix, |u| RECOVERY_RATE[u] * if u == MULTIFAMILY { 0.0 } else { 1.0 });
    let tax_load = tax_rate(m) * tax_borne;
    let full_yield_pct = exit_cap + tax_load * 100.0;
    let mut exit_yield_pct = full_yield_pct;
    let tax_yr1 = if full_yield_pct > 0.0 { (stab_noi / (full_yield_pct / 100.0)) * tax_load * (1.0 - m.abate.as_ref().map_or(0.0, |a| a.pct)) } else { 0.0 };
    if let Some(ab) = &m.abate {
        if ab.pct > 0.0 && ab.years > 0.0 && tax_load > 0.0 {
            let y = full_yield_pct / 100.0;
            let ann = if y > 0.0 { (1.0 - crate::fmath::pow(1.0 + y, -ab.years)) / y } else { ab.years };
            exit_yield_pct = full_yield_pct / (1.0 + tax_load * ab.pct * ann);
        }
    }

    let cq = match x.quote { Some(f) => f(&mix, pre_reserve), None => l.quote(&mix) };
    let mut ltc_max = if cq.open { cq.ltc_max } else { 0.0 };
    let mut sized_by = 0u8;
    let (mut sized_value, mut let_at_takeout_v) = (0.0, 0.0);
    let contracted = max(if bts.is_some() && bts_share > 0.0 { bts_share } else { 0.0 }, anchor_sf / max(1.0, rentable));
    let bank_market_noi = noi3.bank;
    let lender_floor_binds = mix.get(MULTIFAMILY).is_some() && !(stab_occ_of(MULTIFAMILY) <= 1.0 - LENDER_MIN_UW_VACANCY);
    let bank_spec_noi = if lender_floor_binds { noi3.spec } else { bank_market_noi };
    let loan_noi = (stab_noi - market_stab_noi) + bank_market_noi - (bank_market_noi - bank_spec_noi) * (1.0 - contracted);
    if pre_reserve > 0.0 && exit_yield_pct > 0.0 {
        let ltv_cap = 0.75 * (loan_noi / (exit_yield_pct / 100.0)) / pre_reserve;
        if ltv_cap < ltc_max { sized_by = 1; sized_value = loan_noi / (exit_yield_pct / 100.0); }
        ltc_max = max(0.0, min(ltc_max, ltv_cap));
    }
    if pre_reserve > 0.0 && cq.rate_pct > 0.0 {
        let let_at_takeout = contracted + (1.0 - contracted) * (1.0 - crate::fmath::exp(-TAKEOUT_LEASE_M / max(1.0, lease_up_clock)));
        let takeout_cap = (loan_noi * let_at_takeout) / (DSCR_TAKEOUT * cq.rate_pct / 100.0) / pre_reserve;
        if takeout_cap < ltc_max { sized_by = 2; let_at_takeout_v = let_at_takeout; }
        ltc_max = max(0.0, min(ltc_max, takeout_cap));
    }
    if let Some(b) = bts.as_ref().filter(|b| b.credit >= 1.0) {
        let adv = (if b.credit == 2.0 { 0.68 } else { 0.58 }) * bts_share + ltc_max * (1.0 - bts_share);
        if adv > ltc_max { sized_by = 3; }
        ltc_max = max(ltc_max, adv);
    }
    let anchor_let = anchor_sf / max(1.0, rentable);
    if anchor_sf > 0.0 {
        let mut adv = 0.0;
        for x in &anchors { adv += (if x.credit == 2.0 { 0.68 } else { 0.58 }) * (x.sf / max(1.0, rentable)); }
        if adv + ltc_max * (1.0 - anchor_let) > ltc_max { sized_by = 3; }
        ltc_max = max(ltc_max, adv + ltc_max * (1.0 - anchor_let));
    }
    let wanted = match x.ltc_wanted { Some(w) if w.is_finite() => w, _ => ltc_max };
    let ltc = max(0.0, min(ltc_max, wanted));
    let anchor_cut = anchors.iter().fold(0.0, |t, x| t + (if x.credit == 2.0 { 0.75 } else { 0.5 }) * (x.sf / max(1.0, rentable)));
    let rate_pct = match bts.as_ref().filter(|b| b.credit >= 1.0) {
        Some(b) => fixed(cq.rate_pct - (if b.credit == 2.0 { 0.75 } else { 0.5 }) * bts_share, 3),
        None => if anchor_sf > 0.0 { fixed(cq.rate_pct - anchor_cut, 3) } else { cq.rate_pct },
    };

    let ds_monthly = (pre_reserve * ltc * (rate_pct / 100.0)) / 12.0;
    let mut deficit = 0.0;
    let lost_m = (open_sf * stab_occ0 * (rent_psf0 + opex0 * recovery0)) / 12.0;
    let forgone_noi = lost_m * empty_months;
    if ds_monthly > 0.0 {
        let mut empty_t = 1.0 - clamp(pre_let, 0.0, 1.0);
        let mut t = 0.0;
        while t < TAKEOUT_LEASE_M {
            let occ_t = stab_occ0 * (1.0 - empty_t);
            let noi_t = (open_sf * (rent_psf0 * occ_t - opex0 * (1.0 - recovery0 * occ_t))) / 12.0;
            if noi_t >= ds_monthly { break; }
            deficit += ds_monthly - noi_t;
            t += 1.0;
            empty_t *= decay_m;
        }
    }
    let deficit = round(deficit);
    let carry = round(open_sf * opex0 * stab_occ0 * (empty_months / 12.0));
    let spec_lease_up = round(open_sf * (ti_psf * m.costIdx + lc_psf)) + carry + deficit;
    let anchor_years = |term_m: f64| min(term_m / 12.0, 10.0) + 0.5 * max(0.0, min(term_m / 12.0, 20.0) - 10.0);
    let anchor_cost = if let Some(b) = &bts {
        let cy = min(b.term_m / 12.0, 10.0) + 0.5 * max(0.0, min(b.term_m / 12.0, 20.0) - 10.0);
        round(b.sf * b.ti_psf * m.costIdx + b.rent_psf * b.sf * cy * 0.02)
    } else if !anchors.is_empty() && prod.is_some() {
        round(anchor_free + anchors.iter().fold(0.0, |t, x| t + x.sf * x.ti_psf * m.costIdx + x.rent_psf * x.sf * anchor_years(x.term_m) * 0.02))
    } else { 0.0 };
    let lease_up = round(spec_lease_up * (1.0 - bts_share));
    let lease_up_forgone = round(max(0.0, forgone_noi - carry - deficit) * (1.0 - bts_share));
    let cost_total = hard_cost + soft_cost + demo + contingency + lease_up + anchor_cost;

    let reserve_for = |commitment: f64| commitment * 0.58 * (rate_pct / 100.0) * (months / 12.0) * 1.16;
    let r_frac = if cost_total > 0.0 { reserve_for(1.0) } else { 0.0 };
    let commitment = round((ltc * cost_total) / max(0.35, 1.0 - ltc * r_frac));
    let interest_reserve = round(reserve_for(commitment));
    let points_cost = if commitment > 0.0 { round(commitment * cq.points) } else { 0.0 };

    Some(ProForma {
        stab_noi,
        market_stab_noi,
        anchors,
        exit_yield_pct,
        non_land_basis: cost_total + interest_reserve + points_cost,
        lease_up_forgone,
        land_carry_rate: land_carry_over(months, l.land_rate()),
        gsf, floors: fl, coverage: cov, months, exit_cap,
        built,
        hard_cost, soft_cost, demo, lease_up, cost_total, commitment, interest_reserve, points_cost,
        rentable, contingency, anchor_cost, ltc, ltc_max, ltc_sized_by: sized_by, rate_pct, points: cq.points, market_share,
        lease_up_covered: round((carry + deficit) * (1.0 - bts_share)), lease_up_tau_m: lease_up_clock, tax_yr1, bts_share, bts_sf: bts.as_ref().map(|b| b.sf),
        noi_lines: noi3.lines, sized_value, let_at_takeout: let_at_takeout_v, abate: m.abate.as_ref().map(|a| (a.pct, a.years)), site, open_idx: l.open_idx,
    })
}

/// residualCoreOf (value.ts): the builder's best scheme (its psf) and the
/// holder's option on the lot.
#[derive(Clone, Copy, Debug)]
pub struct Core { pub best_psf: Option<f64>, pub opt: Option<Opt> }
/// value.ts LandOption: the option's price after the queue, V - K, V, K and the trigger, the process, whether to build now, the use, the interim use.
#[derive(Clone, Copy, Debug)]
pub struct Opt { pub psf: f64, pub intrinsic_psf: f64, pub v: f64, pub k: f64, pub v_star: f64, pub beta: f64, pub sigma: f64, pub delta: f64, pub exercise: bool, pub use_: usize, pub interim_psf: f64 }

thread_local! {
    /// For `land_explain` only: each scheme's lines, as the residual reads them.
    pub static TRACE: std::cell::RefCell<Option<Vec<String>>> = const { std::cell::RefCell::new(None) };
}
fn trace(f: impl FnOnce() -> String) {
    TRACE.with(|t| if let Some(v) = t.borrow_mut().as_mut() { v.push(f()); });
}

pub fn residual_core(r: &Rec, cx: &Ctx) -> Core {
    if let Some(f) = found(r, cx) { return f.core; }
    residual_kept(r, cx, None)
}

/// WHAT A LOT'S RESIDUAL CAME TO, kept by the market it was struck on (Market.gen, one number for each in the whole
/// process) and every number it reads of the lot (`Rec::residual_bits`): the same two always give the same answer, so it
/// changes no number. A month asks the same lot for its price, for what clearing it would leave and for the scheme a firm
/// would build on it. The price is `core`; the scheme needs each use's best height worked through once more and none of the
/// others (`floors`; 0: a use that was not tried), and is kept too once a firm has read the lot (`worked`: a firm asks what
/// its own sites still need at each thing it might buy). In parts, so two lanes seldom wait for each other.
#[derive(Clone, Debug)]
pub(crate) struct Found { core: Core, floors: [u16; 4], worked: Option<std::sync::Arc<Worked>> }
/// residual_full's two answers.
#[derive(Debug)]
pub struct Worked { pub sc: Option<ResidualScheme>, pub picks: Vec<Scheme> }
pub(crate) type FoundOn = Vec<(u64, crate::fxhash::FxMap<[u64; market::RESIDUAL_BITS], Found>)>;
pub(crate) static FOUND: [std::sync::Mutex<FoundOn>; 16] = [const { std::sync::Mutex::new(Vec::new()) }; 16];
/// Where a lot's answer is kept: none for a market with no number, one at other rents, or while `land_explain` listens.
fn found_at(r: &Rec, cx: &Ctx) -> Option<(&'static std::sync::Mutex<FoundOn>, [u64; market::RESIDUAL_BITS])> {
    if cx.m.gen == 0 || !cx.plain || TRACE.with(|t| t.borrow().is_some()) { return None; }
    let key = r.residual_bits();
    let part = key.iter().fold(cx.m.gen, |h, x| (h.rotate_left(5) ^ x).wrapping_mul(0x517c_c1b7_2722_0a95)) >> 60;
    Some((&FOUND[part as usize], key))
}
fn found(r: &Rec, cx: &Ctx) -> Option<Found> {
    let (part, key) = found_at(r, cx)?;
    let f = part.lock().unwrap().iter().find(|(g, _)| *g == cx.m.gen).and_then(|(_, m)| m.get(&key).cloned())?;
    #[cfg(debug_assertions)]
    { let (core, floors) = residual_tried(r, cx, None); assert_eq!(format!("{:?}", (f.core, f.floors)), format!("{:?}", (core, floors)), "a kept residual is not the lot's"); }
    Some(f)
}

/// One scheme the residual tried, as `land_schemes` reports it: use,
/// floors, coverage, product (-1 none), then 1 and the pro forma's five
/// lines the residual reads, or 0 (no pro forma) and five zeros.
pub const SCHEME_STRIDE: usize = 10;

/// `residual_core`, telling `seen` every scheme it tries and its pro forma.
pub fn residual_core_with(r: &Rec, cx: &Ctx, seen: &mut dyn FnMut(&Scheme, Option<&ProForma>)) -> Core { residual_kept(r, cx, Some(seen)) }
fn residual_kept(r: &Rec, cx: &Ctx, seen: Option<Seen>) -> Core {
    let (core, floors) = residual_tried(r, cx, seen);
    if let Some((part, key)) = found_at(r, cx) {
        let mut c = part.lock().unwrap();
        let i = c.iter().position(|(g, _)| *g == cx.m.gen).unwrap_or_else(|| {
            if c.len() >= MARKETS_KEPT { c.remove(0); }
            c.push((cx.m.gen, Default::default()));
            c.len() - 1
        });
        c[i].1.insert(key, Found { core, floors, worked: None });
    }
    core
}
/// The most each use may cover of a lot, and the scheme of a use at a height on it (None where nothing can be built).
fn use_far(r: &Rec, far: f64, u: usize) -> f64 { min(far, physical_max_floors(r.lot_area * MAX_COVERAGE[u], r.lot_front, r.lot_depth) * MAX_COVERAGE[u]) }
fn use_scheme(r: &Rec, far_use: f64, u: usize, floors: f64) -> Option<Scheme> {
    let coverage = coverage_at(u, far_use, floors);
    (coverage > 0.0).then(|| Scheme { use_: u, floors, coverage, envelope_far: far_use, product: None, cost_mult: r.ground, lead_m: 0.0 })
}
/// Every product that fits the lot.
fn product_schemes<'a>(r: &'a Rec, far: f64) -> impl Iterator<Item = (&'static str, Scheme)> + 'a {
    let fits = move |&(i, p): &(usize, &products::Product)| r.lot_area >= PRODUCT_LOT_MIN_SF && i != GROCERY && products::layout(p, r.lot_area, None).is_some();
    PRODUCTS.iter().enumerate().filter(fits).map(move |(i, p)| {
        let draw = match p.trade_radius_m { Some(rad) if rad != 0.0 && !p.anchors.is_empty() => products::radius_slot(rad).and_then(|s| r.trade_draw[s]), _ => None };
        (p.key, Scheme { use_: p.use_, floors: 1.0, coverage: 1.0, envelope_far: far, product: Some((i, draw)), cost_mult: r.ground, lead_m: 0.0 })
    })
}
/// The schemes that decide a lot's residual, told to `seen` in the order `residual_core_with` tries them: each use at the
/// height found best for it, then the products.
fn residual_again(r: &Rec, cx: &Ctx, floors: [u16; 4], seen: &mut dyn FnMut(&Scheme, Option<&ProForma>)) {
    let far = far_limit(r);
    if floors == [0; 4] { return; }
    let l = LotReads::new(cx.m, r.loc(), r.filed_own, 0.5);
    for u in [OFFICE, RETAIL, MULTIFAMILY, INDUSTRIAL] {
        if floors[u] == 0 { continue; }
        if let Some(s) = use_scheme(r, use_far(r, far, u), u, floors[u] as f64) { seen(&s, pro_forma_on(&l, r, cx, &s).as_ref()); }
    }
    for (_, s) in product_schemes(r, far) { seen(&s, pro_forma_on(&l, r, cx, &s).as_ref()); }
}
/// The residual, and the height at which each use bid the most (the first tried where none earned anything).
type Seen<'a> = &'a mut dyn FnMut(&Scheme, Option<&ProForma>);
fn residual_tried(r: &Rec, cx: &Ctx, mut seen: Option<Seen>) -> (Core, [u16; 4]) {
    let m = cx.m;
    let mut tried = [0u16; 4];
    let none = (Core { best_psf: None, opt: None }, tried);
    if r.lot_area == 0.0 || r.lot_area.is_nan() { return none; }
    let far = far_limit(r);
    if !(far > 0.0) { return none; }

    let mut best: Option<f64> = None;
    let mut opt: Option<Opt> = None;
    let rr = max(0.005, m.indexRate.unwrap_or(5.4) / 100.0);
    let tau = idle_land_carry_rate(m);
    let interim_psf = interim_value_psf(r, m);
    let l = LotReads::new(m, r.loc(), r.filed_own, 0.5);
    let bend = m.tenderExp.as_ref().and_then(|t| t.bend);
    let mut consider = |u: usize, value: f64, non_land: f64, carry: f64, exit_yield_pct: f64| {
        let v = value / (1.0 + DEV_MARGIN) / (1.0 + carry) / r.lot_area;
        let k = non_land / (1.0 + carry) / r.lot_area + interim_psf;
        let sigma = at(&m.landSigma, u).unwrap_or(0.0);
        let delta = exit_yield_pct / 100.0;
        let beta = option_beta(sigma, rr, delta, tau);
        // (the queue only ever takes from a price: one that cannot pass the best without it is not worked out)
        let beaten = |f: f64| opt.as_ref().is_some_and(|x| f <= x.psf);
        if beaten(option_most(v, k, beta)) { return; }
        let o = option_value(v, k, beta);
        if !(o.f > 0.0) || beaten(o.f) { return; }
        let psf = o.f * queue_factor(m, u, o.f);
        if opt.as_ref().is_none_or(|x| psf > x.psf) { opt = Some(Opt { psf, intrinsic_psf: v - k, v, k, v_star: o.v_star, beta, sigma, delta, exercise: o.exercise, use_: u, interim_psf }); }
    };
    // (`mine`: the most this use has bid so far; true where this scheme bids more)
    let take = |u: usize, pf: &Bid, best: &mut Option<f64>, mine: &mut f64, consider: &mut dyn FnMut(usize, f64, f64, f64, f64)| -> bool {
        let value = pf.stab_noi / (pf.exit_yield_pct / 100.0);
        let now_total = (value / (1.0 + DEV_MARGIN) - pf.non_land_basis - pf.lease_up_forgone) / (1.0 + pf.land_carry_rate);
        consider(u, value, pf.non_land_basis + pf.lease_up_forgone, pf.land_carry_rate, pf.exit_yield_pct);
        let raw = now_total / r.lot_area;
        // (the queue only ever takes from a bid: one that beats nothing without it is not worked out)
        if raw <= *mine && best.is_some_and(|b| raw <= b) { return false; }
        let land_total = if now_total > 0.0 { now_total * queue_factor(m, u, now_total / r.lot_area) } else { now_total };
        let psf = land_total / r.lot_area;
        if land_total > 0.0 && best.is_none_or(|b| psf > b) { *best = Some(psf); }
        let more = psf > *mine;
        if more { *mine = psf; }
        more
    };
    for u in [OFFICE, RETAIL, MULTIFAMILY, INDUSTRIAL] {
        let far_use = use_far(r, far, u);
        let mut mine = f64::NEG_INFINITY;
        let mut try_at = |floors: f64| -> f64 {
            let Some(s) = use_scheme(r, far_use, u, floors) else { return f64::NEG_INFINITY };
            if tried[u] == 0 { tried[u] = floors as u16; }
            // (one that nobody is told of is worked out no further than its bid)
            let pf = match &mut seen {
                None => plain_bid(&l, r, cx, &s),
                Some(seen) => { let pf = pro_forma_on(&l, r, cx, &s); seen(&s, pf.as_ref()); pf.as_ref().map(Bid::of) }
            };
            let pf = match pf { Some(pf) if pf.exit_yield_pct > 0.0 => pf, _ => return f64::NEG_INFINITY };
            trace(|| format!("{u} {floors} {} - {} {} {} {} {}", s.coverage, pf.stab_noi, pf.exit_yield_pct, pf.non_land_basis, pf.lease_up_forgone, pf.land_carry_rate));
            if take(u, &pf, &mut best, &mut mine, &mut consider) { tried[u] = floors as u16; }
            (pf.stab_noi / (pf.exit_yield_pct / 100.0) / (1.0 + DEV_MARGIN) - pf.non_land_basis - pf.lease_up_forgone) / (1.0 + pf.land_carry_rate)
        };
        if u == RETAIL || u == INDUSTRIAL { let mut fl = 1.0; while fl <= floors_top(u, far_use) { try_at(fl); fl += 1.0; } } else { each_likely_height(u, floors_top(u, far_use), bend.map_or(f64::INFINITY, |sf| (sf / (r.lot_area * min(far_use, MAX_COVERAGE[u]))).ceil()), &mut try_at); }
    }
    for (key, s) in product_schemes(r, far) {
        let pf = pro_forma_on(&l, r, cx, &s);
        if let Some(seen) = &mut seen { seen(&s, pf.as_ref()); }
        let pf = match pf { Some(pf) if pf.exit_yield_pct > 0.0 => Bid::of(&pf), _ => continue };
        trace(|| format!("{} 1 1 {} {} {} {} {} {}", s.use_, key, pf.stab_noi, pf.exit_yield_pct, pf.non_land_basis, pf.lease_up_forgone, pf.land_carry_rate));
        take(s.use_, &pf, &mut best, &mut { f64::INFINITY }, &mut consider);
    }
    (Core { best_psf: best, opt }, tried)
}

/// readLand (value.ts): the price, a credibility-weighted blend of the
/// residual, the district's sales and the town's texture.
pub fn land_psf(r: &Rec, cx: &Ctx) -> f64 { r.kept.unwrap_or_else(|| land_read(r, cx).0) }

/// readLand's price and which piece of evidence carried the most of it (LandRead.winner: 0 builder,
/// 1 holder, 2 sales, 3 texture).
pub fn land_read(r: &Rec, cx: &Ctx) -> (f64, u8) { let (psf, winner, _, _) = land_read_full(r, cx); (psf, winner) }
/// readLand in full: (price, winner, LandRead.income, LandRead.texture), the last being the texture's seed (texture x 0.30), as LandRead carries it.
pub fn land_read_full(r: &Rec, cx: &Ctx) -> (f64, u8, f64, f64) { let w = land_read_whole(r, cx); (w.psf, w.winner, w.income, w.texture) }

/// value.ts LandRead, less the scheme (residual_scheme's): the price, the bids, the evidence and its weights, the winner and the option.
pub struct LandRead { pub psf: f64, pub builder: f64, pub holder: f64, pub income: f64, pub texture: f64, pub sales: f64, pub sales_w: f64, pub seed_w: f64, pub winner: u8, pub opt: Option<Opt> }
/// readLand: the price, a credibility-weighted blend of the residual, the district's sales and the town's texture.
pub fn land_read_whole(r: &Rec, cx: &Ctx) -> LandRead {
    let m = cx.m;
    let mean = m.locIdxMean.unwrap_or(0.62);
    let level = max(0.35, 1.0 + 0.85 * (demand_idx(r.demand) - mean));
    let core = residual_core(r, cx);
    let builder = core.best_psf.unwrap_or(0.0);
    let opt = core.opt.as_ref();
    let ripe = opt.is_some_and(|o| o.exercise) && builder > 0.0;
    let interim_psf = match opt { Some(o) => o.interim_psf, None => interim_value_psf(r, m) };
    let opt_psf = opt.map(|o| o.psf).unwrap_or(0.0);
    // a lot worth building on still waits its turn behind the lots built before it, the queue `opt_psf` is discounted for, and
    // it parks cars until then: what building adds, discounted for the wait, on top of the car park. (The two are one sum where
    // there is no line: the margin keeps its rounding from picking the winner)
    let waits = opt_psf + interim_psf;
    let ripe = ripe && !(interim_psf > 0.0 && waits > builder * (1.0 + 1e-9));
    let holder = if ripe { 0.0 } else { waits };
    // (never under what the cheapest places pay for a house lot)
    let house = house_lot_psf(r, m);
    let income = max(house, if ripe { max(builder, opt_psf) } else { holder });
    let texture = r.land_psf * m.landIdx * level * envelope_realisation(r) * m.cpi.unwrap_or(1.0) * m.priceLevel.unwrap_or(1.0);
    let seed = texture * 0.30;
    let w_seed = m.landSeedW.unwrap_or(LAND_CREDIBILITY);
    let (sales, w_sales) = match (r.sold, r.comps) {
        (Some(f), _) if income > 0.0 => f.says(income, m.cpi.unwrap_or(1.0)),
        (None, Some((cr, w))) if cr > 0.0 && income > 0.0 => (cr * income, w),
        _ => (0.0, 0.0),
    };
    let w_s = if seed > 0.0 { w_seed } else { 0.0 };
    let w_tot = w_sales + w_s + LAND_CREDIBILITY;
    // the price moves toward this month's evidence over a year (month/apprmonth.rs tick_land_kept)
    let psf = r.kept.unwrap_or(max(house, (w_sales * sales + w_s * seed + LAND_CREDIBILITY * income) / w_tot));
    let mut winner = if ripe { 0u8 } else { 1u8 };
    let mut top = f64::NEG_INFINITY;
    for (k, v) in [(winner, LAND_CREDIBILITY * income), (2u8, w_sales * sales), (3u8, w_s * seed)] { if v > top { top = v; winner = k; } }
    LandRead { psf, builder, holder, income, texture: seed, sales, sales_w: w_sales, seed_w: w_s, winner, opt: core.opt }
}

/// Checks the market's arrays are as long as the land path indexes them.
pub fn market_ok(m: &Market) -> bool {
    let each = |f: &dyn Fn(usize) -> bool| (0..4).all(f);
    let bands_ok = m.bands.as_ref().is_none_or(|d| each(&|u| d.get(u).is_none_or(|b| b.stock.len() >= N_BANDS && b.occ.len() >= N_BANDS && b.rent.len() >= N_BANDS && b.read.as_ref().is_none_or(|r| r.len() >= N_BANDS))));
    let loc_ok = m.locBands.as_ref().is_none_or(|d| each(&|u| d.get(u).is_none_or(|b| b.w.len() >= N_BANDS && b.rent.len() >= N_BANDS && b.read.as_ref().is_none_or(|r| r.len() >= N_BANDS))));
    let fit_ok = m.capFit.as_ref().is_none_or(|d| each(&|u| d.get(u).is_none_or(|f| f.len() >= 3)));
    let q_ok = m.landQueue.as_ref().is_none_or(|d| each(&|u| d.get(u).is_none_or(|q| q.ahead.len() >= q.psf.len())));
    let t_ok = m.tenderExp.as_ref().is_none_or(|t| !t.loads.is_empty() && t.markup.len() == t.loads.len());
    bands_ok && loc_ok && fit_ok && q_ok && t_ok
}

/// The land prices of a run of lots: `recs` is REC_STRIDE numbers a lot.
/// Returns the prices, then a 1 or 0 a lot (0: not priced here, the caller
/// prices it in TypeScript); all 0 if the market cannot be read.
pub fn land_prices(market_json: &str, recs: &[f64]) -> Vec<f64> {
    let n = recs.len() / REC_STRIDE;
    let mut out = vec![0.0; 2 * n];
    let m: Market = match serde_json::from_str(market_json) { Ok(m) => m, Err(_) => return out };
    if !market_ok(&m) { return out; }
    let cx = Ctx::new(&m);
    for i in 0..n {
        let r = Rec::read(&recs[i * REC_STRIDE..(i + 1) * REC_STRIDE]);
        out[i] = land_psf(&r, &cx);
        out[n + i] = 1.0;
    }
    out
}

thread_local! {
    /// The markets `land_market` has read, newest last: (id, market).
    static MARKETS: std::cell::RefCell<(u32, Vec<(u32, std::rc::Rc<Market>)>)> = const { std::cell::RefCell::new((0, Vec::new())) };
}
/// How many markets are kept: the month's, and a few a firm's what-if holds.
const MARKETS_KEPT: usize = 8;

/// Reads a market once for many single-lot prices (`land_price`): its id,
/// or 0 if it cannot be read.
pub fn land_market(market_json: &str) -> u32 {
    let m: Market = match serde_json::from_str(market_json) { Ok(m) => m, Err(_) => return 0 };
    if !market_ok(&m) { return 0; }
    MARKETS.with(|k| {
        let mut k = k.borrow_mut();
        k.0 = k.0.wrapping_add(1).max(1);
        let id = k.0;
        if k.1.len() >= MARKETS_KEPT { k.1.remove(0); }
        k.1.push((id, std::rc::Rc::new(m)));
        id
    })
}

/// One lot's price on a market `land_market` read: [price, 1], or [0, 0]
/// when that market is no longer kept (the caller reads it again).
pub fn land_price(id: u32, rec: &[f64]) -> [f64; 2] {
    let m = MARKETS.with(|k| k.borrow().1.iter().find(|(i, _)| *i == id).map(|(_, m)| m.clone()));
    match m {
        Some(m) if rec.len() == REC_STRIDE => [land_psf(&Rec::read(rec), &Ctx::new(&m)), 1.0],
        _ => [0.0, 0.0],
    }
}

/// Every scheme the residual tries on one lot, at today's rents, on a market
/// `land_market` read: [1, then SCHEME_STRIDE numbers a scheme in the order
/// tried], or [0] when that market is no longer kept. The TypeScript residual
/// (value.ts residualCoreOf) reads its pro formas' lines from here and runs
/// in full only the few whose building it keeps.
pub fn land_schemes(id: u32, rec: &[f64]) -> Vec<f64> {
    let m = MARKETS.with(|k| k.borrow().1.iter().find(|(i, _)| *i == id).map(|(_, m)| m.clone()));
    let m = match m { Some(m) if rec.len() == REC_STRIDE => m, _ => return vec![0.0] };
    let cx = Ctx::new(&m);
    let mut out = vec![1.0];
    residual_core_with(&Rec::read(rec), &cx, &mut |s, pf| {
        out.extend_from_slice(&[s.use_ as f64, s.floors, s.coverage, s.product.map_or(-1.0, |(i, _)| i as f64)]);
        match pf {
            Some(pf) => out.extend_from_slice(&[1.0, pf.stab_noi, pf.exit_yield_pct, pf.non_land_basis, pf.lease_up_forgone, pf.land_carry_rate]),
            None => out.extend_from_slice(&[0.0; 6]),
        }
    });
    out
}

/// For parity debugging: one lot's schemes and price, a line each
/// (test/rs-land.mjs --explain prints the TypeScript's beside it).
pub fn land_explain(market_json: &str, rec: &[f64]) -> String {
    let m: Market = match serde_json::from_str(market_json) { Ok(m) => m, Err(e) => return format!("market: {e}") };
    let cx = Ctx::new(&m);
    let r = Rec::read(rec);
    TRACE.with(|t| *t.borrow_mut() = Some(Vec::new()));
    let core = residual_core(&r, &cx);
    let psf = land_psf(&r, &cx);
    let mut lines = TRACE.with(|t| t.borrow_mut().take()).unwrap_or_default();
    lines.push(format!("best {:?} opt {:?} psf {psf}", core.best_psf, core.opt.map(|o| (o.psf, o.exercise, o.interim_psf))));
    lines.join("\n")
}

/// A scheme's working (value.ts ResidualScheme.work), less its upkeep.
#[derive(Clone, Debug)]
pub struct Work { pub stab_noi: f64, pub exit_yield_pct: f64, pub tax_pct: f64, pub forgone: f64, pub carry: f64, pub queue: f64, pub months: f64 }
/// value.ts UseScheme (its building as the kernel built it; the as-built record is the caller's, land.rs as_built).
#[derive(Clone, Debug)]
pub struct UseScheme { pub cost_psf: f64, pub usable: f64, pub floors: f64, pub coverage: f64, pub work: Work, pub product: Option<usize>, pub built: Built }
/// value.ts ResidualScheme (its upkeep is the caller's: it reads the building, `built`).
#[derive(Clone, Debug)]
pub struct ResidualScheme {
    pub psf: f64, pub use_: usize, pub value_psf: f64, pub cost_psf: f64, pub usable: f64, pub floors: f64, pub coverage: f64,
    pub product: Option<usize>, pub work: Work, pub built: Built,
    /// every use asked, in order: its best bid, $/sf of land, and its best scheme
    pub all: Vec<(usize, f64, Option<UseScheme>)>,
}

fn work_of(pf: &ProForma, queue: f64) -> Work {
    Work { stab_noi: pf.stab_noi, exit_yield_pct: pf.exit_yield_pct, tax_pct: pf.exit_yield_pct - pf.exit_cap,
        forgone: pf.lease_up_forgone, carry: pf.land_carry_rate, queue, months: pf.months }
}
fn use_scheme_of(pf: &ProForma, lot_area: f64, queue: f64, product: Option<usize>) -> UseScheme {
    UseScheme { cost_psf: pf.non_land_basis / pf.gsf, usable: pf.gsf / lot_area, floors: pf.floors, coverage: pf.coverage, work: work_of(pf, queue), product, built: pf.built.clone() }
}

/// Each use's best height on the lot, paying or not (offices, shops, flats, sheds): what a builder of that use would put up.
pub fn best_heights(r: &Rec, cx: &Ctx) -> [Option<f64>; 4] {
    let mut out = [None; 4];
    for p in residual_full(r, cx).1 { if p.product.is_none() { out[p.use_] = Some(p.floors); } }
    out
}

/// residualCoreOf's `best` with its `all` (value.ts residualScheme at today's rents): the
/// same schemes in the same order as `residual_core`, each kept with its working.
pub fn residual_scheme(r: &Rec, cx: &Ctx) -> Option<ResidualScheme> { residual_full(r, cx).0 }

/// `residual_scheme` and the residual's `picks`: each use's best scheme at today's rents (the
/// highest bid, paying or not) and every product it could carry, the programmes a rent
/// sensitivity re-runs (value.ts schemeAtRents).
pub fn residual_full(r: &Rec, cx: &Ctx) -> (Option<ResidualScheme>, Vec<Scheme>) {
    let Some(f) = found(r, cx) else { return residual_worked(r, cx, |seen| { residual_core_with(r, cx, seen); }) };
    let x = residual_worked(r, cx, |seen| residual_again(r, cx, f.floors, seen));
    debug_assert_eq!(format!("{x:?}"), format!("{:?}", residual_worked(r, cx, |seen| { residual_tried(r, cx, Some(seen)); })), "a kept residual's scheme is not the lot's");
    x
}
/// `residual_full`, kept beside the lot's answer for whoever reads the lot on the same market again.
pub fn residual_shared(r: &Rec, cx: &Ctx) -> std::sync::Arc<Worked> {
    if let Some(w) = found(r, cx).and_then(|f| f.worked) {
        debug_assert_eq!(format!("{:?}", (&w.sc, &w.picks)), { let (sc, picks) = residual_full(r, cx); format!("{:?}", (&sc, &picks)) }, "a kept scheme is not the lot's");
        return w;
    }
    let (sc, picks) = residual_full(r, cx);
    let w = std::sync::Arc::new(Worked { sc, picks });
    if let Some((part, key)) = found_at(r, cx) {
        if let Some(f) = part.lock().unwrap().iter_mut().find(|(g, _)| *g == cx.m.gen).and_then(|(_, m)| m.get_mut(&key)) { f.worked = Some(w.clone()); }
    }
    w
}
/// `residual_full` from the schemes `run` tells of.
fn residual_worked(r: &Rec, cx: &Ctx, run: impl FnOnce(&mut dyn FnMut(&Scheme, Option<&ProForma>))) -> (Option<ResidualScheme>, Vec<Scheme>) {
    let m = cx.m;
    let mut picks: Vec<Scheme> = Vec::new();
    let mut pick_for_use: Option<Scheme> = None;
    let mut best: Option<ResidualScheme> = None;
    let mut all: Vec<(usize, f64, Option<UseScheme>)> = Vec::new();
    // the use being walked: its row in `all`, and its best bid so far (-inf until a scheme pays)
    let mut cur: Option<usize> = None;
    let mut best_for_use = f64::NEG_INFINITY;
    let mut scheme_for_use: Option<UseScheme> = None;
    let lot = r.lot_area;
    let mut seen = |s: &Scheme, pf: Option<&ProForma>| {
        if s.product.is_none() && cur != Some(s.use_) {
            if let Some(u) = cur { all.push((u, if best_for_use.is_finite() { best_for_use } else { 0.0 }, scheme_for_use.take())); }
            if let Some(p) = pick_for_use.take() { picks.push(p); }
            cur = Some(s.use_); best_for_use = f64::NEG_INFINITY; scheme_for_use = None;
        }
        if s.product.is_some() {
            // the last use's row is closed before the products
            if let Some(u) = cur.take() { all.push((u, if best_for_use.is_finite() { best_for_use } else { 0.0 }, scheme_for_use.take())); }
            if let Some(p) = pick_for_use.take() { picks.push(p); }
        }
        let Some(pf) = pf.filter(|pf| pf.exit_yield_pct > 0.0) else { return };
        if s.product.is_some() { picks.push(s.clone()); }
        let value = pf.stab_noi / (pf.exit_yield_pct / 100.0);
        let now_total = (value / (1.0 + DEV_MARGIN) - pf.non_land_basis - pf.lease_up_forgone) / (1.0 + pf.land_carry_rate);
        // (the queue only ever takes from a bid: one that beats nothing without it is not worked out)
        if s.product.is_none() && now_total / lot <= best_for_use && best.as_ref().is_some_and(|b| now_total / lot <= b.psf) { return; }
        let land_total = if now_total > 0.0 { now_total * queue_factor(m, s.use_, now_total / lot) } else { now_total };
        let psf = land_total / lot;
        let product = s.product.map(|(i, _)| i);
        if product.is_none() {
            if psf > best_for_use {
                best_for_use = psf;
                pick_for_use = Some(s.clone());
                scheme_for_use = if now_total > 0.0 { Some(use_scheme_of(pf, lot, land_total / now_total, None)) } else { None };
            }
        } else if let Some(row) = all.iter_mut().find(|x| x.0 == s.use_) {
            if psf > row.1 { row.1 = psf; row.2 = if now_total > 0.0 { Some(use_scheme_of(pf, lot, land_total / now_total, product)) } else { None }; }
        }
        if !(land_total > 0.0) { return; }
        if best.as_ref().is_none_or(|b| psf > b.psf) {
            best = Some(ResidualScheme {
                psf, use_: s.use_, value_psf: value / pf.gsf, cost_psf: pf.non_land_basis / pf.gsf, usable: pf.gsf / lot,
                floors: if product.is_some() { 1.0 } else { pf.floors }, coverage: pf.coverage, product,
                work: work_of(pf, land_total / now_total), built: pf.built.clone(), all: Vec::new(),
            });
        }
    };
    run(&mut seen);
    if let Some(u) = cur { all.push((u, if best_for_use.is_finite() { best_for_use } else { 0.0 }, scheme_for_use.take())); }
    if let Some(p) = pick_for_use.take() { picks.push(p); }
    (best.map(|mut b| { b.all = all; b }), picks)
}

/// value.ts schemeAtRents: the best paying scheme's land $/sf among `picks`, re-run with the
/// underwriter's rents at `rent_mult` (None where none pays).
pub fn scheme_at_rents(r: &Rec, m: &Market, picks: &[Scheme], rent_mult: f64) -> Option<f64> {
    let cx = Ctx { m, own: Rents::of(m), uw: underwriting_rents(m, rent_mult), plain: false };
    let mut best: Option<f64> = None;
    let l = LotReads::new(m, r.loc(), r.filed_own, 0.5);
    for p in picks {
        let Some(pf) = pro_forma_on(&l, r, &cx, p).filter(|pf| pf.exit_yield_pct > 0.0) else { continue };
        let value = pf.stab_noi / (pf.exit_yield_pct / 100.0);
        let now_total = (value / (1.0 + DEV_MARGIN) - pf.non_land_basis - pf.lease_up_forgone) / (1.0 + pf.land_carry_rate);
        let land_total = if now_total > 0.0 { now_total * queue_factor(m, p.use_, now_total / r.lot_area) } else { now_total };
        let psf = land_total / r.lot_area;
        if !(land_total > 0.0) { continue; }
        if best.is_none_or(|b| psf > b) { best = Some(psf); }
    }
    best
}
