//! The desks' quotes to the player (debt.ts `quote` for a borrower with standing, a file
//! and a book at each desk): the sheet today (`statedLtv`),
//! the record's price (`relDiscount`), the sponsor's standing, a desk full of the player's
//! paper or of one class (`concentrationRoom`), the hold size (`holdMaxOf`, cityscale.ts
//! `sizeAreaScale`), the guarantor (`guarantorCap`), and what may be written at all
//! (`productOpen`, `conditionOk`, value.ts `buildTier`).
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::*;
use super::pricing::{bank_rate_pct, short_index_of, sponsor_standing};
use super::quote::{self as qt, LossAt, Product};
use super::rivaldebt;
use super::tables as T;

/// cityscale.ts sizeAreaScale
pub fn size_area_scale(s: &GameState) -> f64 {
    if let Some(v) = T::get(T::SIZE_AREA_SCALE, s.citySize.as_deref().unwrap_or("city")) { return v; }
    let k = match s.cityLots { Some(l) if l.0 > 0.0 => (l.0 / T::STANDARD_LOTS).sqrt(), _ => 1.0 };
    max(0.35, min(24.0, k * k))
}
/// The most firms the street carries: 150 (owner, 2026-12-01: every living firm prices every listing every month, so the
/// street's size is the month's cost, "cap it at 100-150 depending on the size of the town"). That was set for towns up to
/// a Great City. A World City, sized by its lots, keeps a Great City's firms to the lot.
pub fn firm_most(s: &GameState) -> f64 {
    if s.citySize.as_deref() != Some("world") { return T::FIRM_CEILING_MAX; }
    round(T::FIRM_CEILING_MAX * size_area_scale(s) / T::get(T::SIZE_AREA_SCALE, "giant").unwrap())
}
/// debt.ts holdMaxOf
pub fn hold_max_of(s: &GameState, p: &Product) -> Option<f64> {
    if p.max_loan == 0.0 { return None; }
    Some(round(p.max_loan * size_area_scale(s) * s.econ.cpi.map_or(1.0, |v| v.0)))
}
/// What comes off your rate at this lender: your record, and at a bank what you have borrowed there.
pub fn rate_off(s: &GameState, p: &Product) -> f64 { rivaldebt::rel_discount_at(s, p, s.creditRec.as_ref()) + super::lenderfile::your_off(s, p.lender) }
/// One kind of building behind a loan: its class, its condition, and its share of what is lent on.
#[derive(Clone, Copy, Debug)]
pub struct Kind<'a> { pub klass: Option<&'a str>, pub condition: Option<&'a str>, pub w: f64 }
/// WHAT STANDS BEHIND A LOAN: the kinds of building, and how the value is spread over them (`quote.rs shared_vol`: 1 on one
/// building). One building is a pool of one, so a loan on ten is weighed by the same rules as a loan on one.
#[derive(Clone, Copy, Debug)]
pub struct Backing<'a> { pub kinds: &'a [Kind<'a>], pub spread: f64,
    /// a loan on one building, parts of which its lender may sell (rivaldebt.rs `reach`)
    pub parts: bool }
impl Backing<'_> {
    /// A figure of each kind's, by its share.
    pub fn mix(&self, f: impl Fn(&Kind) -> f64) -> f64 { self.kinds.iter().fold(0.0, |a, k| a + k.w * f(k)) }
}
/// debt.ts statedLtv for the player (the whole search)
pub fn stated_ltv(s: &GameState, p: &Product, klass: Option<&str>, condition: Option<&str>, at: LossAt, over: f64) -> f64 {
    stated_ltv_why(s, p, klass, condition, at, over).0
}
fn n2s(x: f64) -> String { crate::fmt::number_to_string(x) }
/// debt.ts statedLtv with its `why`: how today's sheet was built from the desk's own model, in order.
pub fn stated_ltv_why(s: &GameState, p: &Product, klass: Option<&str>, condition: Option<&str>, at: LossAt, over: f64) -> (f64, Vec<String>) {
    stated_on(s, p, &Backing { kinds: &[Kind { klass, condition, w: 1.0 }], spread: 1.0, parts: true }, at, over)
}
fn stated_on(s: &GameState, p: &Product, of: &Backing, at: LossAt, over: f64) -> (f64, Vec<String>) {
    let worn = of.mix(|k| if qt::on_income(p) && matches!(k.condition, Some("worn") | Some("obsolete")) { -T::REPAIRS_HOLDBACK } else { 0.0 });
    let model = of.mix(|k| qt::shared_advance(s, p, k.klass, of.spread, 0.0, at, None));
    let own = model * max(1.0, over);
    let ltv = max(0.20, min(p.max_ltv - 0.03, own + worn));
    let on = if qt::loss_class_of(p) == "land" { "land" } else if let [k] = of.kinds { k.klass.map_or("property", kind_word) } else { "these buildings" };
    // (where the loan's own maximum decides, that is the limit named: "lends up to 99% of value" stood beside a max LTV of 89%.
    // A new purchase worth more than it cost is held to its cost, and says so below)
    let capped = own + worn > p.max_ltv - 0.03;
    let (most, on) = if capped && over <= 1.005 { (ltv, "this loan") } else { (model, on) };
    let mut why = vec![format!("lends up to {}% of value on {on}{}", n2s(round(most * 100.0)), if p.mezz { ", first mortgage included" } else { "" })];
    if over > 1.005 && capped {
        why.push(format!("the appraisal is {}% above your cost basis, so the {}% limit applies to basis",
            n2s(round((over - 1.0) * 100.0)), n2s(round((p.max_ltv - 0.03) * 100.0))));
    }
    if worn != 0.0 && !capped { why.push(format!("{} points less for repairs", n2s(round(-worn * 100.0)))); }
    (fixed(ltv, 4), why)
}
/// A kind of building in a lender's sentence.
pub fn kind_word(k: &str) -> &str {
    match k { "multifamily" => "apartments", "office" => "office", "retail" => "retail", "industrial" => "industrial", "land" => "land", _ => k }
}
/// debt.ts usdM
pub fn usd_m(x: f64) -> String {
    if x >= 1e6 { format!("${}M", crate::fmt::to_fixed(x / 1e6, if x >= 1e7 { 0 } else { 1 })) } else { format!("${}K", n2s(round(x / 1e3))) }
}
/// debt.ts concentrationRoom: (the class test's cut, the single-name room)
pub fn concentration_room(s: &GameState, p: &Product, klass: Option<&str>) -> (f64, f64) {
    let (m, r, _, _) = concentration_room_why(s, p, klass, None);
    (m, r)
}
/// How far this lender will go for you: (the share of its loan it still writes on this class, what it has left to lend you,
/// what cut the first, what holds the second: "capital", "year" or "borrower", and its sentence). The room is the one every borrower meets (rivaldebt.rs room_of): its limit
/// on one name less what you owe it, or its spare capital, whichever is less. The loan being paid off (`old`: its lender
/// and what is owed) comes back to that lender and counts in both. Neither is more than its year's limit leaves (aptcap.rs),
/// and there a loan paid off gives nothing back.
pub fn concentration_room_why(s: &GameState, p: &Product, klass: Option<&str>, old: Option<(&str, f64)>) -> (f64, f64, Option<String>, Option<(&'static str, String)>) {
    let Some(l) = s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == p.lender) else { return (1.0, f64::INFINITY, None, None) };
    // (before the first month the lenders' books are still being opened, as rivaldebt.rs room_of has it)
    if s.month.0 == 0.0 && l.book.0 <= 0.0 { return (1.0, f64::INFINITY, None, None); }
    let mut why: Option<String> = None;
    let back = old.filter(|o| o.0 == l.name).map_or(0.0, |o| o.1);
    // what you owe it now: its own count of that and its book are struck at the month's end
    let yours = super::lenders::owed_by_you(s, &l.name);
    let name_room = rivaldebt::name_limit(s, l) - yours - super::lenders::promised_to_you(s, &l.name);
    let spare = if s.month.0 == 0.0 { f64::INFINITY } else { rivaldebt::capital_left(l) - (yours - l.yours.0) };
    let year = super::aptcap::left(l);
    let past = max(0.0, min(name_room, spare) + back) > year;
    let room = min(year, max(0.0, min(name_room, spare) + back));
    // under a thousand dollars is nothing left: it was quoted as "$0K left to lend", or blamed on the building's NOI
    let room = if room < 1000.0 { 0.0 } else { room };
    let held = if !room.is_finite() { None } else if past { Some(("year", if room > 0.0 { format!("{} is near its limit for the year, with {} left to lend", p.lender, usd_m(room)) }
            else { format!("{} has lent all it may this year and starts again in January", p.lender) })) }
        else if spare < name_room { Some(("capital", if room > 0.0 { format!("{} is short of capital, with {} left to lend", p.lender, usd_m(room)) }
            else { format!("{} is short of capital and has nothing left to lend", p.lender) })) }
        else { Some(("borrower", format!("{} lends one borrower only so much, and {} is what is left for you", p.lender, usd_m(room)))) };
    let mut mult = 1.0;
    if let Some(k) = klass {
        let (cut, over) = qt::class_cut(s, p.lender, k);
        mult = cut;
        if let Some((share, cap)) = over {
            why = Some(format!("{} has {}% of its loans in {}, over its {}% limit, so it is lending less",
                p.lender, crate::fmt::to_fixed(share * 100.0, 0), kind_word(k), crate::fmt::to_fixed(cap * 100.0, 0)));
        }
    }
    (mult, room, why, held)
}
/// debt.ts guarantorCap (`nw` the guarantor's net worth)
pub fn guarantor_cap(nw: Option<f64>, p: &Product) -> f64 {
    match nw { Some(nw) if recourse(p) => max(0.0, round(nw * 1.0)), _ => f64::INFINITY }
}
fn terms(p: &Product) -> &'static (&'static str, bool, &'static str, f64, f64) { T::PRODUCT_TERMS.iter().find(|r| r.0 == p.id).unwrap() }
pub fn recourse(p: &Product) -> bool { terms(p).1 }
/// debt.ts productOpen: a sponsor shut out of institutional money gets only hard money, mezz and land paper
pub fn product_open(s: &GameState, p: &Product) -> bool { closed_why(s, p).is_none() }
/// Why a lender will not look at you at all: your record, or the money it lost on you itself.
/// A LENDER YOU COST MONEY DOES NOT LEND TO YOU AGAIN while that is on your record. It lent the next month, eight points
/// of price smaller, with nothing to show that it was the one that took the loss. The Small Business
/// Administration turns away a business whose owner defaulted on a federal loan and left the government with a loss
/// (13 CFR 120.110(q)). One made whole, on a building worth its loan, has nothing to hold against you.
/// https://www.law.cornell.edu/cfr/text/13/120.110
pub fn closed_why(s: &GameState, p: &Product) -> Option<String> {
    if let Some((at, loss, off)) = super::playerexit::lost_on_you(s, p.lender) {
        return Some(format!("{} lost {} on {at} and will not lend to you until that is off your record in {}.", p.lender, super::demand::money(loss), super::econ::month_label(off)));
    }
    let st = sponsor_standing(s);
    if st.institutional || p.id == "cordage" || p.id == "mezz" || !qt::on_income(p) { return None; }
    Some(format!("Declined on your credit record ({}). On-time payments repair it. Bridge lenders may still quote.", super::credit::standing_label(st.mark)))
}
/// value.ts buildTier(spec).key
pub fn build_tier(spec: f64) -> &'static str {
    let mut best = T::BUILD_TIERS[1];
    for t in T::BUILD_TIERS { if (t.1 - spec).abs() < (best.1 - spec).abs() { best = *t; } }
    best.0
}
/// debt.ts conditionOk: the life companies write only well-kept, institutional-grade buildings (quote.rs Reading::taken)
pub fn condition_ok(p: &Product, condition: Option<&str>, spec: Option<f64>) -> bool {
    qt::Reading { condition, cheap: spec.is_some_and(|sp| build_tier(sp) == "value"), kept: 1.0 }.taken(p)
}

/// debt.ts StabView: the plan's stabilised income and value (a bridge sizes on it).
#[derive(Clone, Copy, Debug)]
pub struct StabView { pub noi_yr: f64, pub value: f64 }

/// debt.ts Quote: the loan and how it was sized. `principal` and `rate_pct` are what every caller lends at; the
/// flags say which test bound, the legs are the sizing in dollars before min(), and the whys are the desk's words.
#[derive(Clone, Debug, Default)]
pub struct PlayerQuote {
    pub principal: f64,
    pub rate_pct: f64,
    pub dscr_constrained: bool,
    pub model_constrained: Option<bool>,
    pub dy_constrained: bool,
    pub debt_yield: f64,
    pub conc_why: Option<String>,
    pub hold_capped: Option<bool>,
    /// sized by what this lender has left to lend you (concentration_room_why)
    pub room_capped: bool,
    /// why it writes nothing: "closed", "classes", "capital", "borrower", "minloan" or "income"
    pub none_why: Option<&'static str>,
    pub stab_constrained: Option<bool>,
    pub advance_ltv_today: Option<f64>,
    pub advance_why: Option<String>,
    pub stated_ltv: Option<f64>,
    pub sheet_why: Option<String>,
    pub guarantor_constrained: Option<bool>,
    pub guarantor_why: Option<String>,
    pub by_ltv: Option<f64>,
    pub by_dscr: Option<f64>,
    pub by_cover: Option<f64>,
    pub uw_dscr: Option<f64>,
    pub by_debt_yield: Option<f64>,
}

/// debt.ts sizeRest, whole: the loan sized by coverage, the desk's own model, the debt yield and (a bridge) the
/// plan's value, with the flag of the test that bound and each leg.
#[allow(clippy::too_many_arguments)]
fn size_rest_full(s: &GameState, p: &Product, by_ltv: f64, price: f64, noi_yr: f64, rate_pct: f64, stab: Option<StabView>, of: &Backing) -> PlayerQuote {
    let st = super::lenders::underwriting_standards(s);
    let (loose, shut) = (max(0.0, st), max(0.0, -st));
    let uw_rate = if p.floating { max(rate_pct + 1.0, rate_pct - short_index_of(&s.econ) + s.econ.indexRate.0) } else { rate_pct };
    let yield_pct = if price > 0.0 { 100.0 * max(0.0, noi_yr) / price } else { 0.0 };
    let k_uw = if p.term_m <= p.io_m { uw_rate / 100.0 } else { 12.0 * qt::monthly_payment(1.0, uw_rate, p.amort_years) };
    let by_cover = max(0.0, noi_yr) / max(1e-6, k_uw * of.mix(|k| qt::required_dscr(s, p, k.condition)));
    let enough = |lo: f64| lo * price >= by_cover;
    let by_model = if noi_yr > 0.0 && price > 0.0 {
        // (one kind's answer may stop where coverage decides; several are averaged, so each is worked out whole)
        of.mix(|k| qt::shared_advance(s, p, k.klass, of.spread, 0.0, LossAt { yield_pct: Some(yield_pct), rate_pct: Some(uw_rate) }, if of.kinds.len() > 1 { None } else { Some(&enough) })) * price
    } else { 0.0 };
    let by_dscr = min(by_model, by_cover);
    let dy_floor = p.debt_yield * of.mix(|k| if k.klass == Some("multifamily") { 0.85 } else { 1.0 }) * (1.0 + 0.25 * shut - 0.12 * loose);
    let by_debt_yield = if dy_floor > 0.0 { max(0.0, noi_yr) / dy_floor } else { f64::INFINITY };
    let in_place = max(0.0, round(min(by_ltv, min(by_dscr, by_debt_yield))));
    let by_stab = qt::plan_leg(p, by_ltv, noi_yr, k_uw, of.mix(|k| qt::required_dscr(s, p, k.condition)), stab);
    let principal = max(in_place, by_stab);
    let on_plan = by_stab > in_place;
    PlayerQuote {
        principal: if p.min_loan != 0.0 && principal < qt::loan_min(s, p) { 0.0 } else { principal },
        rate_pct,
        none_why: if !(principal > 0.0) { Some("income") } else if p.min_loan != 0.0 && principal < qt::loan_min(s, p) { Some("minloan") } else { None },
        dscr_constrained: !on_plan && by_dscr < by_ltv && by_dscr <= by_debt_yield,
        model_constrained: Some(!on_plan && by_dscr < by_ltv && by_dscr <= by_debt_yield && by_model < by_cover),
        dy_constrained: !on_plan && by_debt_yield < by_ltv && by_debt_yield < by_dscr,
        stab_constrained: Some(on_plan),
        debt_yield: if principal > 0.0 { max(0.0, noi_yr) / principal } else { 0.0 },
        uw_dscr: Some(if principal > 0.0 { max(0.0, noi_yr) / (principal * k_uw) } else { 0.0 }),
        by_ltv: Some(round(by_ltv)),
        by_dscr: Some(round(by_dscr)),
        by_cover: Some(round(by_cover)),
        by_debt_yield: Some(round(by_debt_yield)),
        ..Default::default()
    }
}

/// THE RATE AND THE LOAN TO VALUE BEFORE A BUILDING'S OWN INCOME IS READ: what a quote starts from (`quote_over`), and what
/// every table of lenders shows as yours. The tables had a formula of their own, which left out the charge for your record
/// and took off the lender's appetite a second time: a rate 1.4 points too low, a loan 20 points of value too large.
#[derive(Clone, Copy)]
struct Yours { bench: f64, record_add: f64, record_cut: f64, off: f64 }
fn yours_at(s: &GameState, p: &Product) -> Yours {
    let st = sponsor_standing(s);
    Yours { bench: if p.floating { short_index_of(&s.econ) } else { s.econ.indexRate.0 }, record_add: st.spread_add, record_cut: st.advance_cut, off: rate_off(s, p) }
}
impl Yours {
    fn rate(&self, s: &GameState, p: &Product, of: &Backing, ltv: f64) -> f64 {
        bank_rate_pct(self.bench, of.mix(|k| qt::shared_product_spread(s, p, ltv, k.klass, of.spread)), self.record_add, self.off, 0.0)
    }
    /// The share of the value it asks to lend, of a sheet's: less for your record, for what it already holds of this kind of
    /// building (`class_kept`) and for a town losing jobs.
    fn ltv(&self, s: &GameState, p: &Product, sheet: f64, class_kept: f64) -> f64 { sheet * (1.0 - self.record_cut) * class_kept * qt::value_kept(s, p) }
}
/// What a lender's table says of a loan of its for you: the rate, the most it lends on the value, and what your credit
/// record does to the rate, in points.
pub fn sheet_terms(s: &GameState, p: &Product, klass: Option<&str>, condition: Option<&str>) -> (f64, f64, f64) {
    let of = Backing { kinds: &[Kind { klass, condition, w: 1.0 }], spread: 1.0, parts: true };
    let you = yours_at(s, p);
    let sheet = stated_ltv(s, p, klass, condition, LossAt::default(), 1.0);
    let ltv = you.ltv(s, p, sheet, concentration_room(s, p, klass).0);
    (you.rate(s, p, &of, sheet), ltv, you.record_add - rivaldebt::rel_discount_at(s, p, s.creditRec.as_ref()))
}

/// debt.ts quote for the player (`street` false), its whole Quote. `guarantor` is the sponsor's net worth (debt.ts
/// Guarantor.nw); `stab` the plan a bridge may size on.
#[allow(clippy::too_many_arguments)]
pub fn quote(s: &GameState, p: &Product, price: f64, noi_yr: f64, klass: Option<&str>, stab: Option<StabView>, condition: Option<&str>, guarantor: Option<f64>, appraisal: Option<f64>) -> PlayerQuote {
    quote_over(s, p, price, noi_yr, klass, stab, condition, guarantor, appraisal, None)
}
/// `quote` for a loan that pays off `old` (its lender and what is owed on it), whose money goes back to that lender.
#[allow(clippy::too_many_arguments)]
pub fn quote_over(s: &GameState, p: &Product, price: f64, noi_yr: f64, klass: Option<&str>, stab: Option<StabView>, condition: Option<&str>, guarantor: Option<f64>, appraisal: Option<f64>, old: Option<(&str, f64)>) -> PlayerQuote {
    quote_on(s, p, price, noi_yr, &Backing { kinds: &[Kind { klass, condition, w: 1.0 }], spread: 1.0, parts: true }, stab, guarantor, appraisal, old)
}
/// `quote_over` on whatever stands behind the loan, one building or several.
#[allow(clippy::too_many_arguments)]
pub fn quote_on(s: &GameState, p: &Product, price: f64, noi_yr: f64, of: &Backing, stab: Option<StabView>, guarantor: Option<f64>, appraisal: Option<f64>, old: Option<(&str, f64)>) -> PlayerQuote {
    let worth = max(price, appraisal.unwrap_or(0.0));
    let over = if price > 0.0 { worth / price } else { 1.0 };
    let you = yours_at(s, p);
    let by_kind: Vec<_> = of.kinds.iter().map(|k| (k.w, concentration_room_why(s, p, k.klass, old))).collect();
    let cmult = by_kind.iter().fold(0.0, |a, (w, x)| a + w * x.0);
    // (what is left to lend you is the same whatever the buildings are)
    let (cap_room, room_why) = by_kind.first().map_or((f64::INFINITY, None), |x| (x.1.1, x.1.3.clone()));
    let cap_room = if of.parts && cap_room.is_finite() { rivaldebt::reach_you(s, p.lender, cap_room, old.filter(|o| o.0 == p.lender).map_or(0.0, |o| o.1)) } else { cap_room };
    let conc_why = by_kind.into_iter().find_map(|x| x.1.2);
    let own_yield = if qt::on_income(p) && worth > 0.0 && noi_yr > 0.0 { LossAt { yield_pct: Some(100.0 * noi_yr / worth), rate_pct: None } } else { LossAt::default() };
    let (sheet, sheet_whys) = stated_on(s, p, of, own_yield, over);
    let price_at = |ltv: f64| you.rate(s, p, of, ltv);
    let rate_pct = price_at(sheet);
    let asked = you.ltv(s, p, sheet, cmult) * price;
    let (by_ltv, no_room) = (min(cap_room, asked), cap_room < asked);
    let advance_ltv_today = if price > 0.0 { by_ltv / price } else { 0.0 };
    let sheet_why = Some(sheet_whys.join(", "));
    let advance_why = if price <= 0.0 { None } else {
        let mut parts: Vec<String> = Vec::new();
        if you.record_cut > 0.005 { parts.push(format!("{}% less for your credit record", n2s(round(you.record_cut * 100.0)))); }
        let kept = qt::value_kept(s, p);
        if kept < 0.995 { parts.push(format!("{}% less because the town is losing jobs", n2s(round((1.0 - kept) * 100.0)))); }
        if cmult < 0.995 { if let Some(w) = &conc_why { parts.push(w.clone()); } }
        if no_room { if let Some(w) = &room_why { parts.push(w.1.clone()); } }
        if parts.is_empty() { None } else { Some(parts.join("; ")) }
    };
    let none = |why: &'static str, conc_why: Option<String>| PlayerQuote { principal: 0.0, rate_pct, conc_why, none_why: Some(why), ..Default::default() };
    if !qt::window_open(s, p) { return none("closed", conc_why); }
    if !p.classes.is_empty() && !of.kinds.iter().all(|x| x.klass.is_some_and(|k| p.classes.split(',').any(|c| c == k))) {
        let label = T::get(T::PRODUCT_LABELS, p.id).unwrap_or(p.id);
        return none("classes", Some(format!("{} lends on {} only", label, p.classes.split(',').map(|c| if c == "multifamily" { "apartments" } else { c }).collect::<Vec<_>>().join(", "))));
    }
    let stab = if p.bridge { stab } else { None };
    let gcap = guarantor_cap(guarantor, p);
    let with_guarantor = |mut q: PlayerQuote| -> PlayerQuote {
        if !(q.principal > gcap) { return q; }
        q.principal = round(gcap);
        q.guarantor_constrained = Some(true);
        q.guarantor_why = Some(format!("{} requires net worth at least the loan amount. Yours is {}, so the loan is capped at {}",
            p.lender, usd_m(guarantor.unwrap_or(f64::NAN)), usd_m(gcap)));
        q
    };
    let dress = |mut q: PlayerQuote| -> PlayerQuote {
        // what is left to lend you is why a loan falls under the least it writes
        if let (true, Some("minloan"), Some((k, _))) = (no_room, q.none_why, &room_why) { q.none_why = Some(k); }
        q.room_capped = no_room; q.conc_why = conc_why.clone(); q.advance_ltv_today = Some(advance_ltv_today); q.advance_why = advance_why.clone();
        q.stated_ltv = Some(sheet); q.sheet_why = sheet_why.clone(); q
    };
    if let Some(hm) = hold_max_of(s, p) {
        if by_ltv > hm {
            let mut q = dress(size_rest_full(s, p, min(by_ltv, hm), worth, noi_yr, rate_pct, stab, of));
            q.hold_capped = Some(true);
            return with_guarantor(q);
        }
    }
    if (p.min_loan != 0.0 && by_ltv < qt::loan_min(s, p)) || (no_room && by_ltv <= 0.0) {
        let (why, words) = match room_why { Some((k, w)) if no_room => (k, Some(w)), _ => ("minloan", conc_why) };
        let mut q = none(why, words); q.room_capped = no_room; return q;
    }
    if !qt::on_income(p) {
        return with_guarantor(dress(PlayerQuote { principal: max(0.0, round(by_ltv)), rate_pct, ..Default::default() }));
    }
    let sz = |by: f64, r: f64| size_rest_full(s, p, by, worth, noi_yr, r, stab, of);
    let mut sized = sz(by_ltv, rate_pct);
    let mut pass = 0;
    while pass < 2 && price > 0.0 {
        pass += 1;
        let at = sized.principal / price;
        if !(at > 0.0) || at >= sheet - 0.005 { break; }
        let r = price_at(at);
        if (r - sized.rate_pct).abs() < 0.005 { break; }
        let next = sz(by_ltv, r);
        let at_next = next.principal / price;
        let r_final = if at_next > at + 0.0005 { price_at(min(sheet, at_next)) } else { r };
        sized = if r_final > r + 0.0005 { sz(min(by_ltv, next.principal), r_final) } else { next };
    }
    with_guarantor(dress(sized))
}
