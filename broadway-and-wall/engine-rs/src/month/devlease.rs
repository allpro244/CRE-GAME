//! LEASING A BUILDING THAT DOES NOT EXIST YET (dev.ts `tickConstructionLeasing`;
//! leasing.ts `asBuiltView`, `preleaseStep`, `writePreleaseLetter`,
//! `preleaseOnAuto`, `deliveryRiskDiscount`, `firmTakesPrelease`; plates.ts
//! `sizeMean`, `drawTenantSf` with the shed's whole bay; RUST_PORT_PLAN.md phase 3
//! item 5).
//!
//! A frame earns its share of the month's lettings from the tenants who commit
//! that far ahead; when a firm's worth has built up, a firm writes. On the
//! player's job the letter goes on the Deals desk (the auto-lease desk answers it
//! later in the month); on a competitor's job the firm answers by the auto-lease
//! desk's own rule (autolease.rs) at its own line's rate, and what it takes rides
//! on the job.
use crate::fmath::{exp, log};
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::draws::Names;
use super::leasedesk as ld;
use super::leasereads as lr;
use super::tables as T;

const PRELEASE_LEAD: [(&str, f64); 3] = [("office", 9.0), ("retail", 12.0), ("industrial", 4.0)];
const MIXED_STACK: [(&str, f64); 3] = [("retail", 0.15), ("office", 0.45), ("multifamily", 0.40)];

/// The job as the letters read it (leasing.ts PreleaseJob).
pub struct Job { pub bbl: String, pub use_: String, pub mix: Option<JsMap<JsNum>>, pub sf: f64, pub floors: f64, pub spec: Option<f64>, pub deliver_m: f64, pub start_m: f64, pub anchors_sf: f64, pub taken: f64 }

/// proforma.ts devMix (no custom programme).
fn dev_mix(use_: &str, mix: &Option<JsMap<JsNum>>) -> JsMap<JsNum> {
    if let Some(m) = mix { return m.clone(); }
    let mut m = JsMap::new();
    if use_ == "mixed" { for (k, v) in MIXED_STACK { m.set(k, JsNum(v)); } } else { m.set(use_, JsNum(1.0)); }
    m
}
/// leasing.ts preleaseUse: the largest commercial use, none for flats alone.
fn prelease_use(mix: &JsMap<JsNum>) -> Option<&'static str> {
    let mut best = None; let mut bv = 0.0;
    for u in ["office", "retail", "industrial"] { let v = mix.get(u).map_or(0.0, |x| x.0); if v > bv { best = Some(u); bv = v; } }
    best
}
/// leasing.ts deliveryRiskDiscount.
pub fn delivery_risk_discount(months_left: f64, span_m: f64) -> f64 { max(0.86, min(0.99, 1.0 - 0.16 * (max(0.0, months_left) / max(1.0, span_m)))) }

/// leasing.ts asBuiltView: the building the job will be, and a vessel holding to price a letter against.
pub fn as_built_view(base: &ParcelRecord, j: &Job, h0: Option<&Holding>) -> (ParcelRecord, Holding) {
    let mix = dev_mix(&j.use_, &j.mix);
    let mut rec = base.clone();
    rec.class = AssetClass::from_js(super::devmonth::dominant_of(&mix)).unwrap();
    rec.bldgArea = JsNum(j.sf);
    rec.floors = JsNum(j.floors);
    rec.mix = Some(mix);
    rec.yearBuilt = JsNum(T::START_YEAR + (j.deliver_m / 12.0).floor());
    rec.buildSpec = Some(JsNum(j.spec.unwrap_or(0.5)));
    let mut shell = JsMap::new();
    for u in ld::leasable_uses(&rec) { if u != "multifamily" { shell.set(&u, JsNum(round(super::lots::use_rentable_sf(&rec, &u)))); } }
    let mut h = match h0 {
        Some(h) => h.clone(),
        // `{ bbl, costBasis: 0 }`: the fields a holding must carry are read nowhere on this path
        None => serde_json::from_value(serde_json::json!({ "bbl": j.bbl, "boughtM": 0, "costBasis": 0, "loan": null, "condition": "good", "tenants": [], "cfHistory": [] })).expect("a vessel holding"),
    };
    h.bbl = j.bbl.clone();
    h.tenants = Vec::new();
    h.condition = Condition::from_js("good").unwrap();
    h.condIdx = Some(JsNum(crate::land::value::opening_cond_idx(j.spec.unwrap_or(0.5))));
    h.darkMs = Some(JsNum(0.0));
    h.svcIdx = Some(JsNum(0.70));
    h.shellSf = Some(shell);
    h.ask = None; h.blocks = None; h.makeReady = None; h.specSuites = None;
    (rec, h)
}

/// plates.ts sizeMean: the class's mean requirement at or above the minimum suite.
fn size_mean(use_: &str, scale: f64) -> f64 {
    if !matches!(use_, "office" | "retail" | "industrial") { return 900.0; }
    let d = T::get(T::SIZE_DIST, use_).unwrap();
    let (mu, sigma, floor) = (d[0], d[1], d[2]);
    let sc = max(0.2, scale);
    let a = (log(floor / sc) - mu) / sigma;
    let tail = 1.0 - phi(a);
    if !(tail > 1e-12) { return floor; }
    sc * exp(mu + sigma * sigma / 2.0) * (1.0 - phi(a - sigma)) / tail
}
fn erf(x: f64) -> f64 {
    let sg = if x > 0.0 { 1.0 } else if x < 0.0 { -1.0 } else { x };
    let ax = x.abs(); let t = 1.0 / (1.0 + 0.3275911 * ax);
    let y = 1.0 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * exp(-ax * ax);
    sg * y
}
fn phi(x: f64) -> f64 { 0.5 * (1.0 + erf(x / std::f64::consts::SQRT_2)) }
fn phi_inv(p: f64) -> f64 {
    if !(p > 0.0) { return -8.0; }
    if !(p < 1.0) { return 8.0; }
    let (mut lo, mut hi) = (-8.0f64, 8.0f64);
    for _ in 0..40 { let mid = (lo + hi) / 2.0; if phi(mid) < p { lo = mid; } else { hi = mid; } }
    (lo + hi) / 2.0
}
/// plates.ts drawTenantSf, the shed's whole bay included.
fn draw_tenant_sf(s: &mut GameState, use_: &str, plate_sf: f64, cap: f64, scale: f64) -> f64 {
    if !(cap > 0.0) { return 0.0; }
    if !matches!(use_, "office" | "retail" | "industrial") { return round(min(cap, 900.0)); }
    let d = T::get(T::SIZE_DIST, use_).unwrap();
    let (mu, sigma, floor) = (d[0], d[1], d[2]);
    let sc = max(0.2, scale);
    let pa = phi((log(floor / sc) - mu) / sigma);
    let z = phi_inv(pa + (1.0 - pa) * super::nation::draw(s, "leasing"));
    let raw = exp(mu + sigma * z) * sc;
    let mut sf = min(cap, max(floor, raw));
    if use_ == "industrial" && cap <= plate_sf * 1.05 && sf < cap && ld::remnant_sf(cap - sf, plate_sf, use_) { sf = cap; }
    if sf > plate_sf && sf < plate_sf * 1.15 { sf = plate_sf; }
    max(1.0, round(min(cap, sf)))
}

/// leasing.ts writePreleaseLetter.
fn write_prelease_letter(s: &mut GameState, names: &mut Names, rec: &ParcelRecord, h: &Holding, bbl: &str, use_: &str, sf: f64, deliver_m: f64, span_m: f64) -> LOI {
    let month = s.month.0;
    let discount = delivery_risk_discount(deliver_m - month, span_m);
    let ind = super::draws::town_trade(s, use_);
    let sector = super::draws::sector_of(ind);
    let name = names.pick_name(s, ind);
    let credit = ld::size_grade(use_, sf).unwrap_or(1.0);
    let term_m = round(lr::chosen_term_m(&s.econ, credit, sector));
    let post_face = lr::current_ask_psf_yr(rec, &s.econ, h, use_);
    let post_eff = post_face * (1.0 - lr::current_package(&s.econ, h, use_));
    let offer_eff = post_eff * discount;
    let fit = ld::fit_out_psf(&s.econ, rec, h, use_, term_m, 1.0, 1.0);
    let (rent, ti, free) = ld::letter_terms(post_face, offer_eff, fit, term_m, use_, 1.0);
    let recovery = super::street::lease_basis(use_);
    let id = s.nextLoiId.0;
    s.nextLoiId = JsNum(id + 1.0);
    let bump = ld::roll_bump_pct(&s.econ, credit);
    let mut loi: LOI = serde_json::from_value(serde_json::json!({
        "id": id, "arrivedM": month, "bbl": bbl, "use": use_, "kind": "prelease", "deliverM": deliver_m,
        "name": name, "sector": sector, "ind": ind, "credit": credit, "sf": sf, "rentPsf": rent, "termM": term_m, "tiPsf": ti, "freeM": free,
        "bumpPct": bump, "net": recovery == "nnn", "recovery": recovery, "expiresM": min(deliver_m, month + 3.0),
    })).expect("a pre-lease letter");
    ld::stamp_reservation(&mut loi, offer_eff, Some(offer_eff), None, None);
    loi
}

/// The share of the job's time gone before a tenant will look at it.
const PRELEASE_OPENS: f64 = 0.35;
/// A listing exclusive on the frame: every tenant rep hears of it at once, where the owner's desk spreads the word
/// over months. The gain is the one a standing building gets (leasereads.rs reach_of), listed over in-house at the
/// same age, so it is near double the month pre-leasing opens and fades to nothing. 1 with no broker.
fn broker_lift(h: Option<&Holding>, age_m: f64) -> f64 {
    if h.is_some_and(|h| h.broker == Some(true)) { lr::reach_of(age_m, true) / lr::reach_of(age_m, false) } else { 1.0 }
}
/// Whether the player's job on this lot has commercial space to pre-let (None: no job there). A build-to-suit is
/// let already, and flats let when they open.
pub fn job_lets(s: &GameState, bbl: &str) -> Option<bool> {
    let d = s.developments.get(bbl)?;
    Some(d.bts.is_none() && prelease_use(&d.mix).is_some())
}

/// leasing.ts preleaseStep: a month of interest building on the frame; a letter when a firm's worth has built.
/// `acc` is the job's preletAcc (read and written).
pub fn prelease_step(s: &mut GameState, names: &mut Names, base: &ParcelRecord, j: &Job, acc: &mut Option<JsNum>, h0: Option<&Holding>, pending_sf: f64) -> Option<(LOI, ParcelRecord, Holding)> {
    let month = s.month.0;
    let span = max(1.0, j.deliver_m - j.start_m);
    if (month - j.start_m) / span < PRELEASE_OPENS || month >= j.deliver_m { return None; }
    let use_ = prelease_use(&dev_mix(&j.use_, &j.mix))?;
    let (rec, h) = as_built_view(base, j, h0);
    let leasable = round(super::lots::use_rentable_sf(&rec, use_)) - j.anchors_sf;
    let open = leasable - j.taken - max(0.0, pending_sf);
    let floor_sf = super::street::min_lettable_sf(&rec, use_);
    if open < floor_sf { return None; }
    let e = &s.econ;
    let stk = max(1.0, e.stock.get(use_).map_or(0.0, |v| v.0));
    let on_offer = e.cityVac.get(use_).map_or_else(|| T::get(T::OPENING_VAC, use_).unwrap(), |v| v.0) * stk
        + max(0.0, e.sublet.as_ref().and_then(|m| m.get(use_)).map_or(0.0, |v| v.0)) + max(0.0, e.pipeline.get(use_).map_or(0.0, |v| v.0));
    let fair = super::econ::gross_lettings_mo(e, use_) / max(open, on_offer);
    let months = max(1.0, j.deliver_m - month);
    let lead = PRELEASE_LEAD.iter().find(|x| x.0 == use_).map_or(9.0, |x| x.1);
    let ahead = exp(-months / lead);
    let a = acc.map_or(0.0, |v| v.0) + fair * open * ahead * broker_lift(h0, month - (j.start_m + PRELEASE_OPENS * span).ceil());
    *acc = Some(JsNum(a));
    let scale = super::draws::size_scale(super::rent::overall_score(&rec, e, Some(use_), h.condIdx.map(|v| v.0)));
    let mean_sf = max(floor_sf, size_mean(use_, scale));
    if a < mean_sf { return None; }
    *acc = Some(JsNum(a - mean_sf));
    let plate = super::lots::stack_for_use(&rec, use_).map_or(open, |st| st.plate_sf);
    let want = min(open, max(floor_sf, draw_tenant_sf(s, use_, plate, open, scale)));
    let loi = write_prelease_letter(s, names, &rec, &h, &j.bbl, use_, round(want), j.deliver_m, span);
    Some((loi, rec, h))
}

/// leasing.ts preleaseOnAuto: the player's job answers pre-lease letters on auto.
pub fn prelease_on_auto(s: &GameState, bbl: &str) -> bool {
    let Some(h) = s.holdings.get(bbl) else { return false };
    if h.groundLeased == Some(true) { return false; }
    h.autoLease.unwrap_or_else(|| s.autoLeaseNew.unwrap_or_else(|| s.holdings.0.iter().any(|(_, x)| x.autoLease == Some(true) && x.groundLeased != Some(true))))
}

/// leasing.ts firmTakesPrelease: a firm answers a letter on its job by the auto-lease desk's rule at its own rate.
/// The vessel holding is put on the state under the lot for the desk's reads and taken off again.
pub fn firm_takes_prelease(s: &mut GameState, rec: &ParcelRecord, h: &Holding, loi: &mut LOI, rate_pct: f64, distressed: bool) -> bool {
    let bbl = h.bbl.clone();
    assert!(s.holdings.get(&bbl).is_none(), "firmTakesPrelease: a firm's job on a deed of the player's");
    s.holdings.set(&bbl, h.clone());
    let out = firm_answer(s, rec, &bbl, loi, rate_pct + if distressed { super::autolease::DISTRESS_ADD_PCT } else { 0.0 });
    s.holdings.remove(&bbl);
    out
}
fn firm_answer(s: &mut GameState, rec: &ParcelRecord, bbl: &str, loi: &mut LOI, rate_pct: f64) -> bool {
    use super::autolease as al;
    // autoAccept(s, rec, h, loi, ratePct)
    let use_ = loi.r#use.map(|u| u.as_str().to_string()).or_else(|| ld::leasable_uses(rec).into_iter().next()).unwrap_or_else(|| "office".into());
    let market = al::loi_market(s, rec, bbl, loi);
    let ask_ne = al::market_deal_share(s, rec, bbl, loi) * market;
    let h = s.holdings.get(bbl).unwrap();
    let wait_m = al::auto_wait_months(s, rec, h, &use_);
    let im = max(1e-6, rate_pct / 100.0 / 12.0);
    let annuity = |n: f64| (1.0 - crate::fmath::pow(1.0 + im, -n)) / im;
    let e = &s.econ;
    let mk = super::land::market_of(e);
    let lp = super::value::LandPx::new(e, mk.as_ref());
    let load = lr::expense_load_psf(&lp, rec, e, h.condition.as_str(), &use_, None);
    let carry_psf = super::street::tenant_expense_psf_yr(super::street::lease_basis(&use_), load, loi.termM.0, e);
    let accept_ne = ask_ne * crate::fmath::pow(1.0 + im, -wait_m) - carry_psf * annuity(wait_m) / annuity(max(1.0, loi.termM.0));
    // the letter against it, and one counter at the ask
    let market = al::loi_market(s, rec, bbl, loi);
    let ne_of = |l: &LOI| al::loi_mandate_score(l, market) * max(1.0, market);
    if ne_of(loi) + 0.005 >= accept_ne { return true; }
    let rent = al::auto_counter_rent(loi, market, loi.tiPsf.0, loi.freeM.0, ask_ne / max(1.0, market));
    if !rent.is_finite() { return false; }
    let (ti, free, bump) = (loi.tiPsf.0, loi.freeM.0, ld::bump_of(loi.bumpPct));
    let out = al::tenant_counter_outcome(s, rec, s.holdings.get(bbl).unwrap(), loi, rent, ti, free, bump);
    out != "walked" && ne_of(loi) + 0.005 >= accept_ne
}

/// dev.ts tickConstructionLeasing.
pub fn tick_construction_leasing(s: &mut GameState) {
    let mut names = Names::default();
    let keys: Vec<String> = s.developments.0.iter().map(|(k, _)| k.clone()).collect();
    for key in keys {
        let d = s.developments.get(&key).unwrap();
        if d.bts.is_some() { continue; }
        let bbl = d.bbl.clone();
        let Some(base) = super::lots::with_parcels(|p| p.get(&bbl).cloned()) else { continue };
        let Some(h) = s.holdings.get(&bbl).cloned() else { continue };
        if h.groundLeased == Some(true) { continue; }
        let pending = s.lois.iter().fold(0.0, |a, l| a + if l.kind.as_str() == "prelease" && l.bbl == bbl { l.sf.0 } else { 0.0 });
        let job = Job { bbl: bbl.clone(), use_: d.r#use.as_str().to_string(), mix: Some(d.mix.clone()), sf: d.sf.0, floors: d.floors.0, spec: d.spec.map(|v| v.0),
            deliver_m: d.deliverM.0, start_m: d.startM.0, anchors_sf: d.anchors.iter().flatten().fold(0.0, |a, x| a + x.sf.0), taken: d.signed.iter().flatten().fold(0.0, |a, x| a + x.sf.0) };
        let mut acc = d.preletAcc;
        let out = prelease_step(s, &mut names, &base, &job, &mut acc, Some(&h), pending);
        s.developments.get_mut(&key).unwrap().preletAcc = acc;
        let Some((l, _, _)) = out else { continue };
        s.lois.push(l.clone());
        if prelease_on_auto(s, &bbl) { continue; }
        let off = 1.0 - delivery_risk_discount(job.deliver_m - s.month.0, job.deliver_m - job.start_m);
        let text = format!("Pre-lease offer · {} (under construction, delivers {}): {} wants {} sf at ${}/sf for {} yrs from delivery, {}% under the market deal for the delivery risk. Not signed: on your Deals page until {}.",
            base.address, super::econ::month_label(job.deliver_m), l.name, crate::fmt::to_locale_string(round(l.sf.0)), crate::fmt::to_fixed(l.rentPsf.0, 2),
            crate::fmt::number_to_string(round(l.termM.0 / 12.0)), crate::fmt::number_to_string(round(off * 100.0)), super::econ::month_label(l.expiresM.0 - 1.0));
        let q = s.month;
        s.news.insert(0, NewsItem { q, kind: NewsItemKind::from_js("deal").unwrap(), text, bbl: Some(bbl.clone()), why: None, lease: None });
    }
    let n = s.cityJobs.as_ref().map_or(0, |v| v.len());
    for ji in 0..n {
        let j = &s.cityJobs.as_ref().unwrap()[ji];
        let Some(firm) = j.firmId.clone().filter(|f| !f.is_empty()) else { continue };
        if j.orphaned == Some(true) || j.groundLease == Some(true) || s.month.0 >= j.deliverM.0 { continue; }
        let Some(ri) = s.rivals.iter().position(|x| x.id == firm) else { continue };
        let Some(base) = super::lots::with_parcels(|p| p.get(&j.bbl).cloned()) else { continue };
        let job = Job { bbl: j.bbl.clone(), use_: j.r#use.clone(), mix: j.mix.clone(), sf: j.sf.0, floors: j.floors.0, spec: j.spec.map(|v| v.0),
            deliver_m: j.deliverM.0, start_m: j.startM.0, anchors_sf: 0.0, taken: j.signed.iter().flatten().fold(0.0, |a, x| a + x.sf.0) };
        let mut acc = j.preletAcc;
        let out = prelease_step(s, &mut names, &base, &job, &mut acc, None, 0.0);
        s.cityJobs.as_mut().unwrap()[ji].preletAcc = acc;
        let Some((mut l, rec, h)) = out else { continue };
        let rate = super::firmbills::line_rate_pct(s, &s.rivals[ri]);
        let distressed = s.rivals[ri].cash.0 < 0.0;
        if firm_takes_prelease(s, &rec, &h, &mut l, rate, distressed) {
            let use_ = l.r#use.map(|u| u.as_str().to_string()).unwrap_or_else(|| "office".into());
            let row = PreLet { sf: l.sf, r#use: use_, discount: JsNum(1.0), name: l.name.clone(), loi: Some(l), fee: None };
            s.cityJobs.as_mut().unwrap()[ji].signed.get_or_insert_with(Vec::new).push(row);
        }
    }
}

/// The player's job as the letters read it.
fn job_of(d: &Development) -> Job {
    Job { bbl: d.bbl.clone(), use_: d.r#use.as_str().to_string(), mix: Some(d.mix.clone()), sf: d.sf.0, floors: d.floors.0, spec: d.spec.map(|v| v.0),
        deliver_m: d.deliverM.0, start_m: d.startM.0, anchors_sf: d.anchors.iter().flatten().fold(0.0, |a, x| a + x.sf.0), taken: 0.0 }
}
/// leasing.ts letterView: the as-built view a pre-lease letter on the player's job is priced against (None when the job is gone).
pub fn letter_view(s: &GameState, loi: &LOI) -> Option<(ParcelRecord, Holding)> {
    let d = s.developments.get(&loi.bbl)?;
    let base = super::lots::with_parcels(|p| p.get(&loi.bbl).cloned())?;
    Some(as_built_view(&base, &job_of(d), s.holdings.get(&loi.bbl)))
}
/// leasing.ts preleasedShare: the share of the job's letting use spoken for by tenants who have signed (0 with no
/// job, no parcel, or no commercial use).
pub fn preleased_share(s: &GameState, bbl: &str) -> f64 {
    let Some(d) = s.developments.get(bbl) else { return 0.0 };
    let Some(base) = super::lots::with_parcels(|p| p.get(bbl).cloned()) else { return 0.0 };
    let j = job_of(d);
    let (rec, _) = as_built_view(&base, &j, None);
    let Some(use_) = prelease_use(&dev_mix(&j.use_, &j.mix)) else { return 0.0 };
    let leasable = round(super::lots::use_rentable_sf(&rec, use_)) - j.anchors_sf;
    if leasable > 0.0 { min(1.0, d.signed.iter().flatten().fold(0.0, |a, x| a + x.sf.0) / leasable) } else { 0.0 }
}
/// leasing.ts commitPrelease: the paper goes on the job (delivery signs it); Err(why) when it cannot.
pub fn commit_prelease(s: &mut GameState, loi: &LOI, rec: &ParcelRecord) -> Result<(), String> {
    let Some(d) = s.developments.get(&loi.bbl) else { return Err("That building is no longer under construction.".into()) };
    let use_ = loi.r#use.map(|u| u.as_str().to_string()).unwrap_or_else(|| "office".into());
    let leasable = round(super::lots::use_rentable_sf(rec, &use_)) - job_of(d).anchors_sf;
    let left = leasable - d.signed.iter().flatten().fold(0.0, |a, x| a + x.sf.0);
    if left + 0.5 < loi.sf.0 {
        return Err(format!("{} wants {} sf; only {} sf is still unlet.", loi.name, crate::fmt::to_locale_string(round(loi.sf.0)), crate::fmt::to_locale_string(max(0.0, round(left)))));
    }
    // the broker who held the file when it was signed is owed at delivery, still hired or not
    let fee = super::signing::exclusive_fee_rate(s.holdings.get(&loi.bbl), Some(loi)).map(JsNum);
    let row = PreLet { sf: loi.sf, r#use: use_, discount: JsNum(1.0), name: loi.name.clone(), loi: Some(loi.clone()), fee };
    s.developments.get_mut(&loi.bbl).unwrap().signed.get_or_insert_with(Vec::new).push(row);
    Ok(())
}

/// leasing.ts genAnchorTenant: a construction pre-let from an older save (a size and a discount, no
/// letter) placed onto the roll at market. False when the space will not demise.
pub fn gen_anchor_tenant(s: &mut GameState, names: &mut Names, rec: &ParcelRecord, h: &mut Holding, sf_wanted: f64, discount: f64, for_use: Option<&str>) -> bool {
    if !super::lots::is_commercial(rec) { return false; }
    let uses = ld::leasable_uses(rec);
    let use_: String = match for_use { Some(u) if uses.iter().any(|x| x == u) => u.to_string(), _ => uses.first().cloned().unwrap_or_else(|| "office".into()) };
    let vacant = lr::use_vacant_sf(rec, h, &use_, Some(s.month.0));
    let stack = super::lots::stack_for_use(rec, &use_);
    let sf_anchor = round(min(max(0.0, sf_wanted), vacant));
    if sf_anchor < 1.0 { return false; }
    let floor = super::street::min_lettable_sf(rec, &use_);
    if sf_anchor < floor && vacant < floor { return false; }
    let ind = super::draws::town_trade(s, &use_);
    let sector = super::draws::sector_of(ind);
    let credit = ld::size_grade(&use_, sf_anchor).unwrap_or(1.0);
    let market = super::rent::use_rent_psf_yr(rec, &s.econ, h.condition.as_str(), &use_, h.condIdx.map(|v| v.0)) * discount;
    let name = names.pick_name(s, ind);
    let rent = crate::jsnum::fixed(market * super::draws::rrange(s, 0.9, 0.97), 2);
    let basis = super::street::lease_basis(&use_);
    let stop = super::signing::stop_psf_now(rec, &s.econ, h, Some(&use_));
    let term = lr::chosen_term_m(&s.econ, credit, sector);
    let exp_psf = super::street::tenant_expense_psf_yr(basis, stop, term, &s.econ);
    let month = s.month.0;
    let mut t = Tenant { zSeen: None, tasteU: None, name, fid: None, ind: Some(JsNum(ind as f64)), hcRef: None, spw: None, hdNote: None, staffSign: None, empRef: None, empInd: None, catch: None, quality: None, rentBud: None,
        r#use: TenantUse::from_js(&use_), sector: Sector::from_js(sector).unwrap(), credit: JsNum(credit), sf: JsNum(sf_anchor), rentPsf: JsNum(rent), bumpPct: None,
        net: basis == "nnn", recovery: TenantRecovery::from_js(basis), baseStopPsf: Some(JsNum(crate::jsnum::fixed(stop, 2))), expPsf: Some(JsNum(crate::jsnum::fixed(exp_psf, 2))),
        startM: JsNum(month), endM: JsNum(month + round(term)), freeUntilM: None, fitM: None, defaulted: None, deposit: None, staff: None,
        fin: None, askedM: None, reliefAskedM: None, nonRenewM: None, nonRenewWhy: None, leavingFor: None, next: None, strainedM: None, floorLo: None, floorHi: None };
    if let Some(st) = &stack { if !super::signing::place_on_stack(rec, &mut h.tenants, &mut t, st) { return false; } }
    h.tenants.push(t);
    ld::blocks_of(rec, h);
    true
}
