// A firm takes the site and breaks ground (rivals.ts claimJob), and a
// build-to-suit shop signs a tenant away from the player (poachForBuildToSuit).
// Called by the city's growth (dev.ts developerLook) once the job is on the
// city's list; the firm that decided the scheme is the only claimant.

use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::JsNum;
use super::devplan::Plan;
use crate::fmath::pow;
use super::maturities::Town;
use super::tables as T;
use super::{cityjobs, firmops, investors, mind, rivaldebt, room, streetread, transfer};

fn owner_of(s: &GameState, bbl: &str) -> Option<usize> { crate::state::firm_of(&s.rivals, bbl) }

/// rivals.ts committedEquity + freeCash: cash less what its live jobs and signed closings still need.
pub fn free_cash(s: &GameState, town: &Town, r: &Rival) -> f64 {
    let mut owed = 0.0;
    for j in s.cityJobs.as_deref().unwrap_or(&[]) { if j.firmId.as_deref() == Some(r.id.as_str()) && j.orphaned != Some(true) { owed += max(0.0, j.equityLeft.map_or(0.0, |v| v.0)); } }
    r.cash.0 - owed - town.read(s, |_, recs, _| room::contracted_equity(s, recs, r, None))
}

/// What share of a site's whole cost a firm borrows for the job: what the desk sizes, as far as its own limit lets it.
fn site_ltc(s: &GameState, r: &Rival, plan: &Plan) -> f64 { if plan.ltc_max > 0.0 && plan.commitment > 0.0 { min(plan.ltc, mind::mind_of(s, r).ltvMax.0) } else { 0.0 } }
/// The equity a scheme on a site the firm has yet to buy asks for, partners and all: its cost and the land, less the loan.
/// Signing reserves it (firmreview.rs) and the start asks for it (claim_job).
pub(crate) fn site_equity(s: &GameState, r: &Rival, plan: &Plan) -> f64 { round((plan.cost_total + plan.land_basis) * (1.0 - site_ltc(s, r, plan))) }

/// rivals.ts claimJob: `only` takes the site if its balance sheet carries the job. `held` is set when its
/// investors were not there to sign (the pool held it). Returns the firm that broke ground.
#[allow(clippy::too_many_arguments)]
pub fn claim_job(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, bbl: &str, use_: &str, sf: f64, floors: f64, deliver_m: f64,
    near_player: bool, plan: &Plan, only: usize, held: &mut bool, deposit: f64, folded: &super::firmreview::Folded, memo: &mut super::firmend::StreetMemo) -> Option<usize> {
    let rec = Town::new(s, p).rec(s, bbl)?;
    let (cost, land, ltc) = (plan.cost_total, plan.land_basis, plan.ltc);
    let project_cost = cost + land;
    let ltc_of = |s: &GameState, r: &Rival| site_ltc(s, r, plan);
    let equity_of = |s: &GameState, r: &Rival| site_equity(s, r, plan);
    let from_owner = !s.holdings.get(bbl).is_some() && owner_of(s, bbl).is_none() && s.streetDeedHolder.as_ref().is_some_and(|h| h.get(bbl).is_some() || folded.lots.iter().any(|(k, _)| h.get(k).is_some()));
    let site_owed = if from_owner { max(0.0, round(land - deposit)) } else { 0.0 };
    let day_one_of = |s: &GameState, r: &Rival| min(equity_of(s, r), site_owed);

    // the one runner: room in its team, the money to carry it, a mandate that builds it
    let i = only;
    let mut deal: Option<investors::JvDeal> = None;
    let mut pool_bound = false;
    let runs = 'f: {
        let r = &s.rivals[i];
        if !r.bbls.iter().any(|b| b == bbl) && room::deal_room(s, r, Some(bbl), None) <= 0.0 { break 'f false; }
        let deployable = { let town = Town::new(s, p); town.read(s, |lp, recs, _| room::deployable(s, lp, recs, &s.rivals[i])) };
        let eq = equity_of(s, &s.rivals[i]);
        let d1 = day_one_of(s, &s.rivals[i]);
        let fits = |s: &GameState, g: f64| {
            if eq * g > deployable { return false; }
            let need = round(d1 * g);
            let town = Town::new(s, p);
            free_cash(s, &town, &s.rivals[i]) + cityjobs::line_draw_for(s, i, need) >= need
        };
        let pitch = deal_pitch(plan);
        let d = investors::deal_partners(s, i, eq, pitch);
        let funded = fits(s, d.g);
        let short_fits = !funded && d.short && fits(s, d.g0);
        deal = Some(d);
        if !funded && !short_fits { break 'f false; }
        if !streetread::box_builds(s, &s.rivals[i], use_) { break 'f false; }
        if !funded { pool_bound = true; break 'f false; }
        true
    };
    if !runs { if pool_bound { *held = true; } return None; }
    let best_deal = deal.unwrap();

    let day_one = day_one_of(s, &s.rivals[i]);
    let best_ltc = ltc_of(s, &s.rivals[i]);
    let draw = cityjobs::line_draw_for(s, i, round(day_one * best_deal.g));
    rivaldebt::draw_line(s, i, draw);
    let site = site_owed;
    let site_from_cheque = min(site, day_one);
    {
        investors::form_jv(s, i, bbl, 0.0, &best_deal);
        let cash0 = s.rivals[i].cash.0;
        let lp = cityjobs::jv_fund(s, i, bbl, day_one);
        s.rivals[i].cash = JsNum(cash0 - (day_one - lp));
        let paid = cash0 - s.rivals[i].cash.0;
        let month = s.month.0;
        let r = &mut s.rivals[i];
        cityjobs::note_deployed(r, paid);
        firmops::tag_rival_deed(month, r, "bought", paid, Some(bbl));
    }
    s.rivals[i].basis = Some(JsNum(round(s.rivals[i].basis.map_or(0.0, |v| v.0) + land)));
    {
        let town = Town::new(s, p);
        let rec2 = town.rec(s, bbl);
        transfer::transfer_deed(s, &town, bbl, i, land, true, rec2.as_ref(), memo);
    }
    let ji = s.cityJobs.as_ref().and_then(|js| js.iter().position(|j| j.bbl == bbl));
    if let Some(ji) = ji {
        let (id, month) = (s.rivals[i].id.clone(), s.month);
        s.cityJobs.as_mut().unwrap()[ji].firmId = Some(id.clone());
        s.rivals[i].lastBuildM = Some(month);
        firmops::log_firm(s, &id, FirmMove::Build, format!("Took the site at {} and broke ground: {} floors of {}", rec.address, crate::fmt::number_to_string(floors), use_), Some(bbl), Some(project_cost));
        let equity_left = max(0.0, equity_of(s, &s.rivals[i]) - day_one);
        let j = &mut s.cityJobs.as_mut().unwrap()[ji];
        j.cost = Some(JsNum(project_cost));
        j.contingency = Some(JsNum(round(plan.contingency)));
        j.site = Some(JsNum(round(land)));
        j.spent = Some(JsNum(day_one));
        j.debt = Some(JsNum(0.0));
        j.equityLeft = Some(JsNum(equity_left));
        if best_ltc < ltc {
            j.commitment = Some(JsNum(round(project_cost * best_ltc * 1.12)));
            j.ratePct = Some(JsNum(if best_ltc > 0.0 { plan.rate_pct } else { 0.0 }));
            j.lender = if best_ltc > 0.0 { Some(plan.lender.to_string()) } else { None };
        } else {
            j.commitment = Some(JsNum(round(project_cost * ltc * 1.12)));
            j.ratePct = Some(JsNum(plan.rate_pct));
            j.lender = Some(plan.lender.to_string());
        }
    }
    if from_owner {
        let rest = if ji.is_some() { site - site_from_cheque } else { 0.0 };
        let (mut from_equity, mut lent, mut own) = (0.0, 0.0, 0.0);
        if rest > 0.0 {
            let ji = ji.unwrap();
            let jv_g = s.rivals[i].jvs.as_ref().and_then(|m| m.get(bbl)).map(|jv| jv.g.map_or(T::SPONSOR_COINVEST, |v| v.0));
            let g = jv_g.unwrap_or(1.0);
            let (eq_left, debt0, commit, lender) = { let j = &s.cityJobs.as_ref().unwrap()[ji]; (j.equityLeft.map_or(0.0, |v| v.0), j.debt.map_or(0.0, |v| v.0), j.commitment.map_or(0.0, |v| v.0), j.lender.is_some()) };
            from_equity = min(min(rest, max(0.0, eq_left)), max(0.0, s.rivals[i].cash.0) / max(g, 1e-9));
            let room_ = max(0.0, max(debt0, commit) - debt0);
            lent = if lender { min(rest - from_equity, room_) } else { 0.0 };
            own = rest - from_equity - lent;
            let cash0 = s.rivals[i].cash.0;
            let lp = if jv_g.is_some() && from_equity > 0.0 { cityjobs::jv_fund(s, i, bbl, from_equity) } else { 0.0 };
            s.rivals[i].cash = JsNum(cash0 - (from_equity + own - lp));
            let paid = cash0 - s.rivals[i].cash.0;
            let month = s.month.0;
            { let r = &mut s.rivals[i]; cityjobs::note_deployed(r, paid); firmops::tag_rival_deed(month, r, "bought", paid, Some(bbl)); }
            let j = &mut s.cityJobs.as_mut().unwrap()[ji];
            j.equityLeft = Some(JsNum(max(0.0, eq_left - from_equity - own)));
            if lent > 0.0 {
                j.debt = Some(JsNum(debt0 + lent));
                rivaldebt::sync_debt(s, i);
            }
            let j = &mut s.cityJobs.as_mut().unwrap()[ji];
            j.spent = Some(JsNum(j.spent.map_or(0.0, |v| v.0) + rest));
        }
        let paid = site_from_cheque + from_equity + own;
        // each owner closes on its own lot, so the site is read unfolded; the lawyers' share is paid out of the town
        let merged = s.merged.clone();
        if let Some(m) = s.merged.as_mut() { for (k, _) in &folded.lots { m.remove(k); } }
        let others: f64 = folded.lots.iter().map(|(_, px)| round(*px)).sum::<f64>() + round(folded.legal);
        transfer::owner_sells(s, p, bbl, max(0.0, paid + lent - others));
        for (k, px) in &folded.lots { transfer::owner_sells(s, p, k, round(*px)); }
        s.merged = merged;
    }
    poach_for_build_to_suit(s, p, i, &rec, if use_ == "mixed" { "retail" } else { use_ }, sf, deliver_m);
    if near_player {
        let text = format!("{} broke ground at {} — {}k sf of {}, {}, due {}. Adjacent to your building: new competing supply.",
            s.rivals[i].name, rec.address, crate::fmt::to_fixed(sf / 1000.0, 0), use_, super::demand::money(cost),
            crate::fmt::number_to_string(T::START_YEAR + (deliver_m / 12.0).floor()));
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Event, text, bbl: None, why: None, lease: None });
    }
    Some(i)
}

/// rivals.ts poachForBuildToSuit: a design-build shop's new job takes the player's largest tenant in that use
/// whose lease ends around delivery, if its renewal read says it would rather go.
pub fn poach_for_build_to_suit(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, i: usize, rec: &ParcelRecord, use_: &str, sf: f64, deliver_m: f64) {
    let m = mind::mind_of(s, &s.rivals[i]);
    if m.build == BuildMode::None || !(m.edge.buildCost.0 < 1.0) { return; }
    let mut pick: Option<(String, usize, f64, String)> = None;
    let mut dv = super::streetmonth::DeskViews::new(p);
    let keys: Vec<String> = s.holdings.keys().map(String::from).collect();
    for k in keys {
        let h = s.holdings.get(&k).unwrap().clone();
        let Some(hr) = p.get(&h.bbl) else { continue };
        for (ti, t) in h.tenants.iter().enumerate() {
            let tu = t.r#use.as_ref().map_or(hr.class.as_str(), |u| u.as_str());
            if tu != use_ || t.nonRenewM.is_some() || t.leavingFor.as_deref().is_some_and(|x| !x.is_empty()) { continue; }
            if t.endM.0 < deliver_m - 6.0 || t.endM.0 > deliver_m + 18.0 || t.sf.0 < 4000.0 || t.sf.0 > sf * 1.1 { continue; }
            if let Some(pk) = &pick { if t.sf.0 <= pk.2 { continue; } }
            if super::leasedesk::renewal_intent(s, &mut dv, hr, &h, ti).p >= 0.5 { continue; }
            pick = Some((k.clone(), ti, t.sf.0, hr.address.clone()));
        }
    }
    let Some((k, ti, _, addr)) = pick else { return };
    let r = &s.rivals[i];
    let text_leaving = format!("they have signed for {}'s new building at {}", r.name, rec.address);
    let h = s.holdings.get_mut(&k).unwrap();
    let t = &mut h.tenants[ti];
    t.leavingFor = Some(text_leaving);
    let text = format!("{} has signed with {} for a build-to-suit at {}. Their lease at {} expires {}; they will not renew.",
        t.name, s.rivals[i].name, rec.address, addr, super::econ::month_label(t.endM.0));
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Warn, text, bbl: None, why: None, lease: None });
}

/// dev.ts projectedDevIrr: the job's levered IRR on the desk's numbers, sold a year after delivery.
pub fn projected_dev_irr(p: &Plan) -> f64 {
    let inn = max(1.0, p.land_basis + p.equity + p.points_cost);
    let value = if p.exit_yield > 0.0 { p.stab_noi / (p.exit_yield / 100.0) } else { 0.0 };
    let out = value * 0.98 - p.commitment;
    let months = max(1.0, p.months + 12.0);
    if out > 0.0 { pow(out / inn, 12.0 / months) - 1.0 } else { -1.0 }
}

/// waterfall.ts lpNetIrr: a projected IRR run through the pref and the promote tiers, per dollar of the investors' equity.
pub fn lp_net_irr(proj_irr: f64, years: f64, hurdles: &[f64], promotes: &[f64]) -> f64 {
    if !(years > 0.0) || !(proj_irr > -1.0) || hurdles.is_empty() { return proj_irr; }
    let bal = |h: f64| pow(1.0 + h, years);
    let mut rest = pow(1.0 + proj_irr, years);
    let mut lp = min(rest, bal(hurdles[0]));
    rest -= lp;
    let mut k = 1;
    while k < hurdles.len() && rest > 0.0 {
        let f = 1.0 - promotes.get(k - 1).copied().unwrap_or(0.0);
        let need = max(0.0, bal(hurdles[k]) - lp);
        if f > 0.0 && need > 0.0 { let z = min(rest, need / f); lp += z * f; rest -= z; }
        k += 1;
    }
    if rest > 0.0 { lp += rest * (1.0 - promotes.last().copied().unwrap_or(0.0)); }
    pow(max(1e-9, lp), 1.0 / years) - 1.0
}

/// rivals.ts dealPitch: the job's projection put to its investors net of the promote, pitched conservatively (investors.ts PITCH_MULT).
pub fn deal_pitch(p: &Plan) -> f64 {
    lp_net_irr(projected_dev_irr(p), max(1.0, p.months + 12.0) / 12.0, &[T::FUND_PREF], &[T::FUND_PROMOTE]) * T::PITCH_CONSERVATIVE
}

/// A plan as TypeScript wrote it (a replay's argument): DevPlan's JSON names, null read as NaN, absent as 0.
pub fn plan_of_json(v: &serde_json::Value) -> Plan {
    let n = |k: &str| match v.get(k) { Some(serde_json::Value::Number(x)) => x.as_f64().unwrap(), Some(serde_json::Value::Null) => f64::NAN, _ => 0.0 };
    let mut mix = crate::state::JsMap::new();
    if let Some(m) = v.get("mix").and_then(|m| m.as_object()) { for (k, x) in m { mix.set(k, JsNum(x.as_f64().unwrap_or(f64::NAN))); } }
    let lender = match v.get("lender").and_then(|x| x.as_str()) {
        Some(l) if l == T::CONSTRUCTION_LENDER => T::CONSTRUCTION_LENDER,
        Some(l) => std::boxed::Box::leak(l.to_string().into_boxed_str()),
        None => "",
    };
    Plan {
        sf: n("sf"), rentable: n("rentable"), floors: n("floors"), coverage: n("coverage"), mix, far: n("far"), far_max: n("farMax"),
        hard_cost: n("hardCost"), soft_cost: n("softCost"), contingency: n("contingency"), demo: n("demo"), lease_up: n("leaseUp"),
        lease_up_forgone: n("leaseUpForgone"), lease_up_tau_m: n("leaseUpTauM"), market_share: n("marketShare"), lease_up_covered: n("leaseUpCovered"),
        cost_total: n("costTotal"), land_basis: n("landBasis"), land_carry: n("landCarry"), basis_total: n("basisTotal"),
        stab_noi: n("stabNoi"), exit_yield: n("exitYield"), tax_yr1: n("taxYr1"), market_cap: n("marketCap"), cap_today: n("capToday"), tax_load_pct: n("taxLoadPct"),
        ltc: n("ltc"), ltc_max: n("ltcMax"), ltc_sized_by: 0, commitment: n("commitment"), interest_reserve: n("interestReserve"), rate_pct: n("ratePct"), lender,
        points: n("points"), points_cost: n("pointsCost"), equity: n("equity"), equity_at_close: n("equityAtClose"), months: n("months"),
        yield_on_cost: n("yieldOnCost"), yield_on_cost_ex_land: n("yieldOnCostExLand"), exit_cap: n("exitCap"), required_yield: n("requiredYield"),
        hurdle_ratio: n("hurdleRatio"), spec: n("spec"), bts_share: n("btsShare"),
        // a product scheme is not read by claimJob (the replay's schemes carry none)
        product: None,
        // nor the build's grades (the replay's schemes carry none)
        grades: None,
        // nor its per-use lines (a player's study reads them)
        built: None,
        market_noi: 0.0,
        bts_sf: None,
        anchors: Vec::new(),
        // the tender the plan was struck on (breakGround signs the job's contractor at it)
        bid: v.get("bid").and_then(|b| Some((b.get("gc")?.as_f64()?, b.get("name")?.as_str()?.to_string(), b.get("markup")?.as_f64()?))),
        // the plan's capital plan (a firm ranks tiers on it, firmreview.rs tier_profit)
        upkeep_cx: match v.get("upkeep").and_then(|x| x.get("cx")) { Some(serde_json::Value::Number(x)) => x.as_f64().unwrap(), Some(serde_json::Value::Null) => f64::NAN, _ => 0.0 },
        upkeep: {
            let u = |k: &str| match v.get("upkeep").and_then(|x| x.get(k)) { Some(serde_json::Value::Number(x)) => x.as_f64().unwrap(), Some(serde_json::Value::Null) => f64::NAN, _ => 0.0 };
            super::firmplans::Upkeep { lease_share: u("leaseShare"), load: u("load"), loc_g: u("locG") }
        },
        // the rest (a product, the build's grades) claimJob does not read, and the replay's schemes carry none
        ..Plan::default()
    }
}
