//! THE FIRM'S DEVELOPMENT REVIEW (dev.ts `firmDevReviews` / `firmDevReview`, step 7 PR 7.10; RUST_PORT_PLAN.md
//! phase 3 item 5): each living building firm works its team's looks over its passive leads and its canvass,
//! prices its own scheme on each site, and commits the most dollars of surplus first while its team
//! has places and its money reaches (`commitPlan`). A site it would build but cannot take is an opening a new shop
//! sets up for (`noteOpening`). With the helpers it needs: teamFor's looks, worthClearing, assembledLandBasis,
//! tierProfit (with reserveGap), retailWantsMixed, cityCoverage, the land contract's deposit legs (depositLeg,
//! raiseContract, dropProposal) and beliefs.ts whyBelief.
use std::collections::HashSet;
use crate::fxhash::{FxBuild, FxMap};
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::tables as T;

/// A set with FxHash, for lookup only (fxhash.rs).
pub(super) type FxSet<T> = HashSet<T, FxBuild>;

/// acquire.ts DEPOSIT_PCT: the deposit paid at signing, as a share of the price.
const DEPOSIT_PCT: f64 = 0.015;
/// dev.ts RETAIL_YIELDS_ABOVE: where standalone shops stop making sense (floors).
const RETAIL_YIELDS_ABOVE: f64 = 6.0;

fn truthy(x: Option<JsNum>) -> bool { x.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) }
fn lead_of(use_: &str) -> &'static str { super::devmonth::dominant_of(&super::groundbreak::dev_mix(use_)) }

/// devTeam.ts teamFor(s, r).L: the stored team's looks, or the sizing read off the record without storing it.
pub fn team_looks(s: &GameState, r: &Rival) -> Option<f64> {
    if r.failedM.is_some() || r.retiredM.is_some() { return None; }
    if super::mind::mind_of(s, r).build == BuildMode::None { return None; }
    if let Some(t) = &r.devTeam { return Some(t.L.0); }
    super::room::dev_team_sized(s, r).map(|t| t.l)
}

/// proforma.ts maxCoverageFor (dev.ts cityCoverage), the street's programme: one use's own limit, the mixed
/// stack's tightest.
pub fn city_coverage(use_: &str) -> f64 {
    let lim = |k: &str| super::appr::BUILT_CLASSES.iter().position(|c| *c == k).map_or(1.0, |i| crate::land::value::MAX_COVERAGE[i]);
    if use_ != "mixed" { return min(1.0, lim(use_)); }
    let mut cap = 1.0;
    for (k, v) in super::groundbreak::dev_mix(use_).0.iter() { if v.0 > 0.0 { cap = min(cap, lim(k)); } }
    cap
}

/// dev.ts retailWantsMixed: a site the market would put more than six floors on is a mixed building.
pub fn retail_wants_mixed(s: &GameState, rec: &ParcelRecord) -> bool {
    let kr = super::land::rec_of(rec, &s.econ).unwrap_or_else(|| panic!("firmreview: a lot the land kernel will not take"));
    let Some(mk) = super::land::market_kept(&s.econ) else { return false };
    let sc = crate::land::residual_scheme(&kr, &crate::land::Ctx::new(&mk));
    sc.is_some_and(|b| b.floors > RETAIL_YIELDS_ABOVE)
}

/// dev.ts worthClearing: the land market has a builder winning the lot, and its residual less the wreck is more
/// than the building earns as it stands. The site cleared, $, which is then its redevelopmentBasis (devfeas.rs); None
/// where it is not worth clearing.
pub(super) fn worth_clearing(s: &GameState, rec: &ParcelRecord, mk: &crate::land::market::Market) -> Option<f64> {
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { return None; }
    let e = &s.econ;
    let lp = super::value::LandPx::new(e, Some(mk));
    let (psf, winner) = lp.read(rec).unwrap_or_else(|| panic!("firmreview: a lot the land kernel will not take"));
    if winner != 0 { return None; }
    let grade = super::flats::grade_of(s, rec);
    let cleared = psf * rec.lotArea.0 - super::value::wreck_cost(rec.bldgArea.0, e.costIdx.0);
    (cleared > super::value::income_value_as_is(rec, e, grade, None)).then_some(cleared)
}

/// The neighbours folded into a site with what each one's owner is paid, and the legal and title work.
#[derive(Default, Clone)]
pub struct Folded { pub lots: Vec<(String, f64)>, pub legal: f64 }

/// dev.ts assembledLandBasis: the lead lot at its owner's ask, each neighbour at what its holder is expected to
/// take, and the assembly's legal and title work; the neighbours merged into the lead lot (mutates s.merged).
/// Returns the whole basis, and how much of it is owed to somebody other than the lead lot's owner.
pub(super) fn assembled_land_basis(s: &mut GameState, p: &JsMap<ParcelRecord>, mk: &crate::land::market::Market, bbl: &str, kids: &[String]) -> (f64, Folded) {
    let basis = assembled_basis(s, p, mk, bbl, kids, None);
    fold_in(s.merged.get_or_insert_with(JsMap::new), bbl, kids);
    basis
}
fn fold_in(merged: &mut JsMap<String>, bbl: &str, kids: &[String]) { for k in kids { merged.set(k, bbl.to_string()); } }
/// assembled_land_basis, read only: nothing merged yet. `cleared`: what the lead lot costs where a building stands on it
/// (worth_clearing), where that has been read.
fn assembled_basis(s: &GameState, p: &JsMap<ParcelRecord>, mk: &crate::land::market::Market, bbl: &str, kids: &[String], cleared: Option<f64>) -> (f64, Folded) {
    let mut snap = super::lots::TownSnap::new(s, p);
    let own = super::lots::resolve_rec(p, s, &mut snap, bbl).unwrap();
    let mut kids_price = 0.0;
    let mut folded = Folded { lots: Vec::new(), legal: (45_000.0 + 30_000.0 * (kids.len() as f64 + 1.0)) * s.econ.costIdx.0 };
    for k in kids { let kr = super::lots::resolve_rec(p, s, &mut snap, k).unwrap(); let px = super::devfeas::redevelopment_basis(s, &kr, mk); kids_price += px; folded.lots.push((k.clone(), px)); }
    let lp = super::value::LandPx::new(&s.econ, Some(mk));
    let standing = own.class != AssetClass::Land && own.bldgArea.0 > 0.0;
    let lead = cleared.unwrap_or_else(|| if standing { super::devfeas::redevelopment_basis(s, &own, mk) } else { super::listings::owner_ask_psf(&lp, &own, s) * own.lotArea.0 });
    let total = lead + kids_price + folded.legal;
    (round(total), folded)
}

/// dev.ts reserveGap: the capital plan beyond the market spec's, as a share of the scheme's value at the exit yield.
pub fn reserve_gap(p: &super::devplan::Plan) -> f64 {
    let cx = if p.stab_noi > 0.0 && p.exit_yield > 0.0 { p.upkeep_cx * (p.exit_yield / 100.0) / p.stab_noi } else { f64::NAN };
    if !(cx > 0.0) { return 0.0; }
    cx * (1.0 - super::dealview::spec_wear_mult(Some(0.5)) / super::dealview::spec_wear_mult(Some(p.spec)))
}
/// dev.ts tierProfit: the finished building's value at the exit yield less the money that goes in and the income
/// forgone while it lets.
pub fn tier_profit(p: &super::devplan::Plan) -> f64 {
    if p.exit_yield > 0.0 { p.stab_noi / (p.exit_yield / 100.0 + reserve_gap(p)) - p.basis_total - p.lease_up_forgone } else { f64::NEG_INFINITY }
}

/// dev.ts noteOpening: a scheme a firm would build but could not take, an opening for a new shop (one per lot).
pub fn note_opening(s: &mut GameState, bbl: &str, basis: f64, ltc: f64, land: Option<f64>) {
    let month = s.month;
    let o = s.builderOpenings.get_or_insert_with(Vec::new);
    if o.iter().any(|x| x.bbl == bbl) { return; }
    o.push(GameStateBuilderOpeningsItem { bbl: bbl.to_string(), basis: JsNum(round(basis)), ltc: JsNum(fixed(ltc, 3)), m: month,
        land: land.filter(|x| x.is_finite()).map(|x| JsNum(round(x))) });
}

/// dev.ts depositLeg: a deposit paid at signing (amt > 0), or handed back (amt < 0), between a firm and a holder.
pub(super) fn deposit_leg(s: &mut GameState, ri: usize, holder: &str, amt: f64) {
    let amt = round(amt);
    if amt == 0.0 || amt.is_nan() { return; }
    s.rivals[ri].cash = JsNum(s.rivals[ri].cash.0 - amt);
    let cash = s.holderCash.get_or_insert_with(JsMap::new);
    let was = cash.get(holder).map_or(0.0, |v| v.0);
    cash.set(holder, JsNum(round(was + amt)));
}
fn rival_ix(s: &GameState, id: Option<&str>) -> Option<usize> { id.and_then(|id| s.rivals.iter().position(|r| r.id == id)) }
/// A plan on file, as the review holds it: its lot, its firm and the month it was decided (the TS object's identity).
fn plan_ix(s: &GameState, key: &(String, Option<String>, f64)) -> Option<usize> {
    s.cityPlans.as_deref()?.iter().position(|p| p.bbl == key.0 && p.firmId == key.1 && p.decidedM.0 == key.2)
}
/// dev.ts raiseContract: a losing proposal's limit lifts the standing contract's price toward it, never past the
/// winner's own limit; the deposit topped up.
fn raise_contract(s: &mut GameState, pi: usize, bid: f64) {
    let (firm, holder, top) = {
        let p = &mut s.cityPlans.as_mut().unwrap()[pi];
        let Some(c) = p.contract.as_mut() else { return };
        let price = round(min(c.limit.0, max(c.price.0, bid)));
        if price <= c.price.0 { return; }
        c.price = JsNum(price);
        (p.firmId.clone(), c.holder.clone(), round(price * DEPOSIT_PCT) - c.deposit.0)
    };
    let Some(fi) = rival_ix(s, firm.as_deref()) else { return };
    let p = &s.cityPlans.as_ref().unwrap()[pi];
    let dep = p.contract.as_ref().unwrap().deposit.0;
    if let Some(h) = holder { if dep > 0.0 && top > 0.0 {
        deposit_leg(s, fi, &h, top);
        let c = s.cityPlans.as_mut().unwrap()[pi].contract.as_mut().unwrap();
        c.deposit = JsNum(c.deposit.0 + top);
    } }
}
/// dev.ts dropProposal: a proposal out-bid in its own month: the holder returns its deposit, the plan comes off file.
fn drop_proposal(s: &mut GameState, pi: usize) {
    let p = s.cityPlans.as_ref().unwrap()[pi].clone();
    if let Some(fi) = rival_ix(s, p.firmId.as_deref()) { super::landclose::refund(s, fi, &p); }
    s.cityPlans.as_mut().unwrap().remove(pi);
}

/// beliefs.ts beliefOf, the whole class belief: the firm's own, the street's, or the survey's.
fn class_belief(s: &GameState, id: &str, k: &str) -> ClassBelief {
    let b = s.beliefs.as_ref();
    b.and_then(|b| b.get(id)).and_then(|a| a.c.get(k)).or_else(|| b.and_then(|b| b.get("street")).and_then(|a| a.c.get(k)))
        .cloned().unwrap_or_else(|| super::beliefs::from_survey(s, k))
}
/// beliefs.ts whyBelief: what a firm underwrote for a class this quarter, on the cause ledger once.
fn why_belief(s: &mut GameState, ri: usize, k: &str) -> f64 {
    let (id, who) = (s.rivals[ri].id.clone(), s.rivals[ri].name.clone());
    let q = (s.month.0 / 3.0).floor();
    let key = format!("belief:{id}:{k}:{}", crate::fmt::number_to_string(q));
    let k = k.to_string();
    super::why::why_once(s, &key, |s| {
        let b = class_belief(s, &id, &k);
        let shop = super::beliefs::shop_of(s, &id);
        let nc = b.nC.0;
        let mut from: Vec<String> = Vec::new();
        if nc > 0.0 {
            let i = shop.get(1..).and_then(|x| x.parse::<f64>().ok()).filter(|v| *v != 0.0 && !v.is_nan()).unwrap_or(0.0);
            from.push(format!("{} lease{} through {} this quarter", crate::fmt::number_to_string(nc), if nc == 1.0 { "" } else { "s" }, super::listings::house_broker_name(s, i)));
        }
        if b.ownSf.0 > 0.0 { from.push(format!("its own {}k sf", crate::fmt::number_to_string(round(b.ownSf.0 / 1000.0)))); }
        from.push(format!("a survey {} months old", crate::fmt::number_to_string(b.lagM.0)));
        let seen: Vec<f64> = b.seen.iter().map(|x| x.0).collect();
        let trail = if seen.len() >= 2 {
            let n = seen.len();
            crate::fmath::pow(seen[n - 1] / seen[(n as isize - 5).max(0) as usize], 1.0 / min(4.0, n as f64 - 1.0) * 4.0) - 1.0
        } else { 0.0 };
        let mut n = JsMap::new();
        n.set("g", JsNum(fixed(b.g.0 * 100.0, 2))); n.set("vac", JsNum(fixed(b.vac.0 * 100.0, 2))); n.set("dgYr", JsNum(fixed(b.dg.0 * 1200.0, 2)));
        n.set("cap", JsNum(fixed(b.cap.0, 2))); n.set("comps", b.nC); n.set("lagM", b.lagM);
        let t = format!("{who} assumed {}% real {} rent growth (it has seen {}% over the last year) and {}% vacancy: {}",
            crate::fmt::to_fixed(b.g.0 * 100.0, 1), T::get(T::CAP_CLASS_WORD, &k).unwrap_or(&k), crate::fmt::to_fixed(trail * 100.0, 1), crate::fmt::to_fixed(b.vac.0 * 100.0, 1), from.join(", "));
        super::why::Ev { k: "belief.rent".into(), a: WhyEventA::from_js("rival"), aid: Some(id.clone()), name: Some(who.clone()), bbl: None, n: Some(n), t, m: None }
    }, |_| Vec::new())
}

/// One scheme a firm would commit to (commitPlan's `b`).
pub struct Commit {
    pub bbl: String, pub rec: ParcelRecord, pub use_: String, pub floors: f64, pub plate: f64, pub spec: f64, pub ltc: f64,
    pub kids: Vec<String>, pub folded: Folded, pub land: f64, pub limit: f64, pub sf: f64, pub contest: Option<(String, Option<String>, f64)>, pub redev: bool,
}
/// dev.ts commitPlan: the plan on file with its land contract (the deposit paid at signing), the out-bid rival's
/// proposal dropped, the decision on the cause ledger and in the month's orders. False when the firm's cash cannot
/// pay the deposit. `firm`: the deciding firm (None for the public record's plan); `owner`: whose plan it is.
#[allow(clippy::too_many_arguments)]
pub fn commit_plan(s: &mut GameState, firm: Option<usize>, b: &Commit, owner: &str, ago: f64, quiet: bool, booked: bool) -> bool {
    let lead = lead_of(&b.use_);
    let hid = s.streetDeedHolder.as_ref().and_then(|h| h.get(&b.bbl)).cloned();
    let contest = b.contest.as_ref().and_then(|k| plan_ix(s, k));
    let mut contract: Option<GameStateCityPlansItemContract> = None;
    // Every lot of the site is signed for, each owner with a price and a deposit of its own. A site of several lots used to
    // be held for its three months on no contract and no money.
    let mut lots: Vec<ContractLot> = Vec::with_capacity(b.kids.len());
    for (k, px) in &b.folded.lots {
        let Some(holder) = s.streetDeedHolder.as_ref().and_then(|h| h.get(k)).cloned() else { break };
        let price = round(*px);
        lots.push(ContractLot { bbl: k.clone(), price: JsNum(price), deposit: JsNum(if firm.is_some() && booked { round(price * DEPOSIT_PCT) } else { 0.0 }), holder });
    }
    if let Some(h) = hid { if lots.len() == b.kids.len() {
        // (what the neighbours and the lawyers cost comes off what the lead lot is worth to the firm)
        let rest = lots.iter().fold(0.0, |a, l| a + l.price.0) + if lots.is_empty() { 0.0 } else { round(b.folded.legal) };
        let (land, limit) = (b.land - rest, b.limit - rest);
        let runner = contest.and_then(|i| s.cityPlans.as_ref().unwrap()[i].contract.as_ref().map(|c| c.limit.0)).unwrap_or(0.0);
        let price = max(0.0, round(min(limit, max(land, runner))));
        let deposit = if firm.is_some() && booked { round(price * DEPOSIT_PCT) } else { 0.0 };
        if let Some(fi) = firm { if lots.iter().fold(deposit, |a, l| a + l.deposit.0) > max(0.0, s.rivals[fi].cash.0) { return false; } }
        contract = Some(GameStateCityPlansItemContract { price: JsNum(price), deposit: JsNum(deposit), holder: Some(h), limit: JsNum(round(limit)), lots: if lots.is_empty() { None } else { Some(lots) } });
    } }
    if let (Some(fi), false) = (firm, quiet) {
        let (id, name) = (s.rivals[fi].id.clone(), s.rivals[fi].name.clone());
        let (g, _) = super::beliefs::belief_of(s, Some(&id), lead);
        let vac = class_belief(s, &id, lead).vac.0;
        let vac_now = s.econ.cityVac.get(lead).map_or(0.0, |v| v.0);
        let mut n = JsMap::new();
        n.set("floors", JsNum(b.floors)); n.set("g", JsNum(fixed(g * 100.0, 2))); n.set("vacBelieved", JsNum(fixed(vac * 100.0, 2))); n.set("vacNow", JsNum(fixed(vac_now * 100.0, 2)));
        let t = format!("{name} committed to {} floor{} of {} at {}, on {}% rent growth and {}% vacancy as it read them",
            crate::fmt::number_to_string(b.floors), if b.floors == 1.0 { "" } else { "s" }, match b.use_.as_str() { "multifamily" => "apartments", "mixed" => "mixed use", u => u }, b.rec.address, crate::fmt::to_fixed(g * 100.0, 1), crate::fmt::to_fixed(vac * 100.0, 1));
        let cause = why_belief(s, fi, lead);
        super::why::why(s, super::why::Ev { k: "dev.commit".into(), a: WhyEventA::from_js("rival"), aid: Some(id), name: Some(name), bbl: Some(b.bbl.clone()), n: Some(n), t, m: None }, &[Some(cause)]);
    }
    if let Some(i) = contest { drop_proposal(s, i); }
    if let (Some(fi), Some(c)) = (firm, contract.as_ref()) {
        if c.deposit.0 != 0.0 { deposit_leg(s, fi, c.holder.as_deref().unwrap(), c.deposit.0); }
        for l in c.lots.iter().flatten() { if l.deposit.0 != 0.0 { deposit_leg(s, fi, &l.holder, l.deposit.0); } }
    }
    let month = s.month.0;
    s.cityPlans.get_or_insert_with(Vec::new).push(GameStateCityPlansItem {
        bbl: b.bbl.clone(), r#use: b.use_.clone(), floors: JsNum(b.floors), plate: JsNum(b.plate), spec: JsNum(b.spec), ltc: JsNum(b.ltc),
        decidedM: JsNum(month - ago), breakM: JsNum(month - ago + T::CLOSE_WINDOW_M), firmId: Some(owner.to_string()),
        assemble: if b.kids.is_empty() { None } else { Some(b.kids.clone()) }, redev: if b.redev { Some(true) } else { None }, contract,
        lead: TenantUse::from_js(lead), sf: Some(JsNum(round(b.sf))), builderId: None,
    });
    // signed, so the owner takes it off the market (a lender's or a court's sale goes on)
    let off: Vec<&String> = std::iter::once(&b.bbl).chain(&b.kids).filter(|x| under_contract(s, x).is_some()).collect();
    s.listings.retain(|l| !off.contains(&&l.bbl) || l.distress == Some(true) || l.receiverFor.is_some() || l.loanBasis.is_some());
    let dm = s.econ.decidedMonth.get_or_insert_with(|| { let mut m = JsMap::new(); for k in ["office", "retail", "multifamily", "industrial"] { m.set(k, JsNum(0.0)); } m });
    if booked { let was = dm.get(lead).map_or(0.0, |v| v.0); dm.set(lead, JsNum(was + round(b.sf))); }
    true
}

/// THE CONTRACT ON A SITE, if a builder has signed for it, alone or as one of several lots it is putting together. It binds the
/// owner until the builder closes or walks, within the window any buyer has (landclose.rs), or fails: the lot is off the market, and only a sale the owner does not choose (its
/// lender's, a court's) ends it. Owners used to go on listing and selling sites they had signed away, and 3 signed schemes in
/// 10 died of it. (A builder's own lot is nobody else's promise.)
pub fn under_contract<'a>(s: &'a GameState, bbl: &str) -> Option<&'a GameStateCityPlansItem> {
    s.cityPlans.iter().flatten().find(|pl| s.month.0 <= super::landclose::closes_m(pl) && (pl.bbl == bbl || pl.assemble.as_ref().is_some_and(|a| a.iter().any(|x| x == bbl)))
        && pl.firmId.as_deref().is_some_and(|f| !f.is_empty() && crate::state::firm_of(&s.rivals, bbl).is_none_or(|i| s.rivals[i].id != f)))
}
/// Every lot `under_contract` finds a contract on.
pub(super) fn all_under_contract(s: &GameState) -> FxSet<&str> {
    let mut out: FxSet<&str> = Default::default();
    for pl in s.cityPlans.iter().flatten() {
        let Some(f) = pl.firmId.as_deref().filter(|f| !f.is_empty() && s.month.0 <= super::landclose::closes_m(pl)) else { continue };
        for b in std::iter::once(&pl.bbl).chain(pl.assemble.iter().flatten()) {
            if crate::state::firm_of(&s.rivals, b).is_none_or(|i| s.rivals[i].id != f) { out.insert(b.as_str()); }
        }
    }
    out
}
/// What the owner of a signed site answers a buyer.
pub fn contract_answer(s: &GameState, pl: &GameStateCityPlansItem) -> String {
    let who = pl.firmId.as_deref().and_then(|id| s.rivals.iter().find(|r| r.id == id)).map_or("Another builder", |r| r.name.as_str());
    format!("{who} has this site under contract. They buy it or walk away by {}.", super::econ::month_label(super::landclose::closes_m(pl)))
}

struct Cand { c: Commit, plan: super::devplan::Plan, deal: super::investors::JvDeal, eq: f64, surplus: f64 }

/// A site as a firm prices it: the scheme it would build (its use, floors and the neighbours it would take in), the
/// plan at the spec that pays best, and what the site is worth to the firm on that plan.
struct Priced { use_: &'static str, floors: f64, plate: f64, spec: f64, kids: Vec<String>, folded: Folded, u: super::devplan::Underwriting, worth: f64 }
/// What the firm's pricing of any site reads beside the site itself.
struct Pricer<'a> { r: &'a Rival, map: super::citygrowth::Map<'a>, mk: &'a crate::land::market::Market, stretch: f64, ltv_max: f64 }
impl Pricer<'_> {
    /// The firm's own scheme on the site, underwritten: None where it has none or the site is not worth its price.
    /// `cleared`: the site cleared, where a building stands on it (worth_clearing). `contested`: another builder has the
    /// lot under contract, so it is priced alone. Reads the state only.
    fn price(&self, s: &GameState, rec: &ParcelRecord, cleared: Option<f64>, contested: bool) -> Option<Priced> {
        let (p, mk, bbl) = (self.map.p, self.mk, rec.bbl.as_str());
        // the finish its own crews know (mind.rs build_cost_at), then a plain building
        let m = super::mind::mind_of(s, self.r);
        let own = m.edge.spec.map_or(0.5, |v| v.0);
        let ds = super::citygrowth::dev_scheme(s, self.r, rec, mk, Some(&self.map))?;
        let kids: Vec<String> = if contested { Vec::new() } else { ds.kids.into_iter().map(|k| k.0).collect() };
        // the site with its neighbours in it, as it would stand
        let assembled = (!kids.is_empty()).then(|| {
            let mut merged = s.merged.clone().unwrap_or_default();
            fold_in(&mut merged, bbl, &kids);
            super::lots::resolve_rec_on(p, s, Some(&merged), &mut super::lots::TownSnap::new(s, p), bbl).unwrap()
        });
        let (land_ov, folded) = if assembled.is_some() { let (l, f) = assembled_basis(s, p, mk, bbl, &kids, cleared); (Some(l), f) } else { (cleared, Folded::default()) };
        let site = assembled.as_ref().unwrap_or(rec);
        let use_: &'static str = if ds.on.use_ == "retail" && retail_wants_mixed(s, site) { "mixed" } else { ds.on.use_ };
        let plate = city_coverage(use_);
        let product = ds.product.map(|i| crate::land::products::PRODUCTS[i].key);
        let uw = |land: Option<f64>, sp: f64| super::devplan::underwrite_site(s, p, site, use_, ds.floors, plate, land, T::CLOSE_WINDOW_M, product, sp, Some(self.ltv_max));
        // the sum its start will be held to (breakplans.rs), on the same plan
        let worth_of = |u: &super::devplan::Underwriting| super::streetread::site_worth(s, self.r, &u.plan, use_, mk, self.stretch);
        let pays = |sp: f64| { let u = uw(land_ov, sp)?; let w = worth_of(&u); (w - u.plan.land_basis >= 0.0).then_some((u, w, sp)) };
        let (mut u, mut worth, spec) = pays(own).or_else(|| if own != 0.5 { pays(0.5) } else { None })?;
        let land = u.plan.land_basis;
        let mut tier_spec = spec;
        let profit = |p: &super::devplan::Plan| tier_profit(p) + (1.0 - super::mind::build_cost_at(&m, p.spec)) * p.hard_cost;
        if u.clears {
            let mut best = profit(&u.plan);
            for t in T::BUILD_TIERS {
                if t.1 == spec { continue; }
                // the ground costs the same at every spec
                let Some(ut) = uw(Some(land), t.1) else { continue };
                if !ut.clears || ut.financeable != u.financeable { continue; }
                let pr = profit(&ut.plan);
                if pr > best { best = pr; u = ut; tier_spec = t.1; }
            }
        }
        if tier_spec != spec {
            worth = worth_of(&u);
            if !(worth - land >= 0.0) { return None; }
        }
        // it signs only for what it would start on the same numbers (breakplans.rs)
        if !super::breakplans::would_build(worth, super::breakplans::left_alone(s, self.r, site, mk), land) { return None; }
        Some(Priced { use_, floors: ds.floors, plate, spec: tier_spec, kids, folded, u, worth })
    }
}

/// What this firm would sign for on a lot today, by the test its own review puts to every site: its plan there, and what the
/// site is worth to it over the ground's price. None: a lot it would leave, or one that is not there to sign for.
pub fn would_sign(s: &GameState, p: &JsMap<ParcelRecord>, adj: Option<&JsMap<Vec<String>>>, mk: &crate::land::market::Market, stretch: f64, r: &Rival, bbl: &str) -> Option<(super::devplan::Plan, f64)> {
    let taken = s.holdings.get(bbl).is_some() || s.developments.get(bbl).is_some() || s.cityJobs.iter().flatten().any(|j| j.bbl == bbl)
        || s.merged.as_ref().and_then(|m| m.get(bbl)).is_some_and(|v| !v.is_empty()) || s.civicLand.as_ref().is_some_and(|c| c.get(bbl).is_some())
        || crate::state::firm_of(&s.rivals, bbl).is_some()
        || s.cityPlans.iter().flatten().any(|pl| pl.bbl == bbl || pl.assemble.iter().flatten().any(|k| k == bbl));
    if taken { return None; }
    let (rec, cleared) = screen(s, mk, super::lots::resolve_rec(p, s, &mut super::lots::TownSnap::new(s, p), bbl)?)?;
    let pricer = Pricer { r, map: super::citygrowth::Map { p, adj }, mk, stretch, ltv_max: super::mind::job_ltv(&super::mind::mind_of(s, r)) };
    let x = pricer.price(s, &rec, cleared, false)?;
    if !x.u.financeable && !super::streetread::builds_without_bank(s, r) { return None; }
    let over = x.worth - x.u.plan.land_basis;
    Some((x.u.plan, over))
}

/// The schemes on file as a firm's turn comes: each by its lot (its place on the list), and the lots they take into
/// their sites. Lookup only.
#[derive(Debug, PartialEq)]
struct OnFile { by_lot: FxMap<String, usize>, promised: FxSet<String> }
impl OnFile {
    fn of(s: &GameState) -> OnFile {
        let plans = || s.cityPlans.iter().flatten();
        OnFile { by_lot: plans().enumerate().map(|(i, pl)| (pl.bbl.clone(), i)).collect(), promised: plans().flat_map(|pl| pl.assemble.iter().flatten().cloned()).collect() }
    }
    fn plan<'a>(&self, s: &'a GameState, bbl: &str) -> Option<&'a GameStateCityPlansItem> { self.by_lot.get(bbl).map(|&i| &s.cityPlans.as_ref().unwrap()[i]) }
    /// Whether the firm may bid for the lot: nobody has a scheme there, or only a rival's contract signed this month.
    fn open_to(&self, s: &GameState, rid: &str, month: f64, bbl: &str) -> bool {
        !self.promised.contains(bbl) && self.plan(s, bbl).is_none_or(|f| f.firmId.as_deref().is_some_and(|x| !x.is_empty() && x != rid) && f.decidedM.0 == month && f.contract.is_some())
    }
}
/// A lot as any firm's screen finds it: its record and, where a building stands on it, what the site is worth cleared.
/// None: not a site.
type Screened = Option<(ParcelRecord, Option<f64>)>;
fn screen(s: &GameState, mk: &crate::land::market::Market, rec: ParcelRecord) -> Screened {
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { return (rec.lotArea.0 >= 1500.0).then_some((rec, None)); }
    let bbl = rec.bbl.as_str();
    if s.streetDeedHolder.as_ref().and_then(|h| h.get(bbl)).is_none() { return None; }
    if super::appraise::land_lease_of(s, bbl).is_some() || s.cityGroundLeases.as_ref().is_some_and(|g| g.get(bbl).is_some()) || s.landmarks.as_ref().is_some_and(|l| l.get(bbl).is_some()) { return None; }
    worth_clearing(s, &rec, mk).map(|cleared| (rec, Some(cleared)))
}

/// dev.ts firmDevReviews: every living firm with a team reviews, in turn from a different firm each month. `keys` is
/// the table's lots.
pub fn firm_dev_reviews(s: &mut GameState, p: &JsMap<ParcelRecord>, keys: &[String], adj: Option<&JsMap<Vec<String>>>) {
    let firms: Vec<usize> = (0..s.rivals.len()).filter(|&i| { let r = &s.rivals[i]; r.failedM.is_none() && r.retiredM.is_none() && team_looks(s, r).is_some() }).collect();
    let town = super::citygrowth::Districts::of_table(p, keys);
    // a review writes the firms' cash and pencils, the schemes on file, the tape and the news: the market, a lot's record
    // and all that `free` asks are the same at the last firm's turn as at the first's
    let mk = super::land::market_kept(&s.econ);
    let month = s.month.0;
    // the month's doors of each firm that looks
    let mut doors: Vec<(usize, Vec<&str>)> = Vec::new();
    for i in 0..firms.len() {
        let ri = firms[(i + month as usize) % firms.len()];
        if truthy(s.rivals[ri].stressMs) { continue; }
        // (every lot it would look at is somebody else's: a firm that buys no more signs for none. A fund two years past its
        // buying years went on signing for lots to build on, a month's review at a time)
        if super::room::buys_no_more(s, &s.rivals[ri]) { continue; }
        let Some(looks) = team_looks(s, &s.rivals[ri]) else { continue };
        let r = &mut s.rivals[ri];
        r.devLooks = Some(JsNum(r.devLooks.map_or(0.0, |v| v.0) + looks));
        if mk.is_none() { continue; }
        doors.push((ri, super::citygrowth::canvass_in(s, &town, ri, looks)));
    }
    let Some(mk) = mk else { return };
    let mut file = OnFile::of(s);
    // the lots each firm screens, in its order: its founding site and its own dirt's neighbours, then the month's doors;
    // and every firm's lots screened at once, shared out, each lot once. A lot an earlier firm signs for meanwhile is
    // screened for a firm it is then closed to, which asks at its turn (`open_to`) and leaves it.
    let (turns, mut screened) = {
        let st: &GameState = s;
        let taken = taken_lots(st);
        let turns: Vec<(usize, Vec<&str>)> = doors.into_iter().map(|(ri, doors)| {
            let r = &st.rivals[ri];
            // (the founding site by the table's own name for it: a lot off the table is no site)
            let mut lots: Vec<&str> = r.foundingSite.iter().filter(|_| month - r.bornM.0 < 12.0).filter_map(|b| p.position(b)).map(|i| p.0[i].0.as_str()).collect();
            if let Some(adj) = adj { for o in r.bbls.iter() { lots.extend(adj.get(o).into_iter().flatten().map(|b| b.as_str())); } }
            lots.extend(doors);
            let mut seen: FxSet<&str> = Default::default();
            lots.retain(|b| seen.insert(b) && !taken.contains(b));
            (ri, lots)
        }).collect();
        let mut seen: FxSet<&str> = Default::default();
        let lots: Vec<&str> = turns.iter().flat_map(|(ri, lots)| lots.iter().map(|b| (*ri, *b))).filter(|(ri, b)| file.open_to(st, &st.rivals[*ri].id, month, b) && seen.insert(b)).map(|x| x.1).collect();
        let snap = std::cell::RefCell::new(super::lots::TownSnap::new(st, p));
        let read = super::lanes::read(st, &super::value::LandPx::new(&st.econ, Some(&mk)), &|b: &str| super::lots::resolve_rec(p, st, &mut snap.borrow_mut(), b), lots.len(), 2, |_, recs, i| screen(st, &mk, recs(lots[i])?));
        let screened: FxMap<&str, Screened> = lots.into_iter().zip(read).collect();
        (turns, screened)
    };
    for (ri, lots) in turns { if firm_dev_review(s, p, adj, &mk, ri, &lots, &file, &mut screened) { file = OnFile::of(s); } }
}
/// The lots no firm may look at: the player's and the firms' deeds, the sites under way, those whose owners have agreed
/// to sell, those folded into another and the city's land.
fn taken_lots(s: &GameState) -> FxSet<&str> {
    let mut out: FxSet<&str> = Default::default();
    out.extend(s.holdings.keys().chain(s.developments.keys()));
    out.extend(s.negs.iter().flat_map(|n| &n.0).filter(|(_, x)| x.state == NegotiationState::Psa).map(|(_, x)| x.bbl.as_str()));
    out.extend(s.talks.iter().flat_map(|t| &t.0).filter(|(_, t)| t.agreed == Some(true)).map(|(b, _)| b.as_str()));
    out.extend(s.cityJobs.iter().flatten().map(|j| j.bbl.as_str()));
    out.extend(s.merged.iter().flat_map(|m| &m.0).filter(|(_, v)| !v.is_empty()).map(|(b, _)| b.as_str()));
    out.extend(s.civicLand.iter().flat_map(|c| c.keys()));
    out.extend(s.rivals.iter().flat_map(|r| r.bbls.iter().map(|b| b.as_str())));
    out
}

/// dev.ts firmDevReview: the firm's turn, on the lots it screens (`screened`: each as the screen found it). `file` is the
/// schemes on file as they stand; true where the turn put one there.
#[allow(clippy::too_many_arguments)]
fn firm_dev_review<'a>(s: &mut GameState, p: &JsMap<ParcelRecord>, adj: Option<&JsMap<Vec<String>>>, mk: &crate::land::market::Market, ri: usize, lots: &[&'a str], file: &OnFile, screened: &mut FxMap<&'a str, Screened>) -> bool {
    let ltv_max = super::mind::job_ltv(&super::mind::mind_of(s, &s.rivals[ri]));
    let rid = s.rivals[ri].id.clone();
    let month = s.month.0;
    debug_assert_eq!(*file, OnFile::of(s));
    let lots: Vec<&str> = lots.iter().copied().filter(|b| file.open_to(s, &rid, month, b)).collect();
    // (one that was closed to it when the reviews began)
    for &b in &lots { if !screened.contains_key(b) {
        let x = super::lots::resolve_rec(p, s, &mut super::lots::TownSnap::new(s, p), b).and_then(|rec| screen(s, mk, rec));
        screened.insert(b, x);
    } }
    let sites: Vec<&(ParcelRecord, Option<f64>)> = lots.iter().filter_map(|b| screened[b].as_ref()).collect();
    if sites.is_empty() { return false; }
    // the rival's contract on each site as the review finds it, kept before the review writes
    let contests: Vec<Option<GameStateCityPlansItem>> = sites.iter().map(|(rec, _)| file.plan(s, &rec.bbl).filter(|f| f.firmId.as_deref() != Some(rid.as_str())).cloned()).collect();
    let lone = super::streetread::builds_without_bank(s, &s.rivals[ri]);
    let stretch = super::streetread::equity_stretch(s);
    // each site priced, shared out: the review writes nothing the pricing reads until its last site is priced
    let priced = {
        let st: &GameState = s;
        let pricer = Pricer { r: &st.rivals[ri], map: super::citygrowth::Map { p, adj }, mk, stretch, ltv_max };
        let snap = std::cell::RefCell::new(super::lots::TownSnap::new(st, p));
        super::lanes::read(st, &super::value::LandPx::new(&st.econ, Some(mk)), &|b: &str| super::lots::resolve_rec(p, st, &mut snap.borrow_mut(), b), sites.len(), 1,
            |_, _, i| pricer.price(st, &sites[i].0, sites[i].1, contests[i].is_some()))
    };
    let mut cands: Vec<Cand> = Vec::new();
    for (((rec, cleared), contest), priced) in sites.into_iter().zip(contests).zip(priced) {
        let Some(Priced { use_, floors, plate, spec, kids, folded, u, worth }) = priced else { continue };
        let land = u.plan.land_basis;
        super::ownsites::note_pencil(s, ri, &rec.bbl);
        if !u.financeable && !lone { continue; }
        if u.plan.commitment > 0.0 && !super::rivaldebt::desk_with_room(s, &rid, u.plan.commitment, false) {
            note_opening(s, &rec.bbl, u.plan.basis_total, u.plan.ltc, Some(land));
            continue;
        }
        let deal = super::investors::deal_partners(s, ri, super::claimjob::cheque_of(s, &u.plan), super::claimjob::deal_pitch(&u.plan));
        let eq = super::claimjob::cheque_of(s, &u.plan) * deal.g;
        if let Some(c) = &contest {
            let lim = c.contract.as_ref().map_or(f64::INFINITY, |x| x.limit.0);
            if !(worth > lim) {
                if let Some(pi) = plan_ix(s, &(c.bbl.clone(), c.firmId.clone(), c.decidedM.0)) { raise_contract(s, pi, worth); }
                continue;
            }
        }
        let sf = u.plan.sf * u.plan.mix.get(lead_of(use_)).map_or(1.0, |v| v.0);
        cands.push(Cand {
            c: Commit { bbl: rec.bbl.clone(), rec: rec.clone(), use_: use_.to_string(), floors, plate, spec, ltc: u.plan.ltc, kids, folded, land, limit: worth, sf,
                contest: contest.map(|c| (c.bbl, c.firmId, c.decidedM.0)), redev: cleared.is_some() },
            eq, surplus: worth - land, deal, plan: u.plan,
        });
    }
    if cands.is_empty() { return false; }
    super::firmops::js_sort_by(&mut cands, |a, b| {
        let d = b.surplus - a.surplus; // (the most dollars first: one job takes one place on the team whatever its size, ownsites.rs Start)
        if d != 0.0 && !d.is_nan() { d } else if a.c.bbl.encode_utf16().lt(b.c.bbl.encode_utf16()) { -1.0 } else { 1.0 }
    });
    let mut jobs = super::fundlimits::firm_job_room(s, &s.rivals[ri]);
    let mut unfinished = super::fundlimits::unfinished_room(s, &s.rivals[ri]);
    let deal_most = super::fundlimits::firm_deal_room(s, &s.rivals[ri], false);
    let mut deployable = { let town = super::maturities::Town::new(s, p); super::position::deployable(s, &town, &s.rivals[ri])
        - town.read(s, |lp, recs, _| super::room::sites_equity(s, lp, recs, &s.rivals[ri], None)) - super::firmbills::hire_yr(s, &s.rivals[ri]) };
    let mut signed = false;
    for c in cands {
        let no_room = super::room::dev_room(s, &s.rivals[ri], month, None) <= 0.0;
        let cost = c.plan.basis_total * c.deal.g;
        let too_big = c.eq > min(jobs, deal_most) || cost > unfinished;
        let no_money = c.eq > deployable || too_big || (lone && !(c.plan.commitment > 0.0) && c.plan.equity > deployable);
        if no_room || no_money {
            if c.deal.short && !no_room && !(c.plan.equity * c.deal.g0 > deployable) { super::ownsites::pool_held(s); }
            if !no_room && !too_big && c.eq > deployable { super::seller::note_wanted(s, ri, &c.c.bbl, c.eq - deployable, c.surplus * c.deal.g); }
            note_opening(s, &c.c.bbl, c.plan.basis_total, c.plan.ltc, Some(c.c.land));
            continue;
        }
        if commit_plan(s, Some(ri), &c.c, &rid, 0.0, false, true) { deployable -= c.eq; jobs -= c.eq; unfinished -= cost; signed = true; }
    }
    signed
}
