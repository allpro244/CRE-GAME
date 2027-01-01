//! ONE OWNER, ONE MIND: whether an owner nobody has listed would sell, why, and the least it takes. The player's call
//! (actions/offmarket.rs) and a competitor's (deskcalls.rs) read this one answer, for a private owner and for a firm.
//!
//! No draw decides it. An owner's character (does it want its children to have the building, how well does it know what
//! the building is worth) is read off a hash of the owner and the deed, so it is the same whoever asks and whenever.
//! What changes it is the owner's life (holderlife.rs), its loan, its rents, its plan, what it paid, and what sold
//! nearby. The evidence is in OWNER_SALES_FINDINGS.md section 7; [K] marks a judgement where no data exists.
use crate::fmath::{exp, log};
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::JsMap;
use super::{deskcalls, firmplans, holderfloor::Floor, holderlife as hl, mark, maturities, mind, streetloans, tables as T, tenant, value::LandPx};

type P = JsMap<ParcelRecord>;

/// Why an owner says what it says.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Why {
    // not selling
    Family, JustBought, Partners, Loss, Content, MidPlan, OwnSite,
    // would, for a price
    Pays, Neighbour, OldPrice,
    // wants to sell
    RightTime, Tired, NeedCash, Estate, Divorce, Retiring, LoanDue, Behind, Bleeding, PlanEnd, Trouble,
}
impl Why {
    pub fn as_str(self) -> &'static str {
        match self {
            Why::Family => "family", Why::JustBought => "just_bought", Why::Partners => "partners", Why::Loss => "loss", Why::Content => "content",
            Why::MidPlan => "mid_plan", Why::OwnSite => "own_site", Why::Pays => "pays", Why::Neighbour => "neighbour", Why::OldPrice => "old_price", Why::RightTime => "right_time",
            Why::Tired => "tired", Why::NeedCash => "need_cash", Why::Estate => "estate", Why::Divorce => "divorce", Why::Retiring => "retiring",
            Why::LoanDue => "loan_due", Why::Behind => "behind", Why::Bleeding => "bleeding", Why::PlanEnd => "plan_end", Why::Trouble => "trouble",
        }
    }
    /// It names no price and asks for none: the family's building, a plan it is in the middle of, a lot it will build on.
    pub fn refuses(self) -> bool { matches!(self, Why::Family | Why::JustBought | Why::MidPlan | Why::OwnSite) }
    /// It isn't looking to sell, and asked, says what it would take: `lowest` is what would move it, and it was kept back.
    /// Nothing holds it to the building but its own wish, so the number is its answer (it needs no valuer for that).
    pub fn not_looking(self) -> bool { matches!(self, Why::Partners | Why::Loss | Why::Content) }
    /// Its `as_str`, as a save holds it on an owner that said a flat no before such an owner named its price.
    pub fn was_flat_no(no: Option<&str>) -> bool { [Why::Partners, Why::Loss, Why::Content].iter().any(|w| no == Some(w.as_str())) }
    /// Whether it says a price when asked, where `valued` is whether it had the property valued lately enough to know one.
    pub fn quotes(self, valued: bool) -> bool { !self.refuses() && (valued || self.not_looking()) }
}
/// An owner's position today: the least it takes, why, and the month it would think again where it knows one.
#[derive(Clone, Copy, Debug)]
pub struct Stance { pub lowest: f64, pub why: Why, pub call_m: Option<f64> }

/// Small landlords who plan to sell something within the year: 17% (Minneapolis) to 33% (Cleveland), 2022; of those, 45%
/// because the time is right, 21% have lost interest, 18% need the cash. Kuhlmann and others, 2025 [S].
/// They were asked about at least one of the properties they hold, so a given one is taken as half as likely [K].
const PLANS_TO_SELL: f64 = 0.25 / 2.0;
const RIGHT_TIME: f64 = 0.45;
const LOST_INTEREST: f64 = 0.21;
const NEEDS_CASH: f64 = 0.18;
/// Bought or kept for the family: about a quarter of small apartment owners. Terner Center, 2024 [S].
const FOR_FAMILY: f64 = 0.25;
/// Near four in ten of those owners are 70 or over (Terner Center, 2024) and hold on for the heirs' stepped up basis; the
/// share of them who do is a judgement [K].
const FOR_FAMILY_OLD: f64 = 0.40;
/// An institution's core holdings, the ones it would not trade this year [K].
const CORE_HOLDING: f64 = 0.35;
/// Of owners with no plan either way, those not looking to sell at any usual price [K]. They say what it would take. No survey
/// asks this of commercial owners. Home owners are far firmer: 2% would sell at 20% under their own value and 10% at 20% over,
/// some 40% of the rest because it suits them and near 40% to keep it in the family (Lindner and others, OeNB Working Paper
/// 283, Austria, 2021) [S].
const NOT_INTERESTED: f64 = 0.30;
/// The discount that sells within a quarter two times in three: about 25% off. UNC / Real Estate Research Institute, 2018 [S].
const FAST_SALE: f64 = 0.25;
/// How long a private person's money trouble or change of heart lasts before their position is looked at afresh, months [K].
const MOOD_M: f64 = 24.0;
/// A deed just bought is not for sale until its closing costs are earned back and its gain is long term, months [K].
const SETTLED_M: f64 = 36.0;
/// A firm's gain on a deed held a year is taxed as long term (26 USC 1222) [S].
const FIRM_SETTLED_M: f64 = 12.0;
/// How far back an owner remembers what the building would have fetched, and the largest fall any owner shrugs off: each
/// has its own limit, evenly spread up to it, and past it asks the old price [K]. Owners who have seen a fall ask more, they do
/// not cut: Genesove and Mayer, 2001; Bokhari and Geltner, 2011. US downtown office buyers and sellers stood 20% apart at
/// the end of 2023 (MSCI, 2024) [S].
const REMEMBERS_M: usize = 60;
const FALL_MAX: f64 = 0.40;
/// What moves an owner who is not selling: 1.25 to 3 times what it would otherwise take [K]: 20% over moves one home owner in
/// ten (above), and nobody has measured further. (Land assembly pays 15 to 40%
/// over the market to people who had not planned to sell: Brooks and Lutz, 2016.)
const UNPROMPTED: (f64, f64) = (1.25, 3.0);

/// The owner's place in [0, 1) on `what`, fixed for as long as the same people own the deed.
struct Mind<'a> { s: &'a GameState, id: String }
impl Mind<'_> {
    fn u(&self, what: &str) -> f64 { mind::founding(self.s, &self.id, what) }
    /// The same, taken afresh every MOOD_M months, each owner on its own calendar.
    fn now(&self, what: &str) -> f64 {
        let k = ((self.s.month.0 + MOOD_M * self.u("calendar")) / MOOD_M).floor();
        self.u(&format!("{what}{}", crate::fmt::number_to_string(k)))
    }
}
fn holder_mind<'a>(s: &'a GameState, h: &Holder, bbl: &str) -> Mind<'a> {
    let gen = s.holderLife.as_ref().and_then(|m| m.get(&h.id)).map_or(0.0, |x| x.r#gen.0);
    Mind { s, id: format!("owner:{}|{}|{bbl}", h.id, crate::fmt::number_to_string(gen)) }
}
fn firm_mind<'a>(s: &'a GameState, r: &Rival, bbl: &str) -> Mind<'a> { Mind { s, id: format!("owner:{}|{bbl}", r.id) } }

/// How long since a private owner last had the building valued, months. Owners are valued every so often, each on its own
/// calendar; across owners the age is spread as an exponential of PRIVATE_VALUATION_AGE_M, as Ghent's holding periods
/// say. (An interval of two such spells, begun at a uniform point, gives that spread and moves with the calendar.)
pub fn valued_m_ago(s: &GameState, h: &Holder, bbl: &str) -> f64 {
    let m = holder_mind(s, h, bbl);
    let gap = max(12.0, -T::PRIVATE_VALUATION_AGE_M * (log(max(1e-9, m.u("valued a"))) + log(max(1e-9, m.u("valued b")))));
    (s.month.0 + gap * m.u("valued at")) % gap
}
/// The month's reading of `valued_m_ago`: how unadvised the owner is, and whether it names a price or asks for one.
pub fn advice(age_m: f64) -> (f64, bool) { (1.0 - 1.0 / (1.0 + age_m / 24.0), age_m < T::QUOTE_HALF_M) }

/// The best price a foot a building of this class got nearby in the last two years, or 0: what an owner nobody advises
/// has heard, and thinks its own should fetch.
fn best_nearby(s: &GameState, p: &P, rec: &ParcelRecord) -> f64 {
    let (t, cls) = (s.month.0, rec.class.as_str());
    s.comps.iter().flatten().filter(|c| c.m.0 > t - T::SALES_TAPE_M && c.cls == cls && c.bbl != rec.bbl && p.get(&c.bbl).is_some_and(|r| r.district == rec.district))
        .fold(0.0, |a, c| max(a, c.psf.0))
}

/// Prices of this class on the town's own record of rents and yields: how far they stand under their best of the last five
/// years, and how far they rose over the last one. Both 0 or more.
fn trend(e: &Econ, rec: &ParcelRecord) -> (f64, f64) {
    let cls = rec.class.as_str();
    let level = |h: &EconHistoryPoint| {
        let rent = h.effRent.as_ref().and_then(|m| m.get(cls)).or_else(|| h.rent.as_ref().and_then(|m| m.get(cls))).map_or(0.0, |v| v.0);
        let cap = h.cap.as_ref().and_then(|m| m.get(cls)).map_or(0.0, |v| v.0);
        if rent > 0.0 && cap > 0.0 { rent / cap } else { 0.0 }
    };
    let past = &e.history[e.history.len().saturating_sub(REMEMBERS_M)..];
    let now = past.last().map_or(0.0, level);
    if !(now > 0.0) { return (0.0, 0.0); }
    let best = past.iter().fold(0.0, |a, h| max(a, level(h)));
    let was = if past.len() > 12 { level(&past[past.len() - 13]) } else { 0.0 };
    (1.0 - now / best, if was > 0.0 { max(0.0, now / was - 1.0) } else { 0.0 })
}

/// Whether the owner's loan, due within the year, will need more cash than it has: what the lenders of the day would write on
/// the building (streetloans.rs roll_balloon asks the same desks when it falls due), against what is owed.
fn short_at_maturity(s: &GameState, h: &Holder, x: &StreetLoan, read: super::quote::Reading) -> bool {
    let most = streetloans::shop_offers(s, &h.id, &super::holderlife::keeper(s, h), x.value.0, x.noiYr.0, x.balance.0, Some(&x.klass), read, None).iter().fold(0.0, |a, o| max(a, o.principal));
    x.balance.0 - most > super::privatebuyers::purse(s, &h.id)
}

/// What a private owner in a hurry has to deal with, and how badly it wants out: 0 to 1 of a fast sale's discount.
fn hurry(s: &GameState, h: &Holder, m: &Mind, rec: &ParcelRecord, bbl: &str, noi: Option<f64>) -> Option<(Why, f64)> {
    let t = s.month.0;
    let mut out: Option<(Why, f64)> = None;
    let mut say = |w: Why, x: f64| if x > 0.0 && out.is_none_or(|o| x > o.1) { out = Some((w, min(1.0, x))); };
    // its loan: due within the year for more than a new one would bring, or already in arrears
    if let Some(x) = s.streetLoans.as_ref().and_then(|l| l.get(bbl)).filter(|x| x.holderId == h.id && x.balance.0 > 0.0) {
        let left = x.maturityM.0 - t;
        // (it said "coming due" of a loan with years to run: one it is behind on, or on watch because the rents do not cover its payments)
        match x.status {
            StreetLoanStatus::Current => {}
            StreetLoanStatus::Default => say(Why::Behind, 1.0),
            StreetLoanStatus::Watch => say(if left <= 12.0 { Why::LoanDue } else { Why::Bleeding }, 1.0),
        }
        if left <= 12.0 && short_at_maturity(s, h, x, streetloans::read_of(s, Some(rec))) { say(Why::LoanDue, 1.0 - 0.5 * max(0.0, left) / 12.0); }
        // the rents do not pay the interest: 14% of those who plan to sell lose money every month (Kuhlmann, 2025)
        if let Some(noi) = noi {
            let due = x.balance.0 * max(0.0, x.ratePct.0) / 100.0;
            if due > noi { say(Why::Bleeding, 0.3 + min(0.7, (due - noi) / max(1.0, due))); }
        }
    }
    if h.kind == SellerKind::Institution { return out; }
    let life = s.holderLife.as_ref().and_then(|l| l.get(&h.id));
    if hl::estate_death_m(s, h).is_some() { say(Why::Estate, 0.4 + 0.6 * m.u("estate")); }
    if life.and_then(|l| l.divorce.as_ref()).is_some_and(|d| t - d.m.0 < MOOD_M) { say(Why::Divorce, 0.4 + 0.6 * m.u("divorce")); }
    // the people who run it themselves reach the age they stop: the year before and the year after, then somebody runs it for them
    if hl::self_managed(s, h) {
        let l = hl::lives_of(s, h);
        if hl::managers(&l).into_iter().any(|j| l.principals[j].diedM.0 > t && { let d = t - hl::retire_m_of(s, h, &l, j); (-12.0..12.0).contains(&d) }) {
            say(Why::Retiring, 0.3 * m.u("retiring"));
        }
    }
    let w = m.now("mood");
    // a town out of work has more owners short of cash, in step with it
    let (cash, tired) = (PLANS_TO_SELL * NEEDS_CASH * (1.0 + super::brokercalls::cycle_down(&s.econ)), PLANS_TO_SELL * LOST_INTEREST);
    if w < cash { say(Why::NeedCash, m.now("how badly")); }
    else if w > 1.0 - tired { say(Why::Tired, 0.3 * m.now("how badly")); }
    out
}

/// The first whole month at or after `m`: what is left over from years held (149.0000000000009) is not a month more.
fn whole_month(m: f64) -> f64 { (m - 1e-6).ceil() }
/// A private owner's position. `keep` is what it needs to be no worse off for selling (its floor on a building, its own
/// read of the land on a lot); `value` what it reads the market would pay; `floor` and `noi` are a building's.
#[allow(clippy::too_many_arguments)]
pub fn private(s: &GameState, p: &P, h: &Holder, rec: &ParcelRecord, bbl: &str, keep: f64, value: f64, floor: Option<&Floor>, noi: Option<f64>) -> Stance {
    let (t, m, land) = (s.month.0, holder_mind(s, h, bbl), floor.is_none());
    // what it thinks a sale would bring: owners miss by about 15% either way, the same owner always the same way
    // (Goodman and Ittner, 1992), and lean on what they paid. A lot's `keep` is that read already.
    let thinks = if land { keep } else { deskcalls::anchored_ask(s, rec, value) * exp(T::OWNER_ERR_SIGMA * tenant::hash_normal(&m.id)) };
    let owed = s.streetLoans.as_ref().and_then(|l| l.get(bbl)).filter(|x| x.holderId == h.id).map_or(0.0, |x| x.balance.0);
    let clear = owed / (1.0 - firmplans::street_sale_cost(1_000_000.0, s) / 1_000_000.0);
    if let Some((why, x)) = hurry(s, h, &m, rec, bbl, noi) { return Stance { lowest: max(thinks * (1.0 - FAST_SALE * x), clear), why, call_m: None }; }
    // the owner who would list at its next look (listings.rs list_reviews): keeping it is worth no more than selling it
    if !land && value >= keep { return Stance { lowest: max(keep, thinks), why: Why::RightTime, call_m: None }; }
    let held_m = t - hl::owned_since_m(s, h, rec, bbl);
    // an owner with a choice looks for the coming year to bring what the last one did (Case, Shiller and Thompson, 2012)
    let (fell, rose) = if land { (0.0, 0.0) } else { trend(&s.econ, rec) };
    let took = max(keep, thinks) * (1.0 + rose);
    // (the month to call is a whole one: years held run in fractions of a year, and a month label has no name for half a month)
    let no = |why: Why, base: f64, call_m: Option<f64>| Stance { lowest: max(base, took) * (UNPROMPTED.0 + (UNPROMPTED.1 - UNPROMPTED.0) * m.u("unprompted")), why, call_m: call_m.map(whole_month) };
    let paid = deskcalls::seller_basis(s, bbl).unwrap_or(0.0);
    if held_m < SETTLED_M { return no(Why::JustBought, paid, Some(t - held_m + SETTLED_M)); }
    if !land && paid * (1.0 - T::LOSS_AVERSION) > thinks { return no(Why::Loss, paid, None); }
    // selling because the time is right: only while the town is not on its way down
    if (0.25..0.25 + PLANS_TO_SELL * RIGHT_TIME).contains(&m.now("mood")) && super::brokercalls::cycle_down(&s.econ) < 0.5 {
        return Stance { lowest: max(thinks, clear), why: Why::RightTime, call_m: None };
    }
    if h.kind == SellerKind::Institution { if m.u("core") < CORE_HOLDING { return no(Why::Content, 0.0, None); } } else {
        let l = hl::lives_of(s, h);
        let (alive, age) = l.principals.iter().filter(|q| q.diedM.0 > t && q.bornM.0 <= t).fold((0, 0.0), |(n, a), q| (n + 1, max(a, (t - q.bornM.0) / 12.0)));
        if h.kind == SellerKind::Partnership && alive > 1 {
            // a sale of the whole needs every partner (RUPA 1997 s.401; ULLCA 2006 s.407): each is as likely to want one as any owner
            // with no plan is to talk
            if (0..alive).any(|j| m.u(&format!("partner {j}")) < NOT_INTERESTED) { return no(Why::Partners, 0.0, None); }
        } else if !l.heirs.is_empty() && m.u("family") < if age >= 70.0 { FOR_FAMILY_OLD } else { FOR_FAMILY } { return no(Why::Family, 0.0, None); }
        if m.u("content") < NOT_INTERESTED { return no(Why::Content, 0.0, None); }
    }
    if fell > FALL_MAX * m.u("patience") { return Stance { lowest: took / (1.0 - fell), why: Why::OldPrice, call_m: None }; }
    // it has a price. An owner nobody advises has heard what the best one nearby got
    let heard = if land || advice(valued_m_ago(s, h, bbl)).1 { 0.0 } else { best_nearby(s, p, rec) * rec.bldgArea.0 };
    if heard > took { Stance { lowest: heard, why: Why::Neighbour, call_m: None } } else { Stance { lowest: took, why: Why::Pays, call_m: None } }
}

/// A competitor's position: the same steps, on its own plan, fund, debt and cash. `reserve` and `read` are its own terms
/// (seller.rs seller_terms: what keeping it is worth after the tax and cost of a sale, and what it reads the market at).
pub fn firm(s: &GameState, lp: &LandPx, r: &Rival, rec: &ParcelRecord, bbl: &str, reserve: f64, read: f64) -> Stance {
    let (t, m, mind) = (s.month.0, firm_mind(s, r, bbl), mind::mind_of(s, r));
    let land = rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0);
    let sell_cost = firmplans::street_sale_cost(1_000_000.0, s) / 1_000_000.0;
    let loan = s.cityLoans.as_ref().and_then(|l| l.get(bbl)).filter(|x| x.balance.0 > 0.0);
    let clear = loan.map_or(0.0, |x| x.balance.0 / (1.0 - sell_cost));
    let end = super::team::deed_end_m(s, r, bbl);
    // the new loan the desks would write it, as at the maturity itself (maturities.rs), and the cash it has for the rest
    let short = |x: &CityLoan| {
        let mk = mark::mark_asset(s, lp, r, rec, true);
        x.balance.0 - maturities::street_refi(s, r, x, super::balloon::read_of(s, rec, Some(mark::asset_grade(s, r, rec))), mk.v, mk.noi).principal > max(0.0, r.cash.0)
    };
    let mut urge: Option<(Why, f64)> = None;
    let mut say = |w: Why, x: f64| if x > 0.0 && urge.is_none_or(|o| x > o.1) { urge = Some((w, min(1.0, x))); };
    if r.stressMs.is_some_and(|v| v.0 > 4.0) { say(Why::Trouble, 1.0); }
    if r.homeBy.is_some() || r.sellByM.is_some() { say(Why::PlanEnd, 0.6); }
    // its loan is in arrears, or the rents do not pay the interest: a private owner in the same place is in a hurry (hurry, above)
    if let Some(x) = loan.filter(|x| x.status != CityLoanStatus::Current) {
        if x.status == CityLoanStatus::Workout { say(Why::Behind, 1.0); }
        else if !land {
            let (due, noi) = (x.balance.0 * max(0.0, x.ratePct.0) / 100.0, mark::mark_asset(s, lp, r, rec, true).noi);
            if due > noi { say(Why::Bleeding, 0.3 + min(0.7, (due - noi) / max(1.0, due))); }
        }
    }
    if let Some(e) = end { if e - t <= 18.0 { say(Why::PlanEnd, 1.0 - 0.8 * max(0.0, e - t) / 18.0); } }
    if let Some(x) = loan { let left = x.maturityM.0 - t; if left <= 12.0 && !land && short(x) { say(Why::LoanDue, 1.0 - 0.5 * max(0.0, left) / 12.0); } }
    if let Some((why, x)) = urge { return Stance { lowest: max(read * (1.0 - FAST_SALE * x), clear), why, call_m: None }; }
    let took = max(reserve, read);
    let no = |why: Why, base: f64, call_m: Option<f64>| {
        // a firm is run for its return: it moves for less over its number than a family does
        Stance { lowest: max(base, took) * (1.0 + (UNPROMPTED.0 - 1.0) * (1.0 + 3.0 * m.u("unprompted"))), why, call_m: call_m.map(whole_month) }
    };
    // (a firm the town opened with has no date for what it held then: it did not just buy it)
    let bought_m = r.heldSince.as_ref().and_then(|h| h.get(bbl)).map_or(f64::INFINITY, |m| t - m.0);
    if land {
        if r.siteScheme.as_ref().is_some_and(|x| x.get(bbl).is_some()) { return no(Why::OwnSite, 0.0, None); }
        // a lot is bought to build on or sell on: no firm lets one go for less than it has in it
        return Stance { lowest: max(reserve, deskcalls::seller_basis(s, bbl).unwrap_or(0.0) / (1.0 - sell_cost)), why: Why::Pays, call_m: None };
    }
    let paid = deskcalls::seller_basis(s, bbl).unwrap_or(0.0);
    if let Some(w) = r.works.as_ref().and_then(|w| w.get(bbl)).filter(|w| w.doneM.0 > t) { return no(Why::MidPlan, paid, Some(w.doneM.0 + 12.0)); }
    if bought_m < FIRM_SETTLED_M { return no(Why::JustBought, paid, Some(t - bought_m + FIRM_SETTLED_M)); }
    // a plan with an end is not broken off before it is half done
    if let crate::state::Nullable::Val(y) = &mind.holdYears { if bought_m < 6.0 * y.0 { return no(Why::MidPlan, paid, Some(t - bought_m + 12.0 * y.0)); } }
    if paid * (1.0 - T::LOSS_AVERSION) > read { return no(Why::Loss, paid, None); }
    let fell = trend(&s.econ, rec).0;
    if fell > FALL_MAX * m.u("patience") { return Stance { lowest: max(reserve, read / (1.0 - fell)), why: Why::OldPrice, call_m: None }; }
    // it lists at the same number (rivalsmonth.rs): what keeping it is worth, after the tax and cost of selling it
    Stance { lowest: reserve, why: Why::Pays, call_m: None }
}

/// The owner's words: short, in its own voice, true to its reason, and never what it would take.
pub fn says(st: &Stance, h: Option<&Holder>, blind: bool) -> String {
    let firm = h.is_none() || h.is_some_and(|h| h.kind == SellerKind::Institution);
    let when = st.call_m.map(super::econ::month_label);
    match st.why {
        Why::Family => "No. This one stays in the family.".into(),
        Why::JustBought => format!("No. We only just bought it. Call me in {}.", when.unwrap_or_default()),
        Why::Partners => "My partners and I don't agree on selling.".into(),
        Why::Loss => "Not at today's prices. I can wait.".into(),
        Why::Content if firm => "It's a core holding. We're not looking to sell.".into(),
        Why::Content => "I'm not looking to sell.".into(),
        Why::MidPlan => format!("We're partway through our plan for it. Call us in {}.", when.unwrap_or_default()),
        Why::OwnSite => "We're going to build on it ourselves.".into(),
        Why::Pays if firm => if blind { "It isn't for sale, but we'd read an offer." } else { "We'd sell at the right number, and this is it." }.into(),
        Why::Pays => if blind { "I'm in no rush. What would you pay?" } else { "I'm in no rush. That's my number." }.into(),
        Why::Neighbour => if blind { "I know what they're getting around here. Try me." } else { "I know what they're getting around here. That's my price." }.into(),
        Why::OldPrice => if blind { "It was worth more a while back, and it will be again. Try me." } else { "It was worth more a while back, and it will be again. That's my price." }.into(),
        Why::RightTime => if blind { "I've been thinking about it. Make an offer." } else { "I've been thinking about it. That's what I want." }.into(),
        Why::Tired => "I've had this place long enough. Let's talk.".into(),
        Why::NeedCash => "I could use the money somewhere else.".into(),
        Why::Estate => "We're settling the estate and would like this finished.".into(),
        Why::Divorce => "We're splitting things up. I'd talk about it.".into(),
        Why::Retiring => "I'm getting too old to run it myself.".into(),
        Why::LoanDue => "The loan is coming due, so your timing is good.".into(),
        Why::Behind => "We're behind on the loan, so your timing is good.".into(),
        Why::Bleeding => "It costs me more than it brings in right now.".into(),
        Why::PlanEnd => "We're near the end of our plan and would sell.".into(),
        Why::Trouble => "We're raising cash and would look at an offer.".into(),
    }
}
/// `x` as an owner's lowest price, with what the caller's hold on the block adds, to the thousand.
pub fn number(x: f64, pressure: f64) -> f64 { round(x * (1.0 + holdout(pressure)) / 1000.0) * 1000.0 }
/// actions.ts: what an owner adds for a caller who already holds this share of its neighbours.
pub fn holdout(pressure: f64) -> f64 { 0.22 * pressure + 0.55 * crate::fmath::pow(pressure, 3.0) }
