// The firms' month (rivals.ts tickRivals): the street's openings and the
// books first, then each firm in turn: a dead one's estate, else its asset
// management, money, office, balloons, payout, wind-down and maturity
// window, the leverage cut and the year's review of what it holds, the
// listings that follow, and its stress. Pieces other ports own are named
// `todo!()`s until they land; the body around them is the TypeScript's.

use crate::jsnum::{max, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use crate::land::market::Market;
use super::firmend::StreetMemo;
use super::maturities::Town;
use super::seller::SaleWhy;
use super::tables as T;
use super::why::{why, Ev};
use super::{appraise, assetmgmt, deadfirm, firmbills, firmend, firmops, land, mark, maturities, mind, payout, rivalbook, rivaldebt, seller, stress, team, workout};

type P = JsMap<ParcelRecord>;

fn exiting(r: &Rival) -> bool { r.homeBy.is_some() || r.sellByM.is_some() }
fn stressed(r: &Rival) -> bool { r.stressMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) }
fn is_land(rec: &ParcelRecord) -> bool { rec.class == AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) }

// ---------------------------------------------------------------- pieces owned by other ports (named stubs)

fn maybe_successor_funds(s: &mut GameState, p: &P) { super::firmentry::maybe_successor_funds(s, p) }
fn maybe_land_fund(s: &mut GameState, p: &P) { super::firmentry::maybe_land_fund(s, p) }
fn tick_foreign_money(s: &mut GameState) { super::firmentry::tick_foreign_money(s) }
fn orphan_to_tape(s: &mut GameState, _p: &P) { super::orphans::orphan_to_tape(s) }
fn note_reserve(s: &mut GameState, i: usize, reserve: f64) { let id = s.rivals[i].id.clone(); super::room::note_reserve(s, &id, reserve) }
fn ltv_aim(s: &GameState, r: &Rival) -> f64 { super::firmdebt::ltv_aim(s, r) }
fn quiet_talk_bbls(s: &GameState) -> Vec<String> { super::quiet::quiet_talk_bbls(s) }
fn seller_event(s: &mut GameState, p: &P, i: usize, rec: &ParcelRecord, bbl: &str) -> bool {
    let hold_years = mind::mind_of(s, &s.rivals[i]).holdYears.val().map(|v| v.0);
    super::quiet::seller_event(s, p, i, hold_years, rec, bbl)
}
fn quiet_sold_news(s: &mut GameState, p: &P, i: usize, rec: &ParcelRecord, buyer: usize) {
    let mut snap = super::lots::TownSnap::new(s, p);
    super::quiet::quiet_sold_news(s, p, &mut snap, i, rec, buyer)
}
fn list_voluntary(s: &mut GameState, i: usize, bbl: &str, reserve: f64, ask: f64, why: f64) { super::quiet::list_voluntary(s, i, bbl, reserve, ask, Some(why)) }
/// tickRivals' first look: a firm selling a deed it outbid you for offers it to you before the tape (an approach,
/// stamped with its roll), if the call is worth taking. Mutates the approaches and the news.
fn approach_beaten(s: &mut GameState, p: &P, i: usize, rec: &ParcelRecord, bbl: &str, ask: f64, v: f64) {
    let a = serde_json::json!({ "q": s.month.0, "refused": false, "ask": JsNum(ask), "inbound": true });
    s.approaches.set(bbl, serde_json::from_value(a).expect("an approach"));
    super::leasingmonth::stamp_approach(s, rec, bbl);
    let worth = { let mut snap = super::lots::TownSnap::new(s, p); super::brokercalls::worth_the_call(s, p, &mut snap, rec, bbl, ask, v) };
    if !worth { s.approaches.remove(bbl); return; }
    let beat = s.beaten.as_deref().unwrap_or(&[]).iter().find(|b| b.bbl == bbl && b.firmId == s.rivals[i].id).cloned().unwrap();
    super::talklog::note_deed_talk(s, bbl, "offer", None, Some(ask), None);
    let money = super::demand::money;
    let text = format!("{} offers you {} (they outbid you in {}). Paid {}; asking {}. You have the first look, before it is listed.",
        s.rivals[i].name, rec.address, super::econ::month_label(beat.m.0), money(beat.theirs.0), money(ask));
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Deal, text, bbl: None, why: None, lease: None });
}

// ---------------------------------------------------------------- the firm's own pieces

/// rivals.ts QUIET_CAPITAL: the capital sources that sell to a named buyer before they list.
pub(crate) fn quiet_capital(c: CapitalSource) -> bool {
    matches!(c, CapitalSource::FamilyOffice | CapitalSource::PrivateOperator | CapitalSource::OwnerUser | CapitalSource::DeveloperOwner | CapitalSource::CrossBorder)
}

/// Which of these deeds are on the tape, a building site or bought to build on: the tape, the city's jobs and the schemes
/// on file walked once.
pub(super) fn taken(s: &GameState, bbls: &[String]) -> Vec<bool> {
    // (never walked: asked by deed)
    let mut hit: crate::fxhash::FxMap<&str, bool> = bbls.iter().map(|b| (b.as_str(), false)).collect();
    // most are other firms': told by their last four letters before they are looked up
    let spot = |b: &str| (b.as_bytes().last_chunk::<4>().map_or(0, |t| u32::from_le_bytes(*t)).wrapping_mul(0x9e37_79b1) >> 22) as usize;
    let mut marked = [false; 1024];
    for b in bbls { marked[spot(b)] = true; }
    for b in s.listings.iter().map(|l| &l.bbl).chain(s.cityJobs.iter().flatten().map(|j| &j.bbl)).chain(s.cityPlans.iter().flatten().map(|pl| &pl.bbl)) {
        if !marked[spot(b)] { continue; }
        if let Some(x) = hit.get_mut(b.as_str()) { *x = true; }
    }
    bbls.iter().map(|b| hit[b.as_str()]).collect()
}

/// The land market the firms' month prices on, kept from one step to the next. Of all it reads (land::econ_fields) a
/// firm's month moves only the standing stock, when one breaks ground (a job more on the city's list), and the pipeline,
/// if the delivery queue is first drawn up: it is made again after either. The town on it is kept with it: the held
/// state's snapshot of the town is the month's one whoever asks; any other state's is made of the state as it stands.
struct Land<'p> { town: Town<'p>, at: (usize, bool) }
impl<'p> Land<'p> {
    fn at(s: &GameState) -> (usize, bool) { (s.cityJobs.as_ref().map_or(0, Vec::len), s.econ.deliveryQueue.is_some()) }
    fn new(s: &GameState, p: &'p P) -> Land<'p> { Land { town: Town::new(s, p), at: Land::at(s) } }
    fn town(&mut self, s: &GameState) -> &Town<'p> {
        if self.at != Land::at(s) { *self = Land::new(s, self.town.p); }
        else if super::heldviews::held_key(s).is_none() { self.town = Town::with_market(s, self.town.p, self.town.m.take()); }
        if cfg!(debug_assertions) {
            // the same but for its number, which counts the markets made
            let bare = |m: &Option<std::sync::Arc<Market>>| m.as_deref().cloned().map(|mut m| { m.gen = 0; format!("{m:?}") });
            let now = land::market_kept(&s.econ);
            assert!(now.as_ref().map(|m| m.gen) == self.town.m.as_ref().map(|m| m.gen) || bare(&now) == bare(&self.town.m), "a firm's month moved the land market");
        }
        &self.town
    }
    fn market(&mut self, s: &GameState) -> Option<std::sync::Arc<Market>> { self.town(s).m.clone() }
}

/// rivals.ts reviewSince: when the firm last looked at a deed (its review, its purchase, its loan, its founding).
pub fn review_since(s: &GameState, r: &Rival, bbl: &str) -> f64 {
    if let Some(v) = r.lastReviewM.as_ref().and_then(|m| m.get(bbl)) { return v.0; }
    if let Some(v) = r.heldSince.as_ref().and_then(|m| m.get(bbl)) { return v.0; }
    if let Some(x) = workout::row_on(s, &r.id, bbl) { return x.originM.0; }
    r.bornM.0
}

/// rivals.ts yearOnRecord: each living firm's year on its equity against the street's median, in its log.
pub fn year_on_record(s: &mut GameState) {
    let yr = s.month.0 / 12.0;
    let mut rets: Vec<(usize, f64)> = Vec::new();
    for (i, r) in s.rivals.iter().enumerate() {
        let h = r.eqHist.as_deref().unwrap_or(&[]);
        if r.failedM.is_none() {
            let (e1, e0) = (h.last(), if h.len() >= 2 { h.get(h.len() - 2) } else { None });
            if let (Some(e1), Some(e0)) = (e1, e0) { if e1.0 .0 == yr && e0.0 .0 == yr - 1.0 && e0.1 .0 > 0.0 { rets.push((i, max(-1.0, e1.1 .0 / e0.1 .0 - 1.0))); } }
        } else if r.endReason == Some(RivalEndReason::Failed) && r.failedM.unwrap().0 > s.month.0 - 12.0 {
            if let Some(e0) = h.iter().find(|p| p.0 .0 == yr - 1.0) { if e0.1 .0 > 0.0 { rets.push((i, -1.0)); } }
        }
    }
    let mut xs: Vec<f64> = rets.iter().map(|x| x.1).collect();
    xs.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let med = if xs.is_empty() { None } else { Some(xs[xs.len() / 2]) };
    let pc = |x: f64| { let v = round(x * 100.0); format!("{}{}%", if v >= 0.0 { "+" } else { "\u{2212}" }, crate::fmt::number_to_string(v.abs())) };
    let y = T::START_YEAR + yr - 1.0;
    for i in 0..s.rivals.len() {
        if s.rivals[i].failedM.is_some() { continue; }
        let ret = rets.iter().find(|x| x.0 == i).map(|x| x.1);
        let worst = s.rivals[i].yrStressMax.map_or(0.0, |v| v.0);
        s.rivals[i].yrStressMax = Some(JsNum(0.0));
        let (Some(ret), Some(med)) = (ret, med) else { continue };
        let behind = if worst > 0.0 { format!("; behind on its loans {} month{} running at worst", crate::fmt::number_to_string(worst), if worst == 1.0 { "" } else { "s" }) } else { String::new() };
        let id = s.rivals[i].id.clone();
        firmops::log_firm(s, &id, FirmMove::Year, format!("{}: {} on its equity against the street's {}{behind}", crate::fmt::number_to_string(y), pc(ret), pc(med)), None, None);
    }
}

/// rivals.ts tickRivals: the firms' month.
pub fn tick_rivals(s: &mut GameState, p: &P) {
    if s.rivals.is_empty() { return; }
    super::lenders::recount(s);
    super::firmentry::maybe_new_firm(s, p);
    maybe_successor_funds(s, p);
    maybe_land_fund(s, p);
    tick_foreign_money(s);
    team::ensure_minds(s);
    super::takeovers::close_standing_bids(s, p);
    mark::appraise_books(s, p);
    team::ensure_teams(s);
    orphan_to_tape(s, p);
    super::orphans::rescue_orphan(s);
    // Bills depend on the opening loan book, never another firm's reserve.
    // Group in ledger order and release all borrowed rows before maturities,
    // acquisitions or repayments can change the book.
    let reserves = {
        let town = Town::new(s, p);
        town.read(s, |lp, recs, _| firmbills::opening_reserves(s, lp, recs))
    };
    for (i, reserve) in reserves { note_reserve(s, i, reserve); }
    let mut memo = StreetMemo::new();
    let mut land = Land::new(s, p);
    // the deeds in quiet talks, read when first asked for: of all the firms' month only sell_one opens talks
    let mut quiet: Option<Vec<String>> = None;
    // for (const r of s.rivals): a firm added in the loop is reached too
    let mut i = 0;
    while i < s.rivals.len() {
        let this = i;
        i += 1;
        let i = this;
        if s.rivals[i].failedM.is_some() {
            let town = land.town(s);
            deadfirm::dead_firm_month(s, town, i, &mut memo);
            continue;
        }
        let recs = { let town = land.town(s); assetmgmt::tick_asset_management(s, town, i) };
        { let m = land.market(s); super::ownsites::review_own_sites_on(s, p, i, m, recs); }
        let mo = { let town = land.town(s); rivalbook::rival_money_in(s, town, i) };
        if !firmend::office_and_tax(s, i, &mo, &mut memo) { continue; }
        let land_v = s.rivals[i].markLand.map_or(0.0, |v| v.0);
        { let town = land.town(s); super::rivaltests::month(s, town, i, &mo, land_v); }
        { let town = land.town(s); maturities::tick_maturities(s, town, i, mo.aum, mo.noi, land_v); }
        rivalbook::prune_extensions(&mut s.rivals[i]);
        super::dealcash::settle(s, i);
        super::clients::review(s, i, mo.aum);
        let lev = { let town = land.town(s); payout::rival_payout_month(s, town, i, mo.aum) };
        let m = mind::mind_of(s, &s.rivals[i]);
        let winds_down = m.horizon.get("kind").and_then(|x| x.as_str()) == Some("closed_end") || exiting(&s.rivals[i]);
        let mut wound: Vec<String> = if winds_down && !stressed(&s.rivals[i]) { let m = land.market(s); super::firmwinddown::wind_down_on(s, p, i, m) } else { Vec::new() };
        if !stressed(&s.rivals[i]) { let town = land.town(s); super::firmdebt::maturity_window(s, town, i, &mut wound); }
        let mut to_sell: Vec<String> = Vec::new();
        if !stressed(&s.rivals[i]) {
            leverage_cut(s, &mut land, i, lev, mo.aum, &wound, &mut to_sell);
            pay_clients(s, &mut land, i, &wound, &mut to_sell);
            own_review(s, p, &mut land, &mut quiet, i, &wound, &mut to_sell);
        }
        // (what the town's buyers could pay is the same from one of the firm's listings to the next)
        let mut rooms = super::room::Carried::default();
        // ...and so are the terms of each: they are read together over the cores, and again after a sale that writes more than
        // its listing (one to a named buyer: a firm that deals so has its deeds read one by one)
        let mut reads = Vec::new().into_iter();
        for (k, bbl) in to_sell.iter().enumerate() {
            if reads.len() == 0 {
                let n = if quiet_capital(mind::mind_of(s, &s.rivals[i]).capital) || seller::wanted(s, &s.rivals[i]).is_some() { 1 } else { to_sell.len() - k };
                reads = sale_reads(s, land.town(s), &mut rooms, i, &to_sell[k..k + n]).into_iter();
            }
            let read = reads.next().unwrap();
            if sell_one(s, p, &mut land, &mut quiet, &mut rooms, i, bbl, read) { reads = Vec::new().into_iter(); }
        }
        { let town = land.town(s); stress::rival_stress_month(s, town, i, &mo, land_v, &mut memo); }
    }
    if s.month.0 > 0.0 && s.month.0 % 12.0 == 0.0 { year_on_record(s); }
}

/// A deed's price as it conveys, and the terms its firm would part with it on.
fn keep_or_sell(s: &GameState, lp: &super::value::LandPx, recs: super::room::Recs, r: &Rival, rec: &ParcelRecord, bbl: &str, mk: Option<&Market>) -> (f64, seller::Terms) {
    let grade = mark::asset_grade(s, r, rec);
    let v = appraise::conveyed_value(s, lp, rec, false, Some(grade));
    let lot = mk.and_then(|m| super::firmplans::lot_of(s, rec, m));
    (v, seller::seller_terms(s, lp, recs, r, rec, bbl, v, SaleWhy::Voluntary, Some(grade), lot.as_ref()))
}

/// tickRivals' leverage cut (a quarter's end, over the mandate's ceiling): free cash pays the debt down, then the
/// deeds cheapest to give up go, until what is left is under the firm's aim.
#[allow(clippy::too_many_arguments)]
fn leverage_cut(s: &mut GameState, land: &mut Land<'_>, i: usize, lev: f64, aum: f64, wound: &[String], to_sell: &mut Vec<String>) {
    let ceiling = mind::mind_of(s, &s.rivals[i]).ltvMax.0;
    let aim = ltv_aim(s, &s.rivals[i]);
    if !(s.month.0 % 3.0 == 2.0 && lev > ceiling && aum > 0.0) { return; }
    let surplus = { let town = land.town(s); (s.rivals[i].cash.0 - town.read(s, |lp, recs, _| firmbills::bills_shared(s, lp, recs, &s.rivals[i]).reserve)).floor() };
    if surplus > 0.0 && s.rivals[i].debt.0 > 0.0 {
        let amt = crate::jsnum::min(surplus, s.rivals[i].debt.0);
        let paid = rivaldebt::pay_down(s, i, amt);
        if paid > 0.0 { s.rivals[i].cash = JsNum(s.rivals[i].cash.0 - paid); }
    }
    let id = s.rivals[i].id.clone();
    let (mut debt_after, mut aum_after) = (s.rivals[i].debt.0, aum);
    for l in &s.listings {
        if l.sellerId.as_deref() != Some(id.as_str()) { continue; }
        debt_after -= workout::row_on(s, &id, &l.bbl).map_or(0.0, |x| x.balance.0);
        aum_after -= max(0.0, l.ask.0);
    }
    let cands = if aum_after > 0.0 && debt_after / aum_after > aim { cheapest_to_give_up(s, land, i, wound) } else { Vec::new() };
    for (b, v, _) in cands {
        if !(aum_after > 0.0 && debt_after / aum_after > aim) { break; }
        debt_after -= workout::row_on(s, &id, &b).map_or(0.0, |x| x.balance.0);
        aum_after -= v;
        to_sell.push(b);
    }
}

/// The buildings a firm could sell, the cheapest to give up first: what it asks over the price, for each dollar the sale
/// leaves it. Each with its price and that dollar sum.
fn cheapest_to_give_up(s: &GameState, land: &mut Land<'_>, i: usize, wound: &[String]) -> Vec<(String, f64, f64)> {
    let town = land.town(s);
    let (st, mk): (&GameState, _) = (s, town.m.as_deref());
    let r = &st.rivals[i];
    // each deed's price and what giving it up costs, shared out: nothing is written here
    let read = town.read(st, |lp, recs, _| super::lanes::read(st, lp, recs, r.bbls.len(), 1, |lp, recs, k| {
        let b = &r.bbls[k];
        if wound.contains(b) || st.holdings.get(b).is_some() || st.listings.iter().any(|l| l.bbl == *b) { return None; }
        if st.developments.get(b).is_some() || st.cityJobs.iter().flatten().any(|j| j.bbl == *b) || st.cityPlans.iter().flatten().any(|pl| pl.bbl == *b) { return None; }
        let rec_b = recs(b)?;
        if is_land(&rec_b) { return None; }
        let (v_b, keep) = keep_or_sell(st, lp, recs, r, &rec_b, b, mk);
        if !(v_b > 0.0) { return None; }
        let proceeds = v_b - super::firmplans::street_sale_cost(v_b, st) - workout::row_on(st, &r.id, b).map_or(0.0, |x| x.balance.0) - super::rivaldebt::exit_penalty(st, r, b);
        Some((b.clone(), v_b, (keep.reserve - v_b) / max(1.0, proceeds), proceeds))
    }));
    let mut cands: Vec<(String, f64, f64, f64)> = read.into_iter().flatten().collect();
    super::firmops::js_sort_by(&mut cands, |x, y| { let d = x.2 - y.2; if d != 0.0 && !d.is_nan() { d } else if x.0 < y.0 { -1.0 } else if x.0 > y.0 { 1.0 } else { 0.0 } });
    cands.into_iter().map(|(b, v, _, left)| (b, v, left)).collect()
}

/// What the firm's clients have asked back (clients.rs) and its spare cash has not paid: at a quarter's end it sells for the
/// rest, the buildings cheapest to give up first, less what it has on the market already.
fn pay_clients(s: &mut GameState, land: &mut Land<'_>, i: usize, wound: &[String], to_sell: &mut Vec<String>) {
    if !(s.month.0 % 3.0 == 2.0) { return; }
    let mut short = super::clients::due(&s.rivals[i]);
    if !(short > 0.0) { return; }
    let id = s.rivals[i].id.clone();
    for l in s.listings.iter().filter(|l| l.sellerId.as_deref() == Some(id.as_str())) { short -= l.ask.0 - workout::row_on(s, &id, &l.bbl).map_or(0.0, |x| x.balance.0); }
    if !(short > 0.0) { return; }
    for (b, _, left) in cheapest_to_give_up(s, land, i, wound) {
        if !(short > 0.0) { break; }
        if !(left > 0.0) || to_sell.contains(&b) { continue; }
        short -= left;
        to_sell.push(b);
    }
}

/// tickRivals' own-book review: a twelfth of the held buildings a month, longest unread first (a stamped review and a
/// seller's event ahead), each sold when the market's read beats what it is worth to the firm to keep, or when the firm is
/// short of money for a building it would put up that makes more of it (seller.rs sells_for_money).
fn own_review(s: &mut GameState, p: &P, land: &mut Land<'_>, quiet: &mut Option<Vec<String>>, i: usize, wound: &[String], to_sell: &mut Vec<String>) {
    let build = mind::mind_of(s, &s.rivals[i]).build;
    struct Due { b: String, rec: ParcelRecord, last: f64, ev: bool, stamped: bool }
    let mut due: Vec<Due> = Vec::new();
    let mut n = 0.0;
    debug_assert!(quiet.as_ref().is_none_or(|q| *q == quiet_talk_bbls(s)));
    // one town for the whole review: it writes only the dates of its reviews
    let town = land.town(s);
    let month = s.month.0;
    let bbls = s.rivals[i].bbls.to_vec();
    let taken = taken(s, &bbls);
    for (b, taken) in bbls.into_iter().zip(taken) {
        let r = &s.rivals[i];
        if taken || wound.contains(&b) || to_sell.contains(&b) || s.holdings.get(&b).is_some() { continue; }
        if s.developments.get(&b).is_some() || r.works.as_ref().is_some_and(|w| w.get(&b).is_some()) { continue; }
        if quiet.get_or_insert_with(|| quiet_talk_bbls(s)).contains(&b) { continue; }
        // (what stands on a lot is on the table or in the town's builds: the whole record only for a deed that is due)
        let Some(lot) = p.get(&b) else { continue };
        let vacant = super::lots::class_now(s, lot) == AssetClass::Land || !(s.built.get(&b).map_or(lot.bldgArea.0, |x| x.bldgArea.0) > 0.0);
        debug_assert_eq!(vacant, is_land(&town.rec(s, &b).unwrap()));
        if vacant { continue; }
        n += 1.0;
        let stamped = r.lastReviewM.as_ref().and_then(|x| x.get(&b)).is_some_and(|v| v.0 == month) && r.heldSince.as_ref().and_then(|x| x.get(&b)).map(|v| v.0) != Some(month);
        let last = if stamped { month } else { review_since(s, r, &b) };
        let asks = !stamped && build == BuildMode::ToSell;
        if !stamped && !asks && month - last < T::OWN_REVIEW_M { continue; }
        let Some(rec) = town.rec(s, &b) else { continue };
        let ev = asks && seller_event(s, p, i, &rec, &b);
        if !stamped && !ev && month - last < T::OWN_REVIEW_M { continue; }
        due.push(Due { b, rec, last, ev, stamped });
    }
    super::firmops::js_sort_by(&mut due, |x, y| {
        if x.stamped != y.stamped { return if x.stamped { -1.0 } else { 1.0 }; }
        if x.ev != y.ev { return if x.ev { -1.0 } else { 1.0 }; }
        let d = x.last - y.last;
        if d != 0.0 && !d.is_nan() { d } else if x.b < y.b { -1.0 } else if x.b > y.b { 1.0 } else { 0.0 }
    });
    let mut room = (n / T::OWN_REVIEW_M).ceil();
    let mut picked = 0;
    for d in &due {
        if !d.stamped && !d.ev && room <= 0.0 { break; }
        if !d.ev { room -= 1.0; }
        s.rivals[i].lastReviewM.get_or_insert_with(JsMap::new).set(&d.b, s.month);
        picked += 1;
    }
    due.truncate(picked);
    // each deed's price and its keep, shared out: the dates just written are all the review writes, and no price reads them
    let (st, mk): (&GameState, _) = (s, town.m.as_deref());
    let r = &st.rivals[i];
    let sells = town.read(st, |lp, recs, _| super::lanes::read(st, lp, recs, due.len(), 1, |lp, recs, k| {
        let (v, keep) = keep_or_sell(st, lp, recs, r, &due[k].rec, &due[k].b, mk);
        let mkt = if v > 0.0 { keep.read } else { 0.0 };
        (mkt > 0.0 && keep.reserve <= mkt, seller::raised_by(st, lp, r, &due[k].rec, &due[k].b, v, keep.reserve))
    }));
    // (what it is short of, less what is on the market already and what it has just put there)
    let mut short = seller::still_short(s, &s.rivals[i]);
    for (d, (sell, raised)) in due.into_iter().zip(sells) {
        if !sell && !raised.is_some_and(|x| seller::sells_for_money(&s.rivals[i], x, short)) { continue; }
        short -= raised.map_or(0.0, |x| x.0);
        to_sell.push(d.b);
    }
}

/// What a firm's sale of one deed starts from: the deed, its value, the firm's lowest price and ask, and whether a broker
/// takes it on at that.
struct SaleRead { rec: ParcelRecord, v: f64, reserve: f64, ask: f64, taken: bool }
/// The terms each of these deeds would sell on as things stand (None: it is not the firm's to sell), shared out over the
/// cores. No deed's read the listing of another: they turn on the firm's books, the market and what the town's other firms
/// can pay. (A firm short of money for a building it would put up is short of less with each one it lists: its deeds are read
/// one at a time.)
fn sale_reads(s: &GameState, town: &Town, rooms: &mut super::room::Carried, i: usize, bbls: &[String]) -> Vec<Option<SaleRead>> {
    let (r, mk) = (&s.rivals[i], town.m.as_deref());
    let short = seller::still_short(s, r);
    rooms.on(|| town.read(s, |lp, recs, _| {
      let mut reads: Vec<_> = super::lanes::read(s, lp, recs, bbls.len(), 1, |lp, recs, k| {
        let bbl = bbls[k].as_str();
        let rec = recs(bbl)?;
        if s.holdings.get(bbl).is_some() || s.listings.iter().any(|l| l.bbl == bbl) || super::orphans::under_way(s, bbl) { return None; }
        let v = appraise::conveyed_value(s, lp, &rec, false, Some(mark::asset_grade(s, r, &rec)));
        let lot = mk.and_then(|mk| super::firmplans::lot_of(s, &rec, mk));
        let (reserve, ask) = seller::voluntary_terms(s, lp, recs, r, &rec, bbl, v, lot.as_ref());
        // (money its clients want back is raised at the market's price, as a private institution raises it: listings.rs list_rebalance)
        let (reserve, ask) = if super::clients::due(r) > 0.0 { let px = round(v / 1000.0) * 1000.0; (crate::jsnum::min(reserve, px), px) } else { (reserve, ask) };
        // (and so is money for a building it would put up)
        let px = round(v / 1000.0) * 1000.0;
        let toward = |x| seller::sells_for_money(r, x, short);
        let (reserve, ask) = if reserve > px && seller::raised_by(s, lp, r, &rec, bbl, px, reserve).is_some_and(toward) { (px, px) } else { (reserve, ask) };
        Some((SaleRead { rec, v, reserve, ask, taken: false }, lot))
      });
      let calls: Vec<_> = reads.iter().flatten().map(|(x, lot)| super::bidround::Call { rec: &x.rec, own: x.ask, lowest: x.reserve, lot: lot.as_ref() }).collect();
      let mut taken = super::bidround::brokers_take(s, lp, recs, &calls).into_iter();
      for (x, _) in reads.iter_mut().flatten() { x.taken = taken.next().unwrap(); }
      reads.into_iter().map(|x| x.map(|x| x.0)).collect()
    }))
}
/// tickRivals' listing of one deed it means to sell: offered first to you where you lost it to this firm, sold quietly
/// to a named buyer where the firm's capital deals that way, else listed.
/// `read`: its terms (sale_reads). Whether it wrote more than a listing.
#[allow(clippy::too_many_arguments)]
fn sell_one(s: &mut GameState, p: &P, land: &mut Land<'_>, quiet: &mut Option<Vec<String>>, rooms: &mut super::room::Carried, i: usize, bbl: &str, read: Option<SaleRead>) -> bool {
    let town = land.town(s);
    let Some(SaleRead { rec, v, reserve, ask, taken }) = read else { return false };
    if s.listings.iter().any(|l| l.bbl == bbl) { return false; }
    #[cfg(debug_assertions)]
    {
        let now = sale_reads(s, town, &mut Default::default(), i, &[bbl.to_string()]).pop().unwrap().unwrap();
        assert_eq!((v.to_bits(), reserve.to_bits(), ask.to_bits(), taken), (now.v.to_bits(), now.reserve.to_bits(), now.ask.to_bits(), now.taken), "a listing moved the next deed's terms");
    }
    // (nobody in town would pay its lowest price: the broker does not take it on)
    if !taken { return false; }
    let r = &s.rivals[i];
    let beaten = s.beaten.as_deref().unwrap_or(&[]).iter().any(|b| b.bbl == bbl && b.firmId == r.id);
    if beaten && s.approaches.get(bbl).is_none() {
        let ask2 = max(ask, round(v / 1000.0) * 1000.0);
        approach_beaten(s, p, i, &rec, bbl, ask2, v);
        *rooms = Default::default();
        return true;
    }
    let (name, id) = (r.name.clone(), r.id.clone());
    let mut n = JsMap::new();
    n.set("ask", JsNum(ask)); n.set("reserve", JsNum(reserve)); n.set("bov", JsNum(round(v)));
    let money = super::demand::money;
    let ev = Ev { a: Some(WhyEventA::Rival), aid: Some(id), name: Some(name.clone()), bbl: Some(bbl.to_string()), n: Some(n),
        ..Ev::new("market.list", format!("{name} is selling {}: {}", rec.address, if super::clients::due(r) > 0.0 { format!("its clients want money back, and it takes {} or better", money(reserve)) } else if reserve <= round(v / 1000.0) * 1000.0 && seller::wanted(s, &s.rivals[i]).is_some() { format!("it is raising money to build, and it takes {} or better", money(reserve)) } else { format!("market value {} is above the {} it is worth to hold", money(v), money(reserve)) })) };
    let why_id = why(s, ev, &[]);
    let mut moved = false;
    if quiet_capital(mind::mind_of(s, &s.rivals[i]).capital) {
        let li = super::bidround::RoundListing { bbl: bbl.to_string(), ask: max(1.0, v), reserve: Some(reserve), ..Default::default() };
        let [top, second] = rooms.on(|| town.read(s, |lp, recs, lot_for| { let lot = lot_for(&rec); super::bidround::keenest_two(s, lp, recs, &rec, &li, lot.as_ref()) }));
        let f = max(reserve, second.map_or(0.0, |b| b.1));
        let split = match top { Some(t) if t.1 >= reserve => round((reserve + t.1) / 2.0 / 1000.0) * 1000.0, _ => 0.0 };
        if let Some(t) = top {
            if split > 0.0 && split >= f {
                let mut memo = super::firmend::StreetMemo::new();
                *rooms = Default::default();
                match super::quiet::open_quiet(s, p, i, &rec, bbl, f, ask, s.month.0 + T::LISTING_TERM_M - 1.0, (t.0, t.1, Some(t.2)), "voluntary", Some(why_id), &mut memo) {
                    super::quiet::Quiet::Sold { buyer, .. } => { quiet_sold_news(s, p, i, &rec, buyer); return true; }
                    super::quiet::Quiet::Open => { *quiet = None; return true; }
                    super::quiet::Quiet::Fell => moved = true
                }
            }
        }
    }
    list_voluntary(s, i, bbl, reserve, ask, why_id);
    moved
}
