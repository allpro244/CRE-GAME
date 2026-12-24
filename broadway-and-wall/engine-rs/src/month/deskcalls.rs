// The firms' acquisition desks off the tape (offmarket.ts deskCalls,
// publicLeads), and an owner's answer to a call (actions.ts ownerAnswersCall).
// Each firm's people call on owners who have not listed: the dirt beside its
// own lots, deeds it named or left a door open on, the public leads (a
// balloon it cannot refinance, a default, a withdrawn listing), and knocks on
// doors across the town, weighted to where it holds. A napkin screens each
// (the price, the cheque, the box, a going-in yield over its rate); the best
// it values in full, and the ones worth more than the owner's ask it calls.

use crate::fmath::exp;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::maturities::Town;
use super::tables as T;
use super::{dealview, firmplans, holderfloor, holding, lanes, mind, negotiation, position, room, sellerread, stance, value};

type P = JsMap<ParcelRecord>;

/// rivals.ts ownerOf: the first firm whose book lists the deed (its index in the roster).
pub fn owner_of(s: &GameState, bbl: &str) -> Option<usize> { crate::state::firm_of(&s.rivals, bbl) }
fn is_land(rec: &ParcelRecord) -> bool { rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) }
fn stressed(r: &Rival) -> bool { r.stressMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) }
fn exiting(r: &Rival) -> bool { r.homeBy.is_some() || r.sellByM.is_some() }

/// A lot's class as the town resolves it (lots::resolve_rec), for a caller that wants no more of it: a job delivered on
/// the lot, else the table's. Its block's skyline is still read, as resolving the lot reads it: the month's first read
/// of a block fixes it (heldviews::cornice).
pub(super) fn class_on(s: &GameState, p: &P, bbl: &str) -> Option<AssetClass> {
    let rec = p.get(bbl)?;
    super::lots::cornice_datum(s, p, &rec.block);
    let class = s.built.get(&rec.bbl).map_or(rec.class, |b| AssetClass::from_js(b.class.as_str()).expect("class"));
    debug_assert!(super::lots::resolve_rec_only(p, s, bbl).is_some_and(|r| r.class == class && r.block == rec.block && r.district == rec.district));
    Some(class)
}

/// demand.ts isCivicLand.
pub fn is_civic_land(s: &GameState, bbl: &str) -> bool { s.civicLand.as_ref().is_some_and(|m| m.get(bbl).is_some()) }
/// firms.ts ownerFirm (is there a firm, or you, on the deed).
pub fn owner_firm(s: &GameState, bbl: &str) -> bool { s.holdings.get(bbl).is_some() || owner_of(s, bbl).is_some() }
/// propmarket.ts sellerBasis: what the deed last traded for.
pub fn seller_basis(s: &GameState, bbl: &str) -> Option<f64> {
    super::holdertax::property_timeline(s, bbl).into_iter().find(|e| e.trade && e.amount.unwrap_or(0.0) > 0.0).and_then(|e| e.amount)
}
/// propmarket.ts anchoredAsk: a building's owner anchors on what it paid, a share of the way.
pub fn anchored_ask(s: &GameState, rec: &ParcelRecord, value: f64) -> f64 {
    if is_land(rec) { return value; }
    match seller_basis(s, &rec.bbl) { Some(b) if b > value => value + T::LOSS_AVERSION * (b - value), _ => value }
}
/// value.ts ownerAskPsf: a lot's owner reads the land price through the market's belief and its own error.
pub fn owner_ask_psf(lp: &value::LandPx, rec: &ParcelRecord, e: &Econ) -> f64 {
    let belief = match (e.landMkt, e.landBelief) { (Some(m), Some(b)) if m.0 != 0.0 && !m.0.is_nan() && b.0 != 0.0 && !b.0.is_nan() => b.0 / m.0, _ => 1.0 };
    lp.psf(rec) * belief * exp(T::OWNER_ERR_SIGMA * super::tenant::hash_normal(&rec.bbl))
}

/// offmarket.ts publicLeads: the deeds the street knows are in play (a balloon short, a default, a withdrawn listing),
/// with the month each was first seen. Mutates the withdrawn register and the leads seen.
pub fn public_leads(s: &mut GameState) -> Vec<(String, &'static str, f64)> {
    let t = s.month.0;
    let mut out: Vec<(String, &'static str, f64)> = Vec::new();
    // each deed's place in `out`
    let mut at: crate::fxhash::FxMap<String, usize> = Default::default();
    let mut set = |out: &mut Vec<(String, &'static str, f64)>, b: &str, kind: &'static str| match at.get(b) { Some(&i) => out[i].1 = kind, None => { at.insert(b.to_string(), out.len()); out.push((b.to_string(), kind, t)); } };
    // Quotes are independent. Replay defaults and refinancing shortfalls
    // together in the original book order before any firm draws a lead.
    let mut candidates = Vec::new();
    let mut requests = Vec::new();
    for (_, x) in s.streetLoans.iter().flat_map(|loans| &loans.0) {
        if matches!(x.status, StreetLoanStatus::Watch | StreetLoanStatus::Default) {
            candidates.push((x, None));
            continue;
        }
        if x.maturityM.0 - t > T::REFI_LEAD_M || x.maturityM.0 < t { continue; }
        candidates.push((x, Some(requests.len())));
        requests.push(x);
    }
    let ls = s.lenders.as_deref().unwrap_or(&[]);
    let left: Vec<f64> = ls.iter().map(|l| if l.failedM.is_some() { 0.0 } else { super::quote::spare_of(s, l) }).collect();
    let proceeds = lanes::each(requests.len(), 8, |k| {
        let x = requests[k];
        let rooms: Vec<f64> = left.iter().zip(ls).map(|(v, l)| v + if l.name == x.lender && l.failedM.is_none() { x.balance.0 * x.share.map_or(1.0, |v| v.0) } else { 0.0 }).collect();
        super::rivaldebt::most_lent_in(s, &rooms, x.value.0, x.noiYr.0, 0.95, super::rivaldebt::Ask { klass: Some(&x.klass), ..Default::default() }).0
    });
    for (x, quote) in candidates {
        match quote {
            None => set(&mut out, &x.bbl, "default"),
            Some(i) if proceeds[i] < x.balance.0 => set(&mut out, &x.bbl, "refi"),
            _ => {}
        }
    }
    let wd: Vec<(String, f64)> = s.withdrawn.as_ref().map_or(Vec::new(), |m| m.0.iter().map(|(k, v)| (k.clone(), v.m.0)).collect());
    for (bbl, m) in wd {
        if t - m > T::WITHDRAWN_LEAD_M { s.withdrawn.as_mut().unwrap().remove(&bbl); continue; }
        if !at.contains_key(&bbl) { at.insert(bbl.clone(), out.len()); out.push((bbl, "withdrawn", t)); }
    }
    let seen = s.leadSeen.get_or_insert_with(JsMap::new);
    seen.retain(|b, _| at.contains_key(b));
    for l in out.iter_mut() {
        if seen.get(&l.0).is_none() { seen.set(&l.0, JsNum(t)); }
        l.2 = seen.get(&l.0).unwrap().0;
    }
    out
}

/// actions.ts assemblagePressure: the share of the lot's neighbours the caller (or you) already holds.
pub fn assemblage_pressure(s: &GameState, bbl: &str, owner: Option<usize>) -> f64 {
    let nbrs = crate::state::ADJACENCY.with(|a| a.borrow().as_ref().and_then(|t| t.get(bbl).cloned())).unwrap_or_default();
    if nbrs.is_empty() { return 0.0; }
    let held = nbrs.iter().filter(|n| match owner { Some(i) => owner_of(s, n) == Some(i), None => s.holdings.get(n).is_some() }).count();
    held as f64 / nbrs.len() as f64
}

/// What a private owner thinks its lot is worth when somebody calls: its own read of the land price, and where it has had
/// it valued lately, no less than what the valuer said it would bring (bidround.rs lot_opinion).
pub fn lot_worth(s: &GameState, lp: &value::LandPx, recs: super::room::Recs, rec: &ParcelRecord, h: &Holder, lot: Option<&super::firmplans::Lot>) -> f64 {
    let own = owner_ask_psf(lp, rec, &s.econ) * rec.lotArea.0;
    if stance::advice(stance::valued_m_ago(s, h, &rec.bbl)).1 { max(own, super::bidround::lot_opinion(s, lp, recs, rec, own, lot)) } else { own }
}

/// actions.ts ownerAnswersCall's answer.
#[derive(Clone, Debug)]
pub struct OwnerAnswer { pub reserve: f64, pub quotes: bool, pub ask: Option<f64>, pub value: f64, pub unadvised: f64 }

/// actions.ts ownerAnswersCall: the least the owner takes (stance.rs, the number the player's call meets too), raised by
/// the caller's hold on the block, how long since the owner last had it valued, and whether it names a number: an owner
/// who is not selling names none, and still hears an offer. None where the owner will not deal (a lender, no floor).
pub fn owner_answers_call(s: &mut GameState, p: &P, rec: &ParcelRecord, held: Option<&Holder>, caller: usize) -> Option<OwnerAnswer> {
    owners_answer(s, p, &[(rec, held, caller)]).pop().unwrap()
}
/// owner_answers_call for each of these calls (a deed, its holder, the caller), in their order. An owner's value and floor
/// read its own deed's approach and no other's, and nothing they read is written between two answers: all are read first,
/// shared out over the cores, each building on the roll it would show its caller (an approach stamped for the read
/// alone, then put back as it was).
pub fn owners_answer(s: &mut GameState, p: &P, calls: &[(&ParcelRecord, Option<&Holder>, usize)]) -> Vec<Option<OwnerAnswer>> {
    // what is asked of each: a building's floor (true), a lot's ask (false), nothing
    let asks: Vec<Option<(&Holder, bool)>> = calls.iter().map(|&(rec, held, _)| {
        let held = held.filter(|h| h.kind != SellerKind::Lender)?;
        if owner_of(s, &rec.bbl).is_some() { return firm_held(s, rec, &rec.bbl).map(|_| (held, true)); }
        if rec.class == AssetClass::Land && !(rec.bldgArea.0 > 0.0) && !is_civic_land(s, &rec.bbl) { Some((held, false)) } else if !is_land(rec) { Some((held, true)) } else { None }
    }).collect();
    let mut lent: Vec<(&str, Option<Approach>)> = Vec::new();
    for (&(rec, _, _), ask) in calls.iter().zip(&asks) {
        let bbl = rec.bbl.as_str();
        if !matches!(ask, Some((_, true))) || owner_of(s, bbl).is_some() || s.approaches.get(bbl).is_some_and(|a| a.roll.is_some() || a.occ.is_some()) || lent.iter().any(|x| x.0 == bbl) { continue; }
        lent.push((bbl, s.approaches.get(bbl).cloned()));
        s.approaches.set(bbl, serde_json::from_value(serde_json::json!({ "q": s.month.0, "refused": false })).expect("an approach"));
        super::leasingmonth::stamp_approach(s, rec, bbl);
    }
    // the deed's value, and what its owner takes before the caller's hold on the block
    let bases: Vec<Option<(f64, stance::Stance)>> = {
        let (s, town) = (&*s, super::maturities::Town::new(s, p));
        town.read(s, |lp, recs, lot_for| {
            let lots: Vec<_> = calls.iter().zip(&asks).map(|((rec, ..), a)| match a { Some((_, false)) => lot_for(rec), _ => None }).collect();
            lanes::read(s, lp, recs, calls.len(), 2, |lp, recs, k| {
            let ((rec, ..), (held, building)) = (calls[k], asks[k]?);
            if let Some(i) = owner_of(s, &rec.bbl) {
                // a firm answers a competitor's desk with the number it gives yours (actions/offmarket.rs)
                let grade = super::mark::asset_grade(&s.rivals[i], rec);
                let v = max(1.0, value::asset_value(lp, rec, &s.econ, grade, None));
                let lot = lp.on().1.and_then(|mk| firmplans::lot_of(s, rec, mk));
                let t = super::seller::seller_terms(s, lp, recs, &s.rivals[i], rec, &rec.bbl, v, super::seller::SaleWhy::Voluntary, Some(grade), lot.as_ref());
                return Some((v, stance::firm(s, lp, &s.rivals[i], rec, &rec.bbl, t.reserve, t.read)));
            }
            let val = value::asset_value(lp, rec, &s.econ, holding::initial_condition(rec), None);
            if !building { return Some((val, stance::private(s, p, held, rec, &rec.bbl, lot_worth(s, lp, recs, rec, held, lots[k].as_ref()), val, None, None))); }
            let (view, v) = holderfloor::holder_view(s, lp, rec, &rec.bbl, Some(&held.id))?;
            let f = holderfloor::holder_floor(s, p, &mut super::lots::TownSnap::new(s, p), lp, held, rec, &rec.bbl, &view, v, None)?;
            if f.f > 0.0 { Some((val, stance::private(s, p, held, rec, &rec.bbl, f.f, v, Some(&f), Some(view.noi_pre)))) } else { None }
        })})
    };
    for (bbl, prior) in lent { match prior { Some(a) => s.approaches.set(bbl, a), None => { s.approaches.remove(bbl); } } }
    calls.iter().zip(&asks).zip(bases).map(|((&(rec, _, caller), ask), base)| {
        let ((val, st), (held, _)) = (base?, (*ask)?);
        let reserve = stance::number(st.lowest, assemblage_pressure(s, &rec.bbl, Some(caller)));
        // (a firm's opinion of value is as old as its own mark, and it always has one)
        let (unadvised, names) = if owner_of(s, &rec.bbl).is_some() { (0.0, true) } else { stance::advice(stance::valued_m_ago(s, held, &rec.bbl)) };
        let quotes = names && !st.why.refuses();
        let ask = if quotes { Some(round(reserve * (1.0 + T::OWNER_ROOM * (1.0 + max(0.0, min(1.0, unadvised)))) / 1000.0) * 1000.0) } else { None };
        Some(OwnerAnswer { reserve, quotes, ask, value: val, unadvised })
    }).collect()
}

/// offmarket.ts DeskCall: a firm calls an owner about a deed it values at `max` (and needs `keep` for the build).
#[derive(Clone, Debug)]
pub struct DeskCall { pub r: usize, pub rec: ParcelRecord, pub held: Holder, pub max: f64, pub keep: f64 }

/// A deed as every desk reads it (offmarket.ts readOf): no firm's money, mandate or name is in it.
struct DeedRead { rec: ParcelRecord, held: Holder, grade: &'static str, ask: f64, land: bool, viewed: bool,
    /// a building's deal at the owner's ask, and its going-in yields: as it stands, and let up with its repairs caught up
    view: Option<(dealview::DealView, f64, f64)> }
/// The deeds read so far this month, by their lots' places in the table (None: not read; Some(None): not to be called on).
type Deeds = Vec<Option<Option<std::boxed::Box<DeedRead>>>>;
/// One firm's desk: its place in s.rivals, its places for a deal, its looks, its deeds by district, their lots, and the
/// lots it knows of itself (beside its dirt, named, a door open again).
struct Desk { r: usize, room: f64, l: f64, present: Vec<f64>, own: Vec<usize>, first: Vec<usize> }
/// What a desk can spend and what it asks of a deed.
struct Purse { deployable: f64, deal: f64, land: f64, lev: f64, ticket: f64, rate: f64, let_up: bool }

/// TRIAL "ring": the firm on a building, as another firm's desk meets it, None where there is nobody to ring: no firm, a
/// lot, one closing down, a building under works, in a package or in a quiet talk already.
pub fn firm_held(s: &GameState, rec: &ParcelRecord, bbl: &str) -> Option<Holder> {
    if !super::trial::on("ring") || is_land(rec) || s.holdings.get(bbl).is_some() { return None; }
    let r = &s.rivals[owner_of(s, bbl)?];
    if r.failedM.is_some() || r.works.as_ref().is_some_and(|w| w.get(bbl).is_some()) || s.portfolios.iter().flatten().any(|pf| pf.bbls.iter().any(|b| b == bbl)) { return None; }
    if s.negs.iter().flat_map(|m| &m.0).any(|(_, n)| n.bbl == bbl && n.via == NegotiationVia::Quiet && n.state == NegotiationState::Open) { return None; }
    serde_json::from_value(serde_json::json!({ "id": r.id, "name": r.name, "kind": "institution", "tier": "major", "since": 0, "note": "" })).ok()
}

/// The owner's door is shut to the firm, and it holds no number of the owner's.
fn shut(r: &Rival, bbl: &str, t: f64) -> bool {
    r.doors.as_ref().and_then(|d| d.get(bbl)).map_or(0.0, |v| v.0) > t && r.namedAsk.as_ref().and_then(|n| n.get(bbl)).is_none()
}

/// readOf for a lot on nobody's books, with no listing and no job on it.
fn read_deed(s: &GameState, p: &P, lp: &value::LandPx, recs: room::Recs, street: &Rival, bbl: &str) -> Option<std::boxed::Box<DeedRead>> {
    let free = !is_civic_land(s, bbl) && s.developments.get(bbl).is_none()
        && s.month.0 - s.lastTradeM.as_ref().and_then(|m| m.get(bbl)).map_or(-999.0, |v| v.0) >= 24.0;
    if !free { return None; }
    let rec = recs(bbl)?;
    let firm = owner_of(s, bbl);
    let held = if firm.is_some() { firm_held(s, &rec, bbl) } else if rec.lotArea.0 > 0.0 { super::owners::holder_of_unowned(s, p, bbl, &rec) } else { None }?;
    let grade = match firm { Some(i) => super::mark::asset_grade(&s.rivals[i], &rec), None => holding::initial_condition(&rec) };
    let land = is_land(&rec);
    let v = if land { value::asset_value(lp, &rec, &s.econ, grade, None) } else { sellerread::own_read_of(s, lp, street, &rec, bbl, 0.0, Some(grade), None, None) };
    let ask = anchored_ask(s, &rec, v);
    if ask > 0.0 { Some(std::boxed::Box::new(DeedRead { rec, held, grade, ask, land, viewed: false, view: None })) } else { None }
}

/// The napkins of each desk on the lots it asks about (`asked`, none of them shut to it): those worth more than its
/// rate, in the order asked. Each deed, and each deal at its ask, is read once for every desk; the desks' own screens
/// read nothing but those and the firm.
fn napkins_of(s: &GameState, town: &Town, taken: &[bool], desks: &[Desk], purses: &[Purse], asked: &[Vec<usize>], deeds: &mut Deeds) -> Vec<Vec<(usize, f64)>> {
    let p = town.p;
    let mut want: Vec<usize> = Vec::new();
    for &x in asked.iter().flatten() { if deeds[x].is_none() { deeds[x] = Some(None); if !taken[x] { want.push(x); } } }
    let street = firmplans::street_reader("street", None);
    let found = town.read(s, |lp, recs, _| lanes::read(s, lp, recs, want.len(), 2, |lp, recs, k| read_deed(s, p, lp, recs, &street, &p.0[want[k]].0)));
    for (&x, d) in want.iter().zip(found) { deeds[x] = Some(d); }
    // the deeds each can pay for and is not talking on already
    let pays: Vec<Vec<usize>> = {
        let deeds = &*deeds;
        lanes::each(desks.len(), 4, |i| {
            let c = &purses[i];
            let me = negotiation::party_key("firm", Some(&s.rivals[desks[i].r].id));
            asked[i].iter().copied().filter(|&x| {
                let Some(Some(d)) = &deeds[x] else { return false };
                if d.ask < c.ticket || d.ask * (1.0 + T::BUY_CLOSING - c.lev) > min(c.deployable, if d.land { c.land } else { c.deal }) { return false; }
                !s.negs.as_ref().and_then(|n| n.get(&negotiation::neg_id(&p.0[x].0, &me))).is_some_and(|n| n.state == NegotiationState::Open)
            }).collect()
        })
    };
    let mut want: Vec<usize> = Vec::new();
    for &x in pays.iter().flatten() { if let Some(Some(d)) = &mut deeds[x] { if !d.land && !d.viewed { d.viewed = true; want.push(x); } } }
    let views = {
        let deeds = &*deeds;
        town.read(s, |lp, recs, _| lanes::read(s, lp, recs, want.len(), 2, |lp, _, k| {
            let Some(Some(d)) = &deeds[want[k]] else { return None };
            let v = dealview::deal_view(s, lp, &d.rec, &p.0[want[k]].0, d.ask, Some(d.grade), None, false, false, true, false)?;
            let cu = dealview::catch_up_capex(&d.rec, holding::cond_idx_for_grade(s, &d.rec, Some(d.grade)), s.econ.costIdx.0, s.econ.m.map_or(s.month.0, |v| v.0));
            Some((v, value::noi_yr(&d.rec, &s.econ, d.grade, false, None) / d.ask, value::noi_yr(&d.rec, &s.econ, d.grade, true, None) / (d.ask + cu)))
        }))
    };
    for (&x, v) in want.iter().zip(views) { if let Some(Some(d)) = &mut deeds[x] { d.view = v; } }
    let deeds = &*deeds;
    town.read(s, |lp, recs, _| lanes::read(s, lp, recs, desks.len(), 4, |_, _, i| {
        let (r, c, o) = (&s.rivals[desks[i].r], &purses[i], firmplans::PlanOpts::default());
        pays[i].iter().filter_map(|&x| {
            let Some(Some(d)) = &deeds[x] else { return None };
            let nap = if d.land { if firmplans::box_admits(s, r, &d.rec, None, &o) { 1.0 } else { return None } } else {
                let (v, now, up) = d.view.as_ref()?;
                if !firmplans::box_admits(s, r, &d.rec, Some(v), &o) { return None; }
                (if c.let_up { *up } else { *now }) - c.rate
            };
            if nap > 0.0 { Some((x, nap)) } else { None }
        }).collect()
    }))
}

/// offmarket.ts deskCalls: the month's calls, firm by firm. Mutates the firms' doors and named asks, the leads seen,
/// and the draws on "reach".
///
/// The pass only gathers calls: it writes doors, named asks, the leads seen and the reach stream, and no price,
/// building, book, loan or talk. So every firm's part is asked of the same town, and the desks go through it together,
/// a stage at a time, each stage's reads shared out over the cores and only the lots a stage must read read in it:
/// what each can spend, the lots it knows of, the doors it knocks on (the draws, in the firms' order), the plans for
/// the best. What a stage writes is one firm's own (its doors, its named asks), which no other firm reads.
pub fn desk_calls(s: &mut GameState, p: &P) -> Vec<DeskCall> {
    let mut out: Vec<DeskCall> = Vec::new();
    const NONE: usize = usize::MAX;
    // lotIndex: the town's lots (their places in the table) by district, the districts sorted
    let mut by_district: Vec<(&str, Vec<usize>)> = Vec::new();
    let mut place: crate::fxhash::FxMap<&str, usize> = Default::default();
    let mut lot_at: crate::fxhash::FxMap<&str, usize> = Default::default();
    lot_at.reserve(p.len());
    for (x, (k, rec)) in p.0.iter().enumerate() {
        lot_at.insert(k, x);
        let d = rec.district.as_str();
        if d.is_empty() { continue; }
        let i = *place.entry(d).or_insert_with(|| { by_district.push((d, Vec::new())); by_district.len() - 1 });
        by_district[i].1.push(x);
    }
    by_district.sort_by(|a, b| a.0.cmp(b.0));
    if by_district.is_empty() { return out; }
    let mut district = vec![NONE; p.len()];
    for (k, (_, lots)) in by_district.iter().enumerate() { for &x in lots { district[x] = k; } }
    let name = |x: usize| p.0[x].0.as_str();
    let t = s.month.0;
    let leads = public_leads(s);
    let town = Town::new(s, p);
    // the leads in their order: the lot, and whether the street heard of it only this month
    let leads: Vec<(usize, bool)> = leads.iter().filter_map(|(b, _, since)| { class_on(s, p, b)?; Some((*lot_at.get(b.as_str())?, *since == t)) }).collect();
    // on somebody's books, on the tape or under a job: nobody to call
    let mut taken = vec![false; p.len()];
    let ring = super::trial::on("ring");
    for b in s.holdings.keys().chain(s.rivals.iter().flat_map(|r| r.bbls.iter().map(String::as_str)).filter(|b| !ring || class_on(s, p, b).is_none_or(|c| c == AssetClass::Land)))
        .chain(s.listings.iter().map(|l| l.bbl.as_str())).chain(s.cityJobs.iter().flatten().map(|j| j.bbl.as_str())) {
        if let Some(&x) = lot_at.get(b) { taken[x] = true; }
    }

    // the firms with a place for a deal, and the lots they know of themselves
    let adj = crate::state::ADJACENCY.with(|a| a.borrow().clone());
    let mut desks: Vec<Desk> = Vec::new();
    for i in 0..s.rivals.len() {
        let r = &s.rivals[i];
        if r.failedM.is_some() || stressed(r) || exiting(r) { continue; }
        let room = room::deal_room(s, r, None, None);
        if !(room > 0.0) { continue; }
        let mut desk = Desk { r: i, room, l: max(1.0, position::staff_of(s, r).L.0.floor()), present: vec![0.0; by_district.len()], own: Vec::new(), first: Vec::new() };
        for b in &r.bbls {
            let (Some(class), Some(&x)) = (class_on(s, p, b), lot_at.get(b.as_str())) else { continue };
            desk.own.push(x);
            if district[x] != NONE { desk.present[district[x]] += 1.0; }
            if class != AssetClass::Land { continue; }
            for n in adj.iter().filter_map(|a| a.get(b)).flatten() {
                let root = s.merged.as_ref().and_then(|m| m.get(n)).unwrap_or(n);
                desk.first.extend(lot_at.get(root.as_str()));
            }
        }
        let mut named: Vec<&str> = r.namedAsk.iter().flat_map(|m| m.keys()).collect();
        named.sort();
        desk.first.extend(named.into_iter().filter_map(|b| lot_at.get(b)));
        let mut due: Vec<String> = r.doors.iter().flat_map(|m| &m.0).filter(|(_, v)| v.0 <= t).map(|(k, _)| k.clone()).collect();
        due.sort();
        for b in due { desk.first.extend(lot_at.get(b.as_str())); s.rivals[i].doors.as_mut().unwrap().remove(&b); }
        desks.push(desk);
    }

    // no book is written until the calls are carried out: a firm's room on its line is read once
    let _books = room::room_memo_scope();
    // what each can spend, and the lots it asks about: those it knows of, then the street's leads (one heard of only
    // this month where it already holds). `seen`: its own lots and every one it has come to, shut or not
    let mut purses: Vec<Purse> = Vec::with_capacity(desks.len());
    let (mut seen, mut asked): (Vec<Vec<bool>>, Vec<Vec<usize>>) = (Vec::new(), Vec::new());
    let found = {
        let (s, desks) = (&*s, &desks);
        town.read(s, |lp, recs, _| lanes::read(s, lp, recs, desks.len(), 1, |lp, recs, i| {
            let (d, r) = (&desks[i], &s.rivals[desks[i].r]);
            let deployable = room::deployable(s, lp, recs, r);
            let purse = Purse { deployable, deal: super::fundlimits::firm_deal_room(s, r, false), land: super::fundlimits::firm_deal_room(s, r, true), lev: room::deal_ltv_cap(s, r), ticket: room::ticket_with(s, r, deployable), rate: firmplans::firm_asset_rate(s, r),
                let_up: mind::mind_of(s, r).r#box.plans.iter().any(|x| matches!(x, PlanKind::LeaseUpHold | PlanKind::LeaseUpSell)) };
            let (mut seen, mut asked) = (vec![false; p.len()], Vec::new());
            for &x in &d.own { seen[x] = true; }
            let mut add = |x: usize| if !seen[x] { seen[x] = true; if !shut(r, name(x), t) { asked.push(x); } };
            for &x in &d.first { add(x); }
            for &(x, new) in &leads { if !new || (district[x] != NONE && d.present[district[x]] > 0.0) { add(x); } }
            (purse, seen, asked)
        }))
    };
    for (c, b, a) in found { purses.push(c); seen.push(b); asked.push(a); }
    let mut deeds: Deeds = Vec::new();
    deeds.resize_with(p.len(), || None);
    let mut napkins = napkins_of(s, &town, &taken, &desks, &purses, &asked, &mut deeds);

    // the looks it has left are knocks on doors across the town, weighted to where it holds. What a knock finds changes
    // no later draw, so the draws are made first, in the firms' order
    let mut asked: Vec<Vec<usize>> = vec![Vec::new(); desks.len()];
    for (i, d) in desks.iter().enumerate() {
        let knocks = max(0.0, d.l - napkins[i].len() as f64) as usize;
        if knocks == 0 { continue; }
        let w: Vec<f64> = d.present.iter().map(|n| n + 1.0).collect();
        let big_w: f64 = w.iter().sum();
        for _ in 0..knocks {
            let mut u = super::nation::draw(s, "reach") * big_w;
            let mut k = 0;
            while k < by_district.len() - 1 && u >= w[k] { u -= w[k]; k += 1; }
            let pool = &by_district[k].1;
            let x = pool[min((pool.len() - 1) as f64, ((u / w[k]) * pool.len() as f64).floor()) as usize];
            if seen[i][x] { continue; }
            seen[i][x] = true;
            if !shut(&s.rivals[d.r], name(x), t) { asked[i].push(x); }
        }
    }
    let more = napkins_of(s, &town, &taken, &desks, &purses, &asked, &mut deeds);
    for ((n, m), d) in napkins.iter_mut().zip(more).zip(&desks) {
        n.extend(m);
        super::firmops::js_sort_by(n, |a, b| { let d = b.1 - a.1; if d != 0.0 && !d.is_nan() { d } else if name(a.0) < name(b.0) { -1.0 } else { 1.0 } });
        n.truncate(d.l as usize);
    }

    // The best are valued in full. The funded appraisal is distinct from the owner's ask and the unfinanced screen: it
    // and the site are read once a deed, and no buyer's budget, beliefs, strategy or price is in them.
    let deed = |x: usize| deeds[x].as_ref().and_then(|d| d.as_ref()).expect("a deed read");
    let mut sites: Vec<usize> = Vec::new();
    let mut site_at: crate::fxhash::FxMap<usize, usize> = Default::default();
    for &(x, _) in napkins.iter().flatten() { site_at.entry(x).or_insert_with(|| { sites.push(x); sites.len() - 1 }); }
    let asks: Vec<(usize, usize)> = napkins.iter().zip(&desks).flat_map(|(n, d)| n.iter().map(move |x| (d.r, x.0))).collect();
    // each one's plan: the most it would pay, and the equity its scheme keeps in hand where that is over the ask
    let worth: Vec<(f64, f64)> = {
        let (s, mk) = (&*s, town.m.as_deref());
        town.read(s, |lp, recs, _| {
            let under = lanes::read(s, lp, recs, sites.len(), 1, |lp, _, k| {
                let d = deed(sites[k]);
                (mk.and_then(|mk| firmplans::lot_of(s, &d.rec, mk)), if d.land { None } else { firmplans::market_view(s, lp, &d.rec) })
            });
            lanes::read(s, lp, recs, asks.len(), 2, |lp, recs, k| {
                let (r, x) = asks[k];
                let (r, d, (lot, view)) = (&s.rivals[r], deed(x), &under[site_at[&x]]);
                if !d.land && view.is_none() { return (0.0, 0.0); }
                let plan = firmplans::fundable_plan(s, lp, recs, r, &d.rec, view.as_ref(), &firmplans::PlanOpts::default(), lot.as_ref()).filter(|plan| plan.value > 0.0);
                let max_ = plan.as_ref().map_or(0.0, |p| p.value);
                (max_, if max_ > d.ask { room::build_equity_of(s, r, plan.as_ref().and_then(|p| p.inputs.build).unwrap_or(0.0)) } else { 0.0 })
            })
        })
    };
    let mut worth = worth.into_iter();
    for ((n, c), desk) in napkins.iter().zip(&purses).zip(&desks) {
        let mut valued: Vec<(usize, f64, f64, f64)> = Vec::new();
        for (&(x, _), (max_, keep)) in n.iter().zip(worth.by_ref()) {
            let (bbl, ask, r) = (name(x), deed(x).ask, &mut s.rivals[desk.r]);
            if let Some(named) = r.namedAsk.as_ref().and_then(|n| n.get(bbl)).map(|v| v.0) {
                if max_ < named { continue; }
                r.namedAsk.as_mut().unwrap().remove(bbl);
                if let Some(dd) = r.doors.as_mut() { dd.remove(bbl); }
            }
            if max_ > ask { valued.push((x, max_, keep, ask)); }
        }
        super::firmops::js_sort_by(&mut valued, |a, b| { let d = (b.1 - b.3) - (a.1 - a.3); if d != 0.0 && !d.is_nan() { d } else if name(a.0) < name(b.0) { -1.0 } else { 1.0 } });
        let (mut free, mut room_left) = (c.deployable, desk.room);
        for (x, max_, keep, ask) in valued {
            if !(room_left > 0.0) { break; }
            let eq = ask * (1.0 + T::BUY_CLOSING - c.lev);
            if eq > free { continue; }
            out.push(DeskCall { r: desk.r, rec: deed(x).rec.clone(), held: deed(x).held.clone(), max: max_, keep });
            free -= eq;
            room_left -= 1.0;
        }
    }
    out
}
