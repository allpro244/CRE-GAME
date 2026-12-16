//! THE STREET'S SMALL READS: a holder who will not take your call, the tape's cap read in a line, the street's
//! distress, a tenant's free-rent ceiling, the brokers, a builder's name, a story's rank, a delivery worth the
//! ceremony, answered as TypeScript answers them and nothing moved (owners.ts coldOnDeed, coldRefuseMsg;
//! propmarket.ts capReadLine; history.ts distressTally; tenantMarket.ts freeCeilM; broker.ts brokerScore,
//! houseBrokerName; contractors.ts contractorName; stories.ts storyRank; deliveryNotice.ts deliveryWorthCeremony;
//! streetRolls.ts lookingFor; jobTrouble.ts jobTrouble; holdSell.ts holdVsSell; attentionRoute.ts routeAttention; plates.ts assignTenantFloors, blocksOf; plans.ts streetReader, ownReadOf; holderLife.ts holdersUnderPressure; holderFloor.ts situationCard; streetRolls.ts leaseOutlook; plans.ts bestPlan; propmarket.ts bidRound, its bids' own numbers).

use serde_json::{json, Value};
use crate::fmt::{number_to_string, to_fixed};
use crate::month::{lots, tables as T};
use crate::state::types::GameState;
use super::Outcome;

fn arg_str(a: &[Value], i: usize) -> &str { a.get(i).and_then(Value::as_str).unwrap_or("") }
fn arg_num(a: &[Value], i: usize) -> f64 { a.get(i).and_then(Value::as_f64).unwrap_or(f64::NAN) }

/// propmarket.ts capReadLine: the class's cap read in a line, or None with no read.
fn cap_read_line(s: &GameState, k: &str) -> Option<String> {
    let r = s.econ.capRead.as_ref()?.get(k)?;
    let word = T::get(T::CAP_CLASS_WORD, k).unwrap_or("undefined");
    if r.win.0 == 0.0 || r.win.0.is_nan() {
        let cap = s.econ.capRate.get(k).map_or(f64::NAN, |v| v.0);
        return Some(format!("{word} cap {}%: no {word} sale or bid in three years \u{2014} the read is stale", to_fixed(cap, 2)));
    }
    let n = r.trades.0;
    let mut out = format!("{word} cap {}%: {} trade{} in {} months ({}-{}%)", to_fixed(r.med.0, 2), number_to_string(n), if n == 1.0 { "" } else { "s" },
        number_to_string(r.win.0), to_fixed(r.p25.0, 1), to_fixed(r.p75.0, 1));
    if let Some(d) = r.debt { out += &format!(", buyers' debt {}%", to_fixed(d.0, 1)); }
    if let Some(b) = r.bidAsk { out += &format!(", bid-ask {}pp", to_fixed(b.0, 1)); }
    Some(out)
}

/// jobTrouble.ts jobTrouble: what is wrong with a job on the city's books, or None when it is running.
fn job_trouble(s: &GameState, j: &crate::state::types::GameStateCityJobsItem) -> Option<(String, String)> {
    let firm = j.firmId.as_ref().and_then(|id| s.rivals.iter().find(|r| &r.id == id));
    if j.orphaned == Some(true) || firm.is_some_and(|f| f.failedM.is_some()) {
        return Some(if j.listedM.is_some() {
            ("Stalled \u{b7} for sale".into(), "The developer failed. Work stopped, and the receiver has put the half-built frame on the market. A buyer takes it as it stands and pays to finish it.".into())
        } else { ("Stalled".into(), "The developer failed. Work stopped and the frame is standing empty until a buyer takes it over.".into()) });
    }
    if j.repudiatedM.is_some() {
        let lender = match j.lender.as_deref() { Some(l) if !l.is_empty() => format!(" ({l})"), _ => String::new() };
        return Some(("Loan cut off".into(), format!("The construction lender{lender} was seized and stopped funding draws. The developer has to carry the work from its own cash or the contractor walks off.")));
    }
    if j.slipCash.is_some() {
        let who = firm.map_or("The developer".to_string(), |f| f.name.clone());
        return Some(("Behind on draws".into(), format!("{who} missed a construction draw or an interest payment. The lender is letting the schedule slip while it catches up; if it falls further behind, work stops.")));
    }
    if let Some(f) = firm { if let Some(m) = f.stressMs.filter(|m| m.0 != 0.0 && !m.0.is_nan()) {
        return Some(("Developer in trouble".into(), format!("{} is {} month{} behind on its debt. The job is still going, but the firm may not be able to finish it.", f.name, number_to_string(m.0), if m.0 == 1.0 { "" } else { "s" })));
    } }
    if s.econ.deliveryQueue.as_deref().unwrap_or(&[]).iter().any(|p| p.bbl.as_deref() == Some(j.bbl.as_str()) && p.status.as_str() == "stalled") {
        return Some(("Stalled".into(), "Work on site has stopped and the opening date is on hold.".into()));
    }
    if j.deliverM.0 <= s.month.0 { return Some(("Overdue".into(), "It was due to open and has not.".into())); }
    None
}

/// holdSell.ts holdVsSell: keeping the building on your own read against selling it at `price`, side by side.
fn hold_vs_sell(s: &mut GameState, bbl: &str, price: f64) -> Value {
    let Some(h) = s.holdings.get(bbl).cloned() else { return Value::Null };
    lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        let Some(rec) = lots::resolve_rec(p, s, &mut snap, bbl) else { return Value::Null };
        let mut dv = crate::month::streetmonth::DeskViews::new(p);
        let r#ref = crate::month::credit::owned_holding_value(s, &mut dv, p, &mut snap, &h);
        let keep = {
            let town = crate::month::maturities::Town::new(s, p);
            let v = crate::month::holding::HoldView::of(&h);
            let own = crate::month::appraise::owner_disclosure(&rec, &v, None);
            let reader = crate::month::firmplans::street_reader("you", s.firm.as_ref().map(|f| f.short.as_str()));
            town.read(s, |lp, _, _| crate::month::sellerread::own_read_of(s, lp, &reader, &rec, bbl, r#ref, None, None, own))
        };
        let debt = crate::month::facility::stack_payoff(&h, s.month.0, &s.econ).0;
        let pr = crate::month::sale::sale_proceeds_to_seller(s, &mut dv, p, &mut snap, &h, price);
        let exchange = crate::month::sale::sale_closes_into_exchange(s, &h, pr.tax);
        let sell_cash = crate::month::sale::seller_cash_at_close(s, &mut dv, p, &mut snap, &h, price);
        let keep_equity = keep - debt;
        json!({
            "keep": keep, "debt": debt, "keepEquity": keep_equity, "price": price,
            "costs": price - pr.net, "payoff": pr.loan_payoff + pr.break_fee, "tax": if exchange { 0.0 } else { pr.tax }, "exchange": exchange,
            "sellCash": sell_cash, "edge": keep_equity - sell_cash,
            "shared": pr.partner > 0.0 || pr.investors > 0.0 || (sell_cash - (pr.to_seller - if exchange { 0.0 } else { pr.tax })).abs() > 1.0,
        })
    })
}

/// plans.ts bestPlan(s, parcels, r, rec): a firm's best plan on a lot, as the sale and buying screens read it — the
/// lot's market appraisal and the deal at it for a building, the firm's own rates, its plans by value.
fn best_plan(s: &mut GameState, firm: &str, bbl: &str) -> Value {
    let Some(r) = s.rivals.iter().find(|x| x.id == firm).cloned() else { return Value::Null };
    lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        let Some(rec) = lots::resolve_rec(p, s, &mut snap, bbl) else { return Value::Null };
        let mk = crate::month::land::market_of(&s.econ);
        let land = rec.class == crate::state::types::AssetClass::Land || !(rec.bldgArea.0 > 0.0);
        let view = if land { None } else {
            let mark = crate::month::planning::market_appraisal(s, p, &rec, &rec.bbl.clone(), None);
            let lp = crate::month::value::LandPx::new(&s.econ, mk.as_ref());
            crate::month::dealview::deal_view(s, &lp, &rec, &rec.bbl, mark, None, None, false, false, false, false)
        };
        if !land && view.is_none() { return Value::Null; }
        let lot = mk.as_ref().and_then(|m| crate::month::firmplans::lot_of(s, &rec, m));
        let pv = crate::month::firmplans::plan_values(s, &r, &rec, view.as_ref(), &crate::month::firmplans::PlanOpts::default(), false, lot.as_ref());
        match pv.into_iter().next() {
            Some(v) => {
                let i = &v.inputs;
                let mut inputs = serde_json::Map::new();
                let mut put = |k: &str, x: Value| { inputs.insert(k.into(), x); };
                put("target", json!(i.target)); put("basis", json!(i.basis)); put("ltv", json!(i.ltv)); put("rate", json!(i.rate));
                put("years", match i.years { Some(y) => json!(y), None => Value::Null });
                put("growth", json!(i.growth)); put("letMonths", json!(i.let_months));
                if let Some(x) = i.exit_cap { put("exitCap", json!(x)); }
                put("capex", json!(i.capex)); put("noi", json!(i.noi));
                if let Some(x) = &i.scheme { put("scheme", json!(x)); }
                if let Some(x) = i.margin { put("margin", json!(x)); }
                if let Some(x) = i.build { put("build", json!(x)); }
                json!({ "plan": v.plan, "value": v.value, "label": v.label, "inputs": Value::Object(inputs) })
            }
            None => Value::Null,
        }
    })
}

/// attentionRoute.ts routeAttention: the page (and deed, and view) an attention item's key opens.
fn route_attention(s: &GameState, key: &str) -> Value {
    let mut parts = key.split(':');
    let head = parts.next().unwrap_or("");
    // key.split(":")[1]: undefined when there is no second part (and left out of the JSON)
    let second = key.split(':').nth(1).map(String::from);
    let to = |page: &str, bbl: Option<String>| { let mut o = serde_json::Map::new(); o.insert("page".into(), json!(page)); if let Some(b) = bbl { o.insert("bbl".into(), json!(b)); } Value::Object(o) };
    match head {
        "loi" => to("deals", None),
        "tenant-ask" => {
            // Number(x): blank is 0, a decimal is itself, anything else NaN (an ask's id is a whole number)
            let id = second.as_deref().map_or(f64::NAN, |x| { let x = x.trim(); if x.is_empty() { 0.0 } else if x.bytes().all(|c| c.is_ascii_digit() || c == b'.' || c == b'-' || c == b'+' || c == b'e' || c == b'E') { x.parse::<f64>().unwrap_or(f64::NAN) } else { f64::NAN } });
            match s.asks.as_deref().unwrap_or(&[]).iter().find(|a| a.id.0 == id) { Some(a) => to("property", Some(a.bbl.clone())), None => to("deals", None) }
        }
        "portfolio-bid" => to("portfolio", None),
        "watch" => to("property", second),
        "broker" | "reo" | "early-look" => to("market", second),
        "fund-idle" | "fund-review" => to("investors", None),
        "delivered" => to("leasing", second),
        "bank-seized" => to("debt", None),
        "ti-book-fund" => to("leasing", None),
        "offer" | "sale-bids" | "contract-close" => to("portfolio", second),
        "nonrenew" | "lease-roll" | "capital-plan" | "tenant-dark" => to("leasing", second),
        "balloon" | "sweep" | "arrears" | "renewed" | "mezz-arrears" | "mezz-balloon" => to("debt", second),
        "facility-balloon" | "facility-sweep" | "facility-arrears" | "facility-called" | "facility-accel" | "facility-renewed" => to("debt", None),
        "capital-call" | "workout" => to("property", second),
        "contract" | "talks" => to("deals", second),
        "exchange" => to("portfolio", None),
        "note" | "npl" | "private-ask" | "private-borrow" => to("notes", None),
        "street-book" => to("market", None),
        "take-private" => json!({ "page": "players", "view": "street" }),
        "line-over" | "cash-runway" => to("debt", None),
        "cash" => to("books", None),
        "ti-book" | "sheet-review" => to("leasing", None),
        "over" => to("saves", None),
        _ => to("deals", None),
    }
}

fn read(name: &str, s: &mut GameState, a: &[Value]) -> Option<Value> {
    Some(match name {
        // coldOnDeed(s, parcels, bbl): the named holder who will not sell to you, whole
        "coldOnDeed" => {
            let h = lots::with_parcels(|p| { let mut snap = lots::TownSnap::new(s, p); crate::month::owners::holder_of(s, p, &mut snap, arg_str(a, 0)) });
            match h.filter(|h| crate::month::brokercalls::is_cold(s, &h.id)) { Some(h) => serde_json::to_value(h).unwrap(), None => Value::Null }
        }
        // coldRefuseMsg(held): the holder by its name
        "coldRefuseMsg" => json!(format!("{} will not sell to you. Whatever happened between you, they have not forgotten it. It is still for sale \u{2014} just not to you.", arg_str(a, 0))),
        "capReadLine" => match cap_read_line(s, arg_str(a, 0)) { Some(t) => json!(t), None => Value::Null },
        // distressTally(s, months = 12)
        "distressTally" => { let (defaults, firms, banks) = crate::month::opening::distress_tally(s, a.first().and_then(Value::as_f64).unwrap_or(12.0));
            json!({ "defaults": defaults, "firms": firms, "banks": banks }) }
        "freeCeilM" => json!(crate::month::tenantmkt::free_ceil_m(arg_num(a, 0), arg_str(a, 1))),
        "brokerScore" => json!(crate::month::listings::broker_score(s, arg_str(a, 0))),
        "houseBrokerName" => json!(crate::month::listings::house_broker_name(s, arg_num(a, 0))),
        // contractorName(e, gc): undefined, the out-of-town builder, a firm still trading, or none
        "contractorName" => match a.first().and_then(Value::as_f64) {
            None => Value::Null,
            Some(gc) if gc == T::OUT_OF_TOWN => json!(T::OUT_OF_TOWN_NAME),
            Some(gc) => match s.econ.gcs.as_ref().and_then(|b| b.firms.iter().find(|f| f.id.0 == gc && f.failedM.is_none())) { Some(f) => json!(f.name), None => Value::Null },
        },
        // storyRank(s, month): the story as { score, m }
        "storyRank" => { let st = a.first().cloned().unwrap_or(Value::Null); let g = |k: &str| st.get(k).and_then(Value::as_f64).unwrap_or(f64::NAN);
            json!(g("score") + 3.0 * crate::fmath::exp(-crate::jsnum::max(0.0, arg_num(a, 1) - g("m")) / 18.0)) }
        "deliveryWorthCeremony" => json!(lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let bbl = arg_str(a, 0);
            let sf = lots::resolve_rec(p, s, &mut snap, bbl).map_or(0.0, |r| r.bldgArea.0);
            if !(sf > 0.0) { return false; }
            let mut others: Vec<f64> = Vec::new();
            for (id, _) in &p.0 {
                if id == bbl { continue; }
                let ar = lots::resolve_rec(p, s, &mut snap, id).map_or(0.0, |r| r.bldgArea.0);
                if ar > 0.0 { others.push(ar); }
            }
            if others.is_empty() { return true; }
            crate::month::firmops::js_sort_by(&mut others, |x, y| y - x);
            others.len() < 5 || sf >= others[4]
        })),
        // lookingFor(s, use)
        "lookingFor" => { let (mut firms, mut sf) = (0.0, 0.0);
            for k in s.econ.seekers.as_deref().unwrap_or(&[]) { if k.r#use.as_str() == arg_str(a, 0) { firms += 1.0; sf += k.want.0; } }
            json!({ "firms": firms, "sf": sf }) }
        // jobTrouble(g, j): the job by its place in s.cityJobs
        "jobTrouble" => match a.first().and_then(Value::as_f64).filter(|i| *i >= 0.0 && i.fract() == 0.0).and_then(|i| s.cityJobs.as_deref().unwrap_or(&[]).get(i as usize)) {
            Some(j) => match job_trouble(s, j) { Some((label, why)) => json!({ "label": label, "why": why }), None => Value::Null },
            None => Value::Null,
        },
        // holdVsSell(s, parcels, rec, h, price): the deed by its bbl
        "holdVsSell" => hold_vs_sell(s, arg_str(a, 0), arg_num(a, 1)),
        "routeAttention" => route_attention(s, arg_str(a, 0)),
        // situationCard(s, rec, bbl, h): the deed by its bbl, its holder as the register names it (the buying screens
        // ask only for a holder that is not a lender)
        "situationCard" => lots::with_parcels(|p| {
            let bbl = arg_str(a, 0);
            let mut snap = lots::TownSnap::new(s, p);
            let Some(rec) = lots::resolve_rec(p, s, &mut snap, bbl) else { return Value::Null };
            let Some(h) = crate::month::owners::holder_of(s, p, &mut snap, bbl).filter(|h| h.kind.as_str() != "lender") else { return Value::Null };
            let sale = crate::month::holdertax::last_sale(s, bbl);
            let y = crate::month::holdertax::year_of_month(s.month.0);
            let or0 = |x: f64| if x == 0.0 || x.is_nan() { 0.0 } else { x };
            let in_service = match sale { Some((_, m)) => crate::month::holdertax::year_of_month(m), None => crate::jsnum::min(y, crate::jsnum::max(or0(h.since.0), or0(rec.yearBuilt.0))) };
            let mut card = serde_json::Map::new();
            card.insert("name".into(), json!(h.name)); card.insert("kind".into(), json!(h.kind.as_str()));
            card.insert("status".into(), json!(crate::month::holderlife::tax_status_of(&h))); card.insert("since".into(), json!(h.since.0));
            card.insert("lastSale".into(), match sale { Some((price, m)) => json!({ "price": price, "m": m }), None => Value::Null });
            card.insert("yearsHeld".into(), json!(crate::jsnum::max(0.0, (y - in_service).floor())));
            if let Some(exit) = s.holderExit.as_ref().and_then(|x| x.get(&h.id)).filter(|_| h.kind.as_str() == "estate") {
                let e = exit.0;
                card.insert("estate".into(), json!({ "filedM": e, "dueM": e + T::ESTATE_DUE_M, "extensionUpToM": e + T::ESTATE_DUE_M + T::ESTATE_EXTENSION_M }));
            }
            if let Some(li) = s.listings.iter().find(|l| l.bbl == bbl) {
                card.insert("listing".into(), json!({ "listedM": li.listedM.0, "expiresM": li.expiresM.0, "monthsOn": s.month.0 - li.listedM.0 }));
            }
            Value::Object(card)
        }),
        // leaseOutlook(s, parcels, bbl, use)
        "leaseOutlook" => { let (b, u) = (arg_str(a, 0).to_string(), arg_str(a, 1).to_string());
            lots::with_parcels(|p| crate::month::streetmonth::lease_outlook(s, p, &b, &u)).unwrap_or(Value::Null) }
        // bestPlan(s, parcels, r, rec): the firm by its id, the lot by its bbl
        "bestPlan" => best_plan(s, arg_str(a, 0), arg_str(a, 1)),
        // bidRound(s, parcels, rec, { bbl, ask, reserve: 0, cond, condIdx }) as the property file asks it: each bid's
        // firm, number, limit, what it can fund and its plan, and how many were in the room (the round's own numbers;
        // the firm's whole record and the deal view are the state's and the screens read only these)
        "bidRound" => {
            let bbl = arg_str(a, 0).to_string();
            const CONDS: [&str; 4] = ["obsolete", "worn", "standard", "good"];
            let cond: Option<&'static str> = a.get(2).and_then(Value::as_str).and_then(|c| CONDS.iter().find(|x| **x == c).copied());
            let li = crate::month::bidround::RoundListing { bbl: bbl.clone(), ask: arg_num(a, 1), reserve: Some(0.0), cond, cond_idx: a.get(3).and_then(Value::as_f64), ..Default::default() };
            lots::with_parcels(|p| {
                let town = crate::month::maturities::Town::new(s, p);
                let Some(rec) = town.rec(s, &bbl) else { return Value::Null };
                let (bids, n, _) = town.read(s, |lp, recs, lot_for| { let lot = lot_for(&rec); crate::month::bidround::bid_round(s, lp, recs, &rec, &li, lot.as_ref(), None) });
                let bids: Vec<Value> = bids.iter().map(|b| json!({ "firm": s.rivals[b.r].id, "max": b.max, "bid": b.bid, "afford": b.afford, "plan": b.plan, "kind": b.kind })).collect();
                json!({ "bids": bids, "n": n })
            })
        }
        "holdersUnderPressure" => lots::with_parcels(|p| crate::month::holderlife::holders_under_pressure(s, p)),
        // streetReader(id, name?): the reader's record as TypeScript builds it (id, name, mind, quirks: no more)
        "streetReader" => {
            let r = crate::month::firmplans::street_reader(arg_str(a, 0), a.get(1).and_then(Value::as_str));
            let full = serde_json::to_value(&r).unwrap();
            json!({ "id": full["id"], "name": full["name"], "mind": full["mind"], "quirks": full.get("quirks").filter(|q| !q.is_null()).cloned().unwrap_or(json!([])) })
        }
        // ownReadOf(s, streetReader("you", firm.short), rec, bbl, pRef, cond?, condIdx?): your read, as the property
        // file asks it — the deed by its bbl
        "ownReadOf" => {
            let bbl = arg_str(a, 0);
            const CONDS: [&str; 4] = ["obsolete", "worn", "standard", "good"];
            let cond: Option<&'static str> = a.get(2).and_then(Value::as_str).and_then(|c| CONDS.iter().find(|x| **x == c).copied());
            let cond_idx = a.get(3).and_then(Value::as_f64);
            let reader = crate::month::firmplans::street_reader("you", s.firm.as_ref().map(|f| f.short.as_str()));
            json!(lots::with_parcels(|p| {
                let town = crate::month::maturities::Town::new(s, p);
                match town.rec(s, bbl) {
                    Some(rec) => town.read(s, |lp, _, _| crate::month::sellerread::own_read_of(s, lp, &reader, &rec, bbl, arg_num(a, 1), cond, cond_idx, None)),
                    None => f64::NAN,
                }
            }))
        }
        // assignTenantFloors(rec, tenants) / blocksOf(rec, h): the deed by its bbl, on a copy of its roll (the screens
        // stack a copy); assignTenantFloors answers the roll it floored
        "assignTenantFloors" | "blocksOf" => {
            let bbl = arg_str(a, 0);
            let Some(mut h) = s.holdings.get(bbl).cloned() else { return Some(Value::Null) };
            let Some(rec) = lots::with_parcels(|p| { let mut snap = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, bbl) }) else { return Some(Value::Null) };
            if name == "assignTenantFloors" { crate::month::leasedesk::assign_tenant_floors(&rec, &mut h.tenants); serde_json::to_value(&h.tenants).unwrap() }
            else { serde_json::to_value(crate::month::leasedesk::blocks_of(&rec, &mut h)).unwrap() }
        }
        _ => return None,
    })
}

/// The reads here, as an action answers: the value, nothing moved.
pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    read(name, s, a).map(|v| Outcome { ret: Some(v), ..Outcome::ok() })
}
