//! THE INSOLVENCY CLOCK at the month's close (sim.ts `insolvencyMonth`): the months underwater, the
//! creditors' seizure of one asset a month from six (the forced sale, its liens, the lenders' losses, the
//! exit), the receiver taking a job in the ground, and the end at two years. With rivals.ts
//! `conveyForeclosed` (the creditors' sale: a firm that buys it, or the receiver's listing).

use crate::fmt::to_fixed;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum, Nullable};
use super::demand::money;
use super::fund::log_books_deed;
use super::bidround::Taker;
use super::{comps, credit, deedexit, lots, sale, signing, streetmonth};
use super::lots::TownSnap;
use super::maturities::Town;
use super::tables::NOTICE_M;
use super::streetmonth::DeskViews;

fn news(s: &mut GameState, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Warn, text, bbl: None, why: None, lease: None });
}

/// Who holds the building where nobody outbids them (rivals.ts conveyForeclosed): the debt they took it for, if they need
/// only that back, or else the least they take; the senior's loss and its share; what is left over that is the owner's.
pub(super) struct Reo { pub(super) lender: String, pub(super) loan_basis: Option<f64>, pub(super) reserve: f64, pub(super) reo_loss: f64, pub(super) share: Option<f64>,
    pub(super) kept: Option<ReoSurplusKept> }
/// The seller's name on a building your creditors hold with no lender among them.
const CREDITORS: &str = "your creditors";
/// `loan`: the winner's, sized while the building could still be read as it was bid on, its bid then a contract, as on a sale of
/// yours (sales.rs). Read after the deed left you, its tenants were gone and the bidder found no plan at its own price. `terms`: the same
/// where a private owner won.
#[allow(clippy::too_many_arguments)]
pub(super) fn convey_foreclosed(s: &mut GameState, p: &JsMap<ParcelRecord>, rec: &ParcelRecord, px: f64, bid: bool, winner: Option<Taker>,
    seller: &str, mark: f64, r: &Reo, loan: Option<super::closing::AcqLoan>, terms: Option<super::privatebuyers::Terms>) -> Option<String> {
    s.listings.retain(|l| l.bbl != rec.bbl);
    let m = s.month.0;
    // the listing's numbers go on the struct, not through JSON: a NaN reserve stays a key, as TypeScript writes it
    let listing = |ask: f64| -> Listing {
        serde_json::from_value(serde_json::json!({ "bbl": rec.bbl, "ask": ask, "listedM": m, "expiresM": m + 12.0, "distress": true })).unwrap()
    };
    let reserve_at = |s: &GameState, ask: f64| -> f64 {
        match r.loan_basis {
            Some(basis) => Town::new(s, p).read(s, |lp, _, _| super::holderbooks::reo_reserve(s, lp, rec, &rec.bbl, &r.lender, basis, mark, ask)),
            None => min(ask, r.reserve),
        }
    };
    if bid {
        let mut li = listing(px);
        li.reserve = Some(JsNum(reserve_at(s, px)));
        s.listings.push(li);
        let mut memo = super::firmend::StreetMemo::new();
        if let Some(t) = terms {
            let name = super::privatebuyers::close(s, p, rec, t, px, Some((seller, "x:receiver")), &mut memo);
            s.listings.retain(|l| l.bbl != rec.bbl);
            return Some(name);
        }
        let mut took = match winner { Some(Taker::Firm(w)) => super::buying::rival_buys_on(s, p, rec, px, Some(w), Some(seller), false, Some("x:receiver"), loan.is_some(), &mut memo, loan), _ => None };
        if took.is_none() {
            let mut able = super::closing::rivals_who_can_close(s, p, rec, px);
            let town = Town::new(s, p);
            let mut keen: std::collections::HashMap<usize, f64> = std::collections::HashMap::new();
            for &i in &able {
                let k = town.read(s, |lp, recs, lot_for| {
                    let lot = lot_for(rec);
                    super::firmplans::limit_of(s, lp, recs, &s.rivals[i], rec, None, &super::firmplans::PlanOpts::default(), lot.as_ref()).map_or(0.0, |l| l.max)
                }) - px;
                keen.insert(i, k);
            }
            super::firmops::js_sort_by(&mut able, |a, b| {
                let d = keen[b] - keen[a];
                if d != 0.0 && !d.is_nan() { d } else if s.rivals[*a].id < s.rivals[*b].id { -1.0 } else { 1.0 }
            });
            if let Some(&i) = able.first() { took = super::buying::rival_buys(s, p, rec, px, Some(i), Some(seller), false, Some("x:receiver"), false, &mut memo); }
        }
        if let Some(i) = took {
            // the receiver's listing goes (the sale may already have taken it)
            if let Some(k) = s.listings.iter().rposition(|l| l.bbl == rec.bbl && l.listedM.0 == m && l.distress == Some(true) && l.ask.0 == px) { s.listings.remove(k); }
            return Some(s.rivals[i].name.clone());
        }
        // NOBODY CLOSED. Its own bid stands and whoever is owed takes the deed. The deed was left for sale with no
        // lender named on it, so its sale paid nobody, the loan's loss was never made good and a sale nobody made went on the record.
        s.listings.retain(|l| l.bbl != rec.bbl);
    }
    let ask = super::streetloans::reo_ask(mark);
    let mut li = listing(ask);
    li.receiverFor = Some(r.lender.clone());
    li.reason = Some(ListingReason::from_js("receiver").unwrap());
    li.loanBasis = r.loan_basis.map(|b| JsNum(round(b)));
    li.mark = Some(JsNum(round(mark)));
    li.reserve = Some(JsNum(reserve_at(s, ask)));
    if r.lender != CREDITORS {
        li.reoBook = Some(JsNum(round(px)));
        li.reoLoss = Some(JsNum(max(0.0, round(r.reo_loss))));
        if let Some(sh) = r.share { if sh < 1.0 { li.reoShare = Some(JsNum(max(0.0, sh))); } }
    }
    // (you were credited with what it bid: only a sale over that and its loss leaves you more)
    li.reoSurplus = Some(ReoSurplus { claim: JsNum(max(0.0, round(px)) + max(0.0, round(r.reo_loss))), juniors: None, owner: "player".into(), kept: r.kept.clone() });
    s.listings.push(li);
    None
}

/// The holdings the creditors may take: not a job in the ground, not on file (unless `filed_too`), not a loan the
/// firm can still pay (workout.ts couponFundable).
fn seizable(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, filed_too: bool) -> Vec<String> {
    let hs: Vec<Holding> = s.holdings.0.iter().map(|(_, h)| h.clone()).collect();
    let mut out = Vec::new();
    for h in hs {
        if s.developments.get(&h.bbl).is_some() { continue; }
        if !filed_too && s.workouts.as_ref().is_some_and(|w| w.get(&h.bbl).is_some()) { continue; }
        if let Some(l) = h.loan.val() { if credit::fundable_on(s, dv, p, snap, true, &h.bbl) >= l.monthlyPmt.0 { continue; } }
        out.push(h.bbl.clone());
    }
    out
}

/// How many more months below zero end the firm: two years of them do.
pub fn end_in(s: &GameState) -> f64 { max(0.0, 24.0 - s.underwaterMs.map_or(0.0, |v| v.0)) }
/// Whether your creditors had their chance this month and found nothing that would pay them: what ends the firm now is time
/// (deskreads.rs and the Debt page say so).
pub fn nothing_to_take(s: &GameState) -> bool {
    s.cash.0 < 0.0 && s.insolventMs.0 >= NOTICE_M && !s.exits.iter().any(|e| e.soldM == s.month && e.takenBy.as_deref() == Some("creditors"))
}
/// A month with every bill paid takes one month back off each count.
fn good_month(s: &mut GameState) {
    s.underwaterMs = Some(JsNum(max(0.0, s.underwaterMs.map_or(0.0, |v| v.0) - 1.0)));
    s.insolventMs = JsNum(max(0.0, min(NOTICE_M, s.insolventMs.0) - 1.0));
}
/// Creditors paid out of a building are owed nothing more, and both counts start again.
fn paid_off(s: &mut GameState) { if s.cash.0 >= 0.0 { (s.insolventMs, s.underwaterMs) = (JsNum(0.0), Some(JsNum(0.0))); } }
/// The job in the ground they take, the one most has gone into, of those that would pay them.
fn job_that_pays(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) -> Option<Development> {
    let mut jobs: Vec<Development> = s.developments.0.iter().map(|(_, d)| d.clone()).filter(|d| super::winddown::job_leaves(s, p, snap, d) > 0.0).collect();
    super::firmops::js_sort_by(&mut jobs, |a, b| (b.equitySpent.0 + b.drawn.0) - (a.equitySpent.0 + a.drawn.0));
    jobs.into_iter().next()
}

/// What the creditors take, were it their month.
fn to_take(s: &mut GameState, p: &JsMap<ParcelRecord>, dv: &mut DeskViews, snap: &mut TownSnap) -> Option<Take> {
    let owned = seizable(s, dv, p, snap, false);
    let take = pays_creditors(s, p, dv, snap, &owned);
    if take.is_none() && credit::loc_available(s, dv, p, snap) <= 0.0 && credit::fundable_now(s, dv, p, snap, true) <= 0.0 {
        let filed = seizable(s, dv, p, snap, true);
        return pays_creditors(s, p, dv, snap, &filed);
    }
    take
}
/// The building your creditors would take on today's figures, while cash is below zero: the Debt page names it.
pub fn next_taken(s: &mut GameState, p: &JsMap<ParcelRecord>) -> Option<String> {
    if !(s.cash.0 < 0.0) || s.setup.as_ref().is_some_and(|g| g.sandbox) { return None; }
    to_take(s, p, &mut DeskViews::new(p), &mut TownSnap::new(s, p)).map(|t| t.bbl)
}

/// sim.ts insolvencyMonth.
pub fn insolvency_month(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    if s.setup.as_ref().is_some_and(|g| g.sandbox) { s.insolventMs = JsNum(0.0); s.underwaterMs = Some(JsNum(0.0)); return; }
    // ONE GOOD MONTH IS NOT A RECOVERY. Creditors may act on a debtor that is "generally not paying such debtor's debts as
    // such debts become due" (11 USC 303(h)(1), https://www.law.cornell.edu/uscode/text/11/303): the run of months, not
    // the last one. Each count went back to nothing in any month that ended at $1, so a firm below zero four months in
    // five was never touched. A month with every bill paid takes back one month below zero.
    if !(s.cash.0 < 0.0) { good_month(s); return; }
    // (they act from the month a lender would file, and it counts no higher)
    let was = (s.insolventMs, s.underwaterMs);
    s.insolventMs = JsNum(min(NOTICE_M, s.insolventMs.0 + 1.0));
    s.underwaterMs = Some(JsNum(s.underwaterMs.map_or(0.0, |v| v.0) + 1.0));
    if s.insolventMs.0 == 3.0 { news(s, "Your cash has been below zero for 3 months. In 3 more, creditors start seizing your buildings.".into()); }
    if end_in(s) <= 0.0 {
        s.gameOver = Nullable::Val(GameStateGameOver { cause: "Insolvency: cash below zero for 24 months. Creditors took over the firm. Game over.".into(), complete: None });
        news(s, "Game over: cash below zero for 24 months. Creditors foreclosed on the portfolio.".into());
        return;
    }
    if !(s.insolventMs.0 >= NOTICE_M) { return; }
    let mut snap = TownSnap::new(s, p);
    let mut dv = streetmonth::DeskViews::new(p);
    credit::cover_cash_shortfall(s, &mut dv, p, &mut snap);
    if s.cash.0 >= 0.0 { (s.insolventMs, s.underwaterMs) = was; good_month(s); return; }
    if let Some(take) = to_take(s, p, &mut dv, &mut snap) {
        seize_one(s, p, &mut dv, &mut snap, take);
        paid_off(s);
    } else if credit::loc_available(s, &mut dv, p, &mut snap) > 0.0 || credit::fundable_now(s, &mut dv, p, &mut snap, true) > 0.0 {
        credit::cover_cash_shortfall(s, &mut dv, p, &mut snap);
        if s.cash.0 >= 0.0 { (s.insolventMs, s.underwaterMs) = was; good_month(s); }
    } else if let Some(d) = job_that_pays(s, p, &mut snap) {
        let cash0 = s.cash.0;
        let r = super::winddown::receiver_takes_job(s, &mut dv, p, &mut snap, &d.bbl);
        super::playerexit::note_taken(s, &d.bbl, "creditors", cash0);
        super::playerexit::mark_sponsor(s, SponsorEventKind::Seized, &r.address, r.shortfall);
        credit::cover_cash_shortfall(s, &mut dv, p, &mut snap);
        let text = format!("Receiver took your project at {}: {}% built, valued at {}. {}{}", r.address,
            crate::fmt::number_to_string(round(100.0 * r.sunk / max(1.0, d.costTotal.0))), money(r.gross),
            if r.surplus > 0.0 { format!("You receive {} after the construction loan is repaid. ", money(r.surplus)) } else { "That did not cover the construction loan. ".into() },
            if s.cash.0 < 0.0 { "Cash still negative." } else { "Cash back to positive." });
        news(s, text);
        paid_off(s);
    } else if s.holdings.0.iter().any(|(_, h)| !credit::fund_purse(s, Some(h))) {
        // what would leave them nothing they leave with you, and its own lender deals with it: the firm ends at two years
        let took_last = s.exits.iter().rev().take_while(|e| e.soldM.0 >= s.month.0 - 1.0).any(|e| e.takenBy.as_deref() == Some("creditors"));
        if was.0.0 < NOTICE_M || took_last {
            let own: Vec<String> = s.holdings.0.iter().map(|(_, h)| h).filter(|h| !credit::fund_purse(s, Some(h)) && !(super::fund::co_share_on(s, h) > 0.0)).map(|h| h.bbl.clone()).collect();
            let why = match own.len() {
                0 => "your fund owns part of every building you have left".to_string(),
                1 => format!("a sale of {} would leave them nothing after loans, tax and selling costs", lots::resolve_rec(p, s, &mut snap, &own[0]).map_or_else(|| own[0].clone(), |r| r.address.clone())),
                _ => "a sale of any of your buildings would leave them nothing after loans, tax and selling costs".into(),
            };
            news(s, format!("Your creditors took nothing: {why}. The game ends in {} month{} unless cash is above zero.", crate::fmt::number_to_string(end_in(s)), if end_in(s) == 1.0 { "" } else { "s" }));
        }
    } else {
        s.gameOver = Nullable::Val(GameStateGameOver { cause: "Insolvency: creditors seized all assets and debts remain. Game over.".into(), complete: None });
        news(s, "Game over: creditors seized all assets.".into());
    }
}

/// A building the creditors would take: its record, its appraisal, the price they expect, what it owes, the best bid for it
/// today and whose, the best one turned down as too low, and whether a syndicate owns it.
struct Take { bbl: String, rec: ParcelRecord, v: f64, price: f64, liens: f64, bid: Option<(f64, Taker)>, low: Option<f64>, syndicate: bool }

/// WHAT A SALE AT `px` PAYS TOWARDS YOUR DEBTS: your part after selling costs, everything owed on the building (`liens`), your
/// tax on the gain, the tenants' deposits that go with the deed and the leasing bills due on it. The claim used to leave out the tax, and the hole stayed open.
/// `sold`: a buyer pays it, found by a broker. Creditors that take it on their own bid pay none, as a lender does not (sale.rs auction_net).
fn pays_at(s: &GameState, h: &Holding, liens: f64, px: f64, sold: bool) -> f64 {
    let net = net_of(s, h, px, sold);
    let left = net - liens;
    let yours = match s.syndications.as_ref().and_then(|x| x.get(&h.bbl)) {
        Some(w) => left - sale::investors_take_of_exit(w, left, s.month.0),
        None => super::playerexit::route_proceeds(s, Some(h), left).0,
    };
    yours - sale::surrender_tax(s, h, net, &[], 0.0, 0.0).tax() - deedexit::deposits_on(h) - sale::owed_on_deed(s, h).1
}
fn net_of(s: &GameState, h: &Holding, px: f64, sold: bool) -> f64 { if sold { sale::sale_tax_quote(h, px, s).0 } else { sale::auction_net(px, s) } }

/// WHICH BUILDING THE CREDITORS TAKE: the least valuable whose sale pays what you owe them; if none does, the one that pays the most;
/// and never one that would pay them nothing, which stays yours and its lender's. They took the most valuable, whatever it owed:
/// a $5,000 hole cost a $630,000 building that left $2,260. They want their money, not the building,
/// and a trustee abandons what is "of inconsequential value and benefit to the estate" (11 USC 554(a)).
/// https://www.law.cornell.edu/uscode/text/11/554
/// Your own come before a syndicate's; a fund's are not yours to take, in whole or in the part it co-owns.
fn pays_creditors(s: &mut GameState, p: &JsMap<ParcelRecord>, dv: &mut DeskViews, snap: &mut TownSnap, owned: &[String]) -> Option<Take> {
    let hole = max(0.0, -s.cash.0);
    for syndicate in [false, true] {
        let mut best: Option<(Take, f64)> = None;
        for b in owned {
            if s.syndications.as_ref().is_some_and(|x| x.get(b).is_some()) != syndicate { continue; }
            let h = s.holdings.get(b).unwrap().clone();
            if credit::fund_purse(s, Some(&h)) || super::fund::co_share_on(s, &h) > 0.0 { continue; }
            let Some(rec) = lots::resolve_rec(p, s, snap, b) else { continue };
            let v = credit::owned_holding_value(s, dv, p, snap, &h);
            let (lien, fee) = super::facility::stack_payoff(&h, s.month.0, &s.econ);
            let liens = lien + fee + super::refi::release_cost(s, dv, p, snap, b).total();
            if !(pays_at(s, &h, liens, v, false) > 0.0) { continue; }
            // A BID NO COURT WOULD CONFIRM IS TURNED DOWN. They sell for you as well as themselves, and with no bid at all they keep
            // the building, clear the overdraft and give you the rest of what it resells for. One bidder at $60,000 took a
            // building worth four times as much for good.
            let (bid, low) = match if syndicate { None } else { best_bid(s, p, &h, &rec, v) } { Some(b) if b.0 >= CONFIRMED_AT * v => (Some(b), None), b => (None, b.map(|b| b.0)) };
            let price = if syndicate { round(v * 0.97) } else { bid.as_ref().map_or_else(|| court_price(s, &h, &rec, v), |x| x.0) };
            let pays = pays_at(s, &h, liens, price, syndicate || bid.is_some());
            if !(pays > 0.0) { continue; }
            let better = best.as_ref().is_none_or(|(t, was)| match (pays >= hole, *was >= hole) { (true, true) => v < t.v, (false, false) => pays > *was, (x, _) => x });
            if better { best = Some((Take { bbl: b.clone(), rec, v, price, liens, bid, low, syndicate }, pays)); }
        }
        if best.is_some() { return best.map(|x| x.0); }
    }
    None
}

/// CREDITORS SELL TO THE BEST SEALED BID, as any forced listing is sold. They sell for you as well as themselves, since what is
/// left over is yours (11 USC 726(a)(6)), and must do it as is "compatible with the best interests of parties in interest"
/// (11 USC 704(a)(1)). They held a lender's auction instead, which starts at what is owed: a lone bidder had a $1.01M
/// building for a $37,000 overdraft. https://www.law.cornell.edu/uscode/text/11/704
fn best_bid(s: &GameState, p: &JsMap<ParcelRecord>, h: &Holding, rec: &ParcelRecord, v: f64) -> Option<(f64, Taker)> {
    Town::new(s, p).read(s, |lp, recs, lot_for| { let lot = lot_for(rec); super::bidround::best_sealed_bid(s, lp, recs, rec, &h.bbl, v, (h.condition.as_str(), h.condIdx.map(|q| q.0)), lot.as_ref()) })
}
/// The least of its appraisal a building sold for all who have a claim on it goes for. [S: "No private sale shall be confirmed at a
/// price less than two-thirds of the appraised value", 28 USC 2001(b), on sales by receivers. Ohio asks the same of a
/// foreclosure sale, ORC 2329.20. https://www.law.cornell.edu/uscode/text/28/2001] Not what an owner in default holds out for, about
/// 90%: a building kept for that sold months later at the bid it had turned down.
pub(super) const CONFIRMED_AT: f64 = 2.0 / 3.0;
/// Where nobody would bid enough today: what a court's sale would net, as an owner in default holds out for.
fn court_price(s: &GameState, h: &Holding, rec: &ParcelRecord, v: f64) -> f64 {
    let rate = h.loan.val().map_or_else(|| super::pricing::loc_rate(s), |l| l.ratePct.0);
    min(v, super::holderbooks::default_floor(s, Some(rate), rec, v, Some(credit::owned_holding_noi_yr_from_rec(s, rec, h))))
}

/// The creditors take the building and sell it. A bidder that then cannot close has bought nothing: the sale is run again without
/// it, and the creditors take the building for what they are owed. You used to be paid the price nobody closed at.
fn seize_one(s: &mut GameState, p: &JsMap<ParcelRecord>, dv: &mut DeskViews, snap: &mut TownSnap, take: Take) {
    let before = take.bid.as_ref().map(|_| s.clone());
    if sell_seized(s, p, dv, snap, &take, true) { return; }
    *s = before.expect("only a bid can fall through");
    credit::loc_memo_clear();
    sell_seized(s, p, &mut DeskViews::new(p), &mut TownSnap::new(s, p), &take, false);
}
/// Whether the sale stood: false where the high bidder did not close, with the state part changed.
fn sell_seized(s: &mut GameState, p: &JsMap<ParcelRecord>, dv: &mut DeskViews, snap: &mut TownSnap, take: &Take, bids: bool) -> bool {
    let (pick, rec) = (take.bbl.clone(), take.rec.clone());
    let (pick_v, liens, gp_out) = (take.v, take.liens, take.syndicate);
    let cash0 = s.cash.0;
    let ph = s.holdings.get(&pick).unwrap().clone();
    let month = s.month.0;
    let (lien, mut break_fee) = super::facility::stack_payoff(&ph, month, &s.econ);
    let out = super::refi::release_cost(s, dv, p, snap, &pick);
    break_fee += out.penalty;
    let senior_only = Holding { mezz: None, ..ph.clone() };
    let (senior_bal, senior_pen) = super::facility::stack_payoff(&senior_only, month, &s.econ);
    let release = out.principal;
    // (the price, whether it is a bid, and whose). With no bid the creditors take it themselves, at the lowest price that pays
    // everyone and never over what they expect to get for it
    let fsale = if gp_out { None } else if let Some((px, who)) = take.bid.clone().filter(|_| bids) { Some((px, true, Some(who))) } else {
        let (mut lo, mut hi) = (0.0, take.price.ceil());
        while hi - lo > 1.0 { let mid = ((lo + hi) / 2.0).floor(); if pays_at(s, &ph, liens, mid, false) >= -cash0 { hi = mid } else { lo = mid } }
        Some((round(min(take.price, hi)), false, None))
    };
    let loan_for = fsale.as_ref().filter(|f| matches!(f.2, Some(Taker::Firm(_)))).map(|f| super::closing::AcqLoan::new(s, p, &rec, f.0));
    let terms = match &fsale { Some((px, _, Some(Taker::Owner(id)))) => super::privatebuyers::terms(s, p, &rec, id, *px), _ => None };
    let gross = match &fsale { Some((px, _, _)) => *px, None => take.price };
    let net = net_of(s, &ph, gross, fsale.as_ref().is_none_or(|f| f.1));
    let due = sale::surrender_tax(s, &ph, net, &[], 0.0, 0.0);
    let (_, depr, rate) = sale::taxed_at(s, &ph, gross);
    let share = 1.0 - sale::partner_share(s, &ph);
    let (to_sponsor, to_vehicle, _) = super::playerexit::route_proceeds(s, Some(&ph), net - lien - break_fee - release);
    let to_borrower = to_sponsor + to_vehicle;
    s.cash = JsNum(s.cash.0 + to_borrower);
    if to_borrower >= 0.0 { log_books_deed(s, "sold", to_borrower, &pick, false); } else { log_books_deed(s, "debtSvc", -to_borrower, &pick, false); }
    let owed = due.tax();
    sale::pay_surrender_tax(s, due);
    let loan = ph.loan.val().cloned();
    let mezz = ph.mezz.as_ref().and_then(|m| m.val()).cloned();
    let lender_of = |l: &Loan| l.holder.clone().unwrap_or_else(|| super::quote::product_by_id(&l.product).map(|x| x.lender.to_string()).unwrap_or_default());
    let mortgagee: Option<String> = match (&loan, &mezz) {
        (Some(l), _) => Some(lender_of(l)),
        (None, Some(z)) => Some(z.holder.clone().unwrap_or_else(|| "Cordage Debt Partners".into())),
        _ => None,
    };
    if release > 0.0 { super::refi::let_go(s, &pick, release); }
    {
        let mut ex = Exit { bbl: pick.clone(), address: rec.address.clone(), boughtM: ph.boughtM, soldM: s.month, price: JsNum(gross), basis: ph.costBasis,
            gain: JsNum(gross - ph.costBasis.0), forced: Some(true), equityIn: None, equityOut: None, irr: None, planIrr: None, takenBy: None, takenCash: None, resold: None };
        deedexit::settle_deed_payables_at_exit(s, dv, p, snap, &pick);
        deedexit::close_deed_ledger(s, &mut ex);
        s.exits.push(ex);
    }
    if s.groundLeases.as_ref().is_some_and(|g| g.get(&pick).is_some()) { super::groundlease::transfer_off_book(s, &pick); }
    let dep = deedexit::deposits_on(s.holdings.get(&pick).unwrap());
    signing::move_deposit(s, &pick, -dep);
    s.lastTradeM.get_or_insert_with(JsMap::new).set(&pick, s.month);
    deedexit::leave_deed_cond(s, &pick);
    s.holdings.remove(&pick);
    if let Some(w) = s.workouts.as_mut() { w.remove(&pick); }
    let firm = super::privatecredit::firm_short(s);
    let cond = ph.condition.as_str();
    let mut fire_buyer: Option<String> = None;
    match fsale {
        Some((px, bid, winner)) => {
            let own_claim = if loan.is_some() { senior_bal + senior_pen } else { lien + break_fee };
            let claimed = if net > 0.0 { min(1.0, max(0.0, own_claim) / net) } else { 1.0 };
            let holds = mortgagee.clone().filter(|m| lien > 0.0 && !m.is_empty()).unwrap_or_else(|| CREDITORS.into());
            let reo = Reo { lender: holds, loan_basis: None, reserve: take.price, reo_loss: 0.0, share: Some(claimed),
                kept: Some(ReoSurplusKept { share: JsNum(share), gain: JsNum(due.gain), depr: JsNum(depr), rate: JsNum(rate) }) };
            fire_buyer = convey_foreclosed(s, p, &rec, px, bid, winner, &firm, pick_v, &reo, loan_for, terms);
            if bid && fire_buyer.is_none() { return false; }
        }
        None => comps::record_comp(s, &rec, gross, "the deal's investors", &firm, true, Some(cond), false, None),
    }
    super::playerexit::mark_sponsor(s, SponsorEventKind::Seized, &rec.address, 0.0);
    s.lois.retain(|l| l.bbl != pick);
    super::playerexit::note_taken(s, &pick, "creditors", cash0);
    credit::cover_cash_shortfall(s, dv, p, snap);
    let under = to_fixed(100.0 * (1.0 - gross / max(1.0, pick_v)), 0);
    let mortgagee_named = mortgagee.as_ref().filter(|m| !m.is_empty());
    let head = if gp_out {
        format!("Your creditors took your interest in {}. Investors removed you as manager and took the building at {} (appraisal less transfer costs, investors paid first). ", rec.address, money(gross))
    } else if let Some(b) = &fire_buyer {
        format!("The creditors took {} and sold it to {b} at {}, {}. ", rec.address, money(gross), if gross < pick_v { format!("{under}% under appraisal") } else { "at or above appraisal".into() })
    } else {
        format!("The creditors took {} by credit bid at {}{}: {}. If its resale brings more, the rest is yours. {} ", rec.address, money(gross),
            match mortgagee_named { Some(m) if lien > 0.0 => format!(" ({m} holds title)"), _ => String::new() },
            if gross < pick_v { format!("the debt owed, {under}% under appraisal") } else { "appraised value".into() },
            if let Some(low) = take.low { format!("They turned down the best bid, {}, as under two thirds of the appraisal.", money(low)) } else if bids { "Nobody bid.".into() } else { "The high bidder could not close.".to_string() })
    };
    let liens = if liens > 0.0 {
        format!("Loans of ${}M repaid, {} surplus to you. ", to_fixed((lien + release) / 1e6, 2), money(max(0.0, to_borrower)))
    } else {
        format!("You receive {} after sale costs{}. ", money(max(0.0, to_borrower)), if owed > 0.0 { format!(" and {} tax on the gain", money(owed)) } else { String::new() })
    };
    let tail = if s.cash.0 < 0.0 { "Cash still negative." } else { "Cash back to positive." };
    news(s, format!("{head}{liens}{tail}"));
    true
}
