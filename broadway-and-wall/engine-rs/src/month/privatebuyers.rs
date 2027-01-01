//! PRIVATE OWNERS BUY. A family, a partnership or an estate that owns buildings here puts money by, out of its rents and in
//! full when it sells, and looks at what is for sale near the buildings it knows. It never did: only firms bought, so every
//! building a private owner sold was gone to a firm for good, and thirty years on five firms held most of a town. Real
//! small buildings are the other way about: individuals own half of those of 25,000 square feet or less and a fifth of those
//! over 100,000 (US Energy Information Administration, Commercial Buildings Energy Consumption Survey 2018).
//! It pays for a building what keeping one like it is worth to it (holderfloor.rs holder_keep, by which it also decides to
//! sell), it reads what every buyer reads (the listing, at its ask), and it buys with its own money and a lender's.
use crate::fxhash::FxMap;
use std::collections::HashSet;
use std::sync::OnceLock;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::{closingcost, holderbooks as hb, holderfloor as hf, holderlife as hl, negotiation as N, owners, room, streetloans as sl, transfer};
use super::bidround::{over_floor, shaded_bid};
use super::dealview::DealView;

/// WHAT OF ITS INCOME AN OWNER KEEPS FOR ITS NEXT BUILDING. The median saving out of income by the top twentieth of American
/// households, which an owner of buildings to let is taken to be one of: 37% (Dynan, Skinner and Zeldes, "Do the Rich Save More?", Federal Reserve
/// FEDS 2000-52, table 3, Survey of Consumer Finances: https://www.federalreserve.gov/pubs/feds/2000/200052/200052pap.pdf).
/// The rest it lives on and pays its income tax with. What a sale or a bigger loan brings in is not income: that is put by whole.
const SAVED_OF_INCOME: f64 = 0.37;
/// How many offers a seller has in front of it from private owners: the best few, for where the best falls through.
const IN_FRONT: usize = 3;

/// The key an owner goes by where a firm goes by its id.
pub fn key(id: &str) -> String { format!("holder:{id}") }
/// The owner a key names, if it names one.
pub fn of_key(k: &str) -> Option<&str> { k.strip_prefix("holder:") }

/// What an owner has put by.
pub fn saved(s: &GameState, id: &str) -> f64 { s.holderSaved.as_ref().and_then(|m| m.get(id)).map_or(0.0, |v| v.usd.0) }
/// `usd` more put by, or paid out of it. `near`: the district of a building it has just sold.
fn put_by(s: &mut GameState, id: &str, usd: f64, near: Option<&str>) {
    let usd = round(usd);
    let all = s.holderSaved.get_or_insert_with(JsMap::new);
    let was = all.get(id).cloned().unwrap_or(GameStateHolderSavedEntry { usd: JsNum(0.0), near: None });
    all.set(id, GameStateHolderSavedEntry { usd: JsNum(was.usd.0 + usd), near: near.map(String::from).or(was.near) });
}
/// A month's income over an owner's reserve: what it puts by of it, and the rest is its own.
pub fn save_of_income(s: &mut GameState, id: &str, over: f64) -> f64 {
    let kept = round(max(0.0, over) * SAVED_OF_INCOME);
    if kept > 0.0 { put_by(s, id, kept, None); }
    kept
}
/// What a sale or a bigger loan left in an owner's account over its reserve, put by whole.
pub fn bank(s: &mut GameState, id: &str, near: Option<&str>) {
    let cap = s.holderCfads.as_ref().and_then(|c| c.get(id)).map_or(0.0, |f| max(0.0, f.cap.0));
    let have = s.holderCash.as_ref().and_then(|c| c.get(id)).map_or(0.0, |v| v.0);
    let over = round(have - cap);
    if !(over > 0.0) { return; }
    s.holderCash.as_mut().unwrap().set(id, JsNum(have - over));
    put_by(s, id, over, near);
}
/// All the money an owner has: its reserve and what it has put by.
pub fn purse(s: &GameState, id: &str) -> f64 { max(0.0, s.holderCash.as_ref().and_then(|c| c.get(id)).map_or(0.0, |v| v.0)) + saved(s, id) }
/// `usd` paid out of it, the reserve first.
pub fn spend(s: &mut GameState, id: &str, usd: f64) {
    if !(usd > 0.0) { return; }
    let have = s.holderCash.as_ref().and_then(|c| c.get(id)).map_or(0.0, |v| v.0);
    let from = from_saved(s, id, usd - max(0.0, have));
    s.holderCash.get_or_insert_with(JsMap::new).set(id, JsNum(have + from - usd));
}
/// As much of `usd` as an owner has put by, taken out of it.
pub fn from_saved(s: &mut GameState, id: &str, usd: f64) -> f64 {
    let out = min(usd.ceil(), saved(s, id));
    if !(out > 0.0) { return 0.0; }
    put_by(s, id, -out, None);
    out
}
/// All of it, for an owner whose buildings and money become a firm's (heirfirm.rs).
pub fn take_all(s: &mut GameState, id: &str) -> f64 { s.holderSaved.as_mut().and_then(|m| m.remove(id)).map_or(0.0, |v| v.usd.0) }

/// What an owner has put by and not promised: less what its reserve still lacks, and less its own money in every bid and
/// contract it has with you, but for the one on `except`, as a firm's cheques are held back (room.rs contracted_equity). One
/// owner once signed for eight of your buildings on the same money, and closed on none.
pub fn free(s: &GameState, h: &Holder, except: Option<&str>) -> f64 {
    let gaps = s.streetLoans.iter().flat_map(|l| l.0.iter()).filter(|(_, x)| x.holderId == h.id).fold(0.0, |a, (_, x)| a + gap_of(s, x));
    free_after(s, h, except, gaps)
}
/// What an owner has to find when a loan of its falls due inside the year (listings.rs maturity_reviews). The loan that replaces
/// one it has paid down keeps the old loan's figure, which is no longer owed.
fn gap_of(s: &GameState, x: &StreetLoan) -> f64 { sl::falls_due(s, x).and_then(|d| d.gap).map_or(0.0, |g| max(0.0, g)) }
/// free, on the sum of the `gaps` its loans leave it. They count from the day they are found: its reserve is struck again only
/// at the next quarterly read (streetloans.rs read_holders), and the money that was to pay a loan off once went on a building.
fn free_after(s: &GameState, h: &Holder, except: Option<&str>, gaps: f64) -> f64 {
    let (key, mut ltv) = (key(&h.id), None);
    let held = s.holdings.0.iter().filter(|(b, _)| Some(b.as_str()) != except).map(|(_, x)| room::hand_price(x, &key)).filter(|px| *px > 0.0).fold(0.0, |a, px| {
        let ltv = *ltv.get_or_insert_with(|| sl::buyer_advance(s, h, false));
        let loan = room::purchase_loan(ltv * px);
        let rate = super::quote::product_by_id("harbor").map_or(0.0, |p| super::dealview::street_rate_at(s, &p, ltv, None));
        a + closingcost::all_in(s, px) - loan + super::rivaldebt::product_cost(None, loan, 0.0) + aside(loan, rate)
    });
    let reserve = max(gaps, s.holderCfads.as_ref().and_then(|c| c.get(&h.id)).map_or(0.0, |f| f.cap.0));
    let has = max(0.0, s.holderCash.as_ref().and_then(|c| c.get(&h.id)).map_or(0.0, |v| v.0));
    max(0.0, saved(s, &h.id) - max(0.0, reserve - has) - held)
}

/// An owner's offer on a building for sale: who, what it offers, and the most it would pay.
#[derive(Clone, Debug)]
pub struct Offer { pub who: String, pub price: f64, pub limit: f64, pub equity: f64 }

/// Whether an owner is a buyer at all: a household's or partners' money (an institution's is the firms' to place), nobody's
/// estate being settled, not turned into a firm, no loan of its own in default, and not selling everything it has. That sale
/// takes a listing's term: the register gives owners who have sold up buildings again, and they buy as anyone does.
fn buys(s: &GameState, h: &Holder, late: &HashSet<&str>) -> bool {
    !matches!(h.kind, SellerKind::Institution | SellerKind::Lender) && !late.contains(h.id.as_str())
        && !s.holderLife.as_ref().and_then(|m| m.get(&h.id)).is_some_and(|l| l.firmId.is_some())
        && s.holderExit.as_ref().and_then(|m| m.get(&h.id)).is_none_or(|m| s.month.0 - m.0 >= super::tables::LISTING_TERM_M)
        && hl::estate_death_m(s, h).is_none()
}

struct Buyer { h: Holder, money: f64, ltv: f64, reads: OnceLock<hf::Reader> }
impl PartialEq for Buyer { fn eq(&self, o: &Buyer) -> bool { self.h == o.h && self.money == o.money && self.ltv == o.ltv } }
impl Buyer {
    /// The most the building is worth to it, its closing costs paid.
    fn limit(&self, s: &GameState, on: &hf::Read, rec: &ParcelRecord, view: &DealView) -> f64 {
        let (k, _) = self.reads.get_or_init(|| hf::Reader::of(s, &self.h)).keep(s, &self.h, on);
        debug_assert_eq!(k.to_bits(), hf::holder_keep(s, &self.h, rec, view, None, None).k.to_bits(), "{} reads {}", self.h.id, rec.bbl);
        closingcost::price_for(s, k)
    }
}
/// This month's private buyers, by the districts they own in or last sold in.
#[derive(PartialEq)]
pub struct Buyers { all: Vec<Buyer>, near: FxMap<String, Vec<usize>> }
impl Buyers {
    /// `yours`: the building of yours they are asked about.
    pub fn of(s: &GameState, p: &JsMap<ParcelRecord>, yours: Option<&str>) -> Buyers {
        let mut out = Buyers { all: Vec::new(), near: Default::default() };
        let (Some(put), Some(deeds)) = (s.holderSaved.as_ref(), s.streetDeedHolder.as_ref()) else { return out };
        let least = closingcost::bill(s);
        let (mut late, mut gaps): (HashSet<&str>, FxMap<&str, f64>) = Default::default();
        for (_, x) in s.streetLoans.iter().flat_map(|l| l.0.iter()) {
            if x.status == StreetLoanStatus::Default { late.insert(&x.holderId); }
            if x.gap.is_some() { *gaps.entry(&x.holderId).or_default() += gap_of(s, x); }
        }
        let mut at: FxMap<&str, usize> = Default::default();
        let reg = owners::base_register(s, p);
        for h in reg.holders.iter().chain(s.retiredHolders.iter().flatten()) {
            let Some(v) = put.get(&h.id).filter(|v| v.usd.0 > least) else { continue };
            if at.contains_key(h.id.as_str()) || !buys(s, h, &late) { continue; }
            let money = free_after(s, h, yours, gaps.get(h.id.as_str()).copied().unwrap_or(0.0));
            if money <= least { continue; }
            let ltv = sl::buyer_advance(s, h, false);
            at.insert(h.id.as_str(), out.all.len());
            if let Some(d) = &v.near { out.near.entry(d.clone()).or_default().push(out.all.len()); }
            out.all.push(Buyer { h: h.clone(), money, ltv, reads: OnceLock::new() });
        }
        for (bbl, id) in deeds.0.iter() {
            let (Some(&i), Some(rec)) = (at.get(id.as_str()), p.get(bbl)) else { continue };
            let here = match out.near.get_mut(&rec.district) { Some(x) => x, None => out.near.entry(rec.district.clone()).or_default() };
            if !here.contains(&i) { here.push(i); }
        }
        out
    }
    pub fn none(&self) -> bool { self.all.is_empty() }
    /// The two best bids on a building sold by somebody who must sell, from the owners near it: what the building is worth to
    /// each, less what the `sealed` firms bidding and the other owners leave it room to (None: the bids are called out), and
    /// never over what its money reaches, with a loan on the lesser of its bid and the appraisal (`lent_on`; closing.rs
    /// AcqLoan) or, at a sale that takes no loan (None), by itself.
    fn forced(&self, s: &GameState, rec: &ParcelRecord, view: &DealView, sealed: Option<f64>, lent_on: Option<f64>) -> Vec<(String, f64)> {
        let Some(near) = self.near.get(&rec.district) else { return Vec::new() };
        let seller = s.streetDeedHolder.as_ref().and_then(|h| h.get(&rec.bbl));
        let on = hf::Read::of(rec, view);
        let mut would: Vec<(f64, &Buyer)> = near.iter().map(|&i| &self.all[i]).filter(|b| Some(&b.h.id) != seller)
            .map(|b| (b.limit(s, &on, rec, view), b)).filter(|x| x.0 > 0.0).collect();
        would.sort_by(|a, b| b.0.total_cmp(&a.0).then_with(|| a.1.h.id.cmp(&b.1.h.id)));
        let n = sealed.map(|firms| firms + would.len() as f64);
        let mut out: Vec<(String, f64)> = Vec::new();
        for (limit, b) in would {
            let most = n.map_or(limit, |n| shaded_bid(limit, n));
            if out.len() == 2 && most <= out[1].1 { break; }
            // (whole dollars of its own, so that the closing costs, paid to the dollar, never come to more than it has)
            let can = match lent_on {
                None => closingcost::price_for(s, b.money.floor()),
                Some(on) => if equity(s, view, b.ltv, most, on) <= b.money { most } else { reaches(s, view, b.ltv, b.money, on) },
            };
            let bid = min(most, can).floor();
            if !(bid > 0.0) || (out.len() == 2 && bid <= out[1].1) { continue; }
            out.truncate(1);
            let at = if out.first().is_some_and(|x| x.1 >= bid) { 1 } else { 0 };
            out.insert(at, (b.h.id.clone(), bid));
        }
        out
    }
    /// The best offers on a building at its `ask`, from the owners near it that could pay that: each the most the building is
    /// worth to it, less what the `firms` bidding and the other owners leave it room to (bidround.rs shaded_bid), but not under the
    /// `floor` where that clears it (over_floor, as a firm's), and never over the ask. `seller`: the owner selling it. `sold`: who
    /// sold it to you and for how much, where you are selling: it took that price over the building, and is back when the building
    /// is worth as much to it (sales.rs room_on, the firms' own rule).
    pub fn offers(&self, s: &GameState, rec: &ParcelRecord, view: &DealView, ask: f64, seller: Option<&str>, sold: Option<&(String, f64)>, firms: usize, floor: f64) -> Vec<Offer> {
        let Some(near) = self.near.get(&rec.district) else { return Vec::new() };
        let on = hf::Read::of(rec, view);
        let mut would: Vec<(f64, &Buyer)> = near.iter().map(|&i| &self.all[i]).filter(|b| Some(b.h.id.as_str()) != seller).filter_map(|b| {
            if equity(s, view, b.ltv, ask, f64::INFINITY) > b.money { return None; }
            let limit = b.limit(s, &on, rec, view);
            if sold.is_some_and(|(who, paid)| *who == b.h.name && limit < *paid) { return None; }
            (limit > 0.0).then_some((limit, b))
        }).collect();
        would.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal).then_with(|| a.1.h.id.cmp(&b.1.h.id)));
        let n = (firms + would.len()) as f64;
        would.iter().take(IN_FRONT).filter_map(|&(limit, b)| {
            let want = over_floor(shaded_bid(limit, n), limit, floor);
            // (an ask or a floor that is not a round thousand is met to the dollar)
            let price = if want >= ask { ask } else { over_floor(N::tick_down(want), want, floor) };
            // (a price too low for a lender can take more of its own money than the ask would)
            let equity = equity(s, view, b.ltv, price, f64::INFINITY);
            (price > 0.0 && equity <= b.money).then(|| Offer { who: b.h.id.clone(), price, limit, equity })
        }).collect()
    }
}
/// What an owner would pay today for a building you are selling, the most its money and a loan reach (its lender counts the
/// payments aside), and whether they reach `price`: None once it buys no more.
pub fn number(s: &GameState, p: &JsMap<ParcelRecord>, who: &str, rec: &ParcelRecord, view: &DealView, price: f64) -> Option<(f64, f64, bool)> {
    let late: HashSet<&str> = s.streetLoans.iter().flat_map(|l| l.0.iter()).filter(|(_, x)| x.status == StreetLoanStatus::Default && x.holderId == who).map(|(_, x)| x.holderId.as_str()).collect();
    let h = owners::holder_by_id(s, p, who).filter(|h| buys(s, h, &late))?;
    let (money, ltv) = (free(s, &h, Some(&rec.bbl)), sl::buyer_advance(s, &h, false));
    let limit = closingcost::price_for(s, hf::holder_keep(s, &h, rec, view, None, None).k);
    Some((limit, reaches(s, view, ltv, money, f64::INFINITY), equity(s, view, ltv, price, f64::INFINITY) <= money))
}
/// The most `money` of an owner's own and its loan buy (`on`: equity's).
fn reaches(s: &GameState, view: &DealView, ltv: f64, money: f64, on: f64) -> f64 {
    let (a, pays) = (min(ltv, view.debt_a), |px: f64| equity(s, view, ltv, px, on) <= money);
    let (mut lo, mut hi) = (0.0, money / max(0.05, 1.0 - a));
    // (what it needs rises with the price on each side of the one where its loan reaches the least a lender writes, room.rs
    // purchase_loan, and falls by that loan there: halved in on, on the side its money reaches)
    if a > 0.0 && view.debt_cap >= super::tables::MIN_ACQ_LOAN {
        let lent = (super::tables::MIN_ACQ_LOAN / a).ceil();
        if pays(lent) { lo = lent; } else { hi = min(hi, lent); }
    }
    while hi - lo > 1000.0 { let m = (lo + hi) / 2.0; if pays(m) { lo = m; } else { hi = m; } }
    lo
}
/// WHO IS ASKED WHEN A BUILDING MUST BE SOLD: the owners near it as well as the firms. A court's sale is a public
/// auction and goes to the highest bidder, whoever that is (New York RPAPL 231(1)), and a receiver or a lender's broker calls
/// everybody who buys there. Only firms were asked, from when owners did not buy: once they did, and a firm paid less for the
/// small buildings that owners pay more for, half the auctions drew no bid on buildings a neighbor would have bought.
/// https://www.nysenate.gov/legislation/laws/RPA/231
/// The two best of their bids, best first (Buyers::forced). None on land: owners buy buildings.
pub fn forced_bids(s: &GameState, rec: &ParcelRecord, view: &DealView, sealed: Option<f64>, lent_on: Option<f64>) -> Vec<(String, f64)> {
    if s.holderSaved.as_ref().is_none_or(|m| m.0.is_empty()) || rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { return Vec::new(); }
    super::lots::with_parcels(|p| {
        // (one that has already bid on a building of yours has that money for this building)
        if s.holdings.get(&rec.bbl).is_some() { return Buyers::of(s, p, Some(&rec.bbl)).forced(s, rec, view, sealed, lent_on); }
        room::owners_seen(s, || Buyers::of(s, p, None), |b| b.forced(s, rec, view, sealed, lent_on))
    })
}
/// An owner's own money in a purchase at `px`: the price, its closing costs and the loan's, less the loan, and the monthly
/// payments the lender wants to see put aside (holderbooks.rs LIQUID_M). `on`: the most its lender takes the building to be worth.
fn equity(s: &GameState, v: &DealView, ltv: f64, px: f64, on: f64) -> f64 {
    let loan = room::purchase_loan(max(0.0, min(min(ltv, v.debt_a) * min(px, on), v.debt_cap)));
    closingcost::all_in(s, px) - loan + super::rivaldebt::product_cost(None, loan, 0.0) + aside(loan, v.rd)
}
/// The payments on `loan` at `rate_pct` that its lender counts an owner to have aside (holderbooks.rs LIQUID_M), interest and
/// principal over the usual term.
fn aside(loan: f64, rate_pct: f64) -> f64 {
    let (i, n) = (max(0.0, rate_pct) / 1200.0, super::tables::HOLDER_AMORT_M);
    hb::LIQUID_M * if i > 0.0 { loan * i / (1.0 - crate::fmath::pow(1.0 + i, -n)) } else { loan / n }
}

/// What an owner buys on, struck before the deed moves: its lender's sheet on the building as it is let today, and the money
/// that it pays and puts aside.
pub struct Terms { h: Holder, sheet: Option<sl::Sheet>, lent: f64, costs: f64, aside: f64 }
/// The terms an owner could close at `price` on. None where it could not: its lender writes less than it counted on, or its
/// money has gone elsewhere since.
pub fn terms(s: &mut GameState, p: &JsMap<ParcelRecord>, rec: &ParcelRecord, who: &str, price: f64) -> Option<Terms> {
    let h = owners::holder_by_id(s, p, who)?;
    let want = price * sl::buyer_advance(s, &h, false);
    let sheet = if room::purchase_loan(want) > 0.0 {
        // (a lender goes by the lesser of the price and its appraisal, and the leases that are there: closing.rs AcqLoan)
        let on = super::closing::AcqLoan::new(s, p, rec, price);
        let d = sl::Deed { bbl: rec.bbl.clone(), v: on.uw, noi: on.noi, dirt: false, klass: rec.class.as_str().into(), condition: Some(super::flats::grade_of(s, rec)), up: None, h: h.clone() };
        sl::buyer_sheet(s, &d, min(want, on.uw * sl::buyer_advance(s, &h, false)), &Default::default()).filter(|l| l.loan.balance.0 > 0.0)
    } else { None };
    let lent = sheet.as_ref().map_or(0.0, |l| l.loan.balance.0);
    let costs = closingcost::paid(s, price) + sheet.as_ref().map_or(0.0, |l| super::rivaldebt::product_cost(Some(&l.loan.product), lent, 0.0));
    let service = sheet.as_ref().map_or(0.0, |l| { let (i, a) = sl::street_debt_service(s, &l.loan); i + a });
    let aside = round(hb::LIQUID_M * service);
    (free(s, &h, Some(&rec.bbl)) >= price + costs + aside - lent).then_some(Terms { h, sheet, lent, costs, aside })
}

/// The sale closed on its `terms`: the seller paid, the buyer's loan written and its money paid, the deed in its name
/// (returned). `yours`: where the building was yours, already paid for and off the deed, your firm's name and who is paid: you
/// (sales.rs accept_sale_offer), or whoever sells it for your lenders (insolvency.rs convey_foreclosed).
pub fn close(s: &mut GameState, p: &JsMap<ParcelRecord>, rec: &ParcelRecord, t: Terms, price: f64, yours: Option<(&str, &str)>, memo: &mut super::firmend::StreetMemo) -> String {
    let bbl = rec.bbl.clone();
    let seller = crate::state::firm_of(&s.rivals, &bbl);
    let concede = super::comps::seller_key_of(s, p, &bbl);
    let grade = super::flats::grade_of(s, rec);
    let from = match yours { Some((_, paid)) => paid.to_string(), None => super::buying::seller_key(s, &bbl, seller) };
    let ask = s.listings.iter().find(|l| l.bbl == bbl).map(|l| (l.ask.0, l.distress == Some(true)));
    let seller_name = match (seller, yours) { (Some(i), _) => s.rivals[i].name.clone(), (_, Some((you, _))) => you.to_string(), _ => "a private owner".to_string() };
    if yours.is_none() { super::comps::note_concession(s, &concede, ask.map_or(0.0, |x| x.0), price); }
    if from == "x:owner" { transfer::owner_sells(s, p, &bbl, price); }
    if let Some(i) = seller {
        let town = super::maturities::Town::new(s, p);
        transfer::firm_sells(s, &town, i, &bbl, price, false, Some(rec), memo);
    }
    let name = take_deed(s, p, &bbl, t, price);
    let distress = ask.is_some_and(|x| x.1);
    super::comps::record_comp(s, rec, price, &name, &seller_name, distress, Some(grade), false, None);
    if let Some(i) = seller {
        let id = s.rivals[i].id.clone();
        super::firmops::log_firm(s, &id, FirmMove::Sell, format!("Sold {} to {}", rec.address, name), Some(&bbl), Some(price));
    }
    name
}
/// The cheque an owner brings to a foreclosure auction that takes no loan: its own money, and the closing costs on top of its bid.
pub fn cheque(s: &GameState, p: &JsMap<ParcelRecord>, who: &str, price: f64) -> Option<Terms> {
    let costs = closingcost::paid(s, price);
    owners::holder_by_id(s, p, who).filter(|h| free(s, h, None) >= price + costs).map(|h| Terms { h, sheet: None, lent: 0.0, costs, aside: 0.0 })
}
/// The buyer's half of a closing: its money paid, its loan written and the deed in its name (returned).
pub fn take_deed(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, t: Terms, price: f64) -> String {
    let Terms { h, sheet, lent, costs, aside } = t;
    let who = h.id.as_str();
    put_by(s, who, lent - price - costs - aside, None);
    let cash = s.holderCash.get_or_insert_with(JsMap::new);
    let was = cash.get(who).map_or(0.0, |v| v.0);
    cash.set(who, JsNum(was + aside));
    // the register has it from today, not from its next quarterly read: the deed, the loan, and the rent and its payments
    s.streetDeedHolder.get_or_insert_with(JsMap::new).set(bbl, h.id.clone());
    s.streetDeedValue.get_or_insert_with(JsMap::new).set(bbl, JsNum(round(price)));
    if let Some(m) = s.registerBuys.as_mut() { m.remove(bbl); }
    if let Some(l) = sheet.map(|l| l.sign(s)) {
        let term = l.maturityM.0 - l.originM.0;
        s.streetLoans.get_or_insert_with(JsMap::new).set(bbl, l);
        super::rivaldebt::note_loan_closed(s, None, term);
    }
    sl::read_again(s, p, who);
    h.name
}
