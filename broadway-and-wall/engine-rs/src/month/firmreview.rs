//! THE FIRM'S DEVELOPMENT REVIEW (dev.ts `firmDevReviews` / `firmDevReview`, step 7 PR 7.10; RUST_PORT_PLAN.md
//! phase 3 item 5): each living building firm works its team's looks over its passive leads and its canvass,
//! prices its own scheme on each site, and commits the best surplus per dollar of its own equity while its team
//! has places and its money reaches (`commitPlan`). A site it would build but cannot take is an opening a new shop
//! sets up for (`noteOpening`). With the helpers it needs: teamFor's looks, worthClearing, assembledLandBasis,
//! tierProfit (with reserveGap), retailWantsMixed, cityCoverage, the land contract's deposit legs (depositLeg,
//! raiseContract, dropProposal) and beliefs.ts whyBelief.
use std::collections::{HashMap, HashSet};
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::tables as T;

/// acquire.ts DEPOSIT_PCT: the deposit paid at signing, as a share of the price.
const DEPOSIT_PCT: f64 = 0.015;
/// dev.ts RETAIL_YIELDS_ABOVE: where standalone shops stop making sense (floors).
const RETAIL_YIELDS_ABOVE: f64 = 6.0;

fn truthy(x: Option<JsNum>) -> bool { x.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) }
fn lead_of(use_: &str) -> &'static str { super::devmonth::dominant_of(&super::groundbreak::dev_mix(use_)) }
fn plan_lead_m(lead: &str) -> f64 { T::get(T::PLAN_LEAD_M, lead).unwrap() }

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
/// than the building earns as it stands.
pub(super) fn worth_clearing(s: &GameState, rec: &ParcelRecord, mk: &crate::land::market::Market) -> bool {
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { return false; }
    let e = &s.econ;
    let kr = super::land::rec_of(rec, e).unwrap_or_else(|| panic!("firmreview: a lot the land kernel will not take"));
    let (psf, winner) = crate::land::land_read(&kr, &crate::land::Ctx::new(mk));
    if winner != 0 { return false; }
    let lp = super::value::LandPx::new(e, Some(mk));
    let grade = super::flats::grade_of(s, rec);
    psf * rec.lotArea.0 - super::value::wreck_cost(rec.bldgArea.0, e.costIdx.0) > super::value::income_value_as_is(&lp, rec, e, grade, None)
}

/// The neighbours folded into a site with what each one's owner is paid, and the legal and title work.
#[derive(Default)]
pub struct Folded { pub lots: Vec<(String, f64)>, pub legal: f64 }

/// dev.ts assembledLandBasis: the lead lot at its owner's ask, each neighbour at what its holder is expected to
/// take, and the assembly's legal and title work; the neighbours merged into the lead lot (mutates s.merged).
/// Returns the whole basis, and how much of it is owed to somebody other than the lead lot's owner.
pub(super) fn assembled_land_basis(s: &mut GameState, p: &JsMap<ParcelRecord>, mk: &crate::land::market::Market, bbl: &str, kids: &[String]) -> (f64, Folded) {
    let mut snap = super::lots::TownSnap::new(s, p);
    let own = super::lots::resolve_rec(p, s, &mut snap, bbl).unwrap();
    let mut kids_price = 0.0;
    let mut folded = Folded { lots: Vec::new(), legal: (45_000.0 + 30_000.0 * (kids.len() as f64 + 1.0)) * s.econ.costIdx.0 };
    for k in kids { let kr = super::lots::resolve_rec(p, s, &mut snap, k).unwrap(); let px = super::devfeas::redevelopment_basis(s, &kr, mk); kids_price += px; folded.lots.push((k.clone(), px)); }
    let lp = super::value::LandPx::new(&s.econ, Some(mk));
    let total = super::listings::owner_ask_psf(&lp, &own, s) * own.lotArea.0 + kids_price + folded.legal;
    let m = s.merged.get_or_insert_with(JsMap::new);
    for k in kids { m.set(k, bbl.to_string()); }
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
    if let (Some(fi), Some(c)) = (rival_ix(s, p.firmId.as_deref()), p.contract.as_ref()) {
        if let Some(h) = c.holder.as_deref() { if c.deposit.0 != 0.0 && !c.deposit.0.is_nan() { deposit_leg(s, fi, h, -c.deposit.0); } }
    }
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
    pub kids: Vec<String>, pub land: f64, pub limit: f64, pub sf: f64, pub contest: Option<(String, Option<String>, f64)>, pub redev: bool,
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
    if let Some(h) = hid { if b.kids.is_empty() {
        let runner = contest.and_then(|i| s.cityPlans.as_ref().unwrap()[i].contract.as_ref().map(|c| c.limit.0)).unwrap_or(0.0);
        let price = max(0.0, round(min(b.limit, max(b.land, runner))));
        let deposit = if firm.is_some() && booked { round(price * DEPOSIT_PCT) } else { 0.0 };
        if let Some(fi) = firm { if deposit > max(0.0, s.rivals[fi].cash.0) { return false; } }
        contract = Some(GameStateCityPlansItemContract { price: JsNum(price), deposit: JsNum(deposit), holder: Some(h), limit: JsNum(round(b.limit)) });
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
    if let (Some(fi), Some(c)) = (firm, contract.as_ref()) { if c.deposit.0 != 0.0 { deposit_leg(s, fi, c.holder.as_deref().unwrap(), c.deposit.0); } }
    let month = s.month.0;
    s.cityPlans.get_or_insert_with(Vec::new).push(GameStateCityPlansItem {
        bbl: b.bbl.clone(), r#use: b.use_.clone(), floors: JsNum(b.floors), plate: JsNum(b.plate), spec: JsNum(b.spec), ltc: JsNum(b.ltc),
        decidedM: JsNum(month - ago), breakM: JsNum(month - ago + plan_lead_m(lead)), firmId: Some(owner.to_string()),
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
/// owner until the builder closes, walks or fails: the lot is off the market, and only a sale the owner does not choose (its
/// lender's, a court's) ends it. Owners used to go on listing and selling sites they had signed away, and 3 signed schemes in
/// 10 died of it. (A builder's own lot is nobody else's promise.)
pub fn under_contract<'a>(s: &'a GameState, bbl: &str) -> Option<&'a GameStateCityPlansItem> {
    s.cityPlans.iter().flatten().find(|pl| (pl.bbl == bbl || pl.assemble.as_ref().is_some_and(|a| a.iter().any(|x| x == bbl)))
        && pl.firmId.as_deref().is_some_and(|f| !f.is_empty() && crate::state::firm_of(&s.rivals, bbl).is_none_or(|i| s.rivals[i].id != f)))
}
/// What the owner of a signed site answers a buyer.
pub fn contract_answer(s: &GameState, pl: &GameStateCityPlansItem) -> String {
    let who = pl.firmId.as_deref().and_then(|id| s.rivals.iter().find(|r| r.id == id)).map_or("Another builder", |r| r.name.as_str());
    format!("{who} has this site under contract until {}. It is not for sale unless they walk away.", super::econ::month_label(pl.breakM.0))
}

struct Cand { c: Commit, plan: super::devplan::Plan, deal: super::investors::JvDeal, eq: f64, surplus: f64 }

/// dev.ts firmDevReviews: every living firm with a team reviews, in turn from a different firm each month.
pub fn firm_dev_reviews(s: &mut GameState, p: &JsMap<ParcelRecord>, keys: &[String], adj: Option<&JsMap<Vec<String>>>) {
    let firms: Vec<String> = s.rivals.iter().filter(|r| r.failedM.is_none() && r.retiredM.is_none() && team_looks(s, r).is_some()).map(|r| r.id.clone()).collect();
    let scope: HashSet<&str> = keys.iter().map(|k| k.as_str()).collect();
    let town = super::citygrowth::Districts::of(p, keys);
    let n = firms.len();
    for i in 0..n {
        let id = &firms[(i + s.month.0 as usize) % n];
        let ri = s.rivals.iter().position(|r| r.id == *id).unwrap();
        firm_dev_review(s, p, &town, &scope, adj, ri);
    }
}

/// dev.ts firmDevReview.
pub(super) fn firm_dev_review(s: &mut GameState, p: &JsMap<ParcelRecord>, town: &super::citygrowth::Districts, scope: &HashSet<&str>, adj: Option<&JsMap<Vec<String>>>, ri: usize) {
    {
        let r = &s.rivals[ri];
        if truthy(r.stressMs) || r.failedM.is_some() || r.retiredM.is_some() { return; }
    }
    let Some(looks) = team_looks(s, &s.rivals[ri]) else { return };
    let r = &mut s.rivals[ri];
    r.devLooks = Some(JsNum(r.devLooks.map_or(0.0, |v| v.0) + looks));
    let Some(mk) = super::land::market_of(&s.econ) else { return };
    let ltv_max = super::mind::mind_of(s, &s.rivals[ri]).ltvMax.0;
    let rid = s.rivals[ri].id.clone();
    let month = s.month.0;
    let mut seen: HashSet<String> = HashSet::new();
    let mut sites: Vec<String> = Vec::new();
    let mut standing: HashSet<String> = HashSet::new();
    // the lots it screens, in its order: its founding site and its own dirt's neighbours, then the month's doors (the
    // canvass moves the firm's cursor, which no screen reads)
    let mut lots: Vec<String> = Vec::new();
    {
        let r = &s.rivals[ri];
        if let Some(fs) = r.foundingSite.clone() { if month - r.bornM.0 < 12.0 { lots.push(fs); } }
        if let Some(adj) = adj { for o in r.bbls.iter() { lots.extend(adj.get(o).map_or(&[][..], |v| &v[..]).iter().cloned()); } }
    }
    lots.extend(super::citygrowth::canvass_in(s, town, ri, looks));
    // what needs no record of the lot is asked first, in order; the lots left are resolved and priced, shared out
    let st: &GameState = s;
    let job_at: HashSet<&str> = st.cityJobs.iter().flatten().map(|j| j.bbl.as_str()).collect();
    let plan_at: HashMap<&str, &GameStateCityPlansItem> = st.cityPlans.iter().flatten().map(|pl| (pl.bbl.as_str(), pl)).collect();
    // a lot another scheme on file takes into its site is spoken for, as dev_scheme reads it
    let promised: HashSet<&str> = st.cityPlans.iter().flatten().flat_map(|pl| pl.assemble.iter().flatten().map(|b| b.as_str())).collect();
    let mut open = |s: &GameState, bbl: &str| -> bool {
        if !seen.insert(bbl.to_string()) { return false; }
        if s.holdings.get(bbl).is_some() || s.developments.get(bbl).is_some() { return false; }
        // its owner has already agreed to sell it
        if s.negs.as_ref().is_some_and(|n| n.0.iter().any(|(_, x)| x.bbl == bbl && x.state == NegotiationState::Psa)) || s.talks.as_ref().and_then(|t| t.get(bbl)).is_some_and(|t| t.agreed == Some(true)) { return false; }
        if job_at.contains(bbl) || promised.contains(bbl) || s.merged.as_ref().and_then(|x| x.get(bbl)).is_some_and(|v| !v.is_empty()) { return false; }
        if let Some(f) = plan_at.get(bbl) {
            let open = f.firmId.as_deref().is_some_and(|x| !x.is_empty() && x != rid) && f.decidedM.0 == month && f.contract.is_some();
            if !open { return false; }
        }
        !(s.civicLand.as_ref().is_some_and(|c| c.get(bbl).is_some()) || crate::state::firm_of(&s.rivals, bbl).is_some())
    };
    lots.retain(|b| open(st, b));
    let snap = std::cell::RefCell::new(super::lots::TownSnap::new(st, p));
    // (None: not a site; whether there is a building on it to clear)
    let kept = super::lanes::read(st, &super::value::LandPx::new(&st.econ, Some(&mk)), &|b: &str| super::lots::resolve_rec(p, st, &mut snap.borrow_mut(), b), lots.len(), 2, |_, recs, i| {
        let bbl = lots[i].as_str();
        let rec = recs(bbl)?;
        if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { return (rec.lotArea.0 >= 1500.0).then_some(false); }
        if !scope.contains(bbl) || st.streetDeedHolder.as_ref().and_then(|h| h.get(bbl)).is_none() { return None; }
        if st.cityGroundLeases.as_ref().is_some_and(|g| g.get(bbl).is_some()) || st.landmarks.as_ref().is_some_and(|l| l.get(bbl).is_some()) { return None; }
        worth_clearing(st, &rec, &mk).then_some(true)
    });
    for (b, k) in lots.into_iter().zip(kept) { if let Some(clear) = k { if clear { standing.insert(b.clone()); } sites.push(b); } }
    if sites.is_empty() { return; }
    // the rival's contract on each site as the review finds it, kept before the review writes
    let contests: Vec<Option<GameStateCityPlansItem>> = sites.iter().map(|b| plan_at.get(b.as_str()).filter(|f| f.firmId.as_deref() != Some(rid.as_str())).map(|f| (*f).clone())).collect();
    let spec = 0.5;
    let lone = super::streetread::builds_without_bank(s, &s.rivals[ri]);
    let stretch = super::streetread::equity_stretch(s);
    let mut cands: Vec<Cand> = Vec::new();
    for (bbl, contest) in sites.iter().zip(contests) {
        let rec = { let mut snap = super::lots::TownSnap::new(s, p); super::lots::resolve_rec(p, s, &mut snap, bbl).unwrap() };
        let redev = standing.contains(bbl);
        let map = super::citygrowth::Map { p, adj };
        let Some(ds) = super::citygrowth::dev_scheme(s, &s.rivals[ri], &rec, &mk, if redev { None } else { Some(&map) }) else { continue };
        let kids: Vec<String> = if contest.is_some() { Vec::new() } else { ds.kids.iter().map(|k| k.0.clone()).collect() };
        let before = s.merged.clone();
        let got = (|| -> Option<Cand> {
            let land_ov = if redev { Some(super::devfeas::redevelopment_basis(s, &rec, &mk)) } else if !kids.is_empty() { Some(assembled_land_basis(s, p, &mk, bbl, &kids).0) } else { None };
            let site = if !kids.is_empty() { let mut snap = super::lots::TownSnap::new(s, p); super::lots::resolve_rec(p, s, &mut snap, bbl).unwrap() } else { rec.clone() };
            let use_: &str = if ds.on.use_ == "retail" && retail_wants_mixed(s, &site) { "mixed" } else { ds.on.use_ };
            let lead = lead_of(use_);
            let plate = city_coverage(use_);
            let product = ds.product.map(|i| crate::land::products::PRODUCTS[i].key);
            let uw = |s: &GameState, sp: f64| super::devplan::underwrite_development(s, p, bbl, use_, ds.floors, plate, land_ov, plan_lead_m(lead), product, sp, Some(ltv_max));
            let mut u = uw(s, spec)?;
            // the sum its start will be held to (breakplans.rs), on the same plan
            let mut b_ = super::streetread::site_worth(s, &s.rivals[ri], &u.plan, use_, &mk, stretch);
            let land = u.plan.land_basis;
            if !(b_ - land >= 0.0) { return None; }
            let mut tier_spec = spec;
            if u.clears {
                let mut best = tier_profit(&u.plan);
                for t in T::BUILD_TIERS {
                    if t.1 == spec { continue; }
                    let Some(ut) = uw(s, t.1) else { continue };
                    if !ut.clears || ut.financeable != u.financeable { continue; }
                    let pr = tier_profit(&ut.plan);
                    if pr > best { best = pr; u = ut; tier_spec = t.1; }
                }
            }
            if tier_spec != spec {
                b_ = super::streetread::site_worth(s, &s.rivals[ri], &u.plan, use_, &mk, stretch);
                if !(b_ - land >= 0.0) { return None; }
            }
            super::ownsites::note_pencil(s, ri, bbl);
            if !u.financeable && !lone { return None; }
            if u.plan.commitment > 0.0 && !super::rivaldebt::desk_with_room(s, &rid, u.plan.commitment, false) {
                note_opening(s, bbl, u.plan.basis_total, u.plan.ltc, Some(u.plan.land_basis));
                return None;
            }
            let deal = super::investors::deal_partners(s, ri, u.plan.equity, super::claimjob::deal_pitch(&u.plan));
            let eq = u.plan.equity * deal.g;
            if let Some(c) = &contest {
                let lim = c.contract.as_ref().map_or(f64::INFINITY, |x| x.limit.0);
                if !(b_ > lim) {
                    if let Some(pi) = plan_ix(s, &(c.bbl.clone(), c.firmId.clone(), c.decidedM.0)) { raise_contract(s, pi, b_); }
                    return None;
                }
            }
            let sf = u.plan.sf * u.plan.mix.get(lead).map_or(1.0, |v| v.0);
            Some(Cand {
                c: Commit { bbl: bbl.clone(), rec: rec.clone(), use_: use_.to_string(), floors: ds.floors, plate, spec: tier_spec, ltc: u.plan.ltc, kids: kids.clone(), land, limit: b_, sf,
                    contest: contest.as_ref().map(|c| (c.bbl.clone(), c.firmId.clone(), c.decidedM.0)), redev },
                eq, surplus: b_ - land, deal, plan: u.plan,
            })
        })();
        s.merged = before;
        if let Some(c) = got { cands.push(c); }
    }
    if cands.is_empty() { return; }
    super::firmops::js_sort_by(&mut cands, |a, b| {
        let d = b.surplus / max(1.0, a.eq) - a.surplus / max(1.0, b.eq);
        if d != 0.0 && !d.is_nan() { d } else if a.c.bbl.encode_utf16().lt(b.c.bbl.encode_utf16()) { -1.0 } else { 1.0 }
    });
    let mut deployable = { let town = super::maturities::Town::new(s, p); super::position::deployable(s, &town, &s.rivals[ri]) };
    for c in cands {
        let no_room = super::room::dev_room(s, &s.rivals[ri], month, None) <= 0.0;
        let no_money = c.eq > deployable || (lone && !(c.plan.commitment > 0.0) && c.plan.equity > deployable);
        if no_room || no_money {
            if c.deal.short && !no_room && !(c.plan.equity * c.deal.g0 > deployable) { super::ownsites::pool_held(s); }
            note_opening(s, &c.c.bbl, c.plan.basis_total, c.plan.ltc, Some(c.c.land));
            continue;
        }
        if commit_plan(s, Some(ri), &c.c, &rid, 0.0, false, true) { deployable -= c.eq; }
    }
}
