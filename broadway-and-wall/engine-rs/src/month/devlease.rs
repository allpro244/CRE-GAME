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
pub struct Job { pub bbl: String, pub use_: String, pub mix: Option<JsMap<JsNum>>, pub sf: f64, pub floors: f64, pub net: Option<JsNum>, pub spec: Option<f64>, pub deliver_m: f64, pub start_m: f64, pub anchors_sf: f64, pub taken: f64 }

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
    // (the share of it that can be let, as the job was planned and as it opens, `devmonth::deliver`: the old rule for a building
    // with none measured gave a tower more, and it signed tenants it had no room for)
    rec.net = j.net;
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
/// The feet a company that needs `want` takes on these floors: a whole bay of a shed, or a whole floor, where little would be left.
fn feet_taken(use_: &str, want: f64, plate_sf: f64, cap: f64) -> f64 {
    let mut sf = min(cap, want);
    if use_ == "industrial" && cap <= plate_sf * 1.05 && sf < cap && ld::remnant_sf(cap - sf, plate_sf, use_) { sf = cap; }
    if sf > plate_sf && sf < plate_sf * 1.15 { sf = plate_sf; }
    max(1.0, round(min(cap, sf)))
}

/// THE COMPANIES HELD BY THEIR PAPERS: those with a letter open on one of the player's buildings, and those signed for a
/// building still going up. One of them looks nowhere else, and one signed stays where it is, month to month, until the
/// building opens. It is read off the papers each time, so a letter that lapses or a job that ends lets its company go.
#[derive(Default)]
pub(crate) struct Held { open: Vec<f64>, signed: Vec<f64> }
impl Held {
    pub fn of(s: &GameState) -> Held {
        let mut out = Held::default();
        out.open.extend(s.lois.iter().filter(|l| matches!(l.kind, LOIKind::New | LOIKind::Prelease)).filter_map(|l| l.fid).map(|f| f.0));
        let mut add = |rows: &[PreLet]| out.signed.extend(rows.iter().filter_map(fid_of));
        for (_, d) in s.developments.0.iter() { add(d.signed.as_deref().unwrap_or(&[])); }
        for j in s.cityJobs.iter().flatten().filter(|j| j.orphaned != Some(true)) { add(j.signed.as_deref().unwrap_or(&[])); }
        for (_, rows) in s.econ.preleased.iter().flat_map(|p| p.0.iter()) { add(rows); }
        out
    }
    /// It has signed for a building still going up.
    pub fn signed(&self, fid: f64) -> bool { self.signed.contains(&fid) }
    /// It has signed for one, or has a letter open.
    pub fn any(&self, fid: f64) -> bool { self.signed(fid) || self.open.contains(&fid) }
}
fn fid_of(p: &PreLet) -> Option<f64> { p.loi.as_ref()?.fid.map(|f| f.0) }

/// A pre-let ends with its company, and with its job. A company that has closed leaves the player's building to let, and a
/// frame its builder has stopped holds nobody: they look elsewhere, and a new builder finds its own tenants. (An older
/// save's pre-lets name no company; they stay.)
pub fn end_broken_prelets(s: &mut GameState) {
    let mut fids: Vec<f64> = s.lois.iter().filter(|l| l.kind == LOIKind::Prelease).filter_map(|l| l.fid).map(|f| f.0).collect();
    fids.extend(s.developments.0.iter().flat_map(|(_, d)| d.signed.iter().flatten()).filter_map(fid_of));
    fids.extend(s.cityJobs.iter().flatten().flat_map(|j| j.signed.iter().flatten()).filter_map(fid_of));
    if fids.is_empty() && !s.cityJobs.iter().flatten().any(|j| j.orphaned == Some(true) && j.signed.is_some()) { return; }
    // one still looking or waiting is on the list; one whose building the player has bought is the player's tenant
    fids.retain(|f| !s.econ.seekers.iter().flatten().any(|k| k.fid.0 == *f)
        && !s.holdings.0.iter().any(|(_, h)| h.tenants.iter().any(|t| t.fid.is_some_and(|x| x.0 == *f))));
    for j in s.cityJobs.iter_mut().flatten() {
        let stopped = j.orphaned == Some(true);
        if let Some(rows) = j.signed.as_mut() { rows.retain(|p| if p.loi.is_none() { !stopped } else { fid_of(p).is_none_or(|f| !stopped && !fids.contains(&f)) }); }
    }
    if fids.is_empty() { return; }
    s.lois.retain(|l| l.kind != LOIKind::Prelease || l.fid.is_none_or(|f| !fids.contains(&f.0)));
    let mut said = Vec::new();
    for (bbl, d) in s.developments.0.iter_mut() {
        let Some(rows) = d.signed.as_mut() else { continue };
        for p in rows.iter().filter(|p| fid_of(p).is_some_and(|f| fids.contains(&f))) { said.push((bbl.to_string(), p.name.clone(), p.sf.0)); }
        rows.retain(|p| fid_of(p).is_none_or(|f| !fids.contains(&f)));
    }
    for (bbl, name, sf) in said {
        let at = super::lots::with_parcels(|p| p.get(&bbl).map_or(bbl.clone(), |r| r.address.clone()));
        let text = format!("{name} closed before moving into {at}. {} sf available again.", crate::fmt::to_locale_string(round(sf)));
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Warn, text, bbl: Some(bbl), why: None, lease: None });
    }
}

/// A tenant of the player's signs for a rival's building going up (claimjob.rs `poach_for_build_to_suit`): the lease waits with it
/// (`Tenant.next`) and its room stands on the job's papers, a pre-let with no letter of its own (`PreLet.loi`), which the
/// building holds for it when it opens (street.rs `sync_street_rolls`). It starts when the building is open and the old lease is
/// over, at the market's rent for the new space, after free rent and fit-out. None where the job has not the room it needs.
pub fn sign_for_job(s: &mut GameState, p: &JsMap<ParcelRecord>, ji: usize, t: &Tenant, use_: &str) -> Option<TenantNext> {
    let j = s.cityJobs.as_ref()?.get(ji)?.clone();
    let (rec, h) = as_built_view(p.get(&j.bbl)?, &city_job(&j), None);
    let sf = max(super::street::min_lettable_sf(&rec, use_), round(super::street::moving_need(&mut s.econ, t)));
    if sf > round(super::lots::use_rentable_sf(&rec, use_)) - signed_sf(&j, use_) { return None; }
    let mut firm = t.clone();
    super::street::ensure_firm(s, &mut firm);
    let start = max(j.deliverM.0, t.endM.0);
    let term_m = lr::firm_term_m(&s.econ, t);
    let mk = super::land::market_of(&s.econ);
    let mut lease = super::street::street_lease(s, mk.as_ref(), &rec, "good", h.condIdx.map_or(1.0, |c| c.0), use_, sf, &t.name, &t.sector, t.credit.0, 1.0, term_m, 0.0);
    super::street::bring_firm(&mut s.econ, &mut lease, firm, use_);
    (lease.startM.0, lease.endM.0) = (start, lease.endM.0 + start - s.month.0);
    let row = PreLet { sf: lease.sf, r#use: use_.to_string(), discount: JsNum(1.0), name: t.name.clone(), loi: None, fee: None };
    s.cityJobs.as_mut().unwrap()[ji].signed.get_or_insert_with(Vec::new).push(row);
    Some(TenantNext { bbl: j.bbl, lease })
}
/// The feet of one use signed for in a firm's job.
fn signed_sf(j: &GameStateCityJobsItem, use_: &str) -> f64 { j.signed.iter().flatten().filter(|x| x.r#use == use_).fold(0.0, |a, x| a + x.sf.0) }
/// Whether the building this tenant has signed for is still to come: going up, or open and not yet on the street's rolls.
fn still_coming(s: &GameState, bbl: &str, name: &str) -> bool {
    let holds = |rows: &[PreLet]| rows.iter().any(|x| x.loi.is_none() && x.name == name);
    s.cityJobs.iter().flatten().any(|j| j.bbl == bbl && j.orphaned != Some(true) && holds(j.signed.as_deref().unwrap_or(&[])))
        || s.econ.preleased.as_ref().and_then(|p| p.get(bbl)).is_some_and(|x| holds(x))
}
/// The lease on `t`'s space is up, and what it has signed for is not open yet: it stays month to month, to `until`, and its new
/// lease starts no sooner. False where nothing is coming.
pub(super) fn waits_for_job(s: &GameState, t: &mut Tenant, until: f64) -> bool {
    let Some(next) = t.next.as_mut().filter(|n| still_coming(s, &n.bbl, &t.name)) else { return false };
    t.endM = JsNum(until);
    let late = until - next.lease.startM.0;
    if late > 0.0 { (next.lease.startM.0, next.lease.endM.0) = (until, next.lease.endM.0 + late); }
    true
}

/// The companies looking that could take space in this building when it opens, by their need in feet: a need the open space
/// holds, a search under way, no talks elsewhere, and somewhere to be until then. One in a suite can stay on month to
/// month once its lease is up; one without waits as long as it would look.
fn could_wait(s: &GameState, use_: &str, open: f64, floor_sf: f64, deliver_m: f64) -> Vec<(f64, f64)> {
    let m = s.month.0;
    let held = Held::of(s);
    let (least, most) = super::streetmonth::search_span(use_);
    s.econ.seekers.iter().flatten().enumerate().filter(|(i, k)| {
        let age = m - k.since.0;
        k.r#use.as_str() == use_ && k.want.0 >= floor_sf && k.want.0 <= open && age + 1.0 >= least
            && !held.any(k.fid.0) && !k.tourM.is_some_and(|t| m - t.0 < 3.0) && !s.econ.playerTours.iter().flatten().any(|x| x.fid.0 == k.fid.0)
            && match super::streetmonth::firm_of_seeker(s, *i) {
                Some(t) if k.t.is_none() => k.midLease != Some(true) || t.endM.0 <= deliver_m,
                Some(_) => age + deliver_m - m <= most,
                None => false,
            }
    }).map(|(_, k)| (k.fid.0, k.want.0)).collect()
}

/// leasing.ts writePreleaseLetter, by a company that is looking. It offers what it would for the building standing
/// (streetmonth.rs `offer_for_player`: its own books, against the best other space it is shown), less the risk of a late
/// opening. None where it is better off elsewhere.
#[allow(clippy::too_many_arguments)]
fn write_prelease_letter(s: &mut GameState, dv: &mut super::streetmonth::DeskViews, rec: &ParcelRecord, h: &Holding, bbl: &str, use_: &str, fid: f64, sf: f64, deliver_m: f64, span_m: f64) -> Option<LOI> {
    use super::streetmonth as sm;
    let month = s.month.0;
    let at = s.econ.seekers.as_ref()?.iter().position(|k| k.fid.0 == fid)?;
    let mut firm = sm::firm_of_seeker(s, at)?;
    let origin = sm::origin_of(&s.econ.seekers.as_ref()?[at]);
    let credit = firm.credit.0;
    let term_m = round(lr::firm_term_m(&s.econ, &firm));
    let post_face = lr::current_ask_psf_yr(rec, &s.econ, h, use_);
    let post_eff = post_face * (1.0 - lr::current_package(&s.econ, h, use_));
    let cidx = h.condIdx.map(|v| v.0);
    let (score, mkt) = (super::rent::overall_score(rec, &s.econ, Some(use_), cidx), super::rent::use_rent_psf_yr(rec, &s.econ, h.condition.as_str(), use_, cidx));
    // the building as it will stand, and not the site's own tax bill
    let real = s.holdings.get(bbl).cloned();
    s.holdings.set(bbl, Holding { assessed: None, ..h.clone() });
    let o = sm::offer_for_player(s, dv, &mut firm, use_, sf, rec, score, mkt, post_eff, term_m, false);
    match real { Some(r) => s.holdings.set(bbl, r), None => { s.holdings.remove(bbl); } }
    if !(o.bid > 0.0) { return None; }
    let late = delivery_risk_discount(deliver_m - month, span_m);
    let offer_eff = post_eff * o.bid * late;
    let fit = ld::fit_out_psf(&s.econ, rec, h, use_, term_m, 1.0, 1.0);
    let (rent, ti, free) = ld::letter_terms(post_face, offer_eff, fit, term_m, use_, 1.0);
    let recovery = super::street::lease_basis(use_);
    let id = s.nextLoiId.0;
    s.nextLoiId = JsNum(id + 1.0);
    let bump = ld::roll_bump_pct(&s.econ, credit);
    let mut loi: LOI = serde_json::from_value(serde_json::json!({
        "id": id, "arrivedM": month, "bbl": bbl, "fid": fid, "origin": origin, "use": use_, "kind": "prelease", "deliverM": deliver_m,
        "name": firm.name, "sector": firm.sector, "credit": credit, "sf": sf, "rentPsf": rent, "termM": term_m, "tiPsf": ti, "freeM": free,
        "bumpPct": bump, "net": recovery == "nnn", "recovery": recovery, "expiresM": min(deliver_m, month + 3.0),
    })).expect("a pre-lease letter");
    (loi.ind, loi.quality) = (firm.ind, firm.quality.map(|q| JsNum(round(q.0))));
    ld::stamp_money(&mut loi, &s.econ, use_, Some(&firm));
    ld::stamp_reservation(&mut loi, offer_eff, Some(o.res.map_or(offer_eff, |r| r * late)), None, None);
    Some(loi)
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

/// leasing.ts preleaseStep: a month of interest building on the frame; a letter when a firm's worth has built, from a
/// company looking for space (none where nobody looking fits). `acc` is the job's preletAcc (read and written).
pub fn prelease_step(s: &mut GameState, dv: &mut super::streetmonth::DeskViews, base: &ParcelRecord, j: &Job, acc: &mut Option<JsNum>, h0: Option<&Holding>, pending_sf: f64) -> Option<(LOI, ParcelRecord, Holding)> {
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
        + super::econ::spare_offered(e, use_) + max(0.0, e.pipeline.get(use_).map_or(0.0, |v| v.0));
    let fair = super::econ::gross_lettings_mo(e, use_) / max(open, on_offer);
    let months = max(1.0, j.deliver_m - month);
    let lead = PRELEASE_LEAD.iter().find(|x| x.0 == use_).map_or(9.0, |x| x.1);
    let ahead = exp(-months / lead);
    let a = acc.map_or(0.0, |v| v.0) + fair * open * ahead * broker_lift(h0, month - (j.start_m + PRELEASE_OPENS * span).ceil());
    *acc = Some(JsNum(a));
    let scale = super::draws::size_scale(super::rent::overall_score(&rec, e, Some(use_), h.condIdx.map(|v| v.0)));
    let mean_sf = max(floor_sf, super::trades::mean_company(e, use_).unwrap_or_else(|| size_mean(use_, scale)));
    if a < mean_sf { return None; }
    *acc = Some(JsNum(min(a, max(mean_sf, open))));
    let plate = super::lots::stack_for_use(&rec, use_).map_or(open, |st| st.plate_sf);
    // the lettings are counted in feet: each foot looked for is as likely as the next to be the one that writes
    let mut who = could_wait(s, use_, open, floor_sf, j.deliver_m);
    while !who.is_empty() {
        let all = who.iter().fold(0.0, |a, x| a + x.1);
        let mut u = super::nation::draw(s, "leasing") * all;
        let at = who.iter().position(|x| { u -= x.1; u < 0.0 }).unwrap_or(who.len() - 1);
        let (fid, want) = who.remove(at);
        let sf = feet_taken(use_, want, plate, open);
        let Some(loi) = write_prelease_letter(s, dv, &rec, &h, &j.bbl, use_, fid, sf, j.deliver_m, span) else { continue };
        *acc = Some(JsNum(a - sf));
        return Some((loi, rec, h));
    }
    None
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
    let out = al::tenant_counter_outcome(s, rec, s.holdings.get(bbl).unwrap(), loi, rent, ti, free, bump, f64::INFINITY);
    out != "walked" && ne_of(loi) + 0.005 >= accept_ne
}

/// dev.ts tickConstructionLeasing.
pub fn tick_construction_leasing(s: &mut GameState) { super::lots::with_parcels(|p| construction_leasing(s, &mut super::streetmonth::DeskViews::new(p))) }
fn construction_leasing(s: &mut GameState, dv: &mut super::streetmonth::DeskViews) {
    let keys: Vec<String> = s.developments.0.iter().map(|(k, _)| k.clone()).collect();
    for key in keys {
        let d = s.developments.get(&key).unwrap();
        if d.bts.is_some() { continue; }
        let bbl = d.bbl.clone();
        let Some(base) = super::lots::with_parcels(|p| p.get(&bbl).cloned()) else { continue };
        let Some(h) = s.holdings.get(&bbl).cloned() else { continue };
        if h.groundLeased == Some(true) { continue; }
        let pending = s.lois.iter().fold(0.0, |a, l| a + if l.kind.as_str() == "prelease" && l.bbl == bbl { l.sf.0 } else { 0.0 });
        let job = Job { bbl: bbl.clone(), use_: d.r#use.as_str().to_string(), mix: Some(d.mix.clone()), sf: d.sf.0, floors: d.floors.0, net: d.net, spec: d.spec.map(|v| v.0),
            deliver_m: d.deliverM.0, start_m: d.startM.0, anchors_sf: d.anchors.iter().flatten().fold(0.0, |a, x| a + x.sf.0), taken: d.signed.iter().flatten().fold(0.0, |a, x| a + x.sf.0) };
        let mut acc = d.preletAcc;
        let out = prelease_step(s, dv, &base, &job, &mut acc, Some(&h), pending);
        s.developments.get_mut(&key).unwrap().preletAcc = acc;
        let Some((mut l, _, _)) = out else { continue };
        if h.broker == Some(true) { l.broker = Some(true); }
        s.lois.push(l.clone());
        if prelease_on_auto(s, &bbl) { continue; }
        let off = 1.0 - delivery_risk_discount(job.deliver_m - s.month.0, job.deliver_m - job.start_m);
        let text = format!("Pre-lease offer · {}, delivery {}: {} ({}) wants {} sf at ${}/sf for {} yr from delivery, {}% off for delivery risk. Open until {}.",
            base.address, super::econ::month_label(job.deliver_m), l.name, match l.origin { Some(LOIOrigin::Town) => "already in town", Some(LOIOrigin::Startup) => "startup", _ => "new to town" },
            crate::fmt::to_locale_string(round(l.sf.0)), crate::fmt::to_fixed(l.rentPsf.0, 2),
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
        let job = city_job(j);
        let mut acc = j.preletAcc;
        let out = prelease_step(s, dv, &base, &job, &mut acc, None, 0.0);
        s.cityJobs.as_mut().unwrap()[ji].preletAcc = acc;
        let Some((mut l, rec, h)) = out else { continue };
        let rate = super::firmbills::line_rate_pct(s, &s.rivals[ri]);
        let distressed = s.rivals[ri].cash.0 < 0.0 || super::rivaldebt::past_due(s, &s.rivals[ri].id) > 0.0;
        if firm_takes_prelease(s, &rec, &h, &mut l, rate, distressed) {
            let use_ = l.r#use.map(|u| u.as_str().to_string()).unwrap_or_else(|| "office".into());
            let row = PreLet { sf: l.sf, r#use: use_, discount: JsNum(1.0), name: l.name.clone(), loi: Some(l), fee: None };
            s.cityJobs.as_mut().unwrap()[ji].signed.get_or_insert_with(Vec::new).push(row);
        }
    }
}

/// A firm's job as the letters read it.
fn city_job(j: &GameStateCityJobsItem) -> Job {
    let lets = prelease_use(&dev_mix(&j.r#use, &j.mix)).unwrap_or("office");
    Job { bbl: j.bbl.clone(), use_: j.r#use.clone(), mix: j.mix.clone(), sf: j.sf.0, floors: j.floors.0, net: j.net, spec: j.spec.map(|v| v.0),
        deliver_m: j.deliverM.0, start_m: j.startM.0, anchors_sf: 0.0, taken: signed_sf(j, lets) }
}
/// The player's job as the letters read it.
fn job_of(d: &Development) -> Job {
    Job { bbl: d.bbl.clone(), use_: d.r#use.as_str().to_string(), mix: Some(d.mix.clone()), sf: d.sf.0, floors: d.floors.0, net: d.net, spec: d.spec.map(|v| v.0),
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
        return Err(format!("{} wants {} sf, only {} sf available.", loi.name, crate::fmt::to_locale_string(round(loi.sf.0)), crate::fmt::to_locale_string(max(0.0, round(left)))));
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
    let term = lr::chosen_term_m(&s.econ, credit, Some(ind as f64), Some(super::tenant::usual_rate(&s.econ, Some(sector), credit)));
    let exp_psf = super::street::tenant_expense_psf_yr(basis, stop, term, &s.econ);
    let month = s.month.0;
    let mut t = Tenant { zSeen: None, tasteU: None, name, fid: None, ind: Some(JsNum(ind as f64)), hcRef: None, spw: None, hdNote: None, staffSign: None, empRef: None, empInd: None, catch: None, quality: None, rentBud: None,
        r#use: TenantUse::from_js(&use_), sector: Sector::from_js(sector).unwrap(), credit: JsNum(credit), sf: JsNum(sf_anchor), rentPsf: JsNum(rent), bumpPct: None,
        net: basis == "nnn", recovery: TenantRecovery::from_js(basis), baseStopPsf: Some(JsNum(crate::jsnum::fixed(stop, 2))), expPsf: Some(JsNum(crate::jsnum::fixed(exp_psf, 2))),
        startM: JsNum(month), endM: JsNum(month + round(term)), freeUntilM: None, fitM: None, rentM: None, renewal: None, defaulted: None, deposit: None, staff: None,
        fin: None, askedM: None, reliefAskedM: None, nonRenewM: None, nonRenewWhy: None, leavingFor: None, next: None, strainedM: None, floorLo: None, floorHi: None };
    if let Some(st) = &stack { if !super::signing::place_on_stack(rec, &mut h.tenants, &mut t, st) { return false; } }
    h.tenants.push(t);
    ld::blocks_of(rec, h);
    true
}
