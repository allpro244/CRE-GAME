//! The player's leasing desk: a letter answered (accept, counter, pass), a tenant's ask answered (grant, decline),
//! auto-lease switched on or off, the firm's and one building's auto-lease caps. Each as leasing.ts does it; the
//! ones that answer waiting letters run the month's desk (autolease.rs auto_lease_desk) on the state in place.
use serde_json::Value;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use crate::fmt::to_fixed;
use crate::month::{autolease, credit, demand::money, econ::month_label, holding, leasedesk as ld, leasereads as lr, lots, rent, respond, signing, street,
    streetmonth::{self as sm, DeskViews}, tables as T, tenant, tenantmkt as tm};
use super::{arg, num, Outcome};

fn arg_str(a: &[Value], i: usize) -> &str { arg(a, i).as_str().unwrap_or("") }
fn arg_num(a: &[Value], i: usize) -> Option<f64> { arg(a, i).as_f64() }
fn arg_bool(a: &[Value], i: usize) -> bool { arg(a, i).as_bool().unwrap_or(false) }
fn arg_obj(a: &[Value], i: usize) -> &Value { arg(a, i) }

/// TS's `{ s, err }` (no message), `{ s, msg }`, and `{ s, msg: "", err }`
struct Answer;
impl Answer {
    fn err(e: impl Into<String>) -> Outcome { Outcome::err(e) }
    fn msg(m: impl Into<String>) -> Outcome { Outcome { msg: Some(m.into()), ..Default::default() } }
    fn err_blank(e: String) -> Outcome { Outcome { err: Some(e), msg: Some(String::new()), ..Default::default() } }
}
/// cloneState: the copy TS answers on carries no noted reserves (GameState.monthReserve)
fn cloned(s: &mut GameState) { s.monthReserve = None; }

/// leasing.ts capOk: a finite number, not below zero
fn cap_ok(v: &Value) -> Option<f64> { v.as_f64().filter(|x| x.is_finite() && *x >= 0.0) }
/// leasing.ts round1: to a tenth, within [0, AUTO_CAP_MAX]
fn round1(v: f64) -> f64 { round(min(2.0, max(0.0, v)) * 10.0) / 10.0 }
/// JavaScript truthiness of an argument
fn truthy(v: &Value) -> bool {
    match v { Value::Null => false, Value::Bool(b) => *b, Value::Number(n) => n.as_f64().is_some_and(|x| x != 0.0 && !x.is_nan()), Value::String(t) => !t.is_empty(), _ => true }
}
/// The caps an argument asks for: (free, ti, maxSf), each kept as leasing.ts keeps it.
fn caps_of(c: &Value) -> (Option<f64>, Option<f64>, Option<f64>) {
    (cap_ok(&c["free"]).map(round1), cap_ok(&c["ti"]).map(round1), cap_ok(&c["maxSf"]).filter(|v| *v > 0.0).map(round))
}

pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    // every arm drops monthReserve itself where TypeScript clones (`cloned`), so a success keeps the state as left
    run_arm(name, s, a).map(|o| if o.err.is_none() { Outcome { keep: true, ..o } } else { o })
}

fn run_arm(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    Some(match name {
        // respondLOI(s, parcels, id, action, _fund, counter?)
        "respondLOI" => {
            let id = arg_num(a, 0).unwrap_or(f64::NAN);
            let action = match arg_str(a, 1) { "accept" => respond::Action::Accept, "counter" => respond::Action::Counter, _ => respond::Action::Pass };
            let c = arg_obj(a, 3);
            let counter = if c.is_object() {
                Some(respond::Counter {
                    rent_psf: c["rentPsf"].as_f64(), ti_psf: c["tiPsf"].as_f64(), free_m: c["freeM"].as_f64(),
                    bump_pct: c["bumpPct"].as_f64(), term_m: c["termM"].as_f64(),
                    best_final: c["bestFinal"].as_bool() == Some(true), due: c["due"].as_bool() == Some(true),
                })
            } else { None };
            let r = lots::with_parcels(|p| {
                let mut snap = lots::TownSnap::new(s, p);
                respond::respond_loi(s, p, &mut snap, id, action, counter)
            });
            // the refusals TS answers on its working copy (the letter struck off, the line drawn) keep this state:
            // respond_loi puts back the original itself where TS hands back the state it was given
            match r { Ok(m) => Answer::msg(m), Err(e) => Outcome { keep: true, ..Answer::err_blank(e) } }
        }
        // answerAsk(s, parcels, id, "grant" | "decline")
        "answerAsk" => {
            let id = arg_num(a, 0).unwrap_or(f64::NAN);
            let grant = arg_str(a, 1) == "grant";
            let giveback = s.asks.as_ref().and_then(|v| v.iter().find(|x| x.id.0 == id)).is_some_and(|x| x.kind.map(|k| k.as_str()) == Some("giveback"));
            let keep = s.clone();
            credit::loc_memo_clear();
            let r = lots::with_parcels(|p| {
                let mut snap = lots::TownSnap::new(s, p);
                let mut dv = DeskViews::new(p);
                autolease::answer_ask(s, &mut dv, p, &mut snap, id, grant)
            });
            match r {
                Ok(()) => { cloned(s); Answer::msg(match (giveback, grant) {
                    (true, false) => "Declined. Lease unchanged.", (true, true) => "Space taken back.",
                    (false, false) => "Declined. Rent unchanged.", (false, true) => "Relief granted.",
                }) }
                Err(e) => {
                    // TS hands back its working copy (the ask struck off) where the tenant has gone or there is
                    // nothing to take back; the state it was handed on every other refusal
                    let kept = e == "That tenant is no longer on the roll." || e == "No space to take back.";
                    if kept { cloned(s); } else { *s = keep; }
                    Outcome { keep: kept, ..Answer::err_blank(e) }
                }
            }
        }
        // setAutoLease(s, parcels, bbl, on)
        "setAutoLease" => {
            let bbl = arg_str(a, 0).to_string();
            let on = arg_bool(a, 1);
            match s.holdings.get_mut(&bbl) {
                Some(h) if h.groundLeased != Some(true) => {
                    h.autoLease = Some(on);
                    cloned(s);
                    if on { desk(s); }
                }
                _ => {}
            }
            Outcome::ok()
        }
        // setAutoCaps(s, parcels, caps)
        "setAutoCaps" => {
            let c = arg_obj(a, 0);
            let (free, ti, max_sf) = caps_of(c);
            s.autoCaps = Some(GameStateAutoCaps {
                free: free.map(JsNum), ti: ti.map(JsNum), mkt: if truthy(&c["mkt"]) { Some(true) } else { None }, maxSf: max_sf.map(JsNum),
            });
            cloned(s);
            desk(s);
            Outcome::ok()
        }
        // setBuildingAutoCaps(s, parcels, bbl, caps)
        "setBuildingAutoCaps" => {
            let bbl = arg_str(a, 0).to_string();
            let c = arg_obj(a, 1);
            let Some(h) = s.holdings.get_mut(&bbl) else { return Some(Outcome::ok()) };
            let (free, ti, max_sf) = caps_of(c);
            // `caps.mkt !== undefined`: whatever was passed, kept as passed (a boolean from the interface)
            let mkt = c.get("mkt").and_then(Value::as_bool);
            h.autoCaps = if free.is_none() && ti.is_none() && mkt.is_none() && max_sf.is_none() { None }
                else { Some(HoldingAutoCaps { free: free.map(JsNum), ti: ti.map(JsNum), mkt, maxSf: max_sf.map(JsNum) }) };
            let auto = h.autoLease == Some(true);
            cloned(s);
            if auto { desk(s); }
            Outcome::ok()
        }
        // buildSpecSuites(s, parcels, bbl, use, sf)
        "buildSpecSuites" => {
            let Ok(use_) = serde_json::from_value::<BuiltClass>(arg_obj(a, 1).clone()) else { return None };
            lots::with_parcels(|p| spec_suites(s, p, arg_str(a, 0), use_, num(a, 2)))
        }
        // blendExtend(s, parcels, bbl, idx)
        "blendExtend" => lots::with_parcels(|p| blend_extend(s, p, arg_str(a, 0), num(a, 1))),
        // buyOutTenants(s, parcels, bbl)
        "buyOutTenants" => lots::with_parcels(|p| buy_out(s, p, arg_str(a, 0), a.get(1).and_then(Value::as_bool) == Some(true))),
        _ => return None,
    })
}

fn news(s: &mut GameState, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Deal, text, bbl: None, why: None, lease: None });
}

/// leasing.ts buildSpecSuites (specSuiteQuote inline)
/// leasing.ts specSuiteQuote: (sf, cost, readyM) of suites pre-built in the vacant space of a use; None where the
/// use takes none (flats) or the space left is under the smallest lettable suite.
pub fn spec_suite_quote(s: &GameState, rec: &ParcelRecord, h: &Holding, u: &str, sf: f64) -> Option<(f64, f64, f64)> {
    let psf = match u { "office" => 95.0, "retail" => 80.0, "industrial" => 5.9, "multifamily" => 0.0, _ => 95.0 };
    if psf == 0.0 { return None; }
    let open = lr::use_vacant_sf(rec, h, u, Some(s.month.0));
    let take = max(0.0, min(round(sf), round(open)));
    if take < street::min_lettable_sf(rec, u) { None } else { Some((take, round(take * psf * s.econ.costIdx.0), s.month.0 + 4.0)) }
}

fn spec_suites(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, use_: BuiltClass, sf: f64) -> Outcome {
    let mut snap = lots::TownSnap::new(s, p);
    let rec = if s.holdings.get(bbl).is_some() { lots::resolve_rec(p, s, &mut snap, bbl) } else { None };
    let (Some(h), Some(rec)) = (s.holdings.get(bbl), rec) else { return Answer::err("You don't own that.") };
    if h.groundLeased == Some(true) { return Answer::err("Ground leased. The tenant who leases your land controls this building."); }
    if h.specSuites.is_some() { return Answer::err("Pre-built suites are already under construction here."); }
    if s.developments.get(bbl).is_some() { return Answer::err("Construction is already under way."); }
    let u = use_.as_str();
    let Some((q_sf, cost, ready_m)) = spec_suite_quote(s, &rec, h, u, sf) else { return Answer::err("Not enough vacant space for pre-built suites, or this property type cannot take them.") };
    credit::loc_memo_clear();
    let mut dv = DeskViews::new(p);
    let total = credit::fundable_on(s, &mut dv, p, &mut snap, true, bbl);
    if total < cost {
        return Answer::err(format!("Pre-built suites cost {}, available {} ({}).", money(cost), money(total), credit::pot_words(s, &mut dv, p, &mut snap, bbl)));
    }
    // cloneState: a new state object to the line's memo
    cloned(s);
    credit::loc_memo_clear();
    let mut dv = DeskViews::new(p);
    credit::fund_and_book(s, &mut dv, p, &mut snap, cost, "leasing", true, Some(bbl));
    let h = s.holdings.get_mut(bbl).unwrap();
    let block = ld::block_id_for_sf(&rec, h, u, q_sf);
    h.specSuites = Some(HoldingSpecSuites { sf: JsNum(q_sf), readyM: JsNum(ready_m), r#use: use_, blockId: block.map(JsNum) });
    news(s, format!("Pre-built suites · {} · {}k sf of {} · {} · ready {}.", rec.address, to_fixed(q_sf / 1000.0, 0), u, money(cost), month_label(ready_m)));
    Answer::msg("Pre-built suites started.")
}

/// leasing.ts blendExtendQuote: the lease a tenant with up to 6 years left, whose renewal has not started, would sign today for more years.
pub struct BlendQuote { pub idx: usize, pub name: String, pub sf: f64, pub current: f64, pub market: f64, pub renew_at: f64, pub new_rent: f64, pub add_m: f64, pub new_end_m: f64, pub give_up: f64, pub cost: f64 }
const NO_EXTENSION: &str = "Early extension needs over 6 months and up to 6 years left on the lease.";
/// BLEND AND EXTEND. The tenant compares two ways to pay for the same years: its lease to the end and then a renewal, or one rent from today.
/// A renewal would cost it what the landlord posts, after free rent and fit-out, or what the town's space costs and the move to it, if that is less.
/// It takes no blended rent that costs it more than that at what money costs it. Its landlord's money costs something else, and where
/// the tenant's is dearer (it wants the cut now) they meet halfway between the two rents. One paying no more than a renewal costs keeps its rent.
/// It signs for the years a firm like it signs for today (`firm_term_m`), so one with most of them left has nothing to gain.
/// One that is going, or has no room to stay, does not sign. Err: why there is no such lease.
pub fn blend_extend_quote(s: &GameState, rec: &ParcelRecord, h: &Holding, idx: f64) -> Result<BlendQuote, String> {
    let i = if idx >= 0.0 && idx.fract() == 0.0 { idx as usize } else { return Err(NO_EXTENSION.into()) };
    // (one that has just renewed has made its bargain)
    let t = h.tenants.get(i).filter(|t| t.renewal.is_none()).ok_or(NO_EXTENSION)?;
    // (first, whatever is left of the lease: a tenant on its way out will not write about renewing)
    if t.nonRenewM.is_some() || t.next.is_some() || t.leavingFor.as_deref().is_some_and(|x| !x.is_empty()) { return Err(format!("{} is leaving when its lease ends.", t.name)); }
    let left_m = t.endM.0 - s.month.0;
    if left_m <= crate::month::leasingmonth::RENEWAL_M || left_m > 72.0 { return Err(NO_EXTENSION.into()); }
    // (one with a request open waits for its answer)
    if let Some(a) = crate::month::leasingmonth::ask_of(s, t, &h.bbl) {
        return Err(format!("{} has asked {}. Answer that first.", t.name, if a.kind.map(|k| k.as_str()) == Some("giveback") { "to hand space back" } else { "for a rent cut" }));
    }
    let u = t.r#use.map(|u| u.as_str().to_string()).unwrap_or_else(|| rec.class.as_str().to_string());
    if street::outgrown(t, lr::use_vacant_sf(rec, h, &u, Some(s.month.0))) { return Err(format!("{} needs more space than this building has.", t.name)); }
    let e = &s.econ;
    let term_m = lr::firm_term_m(e, t);
    let add_m = ((term_m - left_m) / 12.0).floor() * 12.0;
    // (one whose owners have settled on closing says no more than any other that will not commit for longer, until its notice)
    if add_m < 12.0 || sm::is_closing(t) { return Err(format!("{} will not commit for longer than it has already.", t.name)); }
    let market = holding::managed_rent_psf_yr(rec, e, &holding::HoldView::of(h), &u);
    let (face, pkg) = ld::renewal_post(e, rec, h, &u);
    let elsewhere = rent::use_rent_psf_yr(rec, e, h.condition.as_str(), &u, h.condIdx.map(|c| c.0)) + tm::move_cost_psf_yr(e, &u, term_m, Some(t), t.sf.0);
    let renew_at = min(face * (1.0 - pkg), elsewhere);
    // the one rent worth `current` to the lease's end and a renewal's for the years added, at money costing `r` a year
    let blended = |r: f64| {
        let v = crate::month::pows::pow(1.0 + max(1e-6, r), -1.0 / 12.0);
        let paid = |n: f64| 1.0 - crate::month::pows::pow(v, n);
        renew_at + (t.rentPsf.0 - renew_at) * paid(left_m) / paid(left_m + add_m)
    };
    let new_rent = if t.rentPsf.0 <= renew_at { t.rentPsf.0 } else {
        let (theirs, ours) = (blended(tenant::money_rate(e, t, 0.0)), blended(tm::landlord_rate(e, &u)));
        crate::jsnum::fixed(if theirs > ours { (theirs + ours) / 2.0 } else { theirs }, 2)
    };
    let give_up = if new_rent < t.rentPsf.0 { round((t.rentPsf.0 - new_rent) * t.sf.0 * left_m / 12.0) } else { max(0.0, round((renew_at - t.rentPsf.0) * t.sf.0 * add_m / 12.0)) };
    let cost = round(new_rent * t.sf.0 * ((left_m + add_m) / 12.0) * 0.02);
    Ok(BlendQuote { idx: i, name: t.name.clone(), sf: t.sf.0, current: t.rentPsf.0, market, renew_at: crate::jsnum::fixed(renew_at, 2), new_rent, add_m, new_end_m: t.endM.0 + add_m, give_up, cost })
}

/// leasing.ts blendExtend
fn blend_extend(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, idx: f64) -> Outcome {
    let mut snap = lots::TownSnap::new(s, p);
    let rec = if s.holdings.get(bbl).is_some() { lots::resolve_rec(p, s, &mut snap, bbl) } else { None };
    let (Some(h), Some(rec)) = (s.holdings.get(bbl), rec) else { return Answer::err("You don't own that.") };
    if h.groundLeased == Some(true) { return Answer::err("Ground leased. The tenant who leases your land controls leasing here."); }
    let (i, current, new_rent, add_m, new_end, cost) = match blend_extend_quote(s, &rec, h, idx) {
        Ok(q) => (q.idx, q.current, q.new_rent, q.add_m, q.new_end_m, q.cost),
        Err(why) => return Answer::err(why),
    };
    credit::loc_memo_clear();
    let mut dv = DeskViews::new(p);
    if credit::fundable_on(s, &mut dv, p, &mut snap, true, bbl) < cost { return Answer::err(format!("LC {}, available {}.", money(cost), money(credit::fundable_on(s, &mut dv, p, &mut snap, true, bbl)))); }
    cloned(s);
    credit::loc_memo_clear();
    let mut dv = DeskViews::new(p);
    credit::fund_and_book(s, &mut dv, p, &mut snap, cost, "leasing", true, Some(bbl));
    let month = s.month;
    let t = &mut s.holdings.get_mut(bbl).unwrap().tenants[i];
    t.rentPsf = JsNum(new_rent);
    t.rentM = Some(month);
    t.endM = JsNum(new_end);
    let name = t.name.clone();
    news(s, format!("{} lease extended early: {}, ${}/sf from ${}, {} yr added, to {}.",
        rec.address, name, to_fixed(new_rent, 0), to_fixed(current, 0), to_fixed(add_m / 12.0, 0), month_label(new_end)));
    Answer::msg("Lease extended.")
}

/// The let apartments a buyout ends: their feet and what it costs, a year's rent at the building's grade.
pub(super) fn flats_buyout(s: &GameState, rec: &ParcelRecord, h: &Holding) -> (f64, f64) {
    let sf = lots::use_rentable_sf(rec, "multifamily") * h.occ.map_or(0.0, |v| v.0);
    (round(sf), round(sf * rent::use_rent_psf_yr(rec, &s.econ, h.condition.as_str(), "multifamily", None) * T::BUYOUT_PREMIUM))
}
fn leases_buyout(h: &Holding, month: f64) -> f64 { h.tenants.iter().map(|t| round(holding::rent_left(t, month) * T::BUYOUT_PREMIUM)).sum() }
/// What buying every lease out costs, the deposits aside.
pub(super) fn buyout_total(s: &GameState, rec: &ParcelRecord, h: &Holding) -> f64 { leases_buyout(h, s.month.0) + flats_buyout(s, rec, h).1 }
/// Every lease bought out, as the button does it, for an action that needs the building empty (dev.rs clear_building).
pub(super) fn buy_out_leases(s: &mut GameState, bbl: &str) -> Outcome { lots::with_parcels(|p| buy_out(s, p, bbl, false)) }
/// leasing.ts buyOutTenants (buyoutQuote inline). `keep`: the empty space is let again; else leasing stops until the player resumes it.
fn buy_out(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, keep: bool) -> Outcome {
    let Some(h0) = s.holdings.get(bbl) else { return Answer::err("You don't own that.") };
    if h0.groundLeased == Some(true) { return Answer::err("Ground leased. The tenant who leases your land holds the leases here, so there are none to buy out."); }
    let mut snap = lots::TownSnap::new(s, p);
    let Some(rec) = lots::resolve_rec(p, s, &mut snap, bbl) else { return Answer::err("Unknown parcel.") };
    let h0 = s.holdings.get(bbl).unwrap();
    let month = s.month.0;
    let q_cost = leases_buyout(h0, month);
    let q_sf: f64 = h0.tenants.iter().map(|t| t.sf.0).sum();
    let deposits: f64 = h0.tenants.iter().map(|t| t.deposit.map_or(0.0, |v| v.0)).sum();
    let occ = h0.occ.map_or(0.0, |v| v.0);
    // `!(h0.occ ?? 0)`: none, zero or NaN
    if h0.tenants.is_empty() && !(occ != 0.0 && !occ.is_nan()) { return Answer::err("No tenants to buy out. Building is vacant."); }
    let (res_sf, res_cost) = flats_buyout(s, &rec, h0);
    let total = q_cost + res_cost;
    // `total <= 0`: a NaN total goes on, as in TS
    if total <= 0.0 { return Answer::err("No tenants to buy out. Building is vacant."); }
    credit::loc_memo_clear();
    let mut dv = DeskViews::new(p);
    let avail = credit::fundable_on(s, &mut dv, p, &mut snap, true, bbl);
    if avail < total + deposits {
        return Answer::err(format!("Lease buyouts cost {}{}, available {}.", money(total), if deposits > 0.0 { format!(" and {} of deposits go back", money(deposits)) } else { String::new() }, money(avail)));
    }
    let was = s.cash.0;
    cloned(s);
    credit::loc_memo_clear();
    let mut dv = DeskViews::new(p);
    credit::fund_and_book(s, &mut dv, p, &mut snap, total, "leasing", true, Some(bbl));
    signing::move_deposit(s, bbl, -deposits);
    if let Err(e) = credit::settle_short(s, p, was) { return Answer::err(e); }
    let h = s.holdings.get_mut(bbl).unwrap();
    let n = h.tenants.len();
    let sf = q_sf + res_sf;
    h.tenants = Vec::new();
    h.occ = Some(JsNum(0.0));
    h.makeReady = Some(Vec::new());
    h.leasingHold = if keep { None } else { Some(true) };
    s.lois.retain(|l| l.bbl != bbl);
    news(s, format!("Lease buyouts · {} · {} tenant{}, {}k sf for {}, {}% over remaining rent.{} Building vacant, leasing {}.",
        rec.address, n, if n == 1 { "" } else { "s" }, to_fixed(sf / 1000.0, 1), money(total), to_fixed((T::BUYOUT_PREMIUM - 1.0) * 100.0, 0),
        if deposits > 0.0 { format!(" Deposits returned {}.", money(deposits)) } else { String::new() }, if keep { "open" } else { "on hold" }));
    Answer::msg(if deposits > 0.0 { format!("Building vacant · buyouts {}, deposits returned {}", money(total), money(deposits)) }
        else { format!("Building vacant · buyouts {}", money(total)) })
}

/// autoLeaseDesk(next, parcels) on a new state object
fn desk(s: &mut GameState) {
    credit::loc_memo_clear();
    lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        autolease::auto_lease_desk(s, p, &mut snap);
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn office_prelease() -> GameState {
        let mut s = crate::creation::open_game(42.0, 100.0, None, None, None).unwrap();
        crate::state::load_parcels(&json!({"A": {
            "bbl":"A", "address":"36 North Front St", "borough":"1", "block":"1", "lot":"1",
            "zoneDist":"C", "farMaxComm":10, "farMaxRes":0, "bldgClass":"V", "district":"1",
            "class":"land", "lotArea":5000, "bldgArea":0, "floors":0, "yearBuilt":0, "unitsRes":0,
            "assessedLand":100000, "assessedTotal":100000, "demandScore":1, "landPsf":20,
            "landPsfHistory":[], "imputed":[], "centroid":[0,0]
        }}).to_string()).unwrap();
        s.holdings.set("A", serde_json::from_value(json!({
            "bbl":"A", "boughtM":0, "costBasis":100000, "loan":null,
            "condition":"good", "tenants":[], "cfHistory":[]
        })).unwrap());
        s.developments.set("A", serde_json::from_value(json!({
            "bbl":"A", "use":"office", "mix":{"office":1}, "sf":40000, "floors":8,
            "costTotal":10000000, "hardCost":8000000, "contract":"gmp", "contingency":0,
            "contingencyUsed":0, "commitment":0, "drawn":0, "loanBalance":0, "interestReserve":0,
            "reserveUsed":0, "equityBudget":10000000, "equitySpent":0, "ratePct":6,
            "startM":0, "deliverM":12, "baseMonths":12, "events":0
        })).unwrap());
        s.lois.push(serde_json::from_value(json!({
            "id":1, "bbl":"A", "kind":"prelease", "use":"office", "name":"Acme", "sector":"law",
            "credit":1, "sf":5000, "rentPsf":60, "termM":60, "tiPsf":50, "freeM":1,
            "net":false, "expiresM":2, "deliverM":12
        })).unwrap());
        s
    }

    fn respond(s: &mut GameState, args: Value) -> Value {
        let result = super::super::answer("respondLOI", s, &args.to_string()).unwrap();
        serde_json::from_str(result.split_once('\u{1}').unwrap().0).unwrap()
    }

    #[test]
    fn office_prelease_records_terms_without_funding_before_delivery() {
        for (args, rent) in [(json!([1,"accept"]), 60.0), (json!([1,"counter",false,{"rentPsf":55,"tiPsf":50}]), 55.0)] {
            let mut s = office_prelease();
            let (cash, debt) = (s.cash, s.loc.balance);
            let result = respond(&mut s, args);
            assert!(result.get("err").is_none(), "{result}");
            if rent == 60.0 {
                assert_eq!(result["msg"], "Pre-lease signed: Acme at 36 North Front St, delivery Jan 2001. 15% pre-leased.");
            }
            let signed = s.developments.get("A").unwrap().signed.as_ref().unwrap();
            assert_eq!(signed.len(), 1);
            assert_eq!(signed[0].loi.as_ref().unwrap().rentPsf.0, rent);
            assert!(s.lois.is_empty());
            assert!(s.holdings.get("A").unwrap().tenants.is_empty());
            assert_eq!(s.cash.0, cash.0);
            assert_eq!(s.loc.balance.0, debt.0);
        }
    }

    #[test]
    fn office_prelease_handles_refusal_pass_and_missing_project() {
        let mut s = office_prelease();
        s.lois[0].sf = JsNum(50000.0);
        assert!(respond(&mut s, json!([1,"accept"]))["err"].as_str().unwrap().contains("available"));
        assert_eq!(s.lois.len(), 1);
        assert_eq!(respond(&mut s, json!([1,"decline"]))["msg"], "Declined.");
        assert!(s.lois.is_empty());
        assert!(s.developments.get("A").unwrap().signed.is_none());

        let mut s = office_prelease();
        s.developments.remove("A");
        assert_eq!(respond(&mut s, json!([1,"accept"]))["err"], "That building is no longer under construction.");
        assert!(s.lois.is_empty());
    }

    fn act(name: &str, s: &mut GameState, args: Value) -> Value {
        let out = super::super::answer(name, s, &args.to_string()).unwrap();
        serde_json::from_str(out.split_once('\u{1}').unwrap().0).unwrap()
    }

    #[test]
    fn a_job_takes_a_broker_and_owes_the_rate_it_signed_at() {
        let mut s = office_prelease();
        let r = act("setBroker", &mut s, json!(["A", true]));
        assert!(r.get("err").is_none(), "{r}");
        assert_eq!(s.holdings.get("A").unwrap().broker, Some(true));
        respond(&mut s, json!([1, "accept"]));
        // let go before delivery: the lease it brought still owes 6%
        act("setBroker", &mut s, json!(["A", false]));
        assert_eq!(s.holdings.get("A").unwrap().broker, None);
        assert_eq!(s.developments.get("A").unwrap().signed.as_ref().unwrap()[0].fee.unwrap().0, 0.06);

        let mut s = office_prelease();
        respond(&mut s, json!([1, "accept"]));
        assert!(s.developments.get("A").unwrap().signed.as_ref().unwrap()[0].fee.is_none());

        // flats alone have nothing for a leasing broker
        let mut s = office_prelease();
        s.developments.get_mut("A").unwrap().mix = serde_json::from_value(json!({"multifamily":1})).unwrap();
        assert!(act("setBroker", &mut s, json!(["A", true]))["err"].is_string());
    }

    #[test]
    fn auto_lease_turned_on_mid_job_answers_the_letter_waiting() {
        let mut s = office_prelease();
        s.autoLeaseNew = Some(false);
        assert!(!crate::month::devlease::prelease_on_auto(&s, "A"));
        act("setAutoLease", &mut s, json!(["A", true]));
        assert!(crate::month::devlease::prelease_on_auto(&s, "A"));
        assert!(s.lois.is_empty(), "the desk answered it");
        assert_eq!(s.autoLeaseLog.as_ref().unwrap().len(), 1);
    }
}
