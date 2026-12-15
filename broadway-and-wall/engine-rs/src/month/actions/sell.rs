//! Your sale book's settings (actions.ts): the broker's standing instructions on a listing (setSaleInstructions),
//! the ask moved (repriceListing), and the leasing exclusive on one building or the whole book (setBroker,
//! setBrokerAll). Each as the TypeScript action does it.
use serde_json::Value;
use crate::jsnum::round;
use crate::state::types::*;
use crate::state::JsNum;
use super::super::lots::{self, TownSnap};
use super::{arg_bool, arg_num, arg_obj, arg_str, Answer};

fn money(x: f64) -> String { super::super::demand::money(x) }
fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}
fn rec_of(s: &GameState, p: &crate::state::JsMap<ParcelRecord>, bbl: &str) -> Option<ParcelRecord> {
    let mut snap = TownSnap::new(s, p);
    lots::resolve_rec(p, s, &mut snap, bbl)
}
fn plural(n: f64) -> &'static str { if n == 1.0 { "" } else { "s" } }
fn n2s(x: f64) -> String { crate::fmt::number_to_string(x) }

/// A standing instruction as the action is handed it: absent, given (a number), or given as something that is not
/// one (`null`: JSON's NaN), which actions.ts saleInstructionsError refuses.
#[derive(Clone, Copy, PartialEq)]
enum Num { Absent, Bad, N(f64) }
fn num_of(o: &Value, k: &str) -> Num {
    match o.get(k) { None => Num::Absent, Some(v) => match v.as_f64() { Some(x) if x.is_finite() => Num::N(x), _ => Num::Bad } }
}

/// actions.ts saleInstructionsError: why a set of standing instructions is not one a broker could act on.
fn instructions_error(a: Num, d: Num) -> Option<&'static str> {
    if matches!(a, Num::Bad) || matches!(a, Num::N(x) if x <= 0.0) { return Some("Name a real number to accept at."); }
    if matches!(d, Num::Bad) || matches!(d, Num::N(x) if x <= 0.0) { return Some("Name a real number to decline below."); }
    if let (Num::N(a), Num::N(d)) = (a, d) { if d > a { return Some("The floor is above the number you would take — the broker could not act on both."); } }
    None
}

/// actions.ts setSaleInstructions(s, bbl, ins): `{}` or null withdraws them.
fn set_sale_instructions(s: &mut GameState, bbl: &str, ins: &Value) -> Answer {
    let Some(sale) = s.holdings.get(bbl).and_then(|h| h.sale.as_ref()) else { return Answer::err("That is not on the market.") };
    if sale.unsolicited == Some(true) { return Answer::err("Unsolicited offer; there is no listing to instruct a broker on."); }
    let given = !ins.is_null();
    let (a, d) = if given { (num_of(ins, "acceptAtOrAbove"), num_of(ins, "declineBelow")) } else { (Num::Absent, Num::Absent) };
    if given { if let Some(e) = instructions_error(a, d) { return Answer::err(e); } }
    let sale = s.holdings.get_mut(bbl).unwrap().sale.as_mut().unwrap();
    // cleanInstructions: each given number rounded; none given, none kept
    let clean = |x: Num| match x { Num::N(v) => Some(JsNum(round(v))), _ => None };
    let (ca, cd) = (clean(a), clean(d));
    sale.instructions = if ca.is_none() && cd.is_none() { None } else { Some(SaleInstructions { acceptAtOrAbove: ca, declineBelow: cd }) };
    if let Some(o) = sale.offer.as_mut() { o.held = None; }
    Answer::default()
}

/// actions.ts repriceListing(s, parcels, bbl, ask): a cut restarts the listing's clock.
fn reprice_listing(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, bbl: &str, ask: Option<f64>) -> Answer {
    let Some(was) = s.holdings.get(bbl).and_then(|h| h.sale.as_ref()).map(|x| x.ask.0) else { return Answer::err("That is not on the market.") };
    let Some(rec) = rec_of(s, p, bbl) else { return Answer::err("Unknown parcel.") };
    let px = round(ask.unwrap_or(f64::NAN));
    if !px.is_finite() || px <= 0.0 { return Answer::err("Enter a valid price."); }
    if px == was { return Answer::err("That is already the asking price."); }
    let cut = px < was;
    let m = s.month;
    let sale = s.holdings.get_mut(bbl).unwrap().sale.as_mut().unwrap();
    sale.ask = JsNum(px);
    if cut { sale.listedM = m; }
    if cut { news(s, NewsItemKind::Info, format!("Ask cut · {} · {} from {}.", rec.address, money(px), money(was))); }
    else { news(s, NewsItemKind::Warn, format!("Ask raised · {} · {} from {}.", rec.address, money(px), money(was))); }
    Answer::msg(if cut { "Repriced down." } else { "Repriced up." })
}

/// actions.ts setBroker(s, parcels, bbl, on): the leasing exclusive on one commercial building.
fn set_broker(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, bbl: &str, on: bool) -> Answer {
    let rec = rec_of(s, p, bbl);
    let (Some(h), Some(rec)) = (s.holdings.get(bbl), rec) else { return Answer::err("You don't own that.") };
    if h.groundLeased == Some(true) { return Answer::err("The ground lessee leases that building."); }
    if on && !lots::is_commercial(&rec) { return Answer::err("Leasing brokers cover commercial space only."); }
    s.holdings.get_mut(bbl).unwrap().broker = if on { Some(true) } else { None };
    news(s, NewsItemKind::Info, if on {
        format!("Leasing exclusive · {} · every tenant rep hears of the space now; 6% of base rent over the term of each new lease signed. You still negotiate and sign.", rec.address)
    } else { format!("Leasing exclusive ended · {}. Back to the tenant's broker's 4% on a new lease, 2% on a renewal.", rec.address) });
    Answer::default()
}

/// actions.ts setBrokerAll(s, parcels, on): the exclusive across the book; a residential or ground-leased building
/// is skipped, not refused.
fn set_broker_all(s: &mut GameState, p: &crate::state::JsMap<ParcelRecord>, on: bool) -> Answer {
    let keep = s.clone();
    let (mut n, mut skipped) = (0.0, 0.0);
    let keys: Vec<String> = s.holdings.keys().map(String::from).collect();
    for b in &keys {
        let Some(rec) = rec_of(s, p, b) else { continue };
        if rec.class == AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { continue; }
        let h = s.holdings.get_mut(b).unwrap();
        if h.groundLeased == Some(true) { skipped += 1.0; continue; }
        if !lots::is_commercial(&rec) { skipped += 1.0; continue; }
        if on == (h.broker == Some(true)) { continue; }
        h.broker = if on { Some(true) } else { None };
        n += 1.0;
    }
    if n == 0.0 {
        *s = keep;
        return Answer::err(if on { "Every commercial building already has a leasing broker." } else { "No building has a leasing broker." });
    }
    news(s, NewsItemKind::Info, if on {
        format!("Leasing exclusive · {} building{} · every tenant rep hears of the space now; 6% of base rent over the term of each new lease signed. You still review every LOI.{}",
            n2s(n), plural(n), if skipped != 0.0 { format!(" {} residential building{} excluded.", n2s(skipped), plural(skipped)) } else { String::new() })
    } else { format!("Leasing exclusive ended · {} building{}. Back to the tenant's broker's 4% on a new lease, 2% on a renewal.", n2s(n), plural(n)) });
    Answer::msg(if on { format!("{} listing exclusive{}. Brokers source; you sign.", n2s(n), plural(n)) } else { format!("{} exclusive{} ended.", n2s(n), plural(n)) })
}

pub fn run(name: &str, a: &[Value], s: &mut GameState) -> Option<Option<Answer>> {
    Some(Some(match name {
        "setSaleInstructions" => set_sale_instructions(s, arg_str(a, 0), arg_obj(a, 1)),
        "repriceListing" => { let (b, ask) = (arg_str(a, 0).to_string(), arg_num(a, 1)); lots::with_parcels(|p| reprice_listing(s, p, &b, ask)) }
        "setBroker" => { let (b, on) = (arg_str(a, 0).to_string(), arg_bool(a, 1)); lots::with_parcels(|p| set_broker(s, p, &b, on)) }
        "setBrokerAll" => { let on = arg_bool(a, 0); lots::with_parcels(|p| set_broker_all(s, p, on)) }
        _ => return None,
    }))
}
