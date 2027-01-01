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
use super::{cityjobs, firmops, investors, mind, room, streetread};

fn owner_of(s: &GameState, bbl: &str) -> Option<usize> { crate::state::firm_of(&s.rivals, bbl) }

/// rivals.ts committedEquity + freeCash: cash less what its live jobs and signed closings still need.
pub fn free_cash(s: &GameState, town: &Town, r: &Rival) -> f64 {
    let mut owed = 0.0;
    for j in s.cityJobs.as_deref().unwrap_or(&[]) { if j.firmId.as_deref() == Some(r.id.as_str()) && j.orphaned != Some(true) { owed += max(0.0, j.equityLeft.map_or(0.0, |v| v.0)); } }
    r.cash.0 - owed - town.read(s, |_, recs, _| room::contracted_equity(s, recs, r, None))
}

/// The construction lender's fee on a firm's loan (none until the game opens: a town opens as it did).
pub(super) fn points_of(s: &GameState, plan: &Plan) -> f64 { if room::played(s) { plan.points_cost } else { 0.0 } }

/// What a job asks of its firm and its partners: the plan's equity and the lender's fee.
pub(super) fn cheque_of(s: &GameState, plan: &Plan) -> f64 { plan.equity + points_of(s, plan) }

/// rivals.ts claimJob: the site's owner (`only`) breaks ground if its balance sheet carries the job. The site is already
/// paid for (landclose.rs) and counts as the first of the firm's equity, less what is still owed on it: a construction loan
/// is a first mortgage, so it repays the lot's own at closing, as yours does (actions/dev.rs `site_debt`). `held` is set when its investors were not there to
/// sign (the pool held it). Returns the firm that broke ground.
#[allow(clippy::too_many_arguments)]
pub fn claim_job(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, bbl: &str, use_: &str, sf: f64, floors: f64, deliver_m: f64,
    near_player: bool, plan: &Plan, only: usize, held: &mut bool) -> Option<usize> {
    let i = only;
    if owner_of(s, bbl) != Some(i) { return None; }
    let rec = Town::new(s, p).rec(s, bbl)?;
    let financeable = plan.ltc_max > 0.0 && plan.commitment > 0.0;
    let (cost, land, ltc) = (plan.cost_total, plan.land_basis, plan.ltc);
    let project_cost = cost + land;
    let best_ltc = if financeable { min(ltc, mind::mind_of(s, &s.rivals[i]).ltvMax.0) } else { 0.0 };
    // WHAT IS OWED ON THE LOT IS NOT THE FIRM'S MONEY IN IT. The building's lender pays that loan off out of its own first
    // draw, as far as its loan goes, and the firm the rest and the charge for paying early. With no construction loan the
    // lot's mortgage stays where it is and the whole of the works is cash, as it was.
    let (lot, early) = if best_ltc > 0.0 { cityjobs::lot_owed(s, i, bbl) } else { (0.0, 0.0) };
    let first_draw = min(lot, round(project_cost * best_ltc));
    let equity_left = max(0.0, round(project_cost * (1.0 - best_ltc)) - (round(land) - lot));

    // the money to carry it, a mandate that builds it and investors to sign
    let deployable = { let town = Town::new(s, p); town.read(s, |lp, recs, _| room::deployable(s, lp, recs, &s.rivals[i])) };
    let points = if best_ltc > 0.0 { points_of(s, plan) * (project_cost * best_ltc) / max(1.0, plan.commitment) } else { 0.0 };
    let equity = equity_left + points;
    let deal = investors::deal_partners(s, i, equity, deal_pitch(plan));
    let hire = super::firmbills::hire_yr(s, &s.rivals[i]);
    let fits = |s: &GameState, g: f64| equity * g + early + hire <= deployable && free_cash(s, &Town::new(s, p), &s.rivals[i]) >= 0.0;
    let funded = fits(s, deal.g);
    if !funded && !(deal.short && fits(s, deal.g0)) { return None; }
    if !streetread::box_builds(s, &s.rivals[i], use_) { return None; }
    if !funded { *held = true; return None; }
    // the land is the firm's own part of the partnership, unless partners bought it with the firm (their share is then on
    // the deed already); what the partners have left to pay is shared over the equity still to come
    investors::form_jv(s, i, bbl, max(0.0, round(land) - lot), &deal);
    if let Some(jv) = s.rivals[i].jvs.as_mut().and_then(|m| m.get_mut(bbl)) {
        if let (Some(c), true) = (jv.committed, equity > 0.0) { jv.g = Some(JsNum(max(0.0, min(1.0, 1.0 - (c.0 - jv.lp.0) / equity)))); }
    }
    let ji = s.cityJobs.as_ref().and_then(|js| js.iter().position(|j| j.bbl == bbl));
    if let Some(ji) = ji {
        let (id, month) = (s.rivals[i].id.clone(), s.month);
        s.cityJobs.as_mut().unwrap()[ji].firmId = Some(id.clone());
        s.rivals[i].lastBuildM = Some(month);
        firmops::log_firm(s, &id, FirmMove::Build, format!("Broke ground at {}: {} floor{} of {}", rec.address, crate::fmt::number_to_string(floors), if floors == 1.0 { "" } else { "s" }, match use_ { "mixed" => "mixed use", "industrial" => "industrial space", k => super::playerquote::kind_word(k) }), Some(bbl), Some(project_cost));
        let j = &mut s.cityJobs.as_mut().unwrap()[ji];
        j.cost = Some(JsNum(project_cost));
        j.contingency = Some(JsNum(round(plan.contingency)));
        if month.0 > 0.0 { j.letting = Some(JsNum(round(plan.lease_up))); }
        j.site = Some(JsNum(round(land)));
        j.spent = Some(JsNum(round(land)));
        j.debt = Some(JsNum(first_draw));
        j.equityLeft = Some(JsNum(max(0.0, equity_left - (lot - first_draw))));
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
    let back = s.cityLoans.as_ref().and_then(|l| l.get(bbl)).filter(|x| x.lender == plan.lender && x.heldBy.is_none()).map_or(0.0, |x| super::rivaldebt::kept(lot, x.share));
    cityjobs::pay_points(s, i, bbl, points);
    if lot > 0.0 { cityjobs::retire_lot_loan(s, i, bbl, first_draw, plan.lender, true); }
    if let Some(ji) = ji { super::devdesk::sign_job(s, ji, plan.spread, plan.open_spread, back); }
    poach_for_build_to_suit(s, p, i, &rec, if use_ == "mixed" { "retail" } else { use_ }, sf, deliver_m);
    if near_player {
        let text = format!("{} broke ground at {}: {}k sf of {}, {}, delivery {}. Competes with your nearby building.",
            s.rivals[i].name, rec.address, crate::fmt::to_fixed(sf / 1000.0, 0), match use_ { "mixed" => "mixed use", "industrial" => "industrial space", k => super::playerquote::kind_word(k) }, super::demand::money(cost),
            crate::fmt::number_to_string(T::START_YEAR + (deliver_m / 12.0).floor()));
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Event, text, bbl: None, why: None, lease: None });
    }
    Some(i)
}

/// rivals.ts poachForBuildToSuit: a design-build shop's new job takes the player's largest tenant in that use
/// whose lease ends around delivery, if its renewal read says it would rather go or it has no room to grow where it is.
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
            if tu != use_ || t.nonRenewM.is_some() || t.leavingFor.as_deref().is_some_and(|x| !x.is_empty()) || t.next.is_some() || t.renewal.is_some() { continue; }
            if t.endM.0 < deliver_m - 6.0 || t.endM.0 > deliver_m + 18.0 || t.sf.0 < 4000.0 || t.sf.0 > sf * 1.1 { continue; }
            if let Some(pk) = &pick { if t.sf.0 <= pk.2 { continue; } }
            // the read is of the space the street has to let; one with no room to grow where it is goes if the new building has it
            let read = super::leasedesk::renewal_intent(s, &mut dv, hr, &h, ti);
            if read.p >= 0.5 && !read.outgrown.is_some_and(|need| need <= sf * 1.1) { continue; }
            pick = Some((k.clone(), ti, t.sf.0, hr.address.clone()));
        }
    }
    let Some((k, ti, _, addr)) = pick else { return };
    // it signs a lease there, if the job has the room for it
    let ji = s.cityJobs.iter().flatten().position(|j| j.bbl == rec.bbl);
    let t = s.holdings.get(&k).unwrap().tenants[ti].clone();
    let next = ji.and_then(|ji| super::devlease::sign_for_job(s, p, ji, &t, use_));
    if ji.is_some() && next.is_none() { return; }
    let r = &s.rivals[i];
    let text_leaving = format!("signed at {} new building, {}", super::takeprivate::poss(&r.name), rec.address);
    let h = s.holdings.get_mut(&k).unwrap();
    let t = &mut h.tenants[ti];
    t.leavingFor = Some(text_leaving);
    t.next = next.map(std::boxed::Box::new);
    let text = format!("{} signed with {} for a build-to-suit at {}. Not renewing at {}, lease expires {}.",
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
