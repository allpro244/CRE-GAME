//! THE LEASING DESK'S READS (leasing.ts) the interface asks between months: each the Rust port of the TypeScript
//! function on the state as handed, the state left untouched, the function's return value answered (`ret`, JSON:
//! NaN and Infinity read null, as JSON.stringify writes them).
//!
//! Arguments as actions/queries.rs takes them: a parcel record or a holding passed as its bbl (resolveRec, as the
//! interface resolves it; a holding is `game.holdings[bbl]`), a letter passed whole, a tenant as (bbl, its index on
//! the holding). A record or holding that is not there answers null. Proved by test/rs-action.mjs (`read: true`).
use serde_json::Value;
use crate::state::types::*;
use crate::month::{leasedesk, leasereads, lots, screens, signing};
use super::{arg, num, text, Outcome};

fn ans(v: Value) -> Outcome { Outcome { ret: Some(v), ..Default::default() } }
fn n(x: f64) -> Value { serde_json::to_value(x).unwrap_or(Value::Null) }
fn json<T: serde::Serialize>(x: &T) -> Value { serde_json::to_value(x).unwrap_or(Value::Null) }
fn or_null(v: Option<Value>) -> Outcome { ans(v.unwrap_or(Value::Null)) }
/// An optional number argument: `undefined` (JSON null or absent) is None.
fn opt(args: &[Value], i: usize) -> Option<f64> { arg(args, i).as_f64() }
/// An optional string argument.
fn opt_text(args: &[Value], i: usize) -> Option<String> { arg(args, i).as_str().map(String::from) }
/// A letter passed whole; None for `undefined`.
fn loi(args: &[Value], i: usize) -> Option<LOI> { let v = arg(args, i); if v.is_null() { None } else { serde_json::from_value(v.clone()).ok() } }

/// `resolveRec(parcels, game, bbl)`, and `f` on it.
fn with_rec<R>(s: &GameState, bbl: &str, f: impl FnOnce(&ParcelRecord) -> R) -> Option<R> {
    lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        let rec = lots::resolve_rec(p, s, &mut snap, bbl)?;
        Some(f(&rec))
    })
}
/// `f` on the bbl's record and the player's holding of it.
fn with_held<R>(s: &GameState, bbl: &str, f: impl FnOnce(&ParcelRecord, &Holding) -> R) -> Option<R> {
    let h = s.holdings.get(bbl)?;
    with_rec(s, bbl, |rec| f(rec, h))
}

/// A number with `toFixed(d)`.
fn fx(x: f64, d: u32) -> String { crate::fmt::to_fixed(x, d) }

/// leasing.ts autoLeaseRule(s, h, rec?): the building's auto-lease rule in one line (`rec` absent: the rule in general).
fn auto_lease_rule(s: &GameState, h: &Holding, rec: Option<&ParcelRecord>) -> String {
    let r = rec.and_then(|rec| { let mut w = s.clone(); crate::month::autolease::auto_accept_today(&mut w, rec, &h.bbl) });
    let Some(r) = r else { return "Signs any LOI worth more than waiting for the next at your ask. Counters once at your ask, then signs or declines.".into() };
    let fell = r.accept_psf < r.ask_psf - 0.005;
    let c = crate::month::autolease::auto_caps_of(s, h);
    let parts: Vec<String> = [
        c.free.map(|f| format!("free rent up to {} mo a year of term", fx(f, 1))),
        c.ti.map(|x| format!("TI up to {} mo rent a year of term", fx(x, 1))),
        if c.mkt { Some("never under market rent".to_string()) } else { None },
        c.max_sf.map(|x| format!("only leases under {} sf", crate::fmt::to_locale_string(x))),
    ].into_iter().flatten().collect();
    let caps = if parts.is_empty() { String::new() } else { format!("; {}", parts.join(", ")) };
    format!("Signs at your ask (${}/sf){}{}. Counters once at your ask, then signs or declines.", fx(r.ask_psf, 2),
        if fell { format!(", or down to ${}/sf (falls while vacant, next LOI in about {} mo)", fx(r.accept_psf, 2), crate::fmt::number_to_string(crate::jsnum::round(r.wait_m))) } else { String::new() }, caps)
}

/// leasing.ts autoLeaseYear(s): the team's last twelve months, the signings' net effective and deal weighted by feet.
fn auto_lease_year(s: &GameState) -> Value {
    let m = s.month.0;
    let rows: Vec<&AutoLeaseEntry> = s.autoLeaseLog.iter().flatten().filter(|x| m - x.m.0 < 12.0).collect();
    let count = |v: AutoLeaseEntryV| rows.iter().filter(|x| x.v == v).count();
    let signed: Vec<&&AutoLeaseEntry> = rows.iter().filter(|x| x.v == AutoLeaseEntryV::Signed && x.ne.is_some_and(|n| n.0.is_finite())).collect();
    let w = |x: &AutoLeaseEntry| x.sf.map_or(1.0, |v| v.0);
    let sf0 = signed.iter().fold(0.0, |a, x| a + w(x));
    let sf = if sf0 != 0.0 && !sf0.is_nan() { sf0 } else { 1.0 };
    serde_json::json!({
        "signed": signed.len(), "passed": count(AutoLeaseEntryV::Passed), "walked": count(AutoLeaseEntryV::Walked), "referred": count(AutoLeaseEntryV::Referred),
        "granted": count(AutoLeaseEntryV::Granted), "refused": count(AutoLeaseEntryV::Refused),
        "ne": n(signed.iter().fold(0.0, |a, x| a + x.ne.map_or(0.0, |v| v.0) * w(x)) / sf),
        "deal": n(signed.iter().fold(0.0, |a, x| a + x.deal.map_or(0.0, |v| v.0) * w(x)) / sf),
        "under": signed.iter().filter(|x| x.deal.map_or(1.0, |v| v.0) < 0.9).count(),
        "worst": n(signed.iter().fold(f64::INFINITY, |a, x| crate::jsnum::min(a, x.ne.map_or(1.0, |v| v.0)))),
    })
}

/// What a tenant's request turns on: the lawyer's bill for a yes, its covenant and the firm behind it, how many months its money lasts
/// if you say no and if you say yes, at the most and (`least`) at the least (null: it makes money), and what letting the space again would come to: the market's rent, the
/// months empty, the cash it takes, and what a yes and a no come to, $/sf a year (autolease.rs relief_read; none for a tenant that gives space back).
fn ask_read(s: &GameState, p: &crate::state::JsMap<ParcelRecord>, id: f64) -> Value {
    use crate::month::tenant;
    let Some(a) = s.asks.iter().flatten().find(|a| a.id.0 == id) else { return Value::Null };
    let Some(t) = s.holdings.get(&a.bbl).and_then(|h| h.tenants.iter().find(|t| t.name == a.name && t.startM.0 == a.tenantStartM.0)) else { return Value::Null };
    let give = a.giveSf.map_or(0.0, |v| v.0);
    let (bill, cut) = (tenant::rent_bill(t, s.month.0), if give > 0.0 { give / t.sf.0 * tenant::rent_bill(t, s.month.0) } else { (t.rentPsf.0 - a.askPsf.0) * t.sf.0 });
    let relet = if give > 0.0 { None } else {
        let mut w = s.clone();
        let rec = { let mut snap = lots::TownSnap::new(&w, p); lots::resolve_rec(p, &w, &mut snap, &a.bbl) };
        rec.map(|rec| crate::month::autolease::relief_read(&mut w, &rec, &a.bbl, t, a.askPsf.0, t.endM.0 - s.month.0 + a.addM.0))
    };
    let of = |f: fn(&crate::month::autolease::Relief) -> f64| relet.as_ref().map_or(Value::Null, |r| n(f(r)));
    let lasts = |m: f64| if m.is_finite() { n(m.floor()) } else { Value::Null };
    serde_json::json!({
        "legal": n(crate::month::autolease::amend_legal(&s.econ, if give > 0.0 { t.rentPsf.0 * give } else { a.askPsf.0 * a.sf.0 })),
        "credit": n(t.credit.0), "fid": t.fid.map_or(Value::Null, |f| n(f.0)), "lastsM": lasts(tenant::lasts_m(&s.econ, t, bill)), "lastsYesM": lasts(tenant::lasts_m(&s.econ, t, bill - cut)),
        "leastM": lasts(tenant::lasts_least_m(&s.econ, t, bill)), "leastYesM": lasts(tenant::lasts_least_m(&s.econ, t, bill - cut)),
        "market": of(|r| r.market), "yes": of(|r| r.yes), "no": of(|r| r.no), "waitM": of(|r| r.wait_m), "reletCost": of(|r| r.cost),
    })
}

/// leasing.ts marketTiPsfYr(s, use, rec?, h?): the allowance band a use's tenants ask, per sf a year (the
/// building's own with a deed, first-generation space dearer).
fn market_ti_psf_yr(s: &GameState, use_: &str, held: Option<(&ParcelRecord, &Holding)>) -> (f64, f64) {
    let (lo, hi) = match held {
        Some((rec, h)) => crate::month::leasedesk::ti_band_psf_yr(&s.econ, rec, h, use_),
        None => {
            let row = crate::month::tables::TI_ASK.iter().find(|x| x.0 == use_).or_else(|| crate::month::tables::TI_ASK.iter().find(|x| x.0 == "office")).unwrap();
            let ci = if s.econ.costIdx.0.is_nan() { 1.0 } else { s.econ.costIdx.0 };
            (row.1 * ci, row.2 * ci)
        }
    };
    let shell = held.map_or(0.0, |(rec, h)| crate::month::leasedesk::shell_share(rec, h, use_, s.month.0));
    let k = 1.0 + (crate::month::leasedesk::FIRST_GEN_TI_MULT - 1.0) * shell;
    (lo * k, hi * k)
}

/// leasing.ts unitCount(rec): how many leasable spaces the building holds (the flats, and each use's suites).
fn unit_count(rec: &ParcelRecord) -> f64 {
    if rec.bldgArea.0 == 0.0 || rec.bldgArea.0.is_nan() { return 0.0; }
    let mut k = 0.0;
    for u in lots::uses(rec) {
        let sf = lots::use_rentable_sf(rec, &u);
        if sf <= 0.0 { continue; }
        k += if u == "multifamily" { screens::flat_count(rec) } else { crate::jsnum::max(1.0, crate::jsnum::round(sf / lots::typical_suite_sf(rec, &u))) };
    }
    crate::jsnum::max(1.0, k)
}

/// leasing.ts loiOutcome(rec, h, loi, month): the letter's contract rent, and the building's occupancy and WALT
/// with it signed (a renewal moves its tenant's end, an expansion ends with its tenant's lease).
fn loi_outcome(rec: &ParcelRecord, h: &Holding, l: &LOI, month: f64) -> Value {
    let mut h2 = h.clone();
    let own = l.tenantIdx.and_then(|i| if i.0 >= 0.0 && i.0.fract() == 0.0 { Some(i.0 as usize) } else { None }).filter(|&i| i < h2.tenants.len());
    // the lease runs its term after its free months, as signing writes it; an expansion ends with the lease it joins
    // and a renewal from the end of the lease it follows
    let from = match own { Some(i) if l.kind == LOIKind::Renewal => crate::jsnum::max(month, h2.tenants[i].endM.0), _ => month };
    let end = match own { Some(i) if l.kind == LOIKind::Expansion => h2.tenants[i].endM.0, _ => from + l.termM.0 + crate::jsnum::max(0.0, l.freeM.0) };
    let bump = leasedesk::bump_of(l.bumpPct) / 100.0;
    let mut contract = 0.0;
    let mut m = crate::jsnum::max(0.0, l.freeM.0);
    while from + m < end { contract += (l.rentPsf.0 * crate::fmath::pow(1.0 + bump, (m / 12.0).floor()) / 12.0) * l.sf.0; m += 1.0; }
    if let (LOIKind::Renewal, Some(i)) = (l.kind, own) {
        // the feet it gives back, or takes of what is empty today, as signing does (signing.rs sign_loi)
        let was = h2.tenants[i].sf.0;
        let use_ = h2.tenants[i].r#use.map(|u| u.as_str().to_string());
        let free = use_.map_or(0.0, |u| crate::month::leasereads::use_vacant_sf(rec, h, &u, Some(month)));
        h2.tenants[i].sf = crate::state::JsNum(if l.sf.0 > was { was + crate::jsnum::min(l.sf.0 - was, crate::jsnum::max(0.0, free)) } else { l.sf.0 });
        h2.tenants[i].endM = crate::state::JsNum(end);
    }
    else {
        let base = own.or(if h2.tenants.is_empty() { None } else { Some(0) }).map(|i| h2.tenants[i].clone());
        let mut t = base.clone().unwrap_or_else(|| serde_json::from_value(serde_json::json!({ "name": "", "sector": l.sector, "credit": l.credit, "sf": 0, "rentPsf": 0, "net": l.net, "startM": month, "endM": 0 })).expect("a tenant"));
        t.name = l.name.clone(); t.sf = l.sf; t.rentPsf = l.rentPsf;
        t.r#use = l.r#use.or(own.and_then(|i| h2.tenants[i].r#use));
        t.endM = crate::state::JsNum(end);
        h2.tenants.push(t);
    }
    serde_json::json!({ "contract": n(contract), "occAfter": n(screens::occupancy_read(rec, &h2).1), "waltAfter": n(crate::month::balloon::walt(&h2, month)) })
}

pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    let b = text(args, 0);
    Some(match name {
        // (loi)
        "depositAtSigning" => or_null(loi(args, 0).map(|l| n(signing::deposit_at_signing(&l)))),
        // (ageM, monthsToLet)
        "exclusiveGainM" => ans(n(crate::month::assetmgmt::exclusive_gain_m(num(args, 0), num(args, 1)))),
        // (s, parcels, bbl)
        "brokerRead" => or_null(lots::with_parcels(|p| with_rec(s, &b, |rec| crate::month::streetmonth::house_read(s, p, rec, &b).map_or(Value::Null, |r| serde_json::json!({
            "use": r.use_, "ageM": n(r.age_m), "termM": n(r.term_m), "firms": n(r.firms), "bargain": n(r.bargain), "soonerM": n(r.sooner_m), "sooner": n(r.sooner), "extra": n(r.extra) }))))),
        // (rec)
        "leasableUses" => or_null(with_rec(s, &b, |rec| Value::from(leasedesk::leasable_uses(rec)))),
        "suiteSf" => or_null(with_rec(s, &b, |rec| n(screens::suite_sf(rec)))),
        // (s, parcels, loi): the development's building as built, with its holding (null where none is building)
        // (the vessel with no holding under it is TypeScript's `{ bbl, costBasis: 0, ... }`: no boughtM, cfHistory or loan)
        "letterView" => or_null(loi(args, 0).map(|l| crate::month::devlease::letter_view(s, &l).map_or(Value::Null, |(rec, h)| {
            let mut hv = json(&h);
            if s.holdings.get(&l.bbl).is_none() { if let Some(o) = hv.as_object_mut() { for k in ["boughtM", "cfHistory", "loan"] { o.remove(k); } } }
            serde_json::json!({ "rec": json(&rec), "h": hv })
        }))),
        // (h, k, m)
        "marketedAgeM" => { let (k, m) = (text(args, 1), num(args, 2)); or_null(s.holdings.get(&b).map(|h| n(leasereads::marketed_age_m(h, &k, m)))) }
        // (loi, rentPsf, tiPsf, freeM?, bumpPct?)
        "ownerEffectivePsf" => or_null(loi(args, 0).map(|l| n(leasedesk::owner_effective_psf(&l, num(args, 1), num(args, 2), opt(args, 3), opt(args, 4))))),
        "netEffectivePsf" => or_null(loi(args, 0).map(|l| n(leasedesk::net_effective_psf(&l, num(args, 1), num(args, 2), opt(args, 3), opt(args, 4))))),
        // (h, month, use?)
        "notReadySf" => { let (m, u) = (num(args, 1), opt_text(args, 2)); or_null(s.holdings.get(&b).map(|h| n(leasereads::not_ready_sf(h, m, u.as_deref())))) }
        // (s, rec, h, t, parcels): the holding's tenant at the index; read in expectation, on a copy (its desk views)
        "renewalIntent" => {
            let i = num(args, 1) as usize;
            let Some(h) = s.holdings.get(&b).filter(|h| i < h.tenants.len()).cloned() else { return Some(ans(Value::Null)) };
            or_null(with_rec(s, &b, |rec| rec.clone()).map(|rec| lots::with_parcels(|p| {
                let mut w = s.clone();
                let mut dv = crate::month::streetmonth::DeskViews::new(p);
                let r = leasedesk::renewal_intent(&mut w, &mut dv, &rec, &h, i);
                serde_json::json!({ "p": n(r.p), "why": r.why })
            })))
        }
        // (s, rec, h, idx): what the tenant could do instead of renewing, as its landlord can see it
        "renewalChoices" => {
            let i = num(args, 1) as usize;
            let Some(h) = s.holdings.get(&b).filter(|h| i < h.tenants.len()).cloned() else { return Some(ans(Value::Null)) };
            or_null(with_rec(s, &b, |rec| rec.clone()).and_then(|rec| lots::with_parcels(|p| {
                let mut w = s.clone();
                let mut dv = crate::month::streetmonth::DeskViews::new(p);
                let case = leasedesk::renewal_case(&mut w.econ, &rec, &h, &h.tenants[i], s.month.0);
                crate::month::streetmonth::renewal_choices(&mut w, &mut dv, &h.tenants[i], &rec, &case)
                    .map(|c| serde_json::json!({ "market": n(c.market), "moving": n(c.moving), "places": c.places, "from": c.from.map(n) }))
            })))
        }
        // (t): the holding's tenant at the index
        "suiteFit" => { let i = num(args, 1) as usize; or_null(s.holdings.get(&b).and_then(|h| h.tenants.get(i)).map(|t| n(leasedesk::suite_fit(t)))) }
        // (credit)
        "termBandM" => { let (lo, hi) = leasereads::term_band_m(num(args, 0)); ans(serde_json::json!({ "loM": n(lo), "hiM": n(hi) })) }
        // (loi, askTermM)
        "termPushBands" => or_null(loi(args, 0).map(|l| n(crate::month::respond::term_push_bands(&l, num(args, 1))))),
        // (rec, h, month)
        "unitStatusByUse" => { let m = num(args, 1); or_null(with_held(s, &b, |rec, h| Value::from(screens::unit_status_by_use(rec, h, m).iter().map(screens::row_json).collect::<Vec<_>>()))) }
        // (rec, h, use?)
        "unlettableRemainderSf" => { let u = opt_text(args, 1); or_null(with_held(s, &b, |rec, h| n(leasedesk::unlettable_remainder_sf(rec, h, u.as_deref())))) }
        // (econ, rec, h, use)
        "askNetFor" => { let u = text(args, 1); or_null(with_held(s, &b, |rec, h| n(leasereads::current_ask_psf_yr(rec, &s.econ, h, &u) * (1.0 - leasereads::current_package(&s.econ, h, &u))))) }
        // (s, h, rec?): `true` as the second argument passes the deed's record
        "autoLeaseRule" => {
            let with = arg(args, 1).as_bool().unwrap_or(false);
            let Some(h) = s.holdings.get(&b) else { return Some(ans(Value::Null)) };
            let rec = if with { with_rec(s, &b, |r| r.clone()) } else { None };
            ans(Value::String(auto_lease_rule(s, h, rec.as_ref())))
        }
        "autoLeaseYear" => ans(auto_lease_year(s)),
        // (s, id)
        "askRead" => { let id = num(args, 0); ans(lots::with_parcels(|p| ask_read(s, p, id))) }
        // (s, rec, h): what a household in this building is offered to stay, $/sf a year
        "flatsRenewalPsf" => or_null(with_held(s, &b, |rec, h| crate::month::households::held_renewal_psf(s, rec, h).map_or(Value::Null, n))),
        // (s, rec, h, idx): why this tenant would sign no early extension today ("" where it would)
        "noExtension" => {
            let i = num(args, 1);
            or_null(with_held(s, &b, |rec, h| Value::String(super::leasing::blend_extend_quote(s, rec, h, i).err().unwrap_or_default())))
        }
        // (s, rec, h, idx)
        "blendExtendQuote" => {
            let i = num(args, 1);
            or_null(with_held(s, &b, |rec, h| super::leasing::blend_extend_quote(s, rec, h, i).map_or(Value::Null, |q| serde_json::json!({
                "idx": q.idx, "name": q.name, "sf": n(q.sf), "current": n(q.current), "market": n(q.market), "renewAt": n(q.renew_at), "newRent": n(q.new_rent),
                "addM": n(q.add_m), "newEndM": n(q.new_end_m), "giveUp": n(q.give_up), "cost": n(q.cost) }))))
        }
        // (s, bbl): what emptying the building of its leases costs, lease by lease
        "buyoutQuote" => or_null(with_held(s, &b, |rec, h| {
            let (flats_sf, flats_cost) = super::leasing::flats_buyout(s, rec, h);
            let m = s.month.0;
            let rows: Vec<(String, f64, f64, f64)> = h.tenants.iter().map(|t| {
                let left = crate::jsnum::max(0.0, t.endM.0 - m);
                let annual = t.rentPsf.0 * t.sf.0;
                (t.name.clone(), left, annual, crate::jsnum::round(crate::month::holding::rent_left(t, m) * crate::month::tables::BUYOUT_PREMIUM))
            }).collect();
            let cost = rows.iter().fold(0.0, |a, r| a + r.3);
            let deposits = crate::month::deedexit::deposits_on(h);
            serde_json::json!({ "cost": n(cost), "tenants": h.tenants.len(), "sf": n(h.tenants.iter().fold(0.0, |a, t| a + t.sf.0)),
                "deposits": n(deposits), "flatsSf": n(flats_sf), "flatsCost": n(flats_cost), "total": n(cost + flats_cost + deposits),
                "rows": rows.iter().map(|r| serde_json::json!({ "name": r.0, "monthsLeft": n(r.1), "annual": n(r.2), "cost": n(r.3) })).collect::<Vec<_>>() })
        })),
        // (s, l)
        "loiNeedsPrincipal" => or_null(loi(args, 0).map(|l| {
            let h = s.holdings.get(&l.bbl);
            let on_auto = if l.kind == LOIKind::Prelease { crate::month::devlease::prelease_on_auto(s, &l.bbl) } else { h.is_some_and(|h| h.autoLease == Some(true)) };
            Value::Bool(if h.is_some_and(|h| h.groundLeased == Some(true)) { false } else if on_auto { l.referred == Some(true) } else { true })
        })),
        // (rec, h, loi, month)
        "loiOutcome" => { let (l, m) = (loi(args, 1), num(args, 2)); or_null(l.and_then(|l| with_held(s, &b, |rec, h| loi_outcome(rec, h, &l, m)))) }
        // (s, use, rec?, h?): the bbl as a third argument passes its record and holding
        "marketTiPsfYr" => {
            let (u, d) = (text(args, 0), opt_text(args, 1));
            let (lo, hi) = match d { Some(d) => match with_held(s, &d, |rec, h| market_ti_psf_yr(s, &u, Some((rec, h)))) { Some(x) => x, None => return Some(ans(Value::Null)) }, None => market_ti_psf_yr(s, &u, None) };
            ans(serde_json::json!([n(lo), n(hi)]))
        }
        // (s, parcels, bbl)
        "preleasedShare" => ans(n(crate::month::devlease::preleased_share(s, &b))),
        // (s, rec, h, use, sf)
        "specSuiteQuote" => {
            let (u, sf) = (text(args, 1), num(args, 2));
            or_null(with_held(s, &b, |rec, h| super::leasing::spec_suite_quote(s, rec, h, &u, sf).map_or(Value::Null, |(q, c, r)| serde_json::json!({ "sf": n(q), "cost": n(c), "readyM": n(r), "use": u }))))
        }
        // (rec)
        "unitCount" => or_null(with_rec(s, &b, |rec| n(unit_count(rec)))),
        _ => return None,
    })
}
