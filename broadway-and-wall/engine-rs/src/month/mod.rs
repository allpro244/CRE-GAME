//! THE MONTH'S STEPS ON THE TYPED STATE (RUST_PORT_PLAN.md phase 3).
//!
//! Each step is a port of one function `tickMonthSteps` (sim.ts) calls, run
//! on the typed state (crate::state). A step is proved by replay
//! (test/rs-step.mjs): on real states, the TypeScript step and this one must
//! leave every value the same.
pub mod heldviews;
pub mod aptcap;
pub mod appr;
pub mod contractors;
pub mod cityjobs;
pub mod citygov;
pub mod planning;
pub mod splits;
pub mod brokercalls;
pub mod sale;
pub mod deedexit;
pub mod firmdeals;
pub mod quiet;
pub mod sales;
pub mod talklog;
pub mod takeover;
pub mod buy;
pub mod devdesk;
pub mod devmonth;
pub mod devlease;
pub mod devplan;
pub mod devfeas;
pub mod citygrowth;
pub mod orphans;
pub mod tenders;
pub mod groundbreak;
pub mod ownsites;
pub mod firmreview;
pub mod breakplans;
pub mod landclose;
pub mod founders;
pub mod deliveries;
pub mod econ;
pub mod economy;
pub mod bands;
pub mod capread;
pub mod propmarket;
pub mod inputs;
pub mod lots;
pub mod leasingmonth;
pub mod monthclose;
pub mod syndicate;
pub mod reputation;
pub mod fundraise;
pub mod fundlimits;
pub mod insolvency;
pub mod raise;
pub mod apprmonth;
pub mod cityappr;
pub mod groundlease;
pub mod blackswans;
pub mod firmrep;
pub mod stamps;
pub mod demand;
pub mod beliefs;
pub mod mind;
pub mod forecasts;
pub mod flats;
pub mod pricing;
pub mod fund;
pub mod winddown;
pub mod opening;
pub mod land;
pub mod value;
pub mod street;
pub mod trades;
pub mod lenders;
pub mod lenderfile;
pub mod creditnews;
pub mod bestloan;
pub mod quote;
pub mod ratecap;
pub mod liquid;
pub(crate) mod lendtape;
pub mod subject;
pub mod owners;
pub mod dealview;
pub mod holding;
pub mod notesmonth;
pub mod holdingsmonth;
pub mod sellyourloan;
pub mod earlylooks;
pub mod tapetalk;
pub mod reviewtape;
pub mod lanes;
pub mod households;
pub mod leasedesk;
pub mod credit;
pub mod loc;
pub mod loantest;
pub mod playerloans;
pub mod playerquote;
pub mod networth;
pub mod nwwhy;
pub mod standingorders;
pub mod balloon;
pub mod playerworkout;
pub mod facility;
pub mod poolquote;
pub mod privatecredit;
pub mod playernotes;
pub mod refi;
pub mod ledgerbook;
pub mod playerexit;
pub mod signing;
pub mod respond;
pub mod autolease;
pub mod appraise;
pub mod mark;
pub mod bidder;
pub mod firmbills;
pub mod package;
pub mod firmdebt;
pub mod paper;
pub mod team;
pub mod rivalbook;
pub mod firmend;
pub mod rivaldebt;
pub mod room;
pub mod life;
pub mod holderbooks;
pub mod holderfloor;
pub mod streetloans;
pub mod tenantmkt;
pub mod leasereads;
pub mod draws;
pub mod locctx;
pub mod streetmonth;
pub mod holdertax;
pub mod holderlife;
pub mod bidround;
pub mod seller;
pub mod stance;
pub mod negotiation;
pub mod firmops;
pub mod surveys;
pub mod portfolio;
pub mod listings;
pub mod holderevents;
pub mod heirfirm;
pub mod portfolios;
pub mod manage;
pub mod staff;
pub mod closingcost;
pub mod napkin;
pub mod privatebuyers;
pub mod devarm;
pub mod syndicators;
pub mod maturities;
pub mod payout;
pub mod stress;
pub mod deadfirm;
pub mod dealcash;
pub mod assetmgmt;
pub mod streetread;
pub mod claimjob;
mod clients;
pub mod closing;
pub mod position;
pub mod pows;
pub mod tape;
pub mod comps;
pub mod buying;
pub mod rivalsmonth;
pub mod rivaltests;
pub mod firmwinddown;
pub mod assembly;
pub mod transfer;
pub mod investors;
pub mod workout;
pub mod firmplans;
pub mod parts;
pub mod rent;
pub mod renovation;
pub mod market;
pub mod nation;
pub mod plans;
pub mod supply;
pub mod tables;
pub mod takeprivate;
pub mod talks;
pub mod deskcalls;
pub mod summary;
pub mod towngoals;
pub mod screens;
pub mod firmentry;
pub mod corporate;
pub mod runner;
pub mod auction;
pub mod takeovers;
pub mod offtape;
pub mod sellerread;
pub mod tenant;
pub mod why_econ;
pub mod why;

use crate::state::types::GameState;

/// planAll's product grid (rs-step.mjs PLAN_PRODUCTS): each key at its use, and the box asked as a shop.
const PLAN_PRODUCTS: [(&str, &str); 11] = [("pad", "retail"), ("strip", "retail"), ("neighborhood", "retail"), ("community", "retail"), ("power", "retail"),
    ("grocery", "retail"), ("flex", "industrial"), ("shallowbay", "industrial"), ("bulk", "industrial"), ("manufacturing", "industrial"), ("bulk", "retail")];

/// The steps ported so far, by their TypeScript names.
/// quotesAll's grid (test/rs-step.mjs asks the same)
const QUOTE_VALUES: [f64; 3] = [2.5e6, 1.2e7, 6e7];
const QUOTE_YIELDS: [f64; 5] = [0.0, -0.02, 0.045, 0.08, 0.12];
pub const STEPS: &[&str] = &[];

/// Runs one ported step on `s`: None if `name` is not ported, else what the
/// step returns, as JSON (None for a step that returns nothing).
pub fn run_step(name: &str, s: &mut GameState) -> Option<Option<String>> {
    // a step with arguments: its name, \u{2}, then its arguments as JSON (test/rs-step.mjs ARGS)
    if let Some((n, a)) = name.split_once('\u{2}') { return run_step_args(n, a, s); }
    let ret = |v: &dyn erased::Ser| Some(Some(v.json()));
    match name {
        "settleSupplyDeliveries" => return ret(&supply::settle_supply_deliveries(s)),
        "reconcileSupplyQueue" => supply::reconcile_supply_queue(s),
        "clawbackSlippedDeliveries" => supply::clawback_slipped_deliveries(s),
        "fundJobs" => cityjobs::fund_jobs(s),
        "takePrivateQuoteAll" => return lots::with_parcels(|p| {
            let snap = std::cell::RefCell::new(lots::TownSnap::new(s, p));
            let mk = land::market_of(&s.econ);
            let lp = value::LandPx::new(&s.econ, mk.as_ref());
            let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
            let out: Vec<serde_json::Value> = s.rivals.iter().map(|r| {
                let q = takeprivate::take_private_quote(s, &lp, &recs, mk.as_ref(), r);
                let sit = match q.situation { takeprivate::Situation::Distressed => "distressed", takeprivate::Situation::Strained => "strained", takeprivate::Situation::Healthy => "healthy" };
                serde_json::json!([if q.available { 1 } else { 0 }, sit, q.situation_why, q.deeds, crate::state::JsNum(q.gross), crate::state::JsNum(q.debt), crate::state::JsNum(q.cash), crate::state::JsNum(q.nav), crate::state::JsNum(q.keep), crate::state::JsNum(q.ask)])
            }).collect();
            ret(&out)
        }),
        "firmEntryPitchAll" => { let p = firmentry::firm_entry_pitch(s); return ret(&[p.leverage, p.product, p.thin, p.pitch, p.traded, p.firms, p.slots, if p.distress { 1.0 } else { 0.0 }].map(crate::state::JsNum)); }
        "tickTalks" => lots::with_parcels(|p| talks::tick_talks(s, p)),
        "tickCorporate" => lots::with_parcels(|p| corporate::tick_corporate(s, p)),
        "tickAuction" => lots::with_parcels(|p| auction::tick_auction(s, p)),
        "tickRivalTakeovers" => lots::with_parcels(|p| takeovers::tick_rival_takeovers(s, p)),
        "maybeLandFund" => lots::with_parcels(|p| firmentry::maybe_land_fund(s, p)),
        "tickForeignMoney" => firmentry::tick_foreign_money(s),
        "maybeNewFirm" => lots::with_parcels(|p| firmentry::maybe_new_firm(s, p)),
        "maybeSuccessorFunds" => lots::with_parcels(|p| firmentry::maybe_successor_funds(s, p)),
        "tickTakePrivateApproach" => lots::with_parcels(|p| takeprivate::tick_take_private_approach(s, p)),
        "tickCityGov" => citygov::tick_city_gov(s),
        "tickPlanning" => planning::tick_planning(s),
        // actions.ts tickBrokerCalls, over the table's lots in its order (test/rs-step.mjs tickBrokerCalls)
        "tickSales" => lots::with_parcels(|p| sales::tick_sales(s, p)),
        "tickBrokerCalls" => lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let bbls = lots::town_lots(p);
            brokercalls::tick_broker_calls(s, p, &mut snap, &bbls);
        }),
        // not a step: value.ts worthTheCall on every 17th lot at 0.95, 1.05 and 1.3 times its street value (test/rs-step.mjs worthCallAll)
        "worthCallAll" => return lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let keys: Vec<String> = p.keys().map(String::from).collect();
            let mk = land::market_of(&s.econ);
            let lp = value::LandPx::new(&s.econ, mk.as_ref());
            let mut out: Vec<f64> = Vec::new();
            for (i, b) in keys.iter().enumerate() {
                if i % 17 != 3 { continue; }
                let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) else { out.push(-2.0); continue };
                let v = value::asset_value(&lp, &rec, &s.econ, flats::grade_of(s, &rec), None);
                for k in [0.95, 1.05, 1.3] { out.push(if brokercalls::worth_the_call(s, p, &mut snap, &rec, b, v * k, v) { 1.0 } else { 0.0 }); }
            }
            ret(&out.into_iter().map(crate::state::JsNum).collect::<Vec<_>>())
        }),
        // not a step: what a sale of each of your deeds nets at three prices (actions.ts saleProceedsToSeller, sellerCashAtClose,
        // saleClosesIntoExchange, exchangeMinPrice; test/rs-step.mjs saleProceedsAll)
        "saleProceedsAll" => return lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let mut dv = streetmonth::DeskViews::new(p);
            let keys: Vec<String> = s.holdings.keys().map(String::from).collect();
            let mut out: Vec<f64> = Vec::new();
            for b in &keys {
                let h = s.holdings.get(b).unwrap().clone();
                for k in [0.3, 1.0, 1.6] {
                    let px = crate::jsnum::round(crate::jsnum::max(1e5, h.costBasis.0) * k);
                    let x = sale::sale_proceeds_to_seller(s, &mut dv, p, &mut snap, &h, px);
                    out.extend([x.net, x.gain, x.tax, x.kick, x.break_fee, x.release, x.loan_payoff, x.to_seller, x.partner, x.investors, x.forgiven,
                        if sale::sale_closes_into_exchange(s, &h, x.tax) { 1.0 } else { 0.0 }, sale::exchange_min_price(s, &h, px),
                        sale::seller_cash_at_close(s, &mut dv, p, &mut snap, &h, px)]);
                }
            }
            ret(&out.into_iter().map(crate::state::JsNum).collect::<Vec<_>>())
        }),
        // not a step: what a firm reads when it answers a seller (firmdeals.rs; test/rs-step.mjs firmReadsAll)
        "firmReadsAll" => return lots::with_parcels(|p| {
            use firmdeals::*;
            let mut snap0 = lots::TownSnap::new(s, p);
            let mut lis: Vec<(String, f64)> = s.listings.iter().enumerate().filter(|(i, _)| i % 4 == 1).map(|(_, l)| (l.bbl.clone(), l.ask.0)).collect();
            lis.extend(s.holdings.0.iter().enumerate().filter(|(i, _)| i % 3 == 0).map(|(_, (_, h))| (h.bbl.clone(), h.costBasis.0)));
            // each building's view at the market's appraisal, read first (the player's deed is read mutably)
            let mut views: Vec<Option<dealview::DealView>> = Vec::new();
            for (b, _) in &lis {
                let rec = lots::resolve_rec(p, s, &mut snap0, b);
                views.push(rec.and_then(|rec| default_view(s, p, &rec, false)));
            }
            let snap = std::cell::RefCell::new(snap0);
            let m = land::market_of(&s.econ);
            let lp = value::LandPx::new(&s.econ, m.as_ref());
            let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
            let mut nums: Vec<f64> = vec![market_appetite(s)];
            let mut whos: Vec<String> = vec!["player".into()];
            if let Some(br) = s.buyerRecord.as_ref() { whos.extend(br.keys().take(4).map(String::from)); }
            for w in &whos { let (c, z) = concession_read(s, w); nums.extend([c.unwrap_or(-1.0), z]); }
            let classes = tape_classes(s, p, &mut snap.borrow_mut());
            let live: Vec<&crate::state::types::Rival> = s.rivals.iter().filter(|r| r.failedM.is_none()).take(6).collect();
            for r in live {
                nums.extend([chase_ends(s, r, s.month.0), chase_ends(s, r, s.month.0 - 7.0), forgone_of(s, r).unwrap_or(-1.0)]);
                for (j, (b, ask)) in lis.iter().enumerate() {
                    let Some(rec) = recs(b) else { nums.push(-2.0); continue };
                    let lot = m.as_ref().and_then(|mk| firmplans::lot_of(s, &rec, mk));
                    let lim = limit_today(s, &lp, &recs, r, &rec, views[j].as_ref(), lot.as_ref());
                    nums.extend([class_hazard(s, &classes, rec.class.as_str()), lim.0, lim.1, walk_today(s, &lp, &recs, r, &rec, b, lim, *ask, false)]);
                }
            }
            ret(&nums.into_iter().map(crate::state::JsNum).collect::<Vec<_>>())
        }),
        // not a step: the loan a desk writes you on a purchase (buy.rs buy_quote; test/rs-step.mjs buyQuoteAll)
        "buyQuoteAll" => return lots::with_parcels(|p| {
            let (mut nums, mut words): (Vec<f64>, Vec<String>) = (Vec::new(), Vec::new());
            let mut bs: Vec<(String, f64)> = s.listings.iter().take(8).map(|l| (l.bbl.clone(), l.ask.0)).collect();
            bs.extend(s.holdings.0.iter().take(3).map(|(_, h)| (h.bbl.clone(), h.costBasis.0)));
            bs.push(("9999999999".into(), 1e6));
            let mut ids: Vec<&'static str> = vec!["cash"];
            ids.extend(quote::products().map(|p| p.id));
            for (b, ask) in &bs { for id in &ids { for (lev, k) in [(1.0, 1.0), (0.5, 1.33), (1.0, 25.0)] {
                let q = buy::buy_quote(s, p, b, crate::jsnum::round(ask * k), id, lev);
                nums.extend([q.principal, q.rate_pct, q.sheet_pct.unwrap_or(-1.0), q.equity, q.deposits, q.cap_premium, q.points_fee, q.ltv_cap, q.uw_dscr, q.appraised,
                    q.uw_basis, q.overpay, q.all_in_pct, q.uw_noi, q.model_bound as u8 as f64, q.req_dscr, q.stab_value, q.stab_noi]);
                words.extend([q.bind.to_string(), q.sheet_why.unwrap_or("-".into()), q.advance_why.unwrap_or("-".into()), q.guarantor_why.unwrap_or("-".into())]);
            } } }
            ret(&(nums.into_iter().map(crate::state::JsNum).collect::<Vec<_>>(), words))
        }),
        // not a step: a half-built job taken over with its site, then a holder's and a firm's record of you
        // (takeover.rs; test/rs-step.mjs takeoverAll)
        "takeoverAll" => return lots::with_parcels(|p| {
            let mut out: Vec<f64> = Vec::new();
            let lis: Vec<(String, crate::state::types::ListingHalfBuilt)> = s.listings.iter().filter_map(|l| l.halfBuilt.clone().map(|h| (l.bbl.clone(), h))).collect();
            for (b, half) in &lis {
                let (cost, bid) = takeover::takeover_price(s, b, half.sf.0, half.costToComplete.0, half.gcBid.map(|v| v.0));
                out.extend([takeover::takeover_equity_need(s, p, b, half), cost, bid.map_or(-1.0, |x| x.2)]);
                takeover::takeover_development(s, p, b, half);
                takeover::takeover_development(s, p, b, half);
            }
            let hs: Vec<String> = s.holdings.keys().take(4).map(String::from).collect();
            for b in &hs { takeover::credit_holder(s, &format!("own:{b}")); }
            let rs: Vec<String> = s.rivals.iter().take(4).map(|r| r.id.clone()).collect();
            for id in &rs { let t = takeover::tie(s, id); t.deals.0 += 1.0; out.push(t.deals.0); }
            ret(&out.into_iter().map(crate::state::JsNum).collect::<Vec<_>>())
        }),
        // not a step: the pieces your purchase reads (buy.rs; test/rs-step.mjs buyPiecesAll)
        "buyPiecesAll" => return lots::with_parcels(|p| {
            let (mut nums, mut words): (Vec<f64>, Vec<String>) = (Vec::new(), Vec::new());
            let mut bs: Vec<String> = s.listings.iter().map(|l| l.bbl.clone()).collect();
            bs.extend(s.approaches.keys().map(String::from));
            bs.extend(p.keys().enumerate().filter(|(i, _)| i % 29 == 5).map(|(_, b)| b.to_string()));
            for b in &bs {
                nums.push(buy::incoming_deposits(s, b));
                let mut snap = lots::TownSnap::new(s, p);
                words.push(lots::resolve_rec(p, s, &mut snap, b).map_or("-".to_string(), |rec| buy::conveyed_grade(s, &rec, b).to_string()));
            }
            nums.push(bs.first().map_or(0.0, |b| buy::fund_split_of(s, p, b, 1e6)));
            for eq in [0.0, 1e6, 3e7] { for sp in [0.0, 0.4, 1.0] {
                let c = buy::split_cheques(s, eq, sp, 5e6);
                nums.extend([c.fund_part, c.from_fund_cash, c.fund_call, c.sponsor_part, c.fund_short as u8 as f64, c.sponsor_short as u8 as f64, c.entitled]);
            } }
            let rk = s.raises.as_ref().and_then(|m| m.keys().next().map(String::from));
            nums.extend([buy::held_by_raises(s, None), buy::held_by_raises(s, rk.as_deref())]);
            words.extend([buy::describe_firm(s, true), buy::describe_firm(s, false)]);
            let hs: Vec<(f64, String)> = s.holdings.0.iter().take(3).map(|(_, h)| (h.costBasis.0, h.condition.as_str().to_string())).collect();
            for (cb, cond) in &hs { for pr in quote::products() {
                let r = buy::player_rate(s, &pr, 6.0 + cb % 3.0, cb * 0.6, *cb, cb * 0.06, Some(cond.as_str()).into(), Some("office"), None, None, None, None, None);
                nums.extend([r.0, r.1, buy::all_in_cost_pct(s, &pr, r.0, 0.0, 0.0, None)]);
            } }
            let lis: Vec<String> = s.listings.iter().take(6).map(|l| l.bbl.clone()).collect();
            for b in &lis {
                buy::credit_broker_fee(s, b);
                let a = buy::record_allocation(s, b, "x", 1e7, 0.3, 0.8);
                let c = buy::record_allocation(s, b, "x", 1e7, 0.9, 0.8);
                nums.extend([a as u8 as f64, c as u8 as f64]);
            }
            ret(&(nums.into_iter().map(crate::state::JsNum).collect::<Vec<_>>(), words))
        }),
        // not a step: the quiet listing's offer on each of your deeds on sale, from a room of the first five living
        // firms (sales.rs quiet_offer; test/rs-step.mjs quietOfferAll)
        "quietOfferAll" => return lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let m = land::market_of(&s.econ);
            let lp = value::LandPx::new(&s.econ, m.as_ref());
            let classes = firmdeals::tape_classes(s, p, &mut snap);
            let live: Vec<usize> = (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none()).take(5).collect();
            let mut nums: Vec<f64> = Vec::new();
            let keys: Vec<String> = s.holdings.keys().map(String::from).collect();
            for b in &keys {
                let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
                let h = s.holdings.get(b).unwrap();
                let Some(sale) = h.sale.as_ref() else { continue };
                let room: Vec<sales::StreetBid> = live.iter().enumerate().map(|(i, &ri)| {
                    let walk = crate::jsnum::round(h.costBasis.0 * (0.7 + 0.15 * i as f64) / 1000.0) * 1000.0;
                    sales::StreetBid { ri, bid: walk * 0.94, walk, w: 0.5, afford: walk * 1.1, plan: None }
                }).collect();
                let q = sales::quiet_offer(s, &lp, &classes, &rec, sale, &room);
                nums.extend(match &q {
                    None => [-1.0, 0.0, 0.0, 0.0, 0.0, -1.0, 0.0],
                    Some(q) => [q.top.ri as f64, q.price, q.open, q.t0, q.rivals, q.cover.as_ref().map_or(-1.0, |c| c.ri as f64), q.cover.as_ref().map_or(0.0, |c| c.bid)],
                });
            }
            ret(&nums.into_iter().map(crate::state::JsNum).collect::<Vec<_>>())
        }),
        // not a step: who rings about each of your deeds, and why, at a twentieth of its mark and at the mark
        // (sales.rs unsolicited_bidder; test/rs-step.mjs unsolicitedAll)
        "unsolicitedAll" => return lots::with_parcels(|p| {
            let keys: Vec<String> = s.holdings.keys().map(String::from).collect();
            let mut nums: Vec<f64> = Vec::new();
            for b in &keys {
                let mut snap = lots::TownSnap::new(s, p);
                let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) else { nums.push(-2.0); continue };
                let h = s.holdings.get(b).unwrap().clone();
                let v = { let mut dv = streetmonth::DeskViews::new(p); credit::owned_holding_value(s, &mut dv, p, &mut snap, &h) };
                for k in [0.05, 1.0] {
                    let c = sales::unsolicited_bidder(s, p, &mut snap, &rec, b, v * k);
                    nums.extend(match c { Some(c) => [c.ri as f64, c.mult.unwrap_or(-1.0), c.why.encode_utf16().count() as f64], None => [-1.0, 0.0, 0.0] });
                }
            }
            ret(&nums.into_iter().map(crate::state::JsNum).collect::<Vec<_>>())
        }),
        // not a step: the holdout on each of your deeds (sales.rs; test/rs-step.mjs holdoutAll)
        "holdoutAll" => return lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let keys: Vec<String> = s.holdings.keys().map(String::from).collect();
            let mut nums: Vec<f64> = Vec::new();
            for b in &keys {
                let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) else { nums.push(-2.0); continue };
                let skip = s.holdings.get(b).and_then(|h| h.holdoutRung.clone()).unwrap_or_default();
                let a = sales::holdout_assembler(s, p, &mut snap, &rec, b, &skip);
                nums.extend([a.map_or(-1.0, |x| x.0 as f64), a.map_or(0.0, |x| x.1), a.map_or(0.0, |x| x.2)]);
                let nb = sales::neighbours(b);
                for ri in 0..s.rivals.len() {
                    if s.rivals[ri].failedM.is_some() || !s.rivals[ri].bbls.iter().any(|x| nb.contains(x)) { continue; }
                    nums.push(sales::assemblage_gain(s, p, &mut snap, ri, &rec));
                }
            }
            ret(&nums.into_iter().map(crate::state::JsNum).collect::<Vec<_>>())
        }),
        // not a step: a firm's move on its line on a grid off each living firm's cash (quiet.rs; test/rs-step.mjs firmMoveAll)
        "firmMoveAll" => {
            let mut nums: Vec<f64> = Vec::new();
            let t = s.month.0;
            for r in s.rivals.iter().filter(|x| x.failedM.is_none()).take(6) {
                let w = crate::jsnum::max(1e4, r.cash.0.abs()) % 7e6 + 1e5;
                for (t0, tb, te) in [(t, t + 6.0, t + 6.0), (t - 3.0, t + 2.0, t + 9.0), (t - 1.0, t - 1.0, t)] {
                    let bk = quiet::firm_book(w, w * 0.9, w * 0.7, t0, tb, te, 0.05, Some(w * 0.98), Some(if t0 % 2.0 != 0.0 { 2.0 } else { 0.0 }), false, None);
                    for a in [None, Some(w * 0.8), Some(w * 1.1), Some(w * 2.0)] {
                        for sb in [None, Some(w * 0.75)] {
                            for rv in [None, Some((w * 0.85, w * 0.95))] {
                                match quiet::firm_move(&bk, t, a, sb, te, rv) {
                                    quiet::FirmMove::Offer { price, accept } => nums.extend([price, if accept { 1.0 } else { 0.0 }]),
                                    quiet::FirmMove::Walk(_) => nums.extend([-1.0, 0.0]),
                                }
                            }
                        }
                    }
                }
            }
            return ret(&nums.into_iter().map(crate::state::JsNum).collect::<Vec<_>>());
        }
        // a firm's quiet sales (quiet.rs; test/rs-step.mjs quietSalesAll)
        "quietSalesAll" => return lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let mut memo = firmend::StreetMemo::new();
            let live: Vec<usize> = (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none()).collect();
            let mut nums: Vec<f64> = Vec::new();
            for &ri in live.iter().take(6) {
                let hold_years = mind::mind_of(s, &s.rivals[ri]).holdYears.val().map(|v| v.0);
                let bs: Vec<String> = s.rivals[ri].bbls.iter().take(4).cloned().collect();
                for b in &bs { if let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) { nums.push(if quiet::seller_event(s, p, ri, hold_years, &rec, b) { 1.0 } else { 0.0 }); } }
            }
            for (i, &sel) in live.iter().take(6).enumerate() {
                let buyer = live[(i + 1) % live.len()];
                let b = s.rivals[sel].bbls.iter().find(|x| p.get(x).is_some_and(|r| r.class != crate::state::types::AssetClass::Land && r.bldgArea.0 > 0.0) && !s.listings.iter().any(|l| &l.bbl == *x)).cloned();
                let Some(b) = b else { continue };
                let Some(rec) = lots::resolve_rec(p, s, &mut snap, &b) else { continue };
                if buyer == sel { continue; }
                let v = if i == 5 { 1500.0 } else { rec.bldgArea.0 * [150.0, 20.0, 210.0, 30.0, 270.0][i] };
                let afford = v * if i % 2 == 1 { 2.0 } else { 0.9 };
                let mx = v * if i % 3 == 1 { 1.3 } else { 1.05 };
                let q = quiet::open_quiet(s, p, sel, &rec, &b, v * 0.9, v * 1.1, s.month.0 + if i == 5 { 9.0 } else { (i % 3) as f64 }, (buyer, mx, Some(afford)), "fund-life", None, &mut memo);
                match q {
                    quiet::Quiet::Sold { buyer: bi, price } => { nums.extend([1.0, price, bi as f64]); quiet::quiet_sold_news(s, p, &mut snap, sel, &rec, bi); }
                    quiet::Quiet::Open => nums.extend([2.0, 0.0, -1.0]),
                    quiet::Quiet::Fell => nums.extend([3.0, 0.0, -1.0]),
                }
            }
            for (i, &sel) in live.iter().take(3).enumerate() {
                let Some(b) = s.rivals[sel].bbls.get(1).cloned() else { continue };
                if !s.listings.iter().any(|l| l.bbl == b) { quiet::list_voluntary(s, sel, &b, 1e6 + i as f64, 1.2e6 + i as f64, if i == 0 { Some(7.0) } else { None }); }
            }
            let talks = quiet::quiet_talk_bbls(s);
            ret(&(nums.into_iter().map(crate::state::JsNum).collect::<Vec<_>>(), talks))
        }),
        // a deed leaving the book, each of yours in turn (deedexit.rs; test/rs-step.mjs deedExitAll)
        "deedExitAll" => return lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let mut dv = streetmonth::DeskViews::new(p);
            let keys: Vec<String> = s.holdings.keys().map(String::from).collect();
            let mut out: Vec<f64> = Vec::new();
            for (i, b) in keys.iter().enumerate() {
                if i % 3 == 2 { deedexit::pool_deed_ledger(s, b); }
                deedexit::settle_deed_payables_at_exit(s, &mut dv, p, &mut snap, b);
                let h = s.holdings.get(b).unwrap().clone();
                let mut ex = crate::state::types::Exit { bbl: b.clone(), address: "x".into(), boughtM: h.boughtM, soldM: s.month, price: h.costBasis, basis: h.costBasis,
                    gain: crate::state::JsNum(0.0), forced: None, equityIn: None, equityOut: None, irr: None, planIrr: None, takenBy: None, takenCash: None, resold: None };
                deedexit::close_deed_ledger(s, &mut ex);
                s.exits.push(ex);
                deedexit::leave_deed_cond(s, b);
                out.push(deedexit::deposits_on(&h));
            }
            ret(&out.into_iter().map(crate::state::JsNum).collect::<Vec<_>>())
        }),
        // lotsplit.ts tickSplits: what it added to the BBL list, then every piece's record in the table after it
        // (test/rs-step.mjs tickSplits; the harness loads the table again after each replay)
        "tickSplits" => {
            let added = splits::tick_splits(s);
            let pieces: Vec<String> = s.splits.iter().flatten().flat_map(|sp| sp.pieces.iter().map(|p| p.bbl.clone())).collect();
            let recs: Vec<(String, Option<crate::state::types::ParcelRecord>)> = lots::with_parcels(|p| pieces.into_iter().map(|b| { let r = p.get(&b).cloned(); (b, r) }).collect());
            return ret(&(added, recs));
        }
        "tickDevelopments" => devmonth::tick_developments(s),
        "tickPrograms" => devmonth::tick_programs(s),
        "tickAutoReplace" => devmonth::tick_auto_replace(s),
        "finishRenovations" => devmonth::finish_renovations(s),
        "orphanToTape" => orphans::orphan_to_tape(s),
        "strikeExpectedTenders" => tenders::strike_expected_tenders(s),
        "reconcileContracts" => { tenders::reconcile_contracts(s); lots::with_parcels(|p| sales::withdraw_offers(s, p)); }
        "rescueOrphan" => orphans::rescue_orphan(s),
        // rivals.ts reviewOwnSites for every living firm, in the roster's order (as tickRivals calls it)
        // dev.ts tickCityGrowth: the month's development and the city's growth, whole
        "tickCityGrowth" => lots::with_parcels(|p| { let adj = crate::state::ADJACENCY.with(|a| a.borrow().clone()); citygrowth::tick_city_growth(s, p, adj.as_deref()); }),
        // devTeam.ts tickDevTeams: each building firm's team, sized in January and for a firm with none
        "tickDevTeams" => lots::with_parcels(|p| citygrowth::tick_dev_teams(s, p)),
        // tickCityGrowth's deliveries: every job whose month has come opens (rivals.ts jobDelivered, dev.ts settleMerchant)
        "tickDeliveries" => lots::with_parcels(|p| deliveries::tick_deliveries(s, p)),
        // dev.ts publicOpenings then tickBuilders (tickCityGrowth's builders: the openings, the founders, the January wind-up)
        "tickBuildersAll" => lots::with_parcels(|p| { founders::public_openings(s, p); founders::tick_builders(s, p, None); }),
        // dev.ts breakCommittedPlans: the plans on file whose start month has come start, close or walk
        "breakCommittedPlans" => lots::with_parcels(|p| { let adj = crate::state::ADJACENCY.with(|a| a.borrow().clone()); breakplans::break_committed_plans(s, p, adj.as_deref()); }),
        // dev.ts firmDevReviews (tickCityGrowth's reviews): every living firm with a team prices its sites and commits
        "firmDevReviews" => lots::with_parcels(|p| {
            let keys: Vec<String> = p.keys().map(String::from).collect();
            let adj = crate::state::ADJACENCY.with(|a| a.borrow().clone());
            firmreview::firm_dev_reviews(s, p, &keys, adj.as_deref());
        }),
        "reviewOwnSitesAll" => lots::with_parcels(|p| { for ri in 0..s.rivals.len() { if s.rivals[ri].failedM.is_none() { ownsites::review_own_sites(s, p, ri); } } }),
        // dev.ts ownerRedevelopment for the first six building firms on every 41st standing building: the use, the hurdle
        // and the plan's numbers (a step: the hurdle's first read of the month writes the equity stretch)
        "ownerRedevAll" => return lots::with_parcels(|p| {
            let keys: Vec<String> = p.keys().map(String::from).collect();
            let firms: Vec<usize> = (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none() && mind::mind_of(s, &s.rivals[i]).build != crate::state::types::BuildMode::None).take(6).collect();
            let mut out: Vec<f64> = Vec::new();
            for ri in firms {
                for (i, b) in keys.iter().enumerate() {
                    if i % 41 != 7 { continue; }
                    let mut snap = lots::TownSnap::new(s, p);
                    let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
                    if rec.class == crate::state::types::AssetClass::Land { continue; }
                    match groundbreak::owner_redevelopment(s, p, ri, b, &rec) {
                        None => out.push(-9.0),
                        Some((u, plan, h)) => { out.push(appr::BUILT_CLASSES.iter().position(|c| *c == u).unwrap() as f64); out.push(h); out.extend(plan.numbers()); }
                    }
                }
            }
            ret(&out.into_iter().map(crate::state::JsNum).collect::<Vec<_>>())
        }),
        // not a month step: rivals.ts breakGround for the first building firms on the first free vacant lots and one
        // standing building (a teardown), each on its desk plan (rs-step.mjs breakGroundAll)
        "breakGroundAll" => lots::with_parcels(|p| {
            let free = |s: &crate::state::types::GameState, b: &str| s.holdings.get(b).is_none() && !crate::state::firm_of(&s.rivals, b).is_some()
                && !s.cityJobs.iter().flatten().any(|j| j.bbl == b) && s.developments.get(b).is_none();
            let mut sites: Vec<(String, bool)> = Vec::new();
            let (mut land, mut built) = (0, 0);
            for (b, r) in p.0.iter() {
                if !(r.lotArea.0 > 4000.0) || !free(s, b) { continue; }
                if r.class == crate::state::types::AssetClass::Land { if land < 3 { sites.push((b.clone(), false)); land += 1; } } else if built < 1 { sites.push((b.clone(), true)); built += 1; }
            }
            let builders: Vec<usize> = (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none() && mind::mind_of(s, &s.rivals[i]).build != crate::state::types::BuildMode::None).collect();
            for (k, (b, redev)) in sites.iter().enumerate() {
                let Some(&ri) = builders.get(k) else { break };
                let mut snap = lots::TownSnap::new(s, p);
                let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
                let ask = devplan::Ask { by: None, use_: "office".into(), floors: 4.0, coverage: 0.6, cost_mult: None, bts: None, land_basis: None, lead_m: 0.0, ltc_wanted: None, product: None, spec: 0.5, grades: None, mix: None, shell: false, player: None };
                let Some(plan) = devplan::plan_development(s, p, b, &ask) else { continue };
                groundbreak::break_ground(s, p, ri, b, &rec, "office", &plan, *redev, false, None);
            }
        }),
        "tickConstructionLeasing" => devlease::tick_construction_leasing(s),
        "tickBuildToSuit" => devplan::tick_build_to_suit(s),
        "refreshDevelopmentFeasibility" => devfeas::refresh_development_feasibility(s),
        "refreshLandQueue" => devfeas::refresh_land_queue(s),
        // not a step: plans.ts devScheme (the lot alone) for every building firm on every 23rd lot (rs-step.mjs devSchemeAll)
        "devSchemeAll" => return lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let Some(mk) = land::market_of(&s.econ) else { return ret(&Vec::<f64>::new()) };
            let keys: Vec<String> = p.keys().map(String::from).collect();
            let mut out: Vec<f64> = Vec::new();
            for r in s.rivals.iter().filter(|r| r.failedM.is_none()) {
                for (i, b) in keys.iter().enumerate() {
                    if i % 23 != 5 { continue; }
                    let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
                    match citygrowth::dev_scheme(s, r, &rec, &mk, None) {
                        None => out.push(-9.0),
                        Some(d) => out.extend([d.on.site, d.on.start, d.on.margin, d.on.years, appr::BUILT_CLASSES.iter().position(|c| *c == d.on.use_).map_or(-1.0, |x| x as f64),
                            d.on.gsf, d.on.noi, d.on.let_m, d.on.non_land, d.floors, d.product.map_or(-1.0, |x| x as f64), d.winner.map_or(-1.0, |x| x as f64)]),
                    }
                }
            }
            let adj = crate::state::ADJACENCY.with(|a| a.borrow().clone());
            let map = citygrowth::Map { p, adj: adj.as_deref() };
            for r in s.rivals.iter().filter(|r| r.failedM.is_none()) {
                for (i, b) in keys.iter().enumerate() {
                    if i % 7 != 2 || p.get(b).map_or(true, |x| x.class != crate::state::types::AssetClass::Land) { continue; }
                    let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
                    match citygrowth::dev_scheme(s, r, &rec, &mk, Some(&map)) {
                        None => out.push(-9.0),
                        Some(d) => {
                            out.extend([d.on.site, d.on.start, d.on.margin, appr::BUILT_CLASSES.iter().position(|c| *c == d.on.use_).map_or(-1.0, |x| x as f64), d.on.gsf, d.floors, d.kids.len() as f64]);
                            for (kb, price, surplus) in &d.kids { out.extend([keys.iter().position(|x| x == kb).map_or(-1.0, |x| x as f64), *price, *surplus]); }
                        }
                    }
                }
            }
            ret(&out.into_iter().map(crate::state::JsNum).collect::<Vec<_>>())
        }),
        // not a step's whole: dev.ts canvass for every living firm, at a few door counts (it moves each firm's cursor)
        "canvassAll" => return lots::with_parcels(|p| {
            let keys: Vec<String> = p.keys().map(String::from).collect();
            let mut out: Vec<Vec<String>> = Vec::new();
            for ri in 0..s.rivals.len() {
                if s.rivals[ri].failedM.is_some() { continue; }
                for n in [3.0, 17.0, 0.0] { out.push(citygrowth::canvass(s, p, &keys, ri, n)); }
            }
            ret(&out)
        }),
        "tickCrews" => { let n = lots::with_parcels(|p| p.0.len()); citygrowth::tick_crews(s, n) }
        "tickCityExits" => lots::with_parcels(|p| { let keys = lots::town_lots(p);
            citygrowth::tick_industrial_exit(s, p, &keys); citygrowth::tick_surplus_exit(s, p, &keys); citygrowth::retire_off_map_surplus(s, p, &keys); }),
        // not a step: the desk's plan (dev.ts planDevelopment) and underwriting on a grid of lots, uses and heights, with and
        // without a build-to-suit (devplan.rs); the lots are the first of each kind on the table (rs-step.mjs PLAN_LOTS)
        "planAll" => return lots::with_parcels(|p| {
            let mut out: Vec<f64> = Vec::new();
            let lots_: Vec<String> = { let mut v: Vec<String> = Vec::new(); let (mut land, mut built) = (0, 0);
                for (b, r) in p.0.iter() { if !(r.lotArea.0 > 4000.0) { continue; }
                    if r.class == crate::state::types::AssetClass::Land { if land < 6 { v.push(b.clone()); land += 1; } } else if built < 4 { v.push(b.clone()); built += 1; } }
                v };
            for b in &lots_ {
                for u in ["office", "multifamily", "retail", "industrial"] {
                    for fl in [3.0, 12.0] {
                        let ask = devplan::Ask { by: None, use_: u.into(), floors: fl, coverage: 0.6, cost_mult: None, bts: None, land_basis: None, lead_m: 0.0, ltc_wanted: None, product: None, spec: 0.5, grades: None, mix: None, shell: false, player: None };
                        match devplan::plan_development(s, p, b, &ask) { None => out.push(-9.0), Some(x) => { out.extend(x.numbers()); out.extend(x.bid.as_ref().map_or([-1.0, -1.0], |b| [b.0, b.2])); } }
                        match devplan::underwrite_development(s, p, b, u, fl, 0.62, None, 0.0, None, 0.5, None, None) {
                            None => out.push(-9.0),
                            Some(w) => { out.extend(w.plan.numbers()); out.extend([w.clears as u8 as f64, w.financeable as u8 as f64, w.appetite]); }
                        }
                    }
                }
                for (credit, rent) in [(2.0, 45.0), (1.0, 20.0)] {
                    let bts = crate::land::Bts { use_: 0, credit, sf: 20000.0, rent_psf: rent, term_m: 240.0, ti_psf: 50.0 };
                    let ask = devplan::Ask { by: None, use_: "office".into(), floors: 6.0, coverage: 0.6, cost_mult: None, bts: Some(bts), land_basis: Some(1e6), lead_m: 0.0, ltc_wanted: Some(0.5), product: None, spec: 0.5, grades: None, mix: None, shell: false, player: None };
                    match devplan::plan_development(s, p, b, &ask) { None => out.push(-9.0), Some(x) => out.extend(x.numbers()) }
                }
            }
            // the build tiers (value.ts BUILD_TIERS) at a wanted leverage, on the first three lots
            for b in lots_.iter().take(3) {
                for u in ["office", "multifamily", "industrial"] {
                    for spec in [0.15, 0.75, 0.95] {
                        let ask = devplan::Ask { by: None, use_: u.into(), floors: 6.0, coverage: 0.6, cost_mult: None, bts: None, land_basis: None, lead_m: 0.0, ltc_wanted: Some(0.6), product: None, spec, grades: None, mix: None, shell: false, player: None };
                        match devplan::plan_development(s, p, b, &ask) { None => out.push(-9.0), Some(x) => out.extend(x.numbers()) }
                        match devplan::underwrite_development(s, p, b, u, 6.0, 0.62, None, 0.0, None, spec, Some(0.6), None) {
                            None => out.push(-9.0),
                            Some(w) => { out.extend(w.plan.numbers()); out.extend([w.clears as u8 as f64, w.financeable as u8 as f64, w.appetite]); }
                        }
                    }
                }
            }
            // a mixed programme with a custom split (a leg under 3% dropped), and a conversion of each standing shell (planReuseAt)
            for b in &lots_ {
                let mut mix = crate::state::JsMap::new();
                mix.set("office", crate::state::JsNum(0.5)); mix.set("multifamily", crate::state::JsNum(0.48)); mix.set("retail", crate::state::JsNum(0.02));
                let ask = devplan::Ask { by: None, use_: "mixed".into(), floors: 6.0, coverage: 0.6, cost_mult: None, bts: None, land_basis: None, lead_m: 0.0, ltc_wanted: None, product: None, spec: 0.5, grades: None, mix: Some(mix), shell: false, player: None };
                match devplan::plan_development(s, p, b, &ask) { None => out.push(-9.0), Some(x) => out.extend(x.numbers()) }
                for t in ["multifamily", "mixed"] {
                    match devplan::plan_reuse_at(s, p, b, 1e6, t, None, None) { None => out.push(-9.0), Some(x) => out.extend(x.numbers()) }
                }
            }
            // the studio's custom grades (part by part, and five equal), on the first two lots
            for b in lots_.iter().take(2) {
                for g in [[0.95, 0.15, 0.75, 0.5, 0.95], [0.75, 0.75, 0.75, 0.75, 0.75]] {
                    let grades = crate::state::types::BuildGrades { bones: crate::state::JsNum(g[0]), roof: crate::state::JsNum(g[1]), facade: crate::state::JsNum(g[2]), mech: crate::state::JsNum(g[3]), lobby: crate::state::JsNum(g[4]) };
                    for u in ["office", "multifamily"] {
                        let ask = devplan::Ask { by: None, use_: u.into(), floors: 6.0, coverage: 0.6, cost_mult: None, bts: None, land_basis: None, lead_m: 0.0, ltc_wanted: None, product: None, spec: 0.5, grades: Some(grades.clone()), mix: None, shell: false, player: None };
                        match devplan::plan_development(s, p, b, &ask) { None => out.push(-9.0), Some(x) => out.extend(x.numbers()) }
                    }
                }
            }
            // a product's plan (products.ts): every key at its own use, and one at a use it is not, on the lots above and
            // the land lots over 20,000 sf (the town's biggest)
            let big: Vec<String> = p.0.iter().filter(|(_, r)| r.class == crate::state::types::AssetClass::Land && r.lotArea.0 > 20000.0).map(|(b, _)| b.clone()).collect();
            for b in lots_.iter().chain(big.iter()) {
                for (key, u) in PLAN_PRODUCTS {
                    let ask = devplan::Ask { by: None, use_: u.into(), floors: 1.0, coverage: 0.6, cost_mult: None, bts: None, land_basis: None, lead_m: 0.0, ltc_wanted: None, product: Some(key.into()), spec: 0.5, grades: None, mix: None, shell: false, player: None };
                    let prod = |x: &devplan::Plan| [x.product.map_or(-1.0, |(i, _)| i as f64), x.product.and_then(|(_, d)| d).unwrap_or(-1.0)];
                    match devplan::plan_development(s, p, b, &ask) { None => out.push(-9.0), Some(x) => { out.extend(x.numbers()); out.extend(prod(&x)); } }
                    match devplan::underwrite_development(s, p, b, u, 1.0, 0.62, None, 0.0, Some(key), 0.5, None, None) {
                        None => out.push(-9.0),
                        Some(w) => { out.extend(w.plan.numbers()); out.extend(prod(&w.plan)); out.extend([w.clears as u8 as f64, w.financeable as u8 as f64, w.appetite]); }
                    }
                }
            }
            ret(&out.into_iter().map(crate::state::JsNum).collect::<Vec<_>>())
        }),
        // not a step: every pre-lease letter on the player's desk committed to its job (leasing.ts letterView, commitPrelease)
        "commitPreleaseAll" => {
            let lois: Vec<_> = s.lois.iter().filter(|l| l.kind.as_str() == "prelease").cloned().collect();
            let mut out: Vec<Option<String>> = Vec::new();
            for l in lois {
                match devlease::letter_view(s, &l) {
                    None => out.push(Some("-".into())),
                    Some((rec, _)) => out.push(devlease::commit_prelease(s, &l, &rec).err()),
                }
            }
            return ret(&out);
        }
        // dev.ts tickDevelopments, with every job due this month moved to the next (delivery is not ported yet), on both sides
        "tickDevelopmentsUndelivered" => {
            let m = s.month.0;
            for (_, d) in s.developments.0.iter_mut() { if d.deliverM.0 <= m { d.deliverM = crate::state::JsNum(m + 1.0); } }
            devmonth::tick_developments(s);
        }
        // not a step: every desk's construction quote on a grid of jobs (dev.ts constructionQuotes), and reserveFor
        "constructionQuotesAll" => {
            let mixes: [&[(&str, f64)]; 4] = [&[("office", 1.0)], &[("multifamily", 1.0)], &[("retail", 0.3), ("multifamily", 0.7)], &[("industrial", 1.0)]];
            let mut out: Vec<(f64, f64, f64, bool, Option<String>)> = Vec::new();
            for mx in mixes {
                let mut m = crate::state::JsMap::new();
                for (k, v) in mx { m.set(k, crate::state::JsNum(*v)); }
                for cost in [0.0, 5e6, 4e7, 3e8] {
                    for q in devdesk::construction_quotes(s, &devdesk::asker(s, None), &m, cost) { out.push((q.rate_pct, q.ltc_max, q.points, q.open, q.why)); }
                }
            }
            for (c, r, mo) in [(1e7, 7.5, 18.0), (4e7, 9.0, 30.0)] { out.push((devdesk::reserve_for(c, r, mo), 0.0, 0.0, false, None)); }
            return ret(&out);
        }
        "tickContractors" => contractors::tick_contractors(s),
        // bands.ts tickBands for each class, as market.ts runs it (with the month), and without it (its read of last month's comps only)
        "tickBands" => { let m = s.month.0; for k in appr::BUILT_CLASSES { bands::tick_bands(&mut s.econ, k, Some(m)) } }
        "tickBandsNoMonth" => for k in appr::BUILT_CLASSES { bands::tick_bands(&mut s.econ, k, None) },
        "tickLandRead" => propmarket::tick_land_read(s),
        "tickCapRead" => capread::tick_cap_read(s),
        "tickEcon" => econ::tick_econ(s),
        // economy.ts tickFirms: the city's firms set their heads, before the household register (test/rs-step.mjs tickEconFirms)
        "tickEconFirms" => economy::tick_firms(s),
        "tickEconomy" => economy::tick_economy(s),
        "economyToEngine" => economy::economy_to_engine(s),
        "tickStreetTenants" => {
            let month = s.month.0;
            let out: Vec<f64> = ["office", "retail", "industrial"].iter()
                .map(|k| tenant::tick_street_tenants(&mut s.econ, k, tables::get(tables::SECTOR_CLASSES, k).unwrap_or(&[]), month)).collect();
            return ret(&out);
        }
        // not steps: every lot as resolveRec / resolveRecBare reads it (value.ts), in table order
        "resolveRecAll" => return lots::with_parcels(|p| { let mut snap = lots::TownSnap::new(s, p); let out: Vec<_> = p.keys().map(|b| lots::resolve_rec(p, s, &mut snap, b)).collect(); ret(&out) }),
        "resolveRecBareAll" => return lots::with_parcels(|p| { let out: Vec<_> = p.keys().map(|b| lots::resolve_rec_only(p, s, b)).collect(); ret(&out) }),
        // not a step: every building's rent, occupancy and score by use, as value.ts reads them
        "pricesAll" => {
            let st = pricing::sponsor_standing(s);
            let mut v = vec![pricing::short_index_of(&s.econ), pricing::loc_rate(s), st.mark, st.spread_add, st.advance_cut, if st.institutional { 1.0 } else { 0.0 }];
            let px_row = |v: &mut Vec<f64>, px: &crate::state::types::DeskPx| {
                v.extend([px.fund.0, px.dFund.0, px.opex.0]);
                for c in pricing::CLASSES {
                    v.extend([px.el.get(c).map_or(f64::NAN, |x| x.0), px.dEl.get(c).map_or(f64::NAN, |x| x.0), px.cap.get(c).map_or(f64::NAN, |x| x.0)]);
                    v.extend([pricing::live_spread(px, c, None), pricing::cost_floor(px, c, None), pricing::economic_cost(px, c, None), pricing::live_spread(px, c, Some(0.9))]);
                }
            };
            for l in s.lenders.as_deref().unwrap_or(&[]) { px_row(&mut v, &pricing::desk_pricing(s, l)); }
            let mut names: Vec<String> = tables::LENDER_NAMES.iter().map(|n| n.to_string()).collect();
            names.push("Nobody Bank".into());
            for n in &names { px_row(&mut v, &pricing::desk_px_of(s, n)); }
            return ret(&v);
        }
        // not a step: every lot's land price (value.ts landPsfNow) and value (landValue); NaN where it cannot cross
        // not a step: the buyers' underwriting of every building the street reads off the market (propmarket.ts dealView)
        "dealViewAll" => return lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let e = &s.econ;
            let m = land::market_of(e);
            let lp = value::LandPx::new(e, m.as_ref());
            let mut out: Vec<f64> = Vec::new();
            for b in p.keys() {
                let Some(r) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
                if r.class == crate::state::types::AssetClass::Land || !(r.bldgArea.0 > 0.0) { continue; }
                let px = 1e6 + r.bldgArea.0 * 150.0;
                let vs = [(px, None, None, false, false, false, false), (px * 0.5, Some("worn"), Some(0.4), false, false, false, false),
                    (px, None, None, true, false, false, false), (px, None, None, false, true, false, false), (px, None, None, false, false, true, false),
                    (px, None, None, false, false, false, true)];
                for (pr, c, q, st, sb, nl, outside) in vs {
                    match dealview::deal_view(s, &lp, &r, b, pr, c, q, st, sb, nl, outside) {
                        None => out.push(-9.0),
                        Some(v) => {
                            let ci = crate::month::tables::COND_BANDS.iter().position(|g| g.0 == v.cond).map_or(-1.0, |i| i as f64);
                            out.extend([ci, v.cond_idx, v.noi_pre, v.stab_pre, v.tau, v.lease_cap, v.cx, v.catch_up, v.debt_a,
                                if v.debt_cap.is_finite() { v.debt_cap } else { 1e300 }, v.rd, v.prod, v.land, v.loc_prem, v.loc_g, v.occ, v.clearing,
                                v.vac_gap.unwrap_or(-7.0), v.to_let_y.unwrap_or(-7.0), v.abate.unwrap_or(-7.0), v.fill.unwrap_or(-7.0), v.ord_rent.unwrap_or(-7.0)]);
                            match &v.rd_curve { None => out.push(-1.0), Some(c) => { out.push(c.len() as f64); for (l, r) in c { out.extend([*l, *r]); } } }
                            match &v.roll { None => out.push(-1.0), Some(t) => { out.extend([t.flat_gap, t.flat_k, t.leases.len() as f64]); for (w, y) in &t.leases { out.extend([*w, *y]); } } }
                        }
                    }
                }
            }
            ret(&out.into_iter().map(crate::state::JsNum).collect::<Vec<_>>())
        }),
        // not a step: what each of five bidders would pay for every building the street reads (propmarket.ts valueTo)
        "valueToAll" => return lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let e = &s.econ;
            let m = land::market_of(e);
            let lp = value::LandPx::new(e, m.as_ref());
            let bidders = [(0.0, 1.0, 0.65, 3.0, 0.0, false), (0.6, 1.3, 0.75, 2.5, 0.3, true), (-0.5, 0.8, 0.5, 4.0, 0.1, false), (1.0, 2.0, 1.0, 1.0, 0.0, true), (-1.0, 0.25, 0.0, 6.0, 0.5, false)]
                .map(|(lean, lease, ltv_cap, eq_prem, file_spread, builds)| dealview::Bidder { lean, lease, ltv_cap, eq_prem, file_spread, builds });
            let sig = |k: &str| { let i = crate::month::appr::BUILT_CLASSES.iter().position(|c| *c == k).map_or(0.0, |i| i as f64); (0.01 * (i - 1.5), 0.1 * i - 0.15) };
            let mut out: Vec<f64> = Vec::new();
            for b in p.keys() {
                let Some(r) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
                if r.class == crate::state::types::AssetClass::Land || !(r.bldgArea.0 > 0.0) { continue; }
                let px = 1e6 + r.bldgArea.0 * 150.0;
                for st in [false, true] {
                    let Some(v) = dealview::deal_view(s, &lp, &r, b, px, None, None, st, false, false, false) else { out.push(-9.0); continue };
                    for (j, bd) in bidders.iter().enumerate() {
                        let u = dealview::value_to(e, &v, bd, if j % 2 == 1 { Some(&sig) } else { None });
                        out.extend([u.v, u.r, u.r_e, u.rd, u.w, u.g]);
                    }
                }
            }
            ret(&out.into_iter().map(crate::state::JsNum).collect::<Vec<_>>())
        }),
        // not a step: what every building's deed conveys, by grade and in distress (leasing.ts conveyedValue), and the player's deeds appraised (value.ts holdingValue)
        "appraiseAll" => return lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let e = &s.econ;
            let m = land::market_of(e);
            let lp = value::LandPx::new(e, m.as_ref());
            let mut out: Vec<f64> = Vec::new();
            for b in p.keys() {
                let Some(r) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
                if r.class == crate::state::types::AssetClass::Land || !(r.bldgArea.0 > 0.0) { continue; }
                for (d, g) in [(false, None), (true, None), (false, Some("good")), (false, Some("standard")), (false, Some("worn")), (false, Some("obsolete"))] {
                    out.push(appraise::conveyed_value(s, &lp, &r, d, g));
                }
            }
            for (b, h) in &s.holdings.0 {
                let Some(r) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
                let v = holding::HoldView::of(h);
                out.extend([appraise::holding_value(&lp, &r, e, &v, Some(s.month.0)), appraise::holding_value(&lp, &r, e, &v, None)]);
            }
            ret(&out.into_iter().map(crate::state::JsNum).collect::<Vec<_>>())
        }),
        // not a step: every firm's book as it marks it (rivals.ts markRival), each deed's mark held and fresh (markAsset), its grade and index
        "markAll" => return lots::with_parcels(|p| {
            let snap = std::cell::RefCell::new(lots::TownSnap::new(s, p));
            let e = &s.econ;
            let m = land::market_of(e);
            let lp = value::LandPx::new(e, m.as_ref());
            let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
            let u = |x: Option<f64>| x.unwrap_or(-7.0);
            let mut out: Vec<f64> = Vec::new();
            for r in &s.rivals {
                let bm = mark::mark_rival(s, &lp, &recs, r);
                out.extend([bm.aum, bm.noi, bm.cash, bm.land_v, bm.ltv]);
                for b in &r.bbls {
                    let Some(rec) = recs(b) else { out.push(-9.0); continue };
                    for fresh in [false, true] {
                        let a = mark::mark_asset(s, &lp, r, &rec, fresh);
                        out.extend([a.v, a.noi, u(a.cash), u(a.occ)]);
                    }
                    let g = mark::asset_grade(s, r, &rec);
                    out.extend([["worn", "standard", "good"].iter().position(|x| *x == g).map_or(-1.0, |i| i as f64), mark::deed_cond_idx(s, r, &rec)]);
                }
            }
            ret(&out.into_iter().map(crate::state::JsNum).collect::<Vec<_>>())
        }),
        // not a step: every firm as a bidder (propmarket.ts bidderOf), its deploy ramp and its record's spread
        "bidderAll" => {
            let mut out: Vec<f64> = Vec::new();
            for r in &s.rivals {
                let b = bidder::bidder_of(s, r);
                out.extend([b.lean, b.lease, b.ltv_cap, b.eq_prem, b.file_spread, if b.builds { 1.0 } else { 0.0 }, bidder::deploy_ramp(s, r)]);
            }
            return ret(&out.into_iter().map(crate::state::JsNum).collect::<Vec<_>>());
        }
        // not a step: every firm's bills (rivals.ts billsOf), its debt service unrepriced (monthlyService), its line's coupon, its cash's yield
        "billsAll" => return lots::with_parcels(|p| {
            let snap = std::cell::RefCell::new(lots::TownSnap::new(s, p));
            let e = &s.econ;
            let m = land::market_of(e);
            let lp = value::LandPx::new(e, m.as_ref());
            let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
            let mut out: Vec<f64> = Vec::new();
            for r in &s.rivals {
                let b = firmbills::bills_of(s, &lp, &recs, r);
                out.extend([b.noi12, b.uses12, b.reserve, b.taxable, b.income_mo, b.gaps.len() as f64]);
                out.extend(b.gaps);
                let (i, a, by) = firmbills::monthly_service(s, r);
                out.extend([i, a, by.len() as f64, firmbills::line_rate_pct(s, r), firmbills::cash_interest_monthly(s, r.cash.0),
                    firmbills::dev_team_cost_monthly(s, r.devTeam.as_ref().map_or(0.0, |d| d.P.0))]);
            }
            ret(&out.into_iter().map(crate::state::JsNum).collect::<Vec<_>>())
        }),
        // not a step: the team every firm's plan takes (rivals.ts teamOf), and the plan's parts
        "teamAll" => {
            let mut out: Vec<f64> = Vec::new();
            for r in &s.rivals {
                let t = team::team_of(s, r);
                out.extend([t.hold_y, t.equity_yr, t.deal_equity, t.sells_yr, t.planned, t.acq, t.n, t.slots, t.l, t.am]);
            }
            return ret(&out.into_iter().map(crate::state::JsNum).collect::<Vec<_>>());
        }
        "holdersAll" => return lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let out: Vec<_> = p.keys().map(|b| owners::holder_of(s, p, &mut snap, b)).collect();
            let reg = owners::register(s, p);
            ret(&(out, reg))
        }),
        "landAll" => return lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let recs: Vec<_> = p.keys().filter_map(|b| lots::resolve_rec(p, s, &mut snap, b)).collect();
            let px = land::land_prices(&s.econ, &recs);
            let out: Vec<crate::state::JsNum> = recs.iter().zip(px).flat_map(|(r, x)| { let x = x.unwrap_or(f64::NAN); [x, r.lotArea.0 * x] }).map(crate::state::JsNum).collect();
            ret(&out)
        }),
        // not a step: every building's cap, income and value as value.ts reads them (assetValue and its parts)
        "valueAll" => return lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let recs: Vec<_> = p.keys().filter_map(|b| lots::resolve_rec(p, s, &mut snap, b)).collect();
            let e = &s.econ;
            let m = land::market_of(e);
            let lp = value::LandPx::new(e, m.as_ref());
            let mut out: Vec<crate::state::JsNum> = Vec::new();
            for r in &recs {
                let built = r.class != crate::state::types::AssetClass::Land && r.bldgArea.0 != 0.0 && !r.bldgArea.0.is_nan();
                if built {
                    out.extend([value::cap_rate_for(r, e, "standard", None), value::cap_rate_for(r, e, "worn", Some(0.55)),
                        value::noi_yr(r, e, "standard", false, None), value::noi_yr(r, e, "good", true, Some(0.8)),
                        value::income_value_as_is(r, e, "standard", None), value::occupancy(r, e), value::tax_borne_share(r)].map(crate::state::JsNum));
                }
                out.extend([value::asset_value(&lp, r, e, "standard", None), value::asset_value(&lp, r, e, "worn", Some(0.55))].map(crate::state::JsNum));
            }
            ret(&out)
        }),
        "rentAll" => return lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let e = &s.econ;
            let out: Vec<Vec<f64>> = p.keys().filter_map(|b| lots::resolve_rec(p, s, &mut snap, b)).map(|r| {
                let mut v = Vec::new();
                for u in appr::BUILT_CLASSES {
                    v.push(rent::use_occupancy(&r, e, u, false));
                    v.push(rent::use_occupancy(&r, e, u, true));
                    v.push(rent::use_rent_psf_yr(&r, e, "standard", u, None));
                    v.push(rent::use_rent_psf_yr(&r, e, "worn", u, Some(0.55)));
                    v.push(rent::overall_score(&r, e, Some(u), None));
                }
                v.push(rent::overall_score(&r, e, None, None));
                v.push(rent::location_rent_mult(&r, e, None));
                v
            }).collect();
            ret(&out.iter().map(|v| v.iter().map(|x| crate::state::JsNum(*x)).collect::<Vec<_>>()).collect::<Vec<_>>())
        }),
        "tickDemand" => lots::with_parcels(|p| demand::tick_demand(s, p)),
        "stampStockVintage" => lots::with_parcels(|p| stamps::stamp_stock_vintage(s, p)),
        "stampBands" => lots::with_parcels(|p| stamps::stamp_bands(s, p)),
        "tickBeliefs" => lots::with_parcels(|p| beliefs::tick_beliefs(s, p)),
        "tickForecasts" => lots::with_parcels(|p| forecasts::tick_forecasts(s, p)),
        "tickLetEdges" => forecasts::tick_let_edges(s),
        "tickFund" => fund::tick_fund(s),
        "monthOpens" => monthclose::open_month(s),
        // THE MONTH'S OPENING (sim.ts tickMonthSteps' set-up, and advanceMonth's prologue). freshMonthViews and
        // setRivalAdjacency are TypeScript's module memory: Rust keeps no view from one month to the next (each step
        // builds its own) and holds the adjacency it was handed (adjacency_load). freshMonthViews also drops last
        // month's noted reserves (read only in their own month), as a copy of the state never carries them.
        "freshMonthViews" => s.monthReserve = None,
        "setRivalAdjacency" => {}
        // a save's recorded splits as lots in Rust's table (creation/load.rs restore_cuts): the lots added, and every
        // piece's record in the table after it (as tickSplits answers, for a driver that keeps a table of its own)
        "restoreCuts" => {
            let added = crate::creation::load::restore_cuts(s);
            let pieces: Vec<String> = s.splits.iter().flatten().flat_map(|sp| sp.pieces.iter().map(|p| p.bbl.clone())).collect();
            let recs: Vec<(String, Option<crate::state::types::ParcelRecord>)> = lots::with_parcels(|p| pieces.into_iter().map(|b| { let r = p.get(&b).cloned(); (b, r) }).collect());
            return ret(&(added, recs));
        }
        // economy.ts migrateEconomy: a save from before the 68 industries reopens its books in TypeScript (save.ts's
        // migrations stay there); a current game has nothing to migrate
        "migrateEconomy" => if s.economy.as_ref().is_some_and(|e| !e.rpc.is_empty() && e.rpc.len() != economy::N_IND) {
            panic!("not ported: economy.ts migrateEconomy on a save from before the 68 industries (it migrates in TypeScript)");
        },
        // holderIds.ts migrateHolderIds: the guard (a save before holder ids v2 migrates in TypeScript)
        "migrateHolderIds" => if let Err(e) = crate::creation::first::migrate_holder_ids(s) { panic!("not ported: {e}"); },
        // owners.ts registerMix, kept once read (`s.registerMix ??= registerMix(s, parcels)`)
        "registerMix" => if s.registerMix.is_none() { let m = lots::with_parcels(|p| crate::creation::first::register_mix(s, p)); s.registerMix = Some(m); },
        "playerSpace" => lots::with_parcels(|p| opening::player_space(s, p)),
        "distressWaveNews" => opening::distress_wave_news(s),
        "windDownFund" => return lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let mut dv = streetmonth::DeskViews::new(p);
            winddown::wind_down_fund(s, &mut dv, p, &mut snap);
            ret(&())
        }),
        "closeExchanges" => monthclose::close_exchanges(s),
        "chargeFirmMonth" => lots::with_parcels(|p| monthclose::charge_firm_month(s, p)),
        "expireApproaches" => lots::with_parcels(|p| monthclose::expire_approaches(s, p)),
        "yearEndTax" => lots::with_parcels(|p| monthclose::year_end_tax(s, p)),
        "settleSyndications" => lots::with_parcels(|p| syndicate::settle_syndications(s, p)),
        "reviewSyndications" => lots::with_parcels(|p| syndicate::review_syndications(s, p)),
        "updateReputation" => lots::with_parcels(|p| reputation::quarter_reputation(s, p)),
        "markMonth" => return lots::with_parcels(|p| ret(&monthclose::mark_month(s, p))),
        "stampPnlMonth" => lots::with_parcels(|p| monthclose::stamp_pnl_month(s, p)),
        "quietDeskAndCentury" => monthclose::quiet_desk_and_century(s),
        "closeDeedsMonth" => { monthclose::close_deeds_month(s); privatecredit::withdraw_asks(s); }
        // the month's last step: the state is as the player will see it, so the credit page's quarter is struck here
        "recordDryPowder" => lots::with_parcels(|p| { monthclose::record_dry_powder(s, p); bestloan::record_quarter(s, p) }),
        // its net worth is the month's mark (markMonth); nothing between the two moves it
        "stampYearMark" => lots::with_parcels(|p| { let nw = monthclose::portfolio_mark(s, p).0; monthclose::stamp_year_mark(s, p, nw) }),
        "maybeStampYearEndBalance" => lots::with_parcels(|p| monthclose::maybe_stamp_year_end_balance(s, p)),
        "liquidityNotice" => lots::with_parcels(|p| monthclose::liquidity_notice(s, p)),
        // not a step: the street's test for a fund raise (rivals.ts firmEntryPitch) and the network's room (syndicate.ts ffAvailable)
        "entryPitchAll" => {
            let e = fundraise::firm_entry_pitch(s);
            return ret(&[e.leverage, e.product, e.thin, e.pitch, e.traded, e.firms, e.slots, if e.distress { 1.0 } else { 0.0 }, fundraise::ff_available(s)]);
        }
        "tickFundRaise" => fundraise::tick_fund_raise(s),
        // (the last of the month's steps in which a lender or creditor takes a building: a package for sale is re-cut before you see it)
        "insolvencyMonth" => lots::with_parcels(|p| { insolvency::insolvency_month(s, p); portfolio::drop_gone(s, p) }),
        "tickRaises" => lots::with_parcels(|p| raise::tick_raises(s, p)),
        "judgeGoal" => lots::with_parcels(|p| towngoals::judge(s, p)),
        "checkMilestones" => lots::with_parcels(|p| { let nw = monthclose::portfolio_mark(s, p).0; monthclose::check_milestones(s, nw) }),
        "tickTrustNote" => fund::tick_trust_note(s),
        "tickFirmHeldLoans" => fund::tick_firm_held_loans(s),
        "appraiseBooks" => lots::with_parcels(|p| mark::appraise_books(s, p)),
        "ensureMinds" => team::ensure_minds(s),
        "ensureTeams" => team::ensure_teams(s),
        "amortizeRows" => { for i in 0..s.rivals.len() { if s.rivals[i].failedM.is_none() { rivalbook::amortize_rows(s, i); } } }
        "pruneExtensions" => { for r in s.rivals.iter_mut() { if r.failedM.is_none() { rivalbook::prune_extensions(r); } } }
        "rivalMoney" => lots::with_parcels(|p| { for i in 0..s.rivals.len() { if s.rivals[i].failedM.is_none() { rivalbook::rival_money(s, p, i); } } }),
        // rivalDebt.ts on every living firm: each desk's room for it, then a loan written, one renewed, a sale's relief, debt paid down, the line drawn and added to, a deed dropped
        "loanBookOps" => {
            use rivaldebt as D;
            let mut out: Vec<f64> = Vec::new();
            let live: Vec<usize> = (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none()).collect();
            for &i in &live {
                let id = s.rivals[i].id.clone();
                for l in s.lenders.as_deref().unwrap_or(&[]) { out.push(D::desk_room(s, l, &id, false)); out.push(D::desk_room(s, l, &id, true)); }
                for a in [1e5, 2e6, 3e7] { out.push(if D::desk_with_room(s, &id, a, false) { 1.0 } else { 0.0 }); out.push(if D::desk_with_room(s, &id, a, true) { 1.0 } else { 0.0 }); }
            }
            for (k, &i) in live.iter().enumerate() {
                let r = &s.rivals[i];
                let n = r.bbls.len();
                let (b0, b1) = (r.bbls.first().cloned(), r.bbls.last().cloned());
                let v = crate::jsnum::max(1.0, r.aum.map_or(0.0, |x| x.0) / crate::jsnum::max(1.0, n as f64));
                let noi = r.markNoi.map_or(0.0, |x| x.0) / crate::jsnum::max(1.0, n as f64);
                let klass = ["office", "retail", "multifamily", "industrial", "land"][k % 5];
                let cond = ["standard", "good", "worn"][k % 3];
                let ask = D::Ask { klass: Some(klass), stab: if k % 2 == 0 { Some(playerquote::StabView { noi_yr: noi * 1.2, value: v * 1.2 }) } else { None }, read: Some(cond).into(), opening: k % 4 == 1, ..Default::default() };
                if let Some(b) = b0.as_deref() {
                    out.push(D::origination_cost(s, i, b, v * 0.3, v, noi, ask));
                    out.push(if D::originate_row(s, i, b, v * 0.3, v, noi, ask, k % 4 == 1) > 0.0 { 1.0 } else { 0.0 });
                }
                if let Some(b) = b1.as_deref() {
                    let owed = s.cityLoans.as_ref().and_then(|l| l.get(b)).map_or(0.0, |x| x.balance.0);
                    out.push(D::renew_row(s, i, b, owed, v, noi, None, Some(cond).into()).unwrap_or(0.0));
                }
                out.push(D::sale_relief(s, &s.rivals[i], b0.as_deref().unwrap_or("x"), v, v * 0.05));
                let c = s.rivals[i].cash.0;
                out.push(D::pay_down(s, i, c * 0.05));
                D::draw_line(s, i, 2e5);
                D::add_to_line(s, i, 1e5);
                if let Some(b) = b1.as_deref() { if k % 3 == 0 { out.push(D::drop_deed(s, i, b)); } }
            }
            return ret(&out.into_iter().map(crate::state::JsNum).collect::<Vec<_>>());
        }
        // the balloon workout's pieces on every living firm (test/rs-step.mjs workoutParts)
        // not a step: the firms' income plans (plans.ts planValues with `income`) on every fifth building, as rs-step.mjs asks
        "planIncome" => return lots::with_parcels(|p| {
            use firmplans::{income_plans, PlanOpts};
            let mut snap = lots::TownSnap::new(s, p);
            let m = land::market_of(&s.econ);
            let lp = value::LandPx::new(&s.econ, m.as_ref());
            let (mut nums, mut words): (Vec<f64>, Vec<String>) = (Vec::new(), Vec::new());
            let live: Vec<usize> = (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none()).collect();
            let keys: Vec<&str> = p.keys().collect();
            let mut j = 0usize;
            for b in keys.iter().step_by(5) {
                let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
                if rec.class == crate::state::types::AssetClass::Land || !(rec.bldgArea.0 > 0.0) { continue; }
                let px = 1e6 + rec.bldgArea.0 * 150.0;
                let outside = j % 2 == 1;
                j += 1;
                let Some(v) = dealview::deal_view(s, &lp, &rec, b, px, None, None, false, false, false, outside) else { continue };
                let month = s.month.0;
                for (i, &ri) in live.iter().enumerate() {
                    let o = match (i + j) % 3 {
                        0 => PlanOpts::default(),
                        1 => PlanOpts { owner: true, held_m: Some(12.0 * (i % 5) as f64), end_m: if i % 2 == 1 { Some(month + 30.0 + 12.0 * (i % 4) as f64) } else { None }, exit_px: None, income: false },
                        _ => PlanOpts { exit_px: Some(v.stab_pre * 11.0), end_m: Some(month + 36.0), ..Default::default() },
                    };
                    let pv = income_plans(s, &s.rivals[ri], &rec, &v, &o);
                    nums.push(pv.len() as f64);
                    for x in pv {
                        let n = &x.inputs;
                        words.extend([x.plan.to_string(), x.label.clone(), n.basis.to_string()]);
                        nums.extend([x.value, n.target, n.ltv, n.rate, n.years.unwrap_or(-1.0), n.growth, n.let_months, n.capex, n.noi, n.exit_cap.unwrap_or(-1.0)]);
                    }
                }
            }
            ret(&(nums.into_iter().map(crate::state::JsNum).collect::<Vec<_>>(), words))
        }),
        // not a step: the firms' plans for a building's use and a lot's (plans.ts planValues)
        "planUse" => return lots::with_parcels(|p| {
            use firmplans::{lot_of, plan_values, PlanOpts};
            let mut snap = lots::TownSnap::new(s, p);
            let m = land::market_of(&s.econ);
            let lp = value::LandPx::new(&s.econ, m.as_ref());
            let (mut nums, mut words): (Vec<f64>, Vec<String>) = (Vec::new(), Vec::new());
            let live: Vec<&crate::state::types::Rival> = s.rivals.iter().filter(|r| r.failedM.is_none()).collect();
            // (and every listed building, whose listing may disclose its occupancy)
            let keys: Vec<&str> = p.keys().collect();
            let visit: Vec<&str> = keys.iter().skip(2).step_by(5).copied().chain(s.listings.iter().map(|l| l.bbl.as_str())).collect();
            let mut j = 0usize;
            for b in visit.iter() {
                let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
                let is_land = rec.class == crate::state::types::AssetClass::Land || !(rec.bldgArea.0 > 0.0);
                let px = 1e6 + rec.bldgArea.0 * 150.0;
                let way = j % 3;
                j += 1;
                let v = if is_land { None } else {
                    match way {
                        1 => dealview::deal_view(s, &lp, &rec, b, px, None, None, false, false, false, true),
                        2 => dealview::deal_view(s, &lp, &rec, b, px * 0.5, Some("worn"), Some(0.4), false, false, false, false),
                        _ => dealview::deal_view(s, &lp, &rec, b, px, None, None, false, false, false, false),
                    }
                };
                if !is_land && v.is_none() { continue; }
                let lot = m.as_ref().and_then(|mk| lot_of(s, &rec, mk));
                let month = s.month.0;
                for (i, r) in live.iter().enumerate() {
                    let o = match (i + j) % 3 {
                        0 => PlanOpts::default(),
                        1 => PlanOpts { owner: true, held_m: Some(12.0 * (i % 5) as f64), end_m: if i % 2 == 1 { Some(month + 30.0 + 12.0 * (i % 4) as f64) } else { None }, exit_px: None, income: false },
                        _ => PlanOpts { exit_px: Some(v.as_ref().map_or(1e6, |v| v.stab_pre) * 11.0), end_m: Some(month + 36.0), ..Default::default() },
                    };
                    let pv = plan_values(s, r, &rec, v.as_ref(), &o, false, lot.as_ref());
                    nums.push(pv.len() as f64);
                    for x in pv {
                        let n = &x.inputs;
                        words.extend([x.plan.to_string(), x.label.clone(), n.basis.to_string()]);
                        nums.extend([x.value, n.target, n.ltv, n.rate, n.years.unwrap_or(-1.0), n.growth, n.let_months, n.capex, n.noi, n.exit_cap.unwrap_or(-1.0),
                            n.margin.unwrap_or(-1.0), n.build.unwrap_or(-1.0)]);
                    }
                }
            }
            ret(&(nums.into_iter().map(crate::state::JsNum).collect::<Vec<_>>(), words))
        }),
        // not a step: every lot's best scheme and every use's (value.ts residualSchemeLive at today's rents), less the upkeep
        // not a step: each living firm's band, its share of a scheme's equity, its leverage and what it can call
        // (reputation.ts rivalBand; rivals.ts sponsorShareOf, dealLtvCap, dealCallable, callForShort; plans.ts
        // buildEquityOf), then the construction desks open today
        "roomAll" => {
            let (mut nums, mut words): (Vec<f64>, Vec<String>) = (Vec::new(), Vec::new());
            for r in s.rivals.iter().filter(|r| r.failedM.is_none()) {
                words.push(room::rival_band(s, r).to_string());
                nums.extend([room::sponsor_share_of(s, r), room::build_equity_of(s, r, 1e7), room::build_equity_of(s, r, 0.0), room::deal_ltv_cap(s, r), room::deal_callable(s, r)]);
                for x in [0.0, 5e4, 3e5, 5e6] { nums.push(room::call_for_short(s, r, x)); }
            }
            for d in room::open_construction_desks(s) { words.push(d.0.to_string()); nums.extend([d.1, d.2]); }
            return ret(&(nums.into_iter().map(crate::state::JsNum).collect::<Vec<_>>(), words));
        }
        // not a step: each living firm's room for one more closing (propmarket.ts equityRoom; rivals.ts
        // contractedEquity, reserveOf), then its number on your deeds, the listings and every 23rd lot (plans.ts
        // firmLimit), on the street's view and a worn one's, as a buyer and as an owner
        "limitAll" => return lots::with_parcels(|p| {
            use firmplans::{firm_limit, lot_of, PlanOpts};
            let snap = std::cell::RefCell::new(lots::TownSnap::new(s, p));
            let m = land::market_of(&s.econ);
            let lp = value::LandPx::new(&s.econ, m.as_ref());
            let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
            let (mut nums, mut words): (Vec<f64>, Vec<String>) = (Vec::new(), Vec::new());
            let live: Vec<&crate::state::types::Rival> = s.rivals.iter().filter(|r| r.failedM.is_none()).collect();
            for r in &live { nums.extend([room::equity_room(s, &lp, &recs, r, None), room::contracted_equity(s, &recs, r, None), room::reserve_of(s, &lp, &recs, r)]); }
            let keys: Vec<&str> = p.keys().collect();
            let visit: Vec<String> = s.holdings.0.iter().map(|(k, _)| k.to_string())
                .chain(s.listings.iter().map(|l| l.bbl.clone()))
                .chain(keys.iter().enumerate().filter(|(bi, _)| bi % 23 == 7).map(|(_, k)| k.to_string())).collect();
            let mut j = 0usize;
            for b in &visit {
                let Some(rec) = recs(b) else { continue };
                let is_land = rec.class == crate::state::types::AssetClass::Land || !(rec.bldgArea.0 > 0.0);
                let px = 1e6 + rec.bldgArea.0 * 150.0;
                let way = j % 2;
                j += 1;
                let v = if is_land { None } else if way == 1 {
                    dealview::deal_view(s, &lp, &rec, b, px * 0.5, Some("worn"), Some(0.4), false, false, false, false)
                } else { dealview::deal_view(s, &lp, &rec, b, px, None, None, false, false, false, false) };
                if !is_land && v.is_none() { continue; }
                let lot = m.as_ref().and_then(|mk| lot_of(s, &rec, mk));
                for (i, r) in live.iter().enumerate() {
                    let o = if (i + j) % 3 == 0 { PlanOpts { owner: true, ..Default::default() } } else { PlanOpts::default() };
                    nums.push(room::equity_room(s, &lp, &recs, r, Some(b)));
                    match firm_limit(s, &lp, &recs, r, &rec, v.as_ref(), &o, lot.as_ref()) {
                        None => nums.push(-1.0),
                        Some(l) => {
                            words.push(l.plan.plan.to_string());
                            nums.extend([l.max, l.uw.v, l.uw.r, l.uw.re, l.uw.rd, l.uw.w, l.uw.g]);
                        }
                    }
                }
            }
            ret(&(nums.into_iter().map(crate::state::JsNum).collect::<Vec<_>>(), words))
        }),
        // not a step: each living firm's ticket (rivals.ts ticketOf, minEquity, positionOf's deployable), its
        // team's room this month (dealRoom, alone and off inHandCounts) and its year (yearLeft); then on each
        // of your deeds and every 9th listing, the month it would close (closesAt) and every firm's room for it
        "ticketAll" => return lots::with_parcels(|p| {
            let snap = std::cell::RefCell::new(lots::TownSnap::new(s, p));
            let m = land::market_of(&s.econ);
            let lp = value::LandPx::new(&s.econ, m.as_ref());
            let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
            let mut nums: Vec<f64> = Vec::new();
            let live: Vec<&crate::state::types::Rival> = s.rivals.iter().filter(|r| r.failedM.is_none()).collect();
            let all = room::in_hand_counts(s, None);
            for r in &live {
                nums.extend([room::ticket_of(s, &lp, &recs, r), room::min_equity(s, &lp, &recs, r), room::deployable(s, &lp, &recs, r),
                    room::deal_room(s, r, None, None), room::deal_room(s, r, None, Some(&all))]);
                match room::year_left(s, r) { Some((l, n)) => nums.extend([l, n]), None => nums.push(-1.0) }
            }
            let visit: Vec<String> = s.holdings.0.iter().map(|(k, _)| k.to_string())
                .chain(s.listings.iter().enumerate().filter(|(i, _)| i % 9 == 4).map(|(_, l)| l.bbl.clone())).collect();
            for b in &visit {
                nums.push(room::closes_at(s, b, None));
                let by = room::in_hand_counts(s, Some(b));
                for r in &live { nums.extend([room::deal_room(s, r, Some(b), None), room::deal_room(s, r, Some(b), Some(&by))]); }
            }
            ret(&nums.into_iter().map(crate::state::JsNum).collect::<Vec<_>>())
        }),
        // not a step: a bid round (propmarket.ts bidRound) on every 3rd listing and each of your deeds on offer,
        // by turns as listed, at the courthouse steps (open outcry), on an opening listing with its floor named,
        // and as a lender's sale; each round's room and view, then each bid as the round sorts them
        "bidAll" => return lots::with_parcels(|p| {
            use bidround::{bid_round, RoundListing};
            let snap = std::cell::RefCell::new(lots::TownSnap::new(s, p));
            let m = land::market_of(&s.econ);
            let lp = value::LandPx::new(&s.econ, m.as_ref());
            let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
            let (mut nums, mut words): (Vec<f64>, Vec<String>) = (Vec::new(), Vec::new());
            let mut lis: Vec<RoundListing> = s.listings.iter().enumerate().filter(|(i, _)| i % 3 == 1).map(|(_, l)| RoundListing {
                bbl: l.bbl.clone(), ask: l.ask.0, distress: l.distress == Some(true), reserve: l.reserve.map(|v| v.0),
                reason: l.reason.map(|x| x.as_str()), receiver_for: l.receiverFor.clone(), loan_basis: l.loanBasis.map(|v| v.0),
                listed_m: Some(l.listedM.0), cond: l.cond.map(|c| c.as_str()), cond_idx: l.condIdx.map(|v| v.0), ..Default::default()
            }).collect();
            for (_, h) in s.holdings.0.iter() {
                if let Some(sale) = &h.sale { lis.push(RoundListing { bbl: h.bbl.clone(), ask: sale.ask.0, listed_m: Some(sale.listedM.0), ..Default::default() }); }
            }
            for (j, li) in lis.iter_mut().enumerate() {
                match j % 4 {
                    1 => li.open = true,
                    2 => { li.opening = true; li.floor = Some(li.ask * 0.8); }
                    3 => { li.distress = true; li.reason = Some("receiver"); li.listed_m = None; }
                    _ => {}
                }
            }
            for li in &lis {
                let Some(rec) = recs(&li.bbl) else { nums.push(-2.0); continue };
                let lot = m.as_ref().and_then(|mk| firmplans::lot_of(s, &rec, mk));
                let (bids, n, view) = bid_round(s, &lp, &recs, &rec, li, lot.as_ref(), None);
                nums.extend([n, if view.is_some() { 1.0 } else { 0.0 }, bids.len() as f64]);
                for b in &bids {
                    nums.extend([b.r as f64, b.max, b.bid, b.afford, b.uw.v, b.uw.r, b.uw.re, b.uw.rd, b.uw.w, b.uw.g]);
                    words.push(b.plan.clone()); words.push(b.kind.to_string());
                }
            }
            ret(&(nums.into_iter().map(crate::state::JsNum).collect::<Vec<_>>(), words))
        }),
        // not a step: the tape's rounds as the month runs them (propmarket.ts bidRound with `tape`), on every
        // listing in turn and then each of your deeds on offer, each firm's look record kept between them
        // (planTapeLooks, tapeLook, noteTapePass); each round's room, then each bid as the round sorts them
        "tapeAll" => {
            let (looks, out) = lots::with_parcels(|p| {
                use bidround::{bid_round, RoundListing};
                let snap = std::cell::RefCell::new(lots::TownSnap::new(s, p));
                let m = land::market_of(&s.econ);
                let lp = value::LandPx::new(&s.econ, m.as_ref());
                let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
                let mut looks: bidround::Looks = s.rivals.iter().map(|r| r.looks.clone()).collect();
                let (mut nums, mut words): (Vec<f64>, Vec<String>) = (Vec::new(), Vec::new());
                let mut lis: Vec<RoundListing> = s.listings.iter().map(|l| RoundListing {
                    bbl: l.bbl.clone(), ask: l.ask.0, distress: l.distress == Some(true), reserve: l.reserve.map(|v| v.0),
                    reason: l.reason.map(|x| x.as_str()), receiver_for: l.receiverFor.clone(), loan_basis: l.loanBasis.map(|v| v.0),
                    listed_m: Some(l.listedM.0), cond: l.cond.map(|c| c.as_str()), cond_idx: l.condIdx.map(|v| v.0), tape: true, ..Default::default()
                }).collect();
                for (_, h) in s.holdings.0.iter() {
                    if let Some(sale) = &h.sale { lis.push(RoundListing { bbl: h.bbl.clone(), ask: sale.ask.0, listed_m: Some(sale.listedM.0), tape: true, ..Default::default() }); }
                }
                for li in &lis {
                    let Some(rec) = recs(&li.bbl) else { nums.push(-2.0); continue };
                    let lot = m.as_ref().and_then(|mk| firmplans::lot_of(s, &rec, mk));
                    // firmDeals.ts: a building to the room, a lot to the land room
                    let (bids, n, view) = if rec.class != crate::state::types::AssetClass::Land && rec.bldgArea.0 > 0.0 {
                        bid_round(s, &lp, &recs, &rec, li, lot.as_ref(), Some(&mut looks))
                    } else { let (b, n) = bidround::land_bid_round(s, &lp, &recs, &rec, li, lot.as_ref(), Some(&mut looks)); (b, n, None) };
                    nums.extend([n, if view.is_some() { 1.0 } else { 0.0 }, bids.len() as f64]);
                    for b in &bids {
                        nums.extend([b.r as f64, b.max, b.bid, b.afford]);
                        words.push(b.kind.to_string());
                    }
                }
                (looks, (nums.into_iter().map(crate::state::JsNum).collect::<Vec<_>>(), words))
            });
            for (r, l) in s.rivals.iter_mut().zip(looks) { r.looks = l; }
            return ret(&out);
        }
        // not a step: a land round (propmarket.ts landBidRound) on every lot listed, by turns as listed, with no
        // floor and as a lender's sale, and on every 13th lot in town at a price off its size; then what a forced sale
        // would fetch and ask (forcedSalePrice / forcedSaleBid, forcedSaleAsk) on every 4th listing and every 61st
        // lot, at its ask or a mark off its size
        "landBidAll" => return lots::with_parcels(|p| {
            use bidround::RoundListing;
            let snap = std::cell::RefCell::new(lots::TownSnap::new(s, p));
            let m = land::market_of(&s.econ);
            let lp = value::LandPx::new(&s.econ, m.as_ref());
            let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
            let mut nums: Vec<f64> = Vec::new();
            let mut j = 0usize;
            let mut lis: Vec<RoundListing> = Vec::new();
            for l in &s.listings {
                let Some(rec) = recs(&l.bbl) else { continue };
                if rec.class != crate::state::types::AssetClass::Land && rec.bldgArea.0 > 0.0 { continue; }
                let mut li = RoundListing {
                    bbl: l.bbl.clone(), ask: l.ask.0, distress: l.distress == Some(true), reserve: l.reserve.map(|v| v.0),
                    reason: l.reason.map(|x| x.as_str()), receiver_for: l.receiverFor.clone(), loan_basis: l.loanBasis.map(|v| v.0),
                    listed_m: Some(l.listedM.0), ..Default::default()
                };
                match j % 3 { 1 => li.floor = Some(0.0), 2 => { li.distress = true; li.reason = Some("receiver"); } _ => {} }
                j += 1;
                lis.push(li);
            }
            // ...and every 13th lot in town, offered at a price off its size
            let keys: Vec<&str> = p.keys().collect();
            for (i, k) in keys.iter().enumerate() {
                if i % 13 != 5 { continue; }
                let Some(rec) = recs(k) else { continue };
                if rec.class != crate::state::types::AssetClass::Land && rec.bldgArea.0 > 0.0 { continue; }
                lis.push(RoundListing { bbl: k.to_string(), ask: 2e5 + rec.lotArea.0 * 60.0, floor: if i % 2 == 0 { Some(0.0) } else { None }, ..Default::default() });
            }
            for li in &lis {
                let Some(rec) = recs(&li.bbl) else { continue };
                let lot = m.as_ref().and_then(|mk| firmplans::lot_of(s, &rec, mk));
                let (bids, n) = bidround::land_bid_round(s, &lp, &recs, &rec, li, lot.as_ref(), None);
                nums.extend([n, bids.len() as f64]);
                for b in &bids { nums.extend([b.r as f64, b.max, b.bid, b.afford, b.uw.rd, b.uw.w]); }
            }
            let visit: Vec<(String, Option<f64>)> = s.listings.iter().enumerate().filter(|(i, _)| i % 4 == 2).map(|(_, l)| (l.bbl.clone(), Some(l.ask.0)))
                .chain(keys.iter().enumerate().filter(|(i, _)| i % 61 == 11).map(|(_, k)| (k.to_string(), None))).collect();
            for (b, ask) in &visit {
                let Some(rec) = recs(b) else { nums.push(-2.0); continue };
                let mark = ask.unwrap_or(1e6 + rec.bldgArea.0 * 150.0 + rec.lotArea.0 * 40.0);
                let lot = m.as_ref().and_then(|mk| firmplans::lot_of(s, &rec, mk));
                let (px, who) = bidround::forced_sale_bid(s, &lp, &recs, &rec, b, mark, lot.as_ref());
                nums.extend([px, who.map_or(-1.0, |i| i as f64), bidround::forced_sale_ask(s, &lp, &recs, &rec, b, mark, lot.as_ref())]);
            }
            ret(&nums.into_iter().map(crate::state::JsNum).collect::<Vec<_>>())
        }),
        // not a step: negotiation.ts's rules on every listing (negotiation.rs), with its first four living firms' bids
        "negotiationAll" => {
            use negotiation as N;
            let (mut nums, mut words): (Vec<f64>, Vec<String>) = (Vec::new(), Vec::new());
            let live: Vec<&crate::state::types::Rival> = s.rivals.iter().filter(|r| r.failedM.is_none()).take(4).collect();
            let t = s.month.0;
            let pr = |x: f64| if x.is_nan() { -1.0 } else { x };
            for (i, l) in s.listings.iter().enumerate() {
                let a0 = l.ask.0;
                let f = l.reserve.map_or(a0 * 0.8, |v| v.0);
                let (rho, t0) = (a0 * 0.93, l.listedM.0);
                let te = if i % 5 == 3 { f64::INFINITY } else { l.expiresM.0 };
                let book = N::SellerBook { a0, t0, t_end: te, f, rho, wait: None };
                let bids: Vec<N::StandingBid> = live.iter().enumerate().map(|(k, r)| {
                    let price = crate::jsnum::round(a0 * (0.7 + 0.08 * k as f64 + 0.01 * (i % 7) as f64));
                    N::StandingBid {
                        id: format!("{}|firm:{}", l.bbl, r.id), price, p_fail: Some((k % 3) as f64 * 0.1),
                        deposit: if k % 2 == 1 { Some(crate::jsnum::round(price * 0.05)) } else { None },
                        counter: if k % 2 == 0 && i % 2 == 1 { Some(crate::jsnum::round(a0 * 0.98)) } else { None },
                        line: if k % 3 == 1 { Some((a0 * 1.05, t0 - 1.0)) } else { None },
                        f: if k == 1 { Some(f * 1.02) } else { None },
                        ask: if k == 2 { Some(if i % 2 == 1 { None } else { Some(a0 * 0.99) }) } else { None },
                        name_at: if k == 3 { Some(a0 * 0.95) } else { None },
                    }
                }).collect();
                for at in [t, if te.is_finite() { te } else { t + 1.0 }, (if te.is_finite() { te } else { t }) + 1.0] {
                    let (moves, expired) = N::seller_answer(&book, at, &bids);
                    nums.extend([if expired { 1.0 } else { 0.0 }, moves.len() as f64]);
                    for m in moves { nums.extend([m.price, if m.fin { 1.0 } else { 0.0 }]); words.push(m.kind.into()); words.push(m.id); }
                }
                for m in N::owner_answer(f, if i % 2 == 1 { None } else { Some(a0) }, a0 * 0.97, 0.1, if i % 3 != 0 { None } else { Some(f * 1.1) }, &bids) {
                    nums.push(pr(m.price)); words.push(m.kind.into()); words.push(m.id);
                }
                let mut xs: Vec<N::Finalist> = bids.iter().enumerate().map(|(k, b)| N::Finalist { price: b.price, walk: b.price * (0.95 + 0.1 * k as f64), dropped: k == 3 && i % 2 == 1, player: k == 0, finalist: false }).collect();
                for k in N::deadline_round(&mut xs, 1 + i % 3) { nums.extend([k as f64, xs[k].price, if xs[k].dropped { 1.0 } else { 0.0 }, if xs[k].finalist { 1.0 } else { 0.0 }]); }
                let line = N::read_line(a0, t0, te, if i % 4 == 0 { None } else { Some(a0 * 0.9) }, t, f);
                nums.extend([line.g, N::line_at(&line, a0, t + 3.0), N::ask_at(a0, f, t0, te, t + 1.0)]);
                for k in 0..bids.len() {
                    let w = a0 * (0.85 + 0.07 * k as f64);
                    let bk = N::BuyerBook {
                        w, rho_f: a0 * 0.9, b0: a0 * 0.7, t0: t - (k % 2) as f64, tb: if k == 0 { t } else { t + 2.0 + k as f64 }, h: 0.03 * (k as f64 + 1.0),
                        top: if k % 2 == 1 { Some(w * 0.97) } else { None }, rivals: if k == 2 { Some(3.0) } else { None },
                        seller: if k != 1 { Some((a0, if k == 3 { 0.0 } else { 0.06 })) } else { None },
                        alt: if i % 3 == 1 { Some(a0 * 0.02) } else { None }, fin: i % 2 == 1, line: if k == 3 && i % 2 == 0 { Some(line) } else { None },
                    };
                    nums.extend([N::bid_at(&bk, t + 1.0), N::kept_for(&bk, a0)]);
                    for a in [a0, a0 * 0.9, w * 1.1] {
                        let (kind, price, fin, why) = N::buyer_answer(&bk, t, a, i % 11 == 5 && k == 0);
                        nums.extend([pr(price), if fin { 1.0 } else { 0.0 }]); words.push(kind.into()); words.push(why.into());
                    }
                    if bk.line.is_some() { nums.push(N::wait_on_line(&bk, t, a0)); }
                    nums.extend([N::room_still(w, a0, k as f64, tables::VALUATION_SD), N::posted_opening(w, a0, if k == 0 { 0.0 } else { 0.06 * k as f64 })]);
                }
                nums.extend([N::tick_up(a0 * 1.2345), N::tick_down(a0 * 1.2345)]);
            }
            return ret(&(nums.into_iter().map(crate::state::JsNum).collect::<Vec<_>>(), words));
        }
        // not a step: the town's equity and each living firm's deal investors (investors.rs)
        "investorsAll" => {
            let (mut nums, mut words): (Vec<f64>, Vec<String>) = (Vec::new(), Vec::new());
            nums.extend([investors::city_attractiveness(&s.econ), investors::re_allocation(&s.econ)]);
            let p = investors::investor_pool(s).clone();
            for id in ["local", "family", "endowment", "pension"] { nums.push(investors::pool_left(&p, id)); }
            for k in 0..s.rivals.len() {
                if s.rivals[k].failedM.is_some() { continue; }
                let band = room::rival_band(s, &s.rivals[k]);
                words.push(band.to_string());
                nums.push(investors::rival_scale_mult(s, &s.rivals[k]));
                for pitch in [0.04, 0.08, 0.12] { nums.push(investors::pitch_appeal(pitch, 0.08, band)); }
                for eq in [0.0, 2e6, 3e7] {
                    let d = investors::deal_partners(s, k, eq, 0.05 + 0.01 * (k % 7) as f64);
                    nums.extend([d.g, d.g0, d.lp, if d.short { 1.0 } else { 0.0 }, d.sources.len() as f64]);
                    for (id, left) in &d.sources { words.push(id.to_string()); nums.push(*left); }
                }
            }
            for k in 0..s.rivals.len() {
                if s.rivals[k].failedM.is_some() || k % 4 != 1 { continue; }
                let d = investors::deal_partners(s, k, 3e7, 0.12);
                let bbl = s.rivals[k].bbls.first().cloned().unwrap_or_else(|| format!("jv-{k}"));
                investors::form_jv(s, k, &bbl, if k % 3 == 0 { 1e6 } else { 0.0 }, &d);
                nums.push(d.lp);
            }
            nums.push(investors::commit_local(s, 5e6));
            return ret(&(nums.into_iter().map(crate::state::JsNum).collect::<Vec<_>>(), words));
        }
        // not a step: a named firm as a seller (seller.rs) on every 3rd deed of each living firm's book, each way in
        // turn; then every 5th listing as the first living firm would price it, with no grade
        "sellerAll" => return lots::with_parcels(|p| {
            use seller::*;
            let snap = std::cell::RefCell::new(lots::TownSnap::new(s, p));
            let m = land::market_of(&s.econ);
            let lp = value::LandPx::new(&s.econ, m.as_ref());
            let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
            let lot_for = |rec: &crate::state::types::ParcelRecord| m.as_ref().and_then(|mk| firmplans::lot_of(s, rec, mk));
            let (mut nums, mut words): (Vec<f64>, Vec<String>) = (Vec::new(), Vec::new());
            let live: Vec<&crate::state::types::Rival> = s.rivals.iter().filter(|r| r.failedM.is_none()).collect();
            let mut j = 0usize;
            for r in &live {
                for (k, b) in r.bbls.iter().enumerate() {
                    if k % 3 != 1 { continue; }
                    let Some(rec) = recs(b) else { nums.push(-2.0); continue };
                    j += 1;
                    for px in [0.0, 5e5, 3e6, 4e7] { nums.extend([gains_tax_on(s, &lp, r, b, Some(&rec), px), disposal_net(s, &lp, r, b, Some(&rec), px)]); }
                    nums.push(redeploy_cost(s, r, 1e7));
                    let g = mark::asset_grade(s, r, &rec);
                    let v = appraise::conveyed_value(s, &lp, &rec, false, Some(g));
                    let why = [SaleWhy::Voluntary, SaleWhy::Forced, SaleWhy::Duress][j % 3];
                    let lot = lot_for(&rec);
                    let t = seller_terms(s, &lp, &recs, r, &rec, b, v, why, Some(g), lot.as_ref());
                    nums.extend([v, t.reserve, t.ask, t.in_use, t.read]);
                    if j % 3 == 0 { let (rs, a) = voluntary_terms(s, &lp, &recs, r, &rec, b, v, lot.as_ref()); nums.extend([rs, a]); }
                    if j % 3 == 1 {
                        let k = seller_terms_keeping(s, &lp, &recs, r, &rec, b, v, SaleWhy::Voluntary, Some(g), lot.as_ref(), Some((s.month.0 + 6.0 + (j % 30) as f64, if j % 2 == 1 { Some(v * 0.9) } else { None })));
                        nums.extend([k.reserve, k.ask, k.in_use, k.read]);
                    }
                    if j % 4 == 1 {
                        let o = duress_offer(s, &lp, &recs, r, b, &rec, j % 8 == 1, &lot_for);
                        let srec = recs(b).unwrap_or_else(|| rec.clone());
                        nums.extend([o.v, o.heard, o.desperate, o.quiet_ask, o.price, route_sale_net(o.price, s), duress_reserve(s, &lp, r, b, o.price, Some(&srec))]);
                        words.extend([o.why.unwrap_or("").to_string(), o.route.to_string(), o.credible.to_string(), o.rings.to_string()]);
                    }
                    if j % 5 == 2 { let (a, note) = rival_ask(s, &lp, &recs, r, b, &lot_for); nums.push(a); words.push(note); }
                }
            }
            if let Some(r0) = live.first() {
                for (i, l) in s.listings.iter().enumerate() {
                    if i % 5 != 2 { continue; }
                    let Some(rec) = recs(&l.bbl) else { continue };
                    let lot = lot_for(&rec);
                    let t = seller_terms(s, &lp, &recs, r0, &rec, &l.bbl, l.ask.0, [SaleWhy::Forced, SaleWhy::Voluntary][i % 2], None, lot.as_ref());
                    nums.extend([t.reserve, t.ask, t.in_use, t.read]);
                }
            }
            ret(&(nums.into_iter().map(crate::state::JsNum).collect::<Vec<_>>(), words))
        }),
        // not a step: every holder on the register as holderLife.ts reads it — its people (livesOf), its kind of
        // money and mind, the month its basis in two deeds was set, the lock-in on its gain, who manages its book
        // and until when, a divorce, its dated needs (alone and with two balloons) and an estate's clock; then
        // the share of individuals' buildings held by heirs (inheritedShare)
        // ownership.ts's holder books and the court's route (holderFloor.ts lenderReserve, reoReserve, defaultFloor)
        "holderBooksAll" => return lots::with_parcels(|p| {
            use holderbooks as hb;
            let mut snap = lots::TownSnap::new(s, p);
            let m = land::market_of(&s.econ);
            let lp = value::LandPx::new(&s.econ, m.as_ref());
            let mut nums: Vec<f64> = Vec::new();
            let bbls: Vec<String> = p.keys().enumerate().filter(|(i, _)| i % 17 == 3).map(|(_, b)| b.to_string()).collect();
            let mut desks: Vec<String> = s.econ.deskPx.as_ref().map_or_else(Vec::new, |d| d.keys().map(|k| k.to_string()).collect());
            desks.push("Nobody Savings".into());
            let mut deeds: Vec<hb::CfadsDeed> = Vec::new();
            for (i, bbl) in bbls.iter().enumerate() {
                let Some(rec) = lots::resolve_rec(p, s, &mut snap, bbl) else { nums.push(-2.0); continue };
                let dirt = rec.class == crate::state::types::AssetClass::Land || !(rec.bldgArea.0 > 0.0);
                let v = 4e5 + ((i * 7919) % 53) as f64 * 1.7e5;
                let noi = (0.03 + (i % 9) as f64 * 0.01) * v;
                let up = hb::deed_upkeep(s, &rec, v, dirt, flats::grade_of(s, &rec));
                nums.extend([up.leasing, up.capex]);
                deeds.push(hb::CfadsDeed { v, noi, dirt, up: Some(up) });
                let rate = [None, Some(6.5), Some(9.25)][i % 3];
                let mark = v * (0.8 + (i % 5) as f64 * 0.1);
                let noi_pre = if i % 4 == 0 { None } else { Some(noi) };
                nums.push(hb::court_recovery(s, rate, &rec, mark, noi_pre));
                for f in [0.0, 0.5, 0.97, 1.3] { nums.push(hb::recovery_floor(s, Some((f * mark, rate)), &rec, mark, noi_pre).unwrap_or(-1.0)); }
                nums.push(hb::default_floor(s, rate, &rec, mark, noi_pre));
                for ask in [0.0, 0.9 * mark, 1.2 * mark] { nums.push(hb::lender_reserve(s, &lp, &rec, bbl, (0.7 + (i % 4) as f64 * 0.2) * mark, rate, mark, ask)); }
                let d = &desks[i % desks.len()];
                nums.extend([hb::desk_coupon_pct(s, d, dirt), hb::desk_coupon_pct(s, d, !dirt),
                    hb::reo_reserve(s, &lp, &rec, bbl, d, (0.6 + (i % 6) as f64 * 0.15) * mark, mark, 1.05 * mark)]);
            }
            let mut j = 0;
            while j + 3 <= deeds.len() {
                let (cf, noi, cap) = hb::holder_cfads(s, &deeds[j..j + 1 + (j % 3)], (j % 5) as f64 * 1e5, (j % 7) as f64 * 3e4);
                nums.extend([cf, noi, cap]);
                j += 3;
            }
            nums.extend([hb::holder_reserve(5e5, 4e5, 0.0), hb::holder_reserve(3e5, 4e5, 2e4), hb::holder_reserve(3e5, 4e5, -1.0)]);
            ret(&nums)
        }),
        // holderFloor.ts's tax law and basis: the real price level, the gain and estate taxes, the deed's timeline and basis
        "holderTaxAll" => return lots::with_parcels(|p| {
            use holdertax as ht;
            let mut snap = lots::TownSnap::new(s, p);
            let m = land::market_of(&s.econ);
            let lp = value::LandPx::new(&s.econ, m.as_ref());
            let (mut nums, mut words): (Vec<f64>, Vec<String>) = (Vec::new(), Vec::new());
            for c in ["pension_sma", "core_open_end", "reit_listed", "reit_nontraded", "value_add_fund", "opportunity_fund", "land_fund",
                "family_office", "syndicator", "private_operator", "developer_owner", "merchant_builder", "owner_user", "cross_border"] { words.push(ht::capital_tax_status(c).into()); }
            let mut y = 1940.0;
            while y <= 2040.0 {
                nums.extend([ht::real_cre_level(y), firmbills::cpi_at(y)]);
                for st in ["individual", "estate", "corporate", "exempt"] { let r = ht::gain_rates(st, y); nums.extend([r.a1, r.a2]); }
                let (ex, rate) = ht::estate_tax_law(y, s);
                nums.extend([ex, rate]);
                y += 3.7;
            }
            let rs = [ht::gain_rates("individual", 2010.0), ht::gain_rates("corporate", 2020.0), ht::gain_rates("exempt", 2020.0)];
            for r in rs { for (g, d) in [(-1.0, 5.0), (3e5, 1e5), (1e5, 3e5), (2e6, 0.0)] { nums.push(ht::tax_on_gain(g, d, r)); } }
            for r in rs { for (pr, ab, d) in [(1e6, 4e5, 2e5), (1e6, 1.2e6, 0.0), (5e6, 1e6, 2e6)] {
                let net = ht::net_of_sale(pr, 0.03, ab, d, r);
                nums.extend([net, ht::price_for_net(net, 0.03, ab, d, r)]);
            } }
            for (i, ge) in [0.0, 8e5, 3e6, 6e6, 7.3e6, 2e7, 8e7].into_iter().enumerate() {
                for dm in [-60.0, 0.0, 150.0, 280.0, 400.0] {
                    let t = ht::estate_tax_on(ge, dm, s, if i % 2 == 1 { 1e6 } else { 0.0 }, 2e5);
                    nums.extend([t.ny, t.federal, t.total, t.rate, t.exclusion, ht::ny_estate_tax(ge, ht::year_of_month(dm), s), ht::scpa_commission(ge, dm, s)]);
                }
            }
            nums.push(ht::underpayment_rate_pct(s));
            let reg = owners::register(s, p);
            let mut seen = std::collections::HashSet::new();
            let mut bbls: Vec<String> = Vec::new();
            let mut add = |b: &str| { if p.get(b).is_some() && seen.insert(b.to_string()) { bbls.push(b.to_string()); } };
            for (i, b) in p.keys().enumerate() { if i % 23 == 2 { add(b); } }
            for c in s.comps.iter().flatten() { add(&c.bbl); }
            if let Some(l) = &s.propertyLog { for b in l.keys() { add(b); } }
            for (i, bbl) in bbls.iter().enumerate() {
                let Some(rec) = lots::resolve_rec(p, s, &mut snap, bbl) else { nums.push(-2.0); continue };
                let tl = ht::property_timeline(s, bbl);
                nums.push(tl.len() as f64);
                for e in &tl { nums.extend([e.m, if e.trade { 1.0 } else { 0.0 }, e.amount.unwrap_or(-1.0)]); }
                let ls = ht::last_sale(s, bbl);
                nums.extend([ls.map_or(-1.0, |x| x.0), ls.map_or(-1.0, |x| x.1)]);
                let v = 3e5 + ((i * 104729) % 61) as f64 * 2.3e5;
                let hs = [&reg[i % reg.len()], &reg[(i * 5 + 1) % reg.len()]];
                let who: [(f64, Option<&str>); 3] = [(hs[0].since.0, Some(&hs[0].id)), (hs[1].since.0, Some(&hs[1].id)), (1931.0, None)];
                for (since, id) in who {
                    let b = ht::holder_basis(s, &lp, &rec, bbl, since, id, v);
                    nums.extend([b.b, b.d, b.ab, b.bought_m.unwrap_or(-1.0), b.in_service_y, b.years_held]);
                }
                nums.extend([ht::depreciable_basis(&rec, &lp, v * 0.7, v), ht::depreciable_basis(&rec, &lp, v, 0.0), ht::depr_life_yrs(rec.class.as_str())]);
            }
            ret(&(nums, words))
        }),
        // holderFloor.ts holderView: the deed on the roll its holder holds, at its own read (conveyedDeed, ownerDisclosure, ownRead)
        "holderViewAll" => return lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let m = land::market_of(&s.econ);
            let lp = value::LandPx::new(&s.econ, m.as_ref());
            let mut nums: Vec<f64> = Vec::new();
            let reg = owners::register(s, p);
            let mut seen = std::collections::HashSet::new();
            let mut bbls: Vec<String> = Vec::new();
            let mut add = |b: &str| { if p.get(b).is_some() && seen.insert(b.to_string()) { bbls.push(b.to_string()); } };
            for (i, b) in p.keys().enumerate() { if i % 9 == 4 { add(b); } }
            for l in &s.listings { add(&l.bbl); }
            for b in s.holdings.keys() { add(b); }
            for b in s.approaches.keys() { add(b); }
            for (i, bbl) in bbls.iter().enumerate() {
                let Some(rec) = lots::resolve_rec(p, s, &mut snap, bbl) else { nums.push(-2.0); continue };
                let (value, vessel) = appraise::conveyed_deed(s, &lp, &rec, false, None);
                let own = appraise::owner_disclosure(&rec, &vessel, None);
                nums.extend([value, own.as_ref().map_or(-1.0, |d| d.roll.map_or(0, |r| r.len()) as f64), own.as_ref().and_then(|d| d.occ).unwrap_or(-1.0),
                    own.as_ref().and_then(|d| d.res_rent_psf).unwrap_or(-1.0), own.as_ref().and_then(|d| d.cond_idx).unwrap_or(-1.0)]);
                for id in [None, Some(reg[i % reg.len()].id.as_str())] {
                    let Some((v, val)) = holderfloor::holder_view(s, &lp, &rec, bbl, id) else { nums.push(-3.0); continue };
                    nums.extend([val, v.noi_pre, v.stab_pre, v.cond_idx, v.debt_a, v.debt_cap, v.rd, v.occ, v.to_let_y.unwrap_or(-1.0),
                        v.vac_gap.unwrap_or(-1.0), v.abate.unwrap_or(-1.0), v.catch_up, v.clearing]);
                }
                let v1 = dealview::deal_view_own(s, &lp, &rec, bbl, crate::jsnum::max(1.0, value), None, None, false, false, own, true, false);
                nums.push(match v1 {
                    Some(v1) => firmplans::own_read(s, &firmplans::street_reader(&format!("holder:{}", reg[(i * 3) % reg.len()].id), None), &rec, Some(&v1)),
                    None => -4.0,
                });
            }
            ret(&nums)
        }),
        // tenantMarket.ts locCtx: each firm's places that matter, and what its distance costs it
        "locCtxAll" => return lots::with_parcels(|p| {
            let c = locctx::loc_ctx(s, p);
            let mut nums: Vec<f64> = vec![c.m, c.at.len() as f64, c.ind.len() as f64, c.pts.values().map(|v| v.len()).sum::<usize>() as f64];
            for (i, (fid, q)) in c.at.iter().enumerate() {
                if i % 5 != 0 { continue; }
                nums.extend([fid, q[0], q[1], c.ind.get(fid).copied().unwrap_or(-1.0)]);
                let pts = c.pts_of(Some(fid)).unwrap_or(&[]);
                nums.push(pts.len() as f64);
                nums.extend(pts.iter().take(40));
            }
            if let Some(r) = s.econ.streetRolls.as_ref() { for (j, (_, roll)) in r.0.iter().enumerate() {
                if j % 3 != 0 { continue; }
                for t in &roll.t { let pc = tenantmkt::place_cost(c.pts_of(t.fid.map(|v| v.0)), c.at.get(t.fid.map_or(f64::NAN, |v| v.0)).copied(), tenantmkt::hour_cost(t)); nums.extend([pc.0, pc.1, pc.2]); }
            } }
            ret(&nums)
        }),
        // leasing.ts / absorption.ts / tenantBooks.ts: what the street's month reads of a building and a firm
        "creditAll" => return lots::with_parcels(|p| {
            use credit as cr;
            use crate::state::JsNum;
            cr::loc_memo_clear();
            let mut snap = lots::TownSnap::new(s, p);
            let mut dv = streetmonth::DeskViews::new(p);
            let sum = |x: &str| -> f64 { x.encode_utf16().enumerate().fold(0.0, |a, (i, c)| a + c as f64 * ((i % 7) + 1) as f64) };
            let mut nums: Vec<f64> = Vec::new();
            let bbls: Vec<String> = s.holdings.keys().map(|b| b.to_string()).collect();
            for b in &bbls {
                let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) else { nums.push(-1.0); continue };
                let h = s.holdings.get(b).unwrap().clone();
                let rr = cr::rollover_reserve(s, &mut dv, &rec, &h);
                let lv = cr::live_holding_value(s, &mut dv, &rec, &h);
                let ov = cr::owned_holding_value(s, &mut dv, p, &mut snap, &h);
                nums.extend([rr, lv, ov, cr::covenant_noi_yr(s, &rec, &h), cr::owned_holding_noi_yr_from_rec(s, &rec, &h)]);
            }
            let c = cr::line_sizing(s, &mut dv, p, &mut snap);
            let bind = match c.binding { "leverage" => 1.0, "cash flow" | "property equity" => 2.0, "receiver" => 3.0, _ => 4.0 };
            let (z0, z1, z2, z3) = c.sizes.unwrap_or((-1.0, -1.0, -1.0, -1.0));
            nums.extend([c.gav, c.debt, c.cut, c.limit, bind, z0, z1, z2, z3]);
            let sp = cr::spendable(s, &mut dv, p, &mut snap, true);
            nums.extend([sp.0, sp.1, sp.2]);
            if let Some(b0) = bbls.first() {
                let y = (s.month.0 / 12.0).floor();
                let h0 = s.holdings.get_mut(b0).unwrap();
                h0.yrApprY = Some(JsNum(y));
                h0.yrApprV = Some(JsNum(h0.yrApprV.map_or(1e6, |v| v.0) * 3.0));
            }
            let la = cr::loc_available(s, &mut dv, p, &mut snap);
            let fnow = cr::fundable_now(s, &mut dv, p, &mut snap, false);
            nums.extend([la, fnow]);
            let cats = ["leasing", "capex", "noi", "debtSvc", "dev", "taxes", "ga", "bought", "sold", "interest"];
            let amts = [5e4, 2.5e5, 1.2e6, 3e3, 7.7e5, 4e6, 1e5, 9e6, 2e4, 6e4];
            for i in 0..cats.len() {
                let b = if bbls.is_empty() { None } else { Some(bbls[(i * 3) % bbls.len()].clone()) };
                let bbl = if i % 4 == 3 { None } else { b };
                let paid = cr::fund_and_book(s, &mut dv, p, &mut snap, amts[i] * (1.0 + i as f64 / 7.0), cats[i], i % 3 != 2, bbl.as_deref());
                nums.extend([paid, s.cash.0, s.loc.balance.0, s.loc.drawnTotal.0, s.loc.parked.map_or(-1.0, |v| v.0)]);
            }
            let d = cr::draw_line_in_place(s, &mut dv, p, &mut snap, 3e5);
            nums.extend([d, s.cash.0]);
            s.cash = JsNum(-s.cash.0.abs() - 4e4);
            let cv = cr::cover_cash_shortfall(s, &mut dv, p, &mut snap);
            nums.extend([cv, s.cash.0, s.loc.balance.0, s.news.len() as f64, sum(s.news.first().map_or("", |n| n.text.as_str()))]);
            let f1 = cr::fund_cash_need(s, &mut dv, p, &mut snap, 5e5, false);
            let f2 = cr::fund_cash_need(s, &mut dv, p, &mut snap, 2e6, true);
            nums.extend([f1, f2, s.cash.0, s.loc.balance.0, s.loc.parked.map_or(-1.0, |v| v.0)]);
            let field = |v: &Option<serde_json::Value>, k: &str| -> f64 { v.as_ref().and_then(|v| v.get(k)).and_then(|x| x.as_f64()).unwrap_or(-1.0) };
            let by = s.books.last().map(|e| serde_json::to_value(e).unwrap());
            let bm = s.booksMonthly.as_ref().and_then(|v| v.last()).map(|e| serde_json::to_value(e).unwrap());
            let pl = s.pnl.as_ref().and_then(|v| v.last()).map(|e| serde_json::to_value(e).unwrap());
            for k in cats.iter().chain(["lpCalled", "borrowed"].iter()) { nums.extend([field(&by, k), field(&bm, k)]); }
            for k in ["noi", "leasing", "capex", "ga", "intInc", "taxes", "fees"] { nums.push(field(&pl, k)); }
            for b in &bbls {
                match s.deedCf.as_ref().and_then(|m| m.get(b)) {
                    Some(l) => nums.extend([l.cf.len() as f64, l.cf.iter().fold(0.0, |a, v| a + v.0), l.from.map_or(-1.0, |v| v.0)]),
                    None => nums.extend([-1.0, -1.0, -1.0]),
                }
            }
            if let Some(crate::state::Nullable::Val(f)) = &s.fund {
                nums.extend([f.cash.0, f.uncalled.0, f.called.0, f.deedTagged.map_or(-1.0, |v| v.0), f.deedSettled.map_or(-1.0, |v| v.0), f.gpAdvance.map_or(-1.0, |v| v.0), f.deedInvested.map_or(-1.0, |v| v.0)]);
            }
            ret(&nums)
        }),
        "leaseDeskAll" => return lots::with_parcels(|p| {
            use leasedesk as ld;
            use leasereads as lr;
            use streetmonth as sm;
            let mut snap = lots::TownSnap::new(s, p);
            let kk = ["office", "retail", "industrial"];
            let m = s.month.0;
            let sum = |x: &str| -> f64 { x.encode_utf16().enumerate().fold(0.0, |a, (i, c)| a + c as f64 * ((i % 7) + 1) as f64) };
            let looking: Vec<(f64, String, f64)> = s.econ.seekers.as_ref().map_or(Vec::new(), |v| v.iter().enumerate().filter(|(i, _)| i % 5 == 2).map(|(_, k)| (k.fid.0, k.r#use.as_str().to_string(), k.want.0)).take(6).collect());
            let mut dv = sm::DeskViews::new(p);
            let mut nums: Vec<f64> = Vec::new();
            let bbls: Vec<String> = s.holdings.keys().map(|b| b.to_string()).collect();
            for bbl in &bbls {
                let Some(rec) = lots::resolve_rec(p, s, &mut snap, bbl) else { nums.push(-1.0); continue };
                let wear = ld::cond_wear(&rec, m);
                { let h = s.holdings.get(bbl).unwrap(); nums.extend([ld::unlettable_remainder_sf(&rec, h, None), ld::supportable_occ(&s.econ, &rec, None), wear, ld::cap_plan_bill_mo(1e7 + bbl.len() as f64 * 1e5, wear, 1.8)]); }
                for k in kk {
                    {
                        let h = s.holdings.get(bbl).unwrap();
                        let (lo, hi) = ld::ti_band_psf_yr(&s.econ, &rec, h, k);
                        nums.extend([ld::unlettable_remainder_sf(&rec, h, Some(k)), ld::shell_share(&rec, h, k, m), lo, hi, ld::fit_out_psf(&s.econ, &rec, h, k, 60.0, 0.3, 1.1),
                            ld::fit_want_sf(&rec, 3000.0, lr::use_vacant_sf(&rec, h, k, Some(m)), Some(k)), ld::supportable_occ(&s.econ, &rec, Some(k))]);
                    }
                    let (ln_face, ln_pkg) = ld::letter_post(&s.econ, &rec, s.holdings.get(bbl).unwrap(), k);
                    nums.extend([ln_face, ln_pkg]);
                    let lt = ld::letter_terms(ln_face, ln_face * (1.0 - ln_pkg) * 0.95, 30.0, 84.0, k, 0.6);
                    nums.extend([lt.0, lt.1, lt.2]);
                    let h = s.holdings.get_mut(bbl).unwrap();
                    let mb = ld::match_block(&rec, h, k, 2500.0);
                    nums.extend([mb.as_ref().map_or(-1.0, |x| x.1), mb.as_ref().map_or(-1.0, |x| x.2), mb.as_ref().map_or(-1.0, |x| x.0.id.0), ld::block_id_for_sf(&rec, h, k, 4000.0).unwrap_or(-1.0)]);
                    let post_eff = ln_face * (1.0 - ln_pkg);
                    if !(lots::use_rentable_sf(&rec, k) > 0.0) { continue; }
                    let (cidx, cond, hcidx) = { let h = s.holdings.get(bbl).unwrap(); (h.condIdx.map_or_else(|| rent::initial_cond_idx(&rec, m, None), |c| c.0), h.condition.as_str(), h.condIdx.map(|c| c.0)) };
                    let sc = rent::overall_score(&rec, &s.econ, Some(k), Some(cidx));
                    let mkt = rent::use_rent_psf_yr(&rec, &s.econ, cond, k, hcidx);
                    for (fid, u, want) in &looking {
                        if u != k { continue; }
                        let Some((mut firm, fw)) = sm::seeker_firm(s, *fid, *want) else { nums.push(-2.0); continue };
                        let hb = sm::hold_back(s, &firm, k, false);
                        let o = sm::offer_for_player(s, &mut dv, &mut firm, k, crate::jsnum::min(fw, 9000.0), &rec, sc, mkt, post_eff, 60.0, false);
                        nums.extend([o.bid, o.res.unwrap_or(-1.0), o.patience_m.unwrap_or(-1.0), o.alt.as_deref().map_or(-1.0, sum), hb.0, hb.1]);
                        sm::release_seeker(s, Some(*fid));
                    }
                }
                let n = s.holdings.get(bbl).unwrap().tenants.len();
                for i in 0..n {
                    let mut t = s.holdings.get(bbl).unwrap().tenants[i].clone();
                    let use_ = t.r#use.map_or(rec.class.as_str(), |u| u.as_str()).to_string();
                    nums.extend([ld::suite_fit(&t), ld::bump_of(t.bumpPct), t.floorLo.map_or(-1.0, |v| v.0), t.floorHi.map_or(-1.0, |v| v.0), sum(ld::recovery_of(&t))]);
                    if !lots::is_commercial(&rec) || use_ == "multifamily" { continue; }
                    let ri = { let h = s.holdings.get(bbl).unwrap().clone(); ld::renewal_intent(s, &mut dv, &rec, &h, i) };
                    nums.extend([ri.p, ri.why.len() as f64, sum(&ri.why.join("|"))]);
                    let (cond, hcidx) = { let h = s.holdings.get(bbl).unwrap(); (h.condition.as_str(), h.condIdx.map(|c| c.0)) };
                    let (face, pkg) = ld::letter_post(&s.econ, &rec, s.holdings.get(bbl).unwrap(), &use_);
                    let sc = rent::overall_score(&rec, &s.econ, Some(&use_), hcidx);
                    let mk = rent::use_rent_psf_yr(&rec, &s.econ, cond, &use_, hcidx);
                    let tsf = t.sf.0;
                    let o = sm::offer_for_player(s, &mut dv, &mut t, &use_, tsf, &rec, sc, mk, face * (1.0 - pkg), 60.0, true);
                    s.holdings.get_mut(bbl).unwrap().tenants[i].tasteU = t.tasteU;
                    nums.extend([o.bid, o.res.unwrap_or(-1.0), o.patience_m.unwrap_or(-1.0), o.alt.as_deref().map_or(-1.0, sum), t.tasteU.map_or(-1.0, |v| v.0)]);
                }
            }
            nums.push(ld::labour_slack(&s.econ));
            for (sec, _) in tables::FIRM_PROFILE { nums.push(ld::industry_stress(&s.econ, sec)); }
            for a in 0..12 {
                let af = a as f64;
                let opt = ld::TourOpt { joint: af - 4.0, post: 20.0 + af, res: 15.0 + af * 0.7, u: if a % 3 != 0 { Some(0.1 * af) } else { None } };
                let alt = if a % 2 == 1 { Some(tenantmkt::DealSide { joint: af - 6.0, post: 19.0 + af, res: 14.0 + af * 0.5 }) } else { None };
                let t = ld::tour_open(&opt, alt.as_ref(), if a % 4 != 0 { 20.0 + af } else { 21.0 + af * 1.1 }, af / 24.0);
                nums.extend([t.0, t.1, t.2.unwrap_or(-1.0), t.3, t.4]);
                let mut loi: crate::state::types::LOI = serde_json::from_value(serde_json::json!({ "id": 1, "arrivedM": 0, "bbl": "x", "kind": "new", "name": "x", "sector": "finance", "credit": 1, "sf": 1000,
                    "rentPsf": 20.0 + af, "termM": 24.0 + af * 9.0, "tiPsf": af * 3.0, "freeM": (a % 5) as f64, "net": false, "expiresM": 9 })).expect("a letter");
                if a % 3 != 0 { loi.openTiPsf = Some(crate::state::JsNum(af * 4.0)); }
                if a % 4 != 0 { loi.bumpPct = Some(crate::state::JsNum(1.0 + af / 4.0)); }
                nums.extend([ld::net_effective_psf(&loi, loi.rentPsf.0, loi.tiPsf.0, None, None), ld::net_effective_psf(&loi, 30.0, 10.0, Some(2.0), Some(3.0)), ld::avg_rent_with_bump(25.0, af / 3.0, 12.0 + af * 7.0)]);
                let alt_b = format!("1000{a}");
                ld::stamp_reservation(&mut loi, 18.0 + af, if a % 2 == 1 { Some(22.0 + af) } else { None }, Some(af * 1.6), if a % 3 != 0 { Some(alt_b.as_str()) } else { None });
                nums.extend([loi.resNE.map_or(-1.0, |v| v.0), loi.patienceM.map_or(-1.0, |v| v.0), loi.altBbl.as_deref().map_or(-1.0, sum)]);
            }
            ret(&nums)
        }),
        "leaseReadsAll" => return lots::with_parcels(|p| {
            use leasereads as lr;
            let mut snap = lots::TownSnap::new(s, p);
            let kk = ["office", "retail", "industrial"];
            let m = s.month.0;
            let mut nums: Vec<f64> = Vec::new();
            {
                let mk = land::market_of(&s.econ);
                let lp = value::LandPx::new(&s.econ, mk.as_ref());
                let e = &s.econ;
                for (_, h) in s.holdings.0.iter() {
                    let Some(rec) = lots::resolve_rec(p, s, &mut snap, &h.bbl) else { nums.push(-1.0); continue };
                    nums.extend([lr::vacant_sf(&rec, h), lr::commercial_sf(&rec), lr::not_ready_sf(h, m, None)]);
                    for k in kk {
                        nums.extend([lr::expense_load_psf(&lp, &rec, e, h.condition.as_str(), k, h.assessed.map(|v| v.0)), lr::expense_load_psf(&lp, &rec, e, h.condition.as_str(), k, None),
                            lr::use_vacant_sf(&rec, h, k, Some(m)), lr::use_vacant_sf(&rec, h, k, None), lr::not_ready_sf(h, m, Some(k)),
                            lr::marketed_age_m(h, k, m), lr::current_ask_psf_yr(&rec, e, h, k), lr::current_package(e, h, k), lr::loc_band_of(&rec, k)]);
                    }
                }
                let bbls: Vec<String> = e.streetRolls.as_ref().map_or(Vec::new(), |r| r.keys().map(|b| b.to_string()).collect());
                for (i, bbl) in bbls.iter().enumerate() {
                    if i % 7 != 0 { continue; }
                    let Some(rec) = lots::resolve_rec(p, s, &mut snap, bbl) else { nums.push(-1.0); continue };
                    let cond = flats::grade_of(s, &rec);
                    for k in kk { nums.extend([lr::expense_load_psf(&lp, &rec, e, cond, k, None), lr::loc_band_of(&rec, k)]); }
                }
                for a in 0..30usize {
                    let k = kk[a % 3];
                    nums.extend([lr::credit_of_size(k, 300.0 * crate::fmath::pow(1.4, a as f64)), lr::reach_of(a as f64 - 2.0, a % 7 == 0), lr::renewal_refresh_share(a as f64 / 2.0 - 1.0),
                        lr::make_ready_months(["office", "retail", "industrial", "multifamily"][a % 4])]);
                }
                for i in 0..tables::INDUSTRY_IDS.len() { for c in [0.0, 1.0, 2.0] { nums.push(lr::chosen_term_m(e, c, Some(i as f64), None)); } }
                if let Some(r) = e.streetRolls.as_ref() { for (_, r) in r.0.iter() { for t in &r.t { if let Some(f) = t.fin.as_ref() { nums.push(lr::fin_grade(f)); } } } }
            }
            for (sec, _) in tables::FIRM_PROFILE { for k in kk.iter() {
                nums.push(lr::rent_capacity(&mut s.econ, Some(sec), k));
            } }
            nums.push(lr::rent_capacity(&mut s.econ, None, "office"));
            ret(&nums)
        }),
        // tenantMarket.ts: the landlord's book, a firm's worth, move and hours, the bargain, a lease's shape and the comp it leaves
        "tenantMarketAll" => return lots::with_parcels(|p| {
            use tenantmkt as tm;
            use crate::state::types::LandlordAsk;
            use crate::state::{JsMap, JsNum};
            let e = &s.econ;
            let kk = ["office", "retail", "industrial"];
            let mut nums: Vec<f64> = Vec::new();
            let mut books: Vec<&JsMap<LandlordAsk>> = Vec::new();
            if let Some(r) = e.streetRolls.as_ref() { for (_, r) in r.0.iter() { if let Some(a) = r.ask.as_ref() { books.push(a); } } }
            for (_, h) in s.holdings.0.iter() { if let Some(a) = h.ask.as_ref() { books.push(a); } }
            let pl = |nums: &mut Vec<f64>, l: &LandlordAsk| nums.extend([l.a.0, l.c.0, l.t.0, l.m.0]);
            let month = s.month.0;
            let mut i = 0usize;
            for b in &books { for k in kk {
                let Some(l0) = b.get(k) else { continue };
                i += 1;
                if i % 3 != 0 { continue; }
                let mkt = e.rentIdx.get(k).map_or(20.0, |v| v.0) * (0.7 + 0.1 * (i % 7) as f64);
                for v in 0..6usize {
                    let mut l = l0.clone();
                    let o = tm::Review { m: month + (v % 3) as f64, months_to_let: [2.0, 8.0, 20.0, 40.0][v % 4], dark_m: if v % 5 == 0 { None } else { Some([0.0, 3.0, 12.0, 30.0][(v + i) % 4]) },
                        stressed: v % 2 == 1, infl12: 0.01 * (v + 1) as f64, hold_face: v == 3, going: 1.0 + 0.05 * (i % 5) as f64, cap: 1.0 };
                    tm::review_ask(&mut l, e, k, mkt, &o);
                    pl(&mut nums, &l);
                }
                for v in 0..4usize {
                    let mut l = l0.clone();
                    tm::note_letting(&mut l, k, [0.0, 2.0, 9.0, 20.0][v], [1.0, 0.5, 0.0, 1.0][(v + i) % 4], v == 2);
                    pl(&mut nums, &l);
                    let post = tm::posted_eff(l0);
                    nums.push(tm::reservation(l0, k, post, [36.0, 84.0, 120.0, 6.0][v], v % 2 == 0, v == 3, [2.0, 12.0, 30.0, 0.0][(v + i) % 4], e));
                    let mut c = l0.clone();
                    tm::note_contest(&mut c, [post * 0.9, post * 1.1, l0.a.0 * 1.2, f64::NAN][v], v == 1);
                    pl(&mut nums, &c);
                    nums.push(tm::dark_cost_step(k, post * (0.8 + 0.1 * v as f64), mkt, tm::taste(k) * mkt, [1.0, 6.0, 18.0, 40.0][(v + i) % 4], if v % 2 == 1 { Some(7.0 * v as f64) } else { None }));
                }
            } }
            for k in kk {
                let mut book = JsMap::new(); let l = tm::ask_of(&mut book, k, e, 31.5, month).clone(); pl(&mut nums, &l);
                let mut bad = JsMap::new(); bad.set(k, LandlordAsk { a: JsNum(f64::NAN), c: JsNum(f64::NAN), t: JsNum(4.0), m: JsNum(2.0) });
                let l = tm::ask_of(&mut bad, k, e, 12.25, month).clone(); pl(&mut nums, &l);
                nums.extend([tm::comps_package(e, k), tm::comps_face(e, 25.0, k)]);
            }
            let mut j = 0usize;
            if let Some(r) = e.streetRolls.as_ref() { for (_, r) in r.0.iter() { for t in &r.t {
                let jj = j; j += 1;
                if jj % 5 != 0 { continue; }
                let k = t.r#use.map_or("office", |u| u.as_str());
                if k == "multifamily" { continue; }
                let q = tm::tenant_quality_terms(t.quality.map_or(50.0, |v| v.0), 30.0 + (j % 60) as f64);
                nums.extend([tm::tenant_heads(t), tm::hour_cost(t), tm::move_cost_psf_yr(e, k, 12.0 + (j % 120) as f64, if j % 3 != 0 { Some(t) } else { None }, t.sf.0), q.0, q.1, q.2, q.3]);
                nums.push(tm::worth_of(t, k, 20.0 + (j % 40) as f64, 20.0 + (j % 70) as f64, t.sf.0, (j % 11) as f64 * 1e4, if j % 4 != 0 { Some(0.3 + (j % 9) as f64 * 0.3) } else { None }, 0.8 + (j % 5) as f64 * 0.1));
            } } }
            let recs: Vec<&crate::state::types::ParcelRecord> = p.0.iter().enumerate().filter(|(n, _)| n % 97 == 5).map(|(_, (_, r))| r).collect();
            let mut pts: Vec<f64> = Vec::new();
            for (n, rec) in recs.iter().enumerate() { if let Some(q) = tm::pos_of(rec) { pts.extend([q[0], q[1], 0.01 * (n % 9) as f64, if n % 3 == 1 { 1.0 } else { 0.0 }]); } }
            for (n, rec) in recs.iter().take(20).enumerate() { let c = tm::place_cost(Some(&pts), tm::pos_of(rec), 10.0 + n as f64); nums.extend([c.0, c.1, c.2]); }
            nums.extend([tm::place_cost(None, None, 1.0).0, tm::place_cost(Some(&pts), Some([0.0, 0.0]), 0.0).1]);
            for a in 0..40usize {
                let af = a as f64;
                let best = tm::DealSide { post: 20.0 + af, joint: (a % 7) as f64 - 3.0, res: 15.0 + af * 0.8 };
                let second = if a % 3 != 0 { Some(tm::DealSide { post: 18.0 + (a % 11) as f64, joint: (a % 5) as f64 - 2.5, res: 12.0 + (a % 9) as f64 }) } else { None };
                nums.extend([tm::bargain(&best, second.as_ref()), tm::deal_eff(&best, second.as_ref()), tm::firm_walk_away(&best, second.as_ref()), tm::bid_ceiling(&best, second.as_ref(), 10.0 + af),
                    tm::contest_price(10.0 + af, 30.0, if a % 4 != 0 { 25.0 } else { f64::NAN })]);
                let k = kk[a % 3];
                let sh = tm::lease_shape(30.0 + (a % 13) as f64, 18.0 + (a % 17) as f64, (a % 4) as f64, [12.0, 36.0, 60.0, 84.0, 120.0][a % 5], if a % 8 == 7 { "multifamily" } else { k }, [1.0, 0.15, 0.5][a % 3]);
                nums.extend([sh.0, sh.1, tm::free_ceil_m(6.0 * af, k), tm::gumbel(af / 39.0), tm::ask_elasticity(k, 20.0 + af, tm::taste(k) * 25.0), tm::post_months_to_let(k, 20.0 + af, 25.0, tm::taste(k) * 25.0, 9.0),
                    tm::best_months_to_let(1.0 + af / 7.0), tm::foot_factor(k, if a % 6 != 0 { Some(af / 9.0) } else { None }), tm::going_rent(k, 30.0, 1.1)]);
            }
            let mut e2 = s.econ.clone();
            if e2.comps.is_none() { e2.comps = Some(JsMap::new()); }
            for a in 0..30usize {
                let af = a as f64;
                tm::record_lease(&mut e2, ["office", "retail", "industrial", "multifamily"][a % 4], month - (a % 9) as f64, 30.0 + af, 25.0 + af * 0.5, if a % 6 != 0 { 28.0 } else { 0.0 }, 1000.0 + af * 333.3, (a % 5) as f64, 0.9 + 0.01 * af, a % 2 == 0, if a % 3 != 0 { Some(af / 10.0) } else { None }, None);
            }
            ret(&(nums, e2.comps))
        }),
        // holderFloor.ts: the holder's keep, its floor and its closing's tax (holderAccounts, tapeHazard, streetPrepayPenalty), and the premium a price reveals
        "streetShopAll" => return lots::with_parcels(|p| {
            use streetloans as sl;
            use std::collections::HashMap;
            let mut snap = lots::TownSnap::new(s, p);
            let (mut nums, mut words): (Vec<f64>, Vec<String>) = (Vec::new(), Vec::new());
            let reg = owners::register(s, p);
            let loans: Vec<crate::state::types::StreetLoan> = s.streetLoans.as_ref().map_or(Vec::new(), |l| l.0.iter().map(|(_, x)| x.clone()).collect());
            for (i, x) in loans.iter().enumerate() {
                let (interest, amort) = sl::street_debt_service(s, x);
                nums.extend([interest, amort]);
                if i % 4 != 0 { continue; }
                nums.extend([sl::room_of(s, &x.lender, &x.holderId, 0.0, None), sl::room_of(s, &x.lender, &x.holderId, x.balance.0, None)]);
                let mut more = HashMap::new(); more.insert(x.lender.clone(), 2e6);
                nums.push(if sl::desk_has_room(s, &x.lender, &x.holderId, x.balance.0 * 0.5, &HashMap::new(), 0.0, None) { 1.0 } else { 0.0 });
                nums.push(if sl::desk_has_room(s, &x.lender, &x.holderId, x.balance.0 * 0.5, &more, x.balance.0, None) { 1.0 } else { 0.0 });
            }
            // the shop and the notes it writes (noteCompetition records each contest)
            let mut extra: HashMap<String, f64> = HashMap::new();
            let out = |nums: &mut Vec<f64>, words: &mut Vec<String>, l: &Option<crate::state::types::StreetLoan>| match l {
                None => nums.push(-3.0),
                Some(l) => { nums.extend([l.balance.0, l.ratePct.0, l.spread.map_or(-1.0, |v| v.0), l.originM.0, l.maturityM.0, l.noiYr.0, l.value.0]); words.extend([l.lender.clone(), l.product.clone(), l.klass.clone()]); }
            };
            for (i, x) in loans.iter().enumerate().filter(|(i, _)| i % 7 == 3).map(|(_, x)| x).take(30).enumerate() {
                let Some(h) = reg.iter().find(|c| c.id == x.holderId) else { nums.push(-1.0); continue };
                let Some(rec) = lots::resolve_rec(p, s, &mut snap, &x.bbl) else { nums.push(-2.0); continue };
                let dirt = x.klass == "land";
                let d = sl::Deed { bbl: x.bbl.clone(), h: h.clone(), v: x.value.0, noi: x.noiYr.0, dirt, klass: x.klass.clone(), read: sl::read_of(s, Some(&rec)), up: None };
                let a = sl::write_loan(s, &d, x.value.0 * 0.55, (i % 40) as f64, None, false);
                out(&mut nums, &mut words, &a);
                let other = |q: &sl::Offer| q.lender != x.lender;
                let b = sl::write_loan(s, &d, x.value.0 * 0.7, 0.0, Some(&other), true);
                out(&mut nums, &mut words, &b);
                let c = sl::buyer_loan(s, &d, x.value.0 * (0.4 + (i % 4) as f64 * 0.1), &extra);
                out(&mut nums, &mut words, &c);
                if let Some(l) = c { *extra.entry(l.lender.clone()).or_insert(0.0) += l.balance.0; }
            }
            ret(&(nums, words))
        }),
        "holderFloorAll" => return lots::with_parcels(|p| {
            use holderfloor as hf;
            let mut snap = lots::TownSnap::new(s, p);
            let (mut nums, mut words): (Vec<f64>, Vec<String>) = (Vec::new(), Vec::new());
            let reg = owners::register(s, p);
            let mut reveal: Vec<(crate::state::types::Holder, crate::state::types::ParcelRecord, String, dealview::DealView, f64)> = Vec::new();
            {
                let m = land::market_of(&s.econ);
                let lp = value::LandPx::new(&s.econ, m.as_ref());
                let mut seen = std::collections::HashSet::new();
                let mut bbls: Vec<String> = Vec::new();
                let mut add = |b: &str| { if p.get(b).is_some() && seen.insert(b.to_string()) { bbls.push(b.to_string()); } };
                for (i, b) in p.keys().enumerate() { if i % 13 == 6 { add(b); } }
                for l in &s.listings { add(&l.bbl); }
                if let Some(sl) = &s.streetLoans { for (i, b) in sl.keys().enumerate() { if i % 5 == 0 { add(b); } } }
                let fl = |nums: &mut Vec<f64>, words: &mut Vec<String>, f: Option<hf::Floor>| {
                    let Some(f) = f else { nums.push(-5.0); return };
                    nums.extend([f.k, f.r, f.c, f.b, f.d, f.ab, f.bought_m.unwrap_or(-1.0), f.years_held, f.prepay, f.tax_at_k, f.t_def, f.lambda_s, f.lambda_d,
                        f.f_tax, f.f_exch.unwrap_or(-1.0), if f.exchange { 1.0 } else { 0.0 }, f.f]);
                    words.extend([f.status.to_string(), f.capital.to_string(), f.route.to_string()]);
                    if let Some(e) = f.estate {
                        nums.extend([e.exit_m, e.due_m, if e.extended { 1.0 } else { 0.0 }, e.taxable, e.exclusion, e.rate, e.tax, e.cash, e.shortfall, e.rate_pct, e.months_to_sell, e.carry]);
                    }
                };
                let st = |nums: &mut Vec<f64>, words: &mut Vec<String>, t: hf::SaleTax| { nums.extend([t.tax, t.gain, t.d, t.ab]); words.extend([t.status.to_string(), t.route.to_string()]); };
                for (i, bbl) in bbls.iter().enumerate() {
                    let Some(rec) = lots::resolve_rec(p, s, &mut snap, bbl) else { nums.push(-2.0); continue };
                    let h0 = owners::holder_of(s, p, &mut snap, bbl).unwrap_or_else(|| reg[i % reg.len()].clone());
                    for h in [h0, reg[(i * 7) % reg.len()].clone(), reg[(i * 11 + 3) % reg.len()].clone()] {
                        let Some((view, value)) = hf::holder_view(s, &lp, &rec, bbl, Some(&h.id)) else {
                            nums.push(-3.0);
                            let t = hf::holder_sale_tax(s, p, &mut snap, &lp, &h, &rec, bbl, 1e6 + i as f64 * 1e4);
                            st(&mut nums, &mut words, t);
                            continue;
                        };
                        let k = hf::holder_keep(s, &h, &rec, &view, Some(bbl), None);
                        nums.extend([k.k, k.r, k.premium_pp, if k.revealed { 1.0 } else { 0.0 }]);
                        words.push(k.capital.to_string());
                        let f = hf::holder_floor(s, p, &mut snap, &lp, &h, &rec, bbl, &view, value, None);
                        fl(&mut nums, &mut words, f);
                        let t = hf::holder_sale_tax(s, p, &mut snap, &lp, &h, &rec, bbl, value * (0.8 + (i % 5) as f64 * 0.1));
                        st(&mut nums, &mut words, t);
                        if reveal.len() < 40 && i % 3 == 0 { reveal.push((h.clone(), rec.clone(), bbl.clone(), view.clone(), value * (0.7 + (i % 7) as f64 * 0.1))); }
                    }
                }
                if let Some(sl) = &s.streetLoans {
                    for (b, x) in sl.0.iter() {
                        nums.extend([hf::street_prepay_penalty(x, s.month.0, &s.econ), hf::street_prepay_penalty(x, s.month.0 + 30.0, &s.econ), b.encode_utf16().count() as f64]);
                    }
                }
                let cls: Vec<&'static str> = s.listings.iter().map(|l| lots::resolve_rec(p, s, &mut snap, &l.bbl).map_or("land", |r| r.class.as_str())).collect();
                let comps: &[crate::state::types::Comp2] = s.comps.as_deref().unwrap_or(&[]);
                for k in ["office", "retail", "industrial", "multifamily", "land"] {
                    nums.extend([hf::tape_hazard(comps, &cls, k, s.month.0), hf::tape_hazard(comps, &[], k, s.month.0)]);
                }
            }
            for (h, rec, bbl, view, px) in reveal {
                match hf::reveal_premium(s, &h, &rec, &bbl, &view, px) {
                    None => nums.push(-6.0),
                    Some(r) => nums.extend([r.pp.0, r.px.0, if r.overpaid == Some(true) { 1.0 } else { 0.0 }, r.kx.map_or(-1.0, |v| v.0)]),
                }
            }
            ret(&(nums, words))
        }),
        "holderLifeAll" => return lots::with_parcels(|p| {
            use holderlife as hl;
            let (mut nums, mut words): (Vec<f64>, Vec<String>) = (Vec::new(), Vec::new());
            let keys: Vec<&str> = p.keys().collect();
            let person = |nums: &mut Vec<f64>, words: &mut Vec<String>, x: &crate::state::types::LifePerson| {
                nums.extend([x.bornM.0, x.diedM.0]); words.push(x.role.as_str().to_string()); words.push(x.sex.as_str().to_string());
            };
            for (i, h) in owners::register(s, p).iter().enumerate() {
                let l = hl::lives_of(s, h);
                nums.extend([l.gen, l.anchor_m, l.principals.len() as f64, l.heirs.len() as f64, if l.collateral { 1.0 } else { 0.0 }, l.basis.0]);
                words.push(l.form.as_str().to_string()); words.push(l.basis.1.to_string());
                for x in &l.principals { person(&mut nums, &mut words, x); }
                for x in &l.heirs { person(&mut nums, &mut words, x); }
                match l.estate { Some(e) => nums.extend([e.0, e.1, e.2, e.3]), None => nums.push(-1.0) }
                let hm = hl::holder_mind(s, h);
                words.push(hm.capital.to_string()); words.push(hm.plans.join(",")); words.push(hm.tax.to_string());
                nums.extend([hm.premium_pp, hm.ltv_target, hm.ltv_max]);
                for b in [keys[(i * 7) % keys.len()], keys[(i * 13 + 5) % keys.len()]] { nums.push(hl::holder_basis_month(s, h, b)); }
                nums.extend([hl::lock_in_share(s, h, 0.06).unwrap_or(-1.0), if hl::self_managed(s, h) { 1.0 } else { 0.0 },
                    hl::manages_until_m(s, h).unwrap_or(-1.0), hl::self_management_to(s, hl::manages_until_m(s, h), 1e5, 0.07), hl::divorce_m_of(s, h, &l).unwrap_or(-1.0)]);
                let m = s.month.0;
                let mat = [hl::Maturing { balance: 1e6, value: 1.2e6, maturity_m: m + 3.0, gap: if i % 2 == 1 { Some(5e4) } else { None } },
                    hl::Maturing { balance: 2e6, value: 1e6, maturity_m: m + 30.0, gap: None }];
                nums.extend([hl::dated_needs(s, h, 12.0, None), hl::dated_needs(s, h, 36.0, Some(&mat)), hl::estate_death_m(s, h).unwrap_or(-1.0)]);
            }
            nums.push(hl::inherited_share());
            ret(&(nums.into_iter().map(crate::state::JsNum).collect::<Vec<_>>(), words))
        }),
        "residualAll" => return lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let (mut nums, mut words): (Vec<f64>, Vec<String>) = (Vec::new(), Vec::new());
            let Some(mk) = land::market_of(&s.econ) else { return ret(&(vec![crate::state::JsNum(-99.0)], words)) };
            let pk = |i: Option<usize>| i.map_or(String::new(), |i| crate::land::products::PRODUCTS[i].key.to_string());
            let work = |nums: &mut Vec<f64>, w: &crate::land::Work| nums.extend([w.stab_noi, w.exit_yield_pct, w.tax_pct, w.forgone, w.carry, w.queue, w.months]);
            for b in p.keys() {
                let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
                match land::residual_scheme(&rec, &s.econ, &mk) {
                    Err(()) => nums.push(-99.0),
                    Ok(None) => nums.push(-1.0),
                    Ok(Some(x)) => {
                        nums.extend([x.psf, x.value_psf, x.cost_psf, x.usable, x.floors, x.coverage]);
                        work(&mut nums, &x.work);
                        let up = land::scheme_upkeep(&s.econ, &land::as_built(&rec, &x.built), x.work.stab_noi, s.econ.m.map_or(0.0, |m| m.0));
                        nums.extend([up.0, up.1, up.2, up.3]);
                        words.extend([land::class_of(x.use_).to_string(), pk(x.product)]);
                        nums.push(x.all.len() as f64);
                        for (u, psf, sc) in &x.all {
                            words.push(land::class_of(*u).to_string());
                            nums.push(*psf);
                            match sc {
                                None => nums.push(-1.0),
                                Some(sc) => { nums.extend([sc.cost_psf, sc.usable, sc.floors, sc.coverage]); work(&mut nums, &sc.work); words.push(pk(sc.product)); }
                            }
                        }
                    }
                }
            }
            ret(&(nums.into_iter().map(crate::state::JsNum).collect::<Vec<_>>(), words))
        }),
        "workoutParts" => return lots::with_parcels(|p| {
            use workout as W;
            use crate::state::JsNum;
            let mut out: Vec<f64> = Vec::new();
            let mut desks: Vec<String> = Vec::new();
            out.push(W::extension_fee_pct(s, "nobody")); out.push(W::extension_bump_pct(s, "nobody"));
            let live: Vec<usize> = (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none()).collect();
            for (k, &i) in live.iter().enumerate() {
                let (noi, aum) = (s.rivals[i].markNoi.map_or(0.0, |x| x.0), s.rivals[i].aum.map_or(0.0, |x| x.0));
                let names: Vec<String> = s.lenders.as_deref().unwrap_or(&[]).iter().map(|l| l.name.clone()).collect();
                for n in &names {
                    let b = |x: bool| if x { 1.0 } else { 0.0 };
                    out.push(b(W::desk_will_extend(s, n, None)));
                    out.push(b(W::desk_will_extend(s, n, Some((noi, noi * [0.5, 1.0, 2.0][k % 3])))));
                    out.push(W::extension_fee_pct(s, n)); out.push(W::extension_bump_pct(s, n));
                }
                let mut snap = lots::TownSnap::new(s, p);
                for b in s.rivals[i].bbls.clone() {
                    desks.push(W::desk_for(s, &s.rivals[i], &b));
                    if let Some(rec) = lots::resolve_rec(p, s, &mut snap, &b) { out.push(W::held_growth(s, &s.rivals[i], &rec, [0.02, 0.06, 0.0, -0.01][k % 4])); }
                }
                out.push(W::line_room(s, &s.rivals[i], aum, noi, aum * [0.0, 0.2, 0.9][k % 3]));
                out.push(W::recall_share(s, &s.rivals[i])); out.push(W::recallable(s, &s.rivals[i]));
                out.push(W::call_capital(s, i, [5e4, 2e5, 3e6, 1e9][k % 4]));
                let r = &s.rivals[i];
                out.push(r.cash.0); out.push(r.uncalled.map_or(-1.0, |x| x.0)); out.push(r.distributed.map_or(-1.0, |x| x.0)); out.push(r.distRecent.map_or(-1.0, |x| x.0));
                out.push(tables::EXTENSION_M);
            }
            ret(&(out.into_iter().map(JsNum).collect::<Vec<_>>(), desks))
        }),
        // rivalDebt.ts markPayments and settleSale on every living firm (test/rs-step.mjs loanBookSettle)
        "loanBookSettle" => {
            use rivaldebt as D;
            let mut out: Vec<f64> = Vec::new();
            let live: Vec<usize> = (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none()).collect();
            for (k, &i) in live.iter().enumerate() {
                let r = &s.rivals[i];
                let per = r.markNoi.map_or(0.0, |x| x.0) / crate::jsnum::max(1.0, r.bbls.len() as f64);
                let (_, _, by) = firmbills::monthly_service(s, r);
                let shortfall = if k % 3 == 0 { 0.0 } else { crate::jsnum::max(0.0, -r.cash.0) + (k % 3) as f64 * 2e5 };
                let ext: Vec<String> = r.extendedTo.as_ref().map_or(Vec::new(), |e| e.keys().map(|k| k.to_string()).collect());
                let noi_of = |b: &str| per * (0.4 + (b.encode_utf16().last().unwrap_or(0) % 10) as f64 / 10.0);
                let extended = |b: &str| ext.iter().any(|e| e == b);
                D::mark_payments(s, i, shortfall, &by, &noi_of, &extended);
                if let Some(b0) = s.rivals[i].bbls.first().cloned() {
                    let id = s.rivals[i].id.clone();
                    let bal = s.cityLoans.as_ref().and_then(|l| l.get(&b0)).filter(|x| x.obligorId == id).map_or(0.0, |x| x.balance.0);
                    let price = bal * [0.6, 1.1, 0.0][k % 3] + if k % 3 == 2 { 5e5 } else { 0.0 };
                    out.push(D::settle_sale(s, i, &b0, price, 1e4 * (k % 4) as f64));
                }
            }
            return ret(&out.into_iter().map(crate::state::JsNum).collect::<Vec<_>>());
        }
        // rivals.ts rivalPayoutMonth for each living firm, after its money, office, balloons and pruned extensions; each firm's leverage
        "rivalPayout" => return lots::with_parcels(|p| {
            let mut memo = firmend::StreetMemo::new();
            let mut out: Vec<f64> = Vec::new();
            for i in 0..s.rivals.len() {
                if s.rivals[i].failedM.is_some() { continue; }
                let mo = rivalbook::rival_money(s, p, i);
                if !firmend::office_and_tax(s, i, &mo, &mut memo) { continue; }
                let land_v = s.rivals[i].markLand.map_or(0.0, |v| v.0);
                let town = maturities::Town::new(s, p);
                maturities::tick_maturities(s, &town, i, mo.aum, mo.noi, land_v);
                rivalbook::prune_extensions(&mut s.rivals[i]);
                out.push(payout::rival_payout_month(s, &town, i, mo.aum));
            }
            ret(&out.into_iter().map(crate::state::JsNum).collect::<Vec<_>>())
        }),
        // rivals.ts rivalStressMonth for each living firm, after its money, office, balloons, pruned extensions and payout
        "rivalStress" => lots::with_parcels(|p| {
            let mut memo = firmend::StreetMemo::new();
            for i in 0..s.rivals.len() {
                if s.rivals[i].failedM.is_some() { continue; }
                let mo = rivalbook::rival_money(s, p, i);
                if !firmend::office_and_tax(s, i, &mo, &mut memo) { continue; }
                let land_v = s.rivals[i].markLand.map_or(0.0, |v| v.0);
                let town = maturities::Town::new(s, p);
                maturities::tick_maturities(s, &town, i, mo.aum, mo.noi, land_v);
                rivalbook::prune_extensions(&mut s.rivals[i]);
                payout::rival_payout_month(s, &town, i, mo.aum);
                stress::rival_stress_month(s, &town, i, &mo, land_v, &mut memo);
            }
        }),
        // rivals.ts deadFirmMonth for each failed firm
        "deadFirms" => lots::with_parcels(|p| {
            let mut memo = firmend::StreetMemo::new();
            for i in 0..s.rivals.len() {
                if s.rivals[i].failedM.is_none() { continue; }
                let town = maturities::Town::new(s, p);
                deadfirm::dead_firm_month(s, &town, i, &mut memo);
            }
        }),
        // rivals.ts tickAssetManagement for each living firm, and what it noted for its money month (takeRivalOpex)
        "assetManagement" => return lots::with_parcels(|p| {
            let mut out: Vec<serde_json::Value> = Vec::new();
            for i in 0..s.rivals.len() {
                if s.rivals[i].failedM.is_some() { continue; }
                let id = s.rivals[i].id.clone();
                streetmonth::take_rival_opex(s, &id);
                let town = maturities::Town::new(s, p);
                assetmgmt::tick_asset_management(s, &town, i);
                let [c, l] = streetmonth::take_rival_opex(s, &id);
                out.push(serde_json::json!({ "capex": c, "leasing": l }));
            }
            ret(&out)
        }),
        // rivals.ts streetRead on 40 plans (the inputs as test/rs-step.mjs builds them)
        "streetReadAll" => return lots::with_parcels(|p| {
            let uses = ["office", "multifamily", "retail", "industrial", "mixed"];
            let mut out: Vec<serde_json::Value> = Vec::new();
            for i in 0..40usize {
                let f = |k: usize| (i % k) as f64;
                let plan = streetread::StartPlan { yield_on_cost: 5.0 + f(7) * 0.6, exit_cap: 4.5 + f(5) * 0.5, months: 18.0 + f(4) * 8.0, sf: 5e4 * (1.0 + f(3)), tax_load_pct: 1.0 + f(3) * 0.4,
                    upkeep: if i % 2 == 1 { Some(firmplans::Upkeep { lease_share: 0.02 * f(4), load: 0.003 * f(3), loc_g: 0.004 * (f(5) - 2.0) }) } else { None } };
                let town = maturities::Town::new(s, p);
                let (h, who) = streetread::street_read(s, &town, &plan, uses[i % 5], i % 3 != 2, i % 4 != 3, if i % 6 == 5 { Some(1.3) } else { None });
                out.push(serde_json::json!(crate::state::JsNum(h)));
                out.push(match who { Some(w) => serde_json::json!(w), None => serde_json::Value::Null });
            }
            ret(&out)
        }),
        // rivals.ts transferDeed, firmSells to an outsider, streetLoans.ts ownerSells (as test/rs-step.mjs runs them)
        // not a step: whether each living firm could close on a grid of deeds and prices (rivals.ts rivalCanClose,
        // hasPlanAt, rivalsWhoCanClose); test/rs-step.mjs asks the same
        // not a step: every firm's position (rivals.ts positionOf), every third one read with no parcel table
        "positionAll" => return lots::with_parcels(|p| {
            let mut out: Vec<serde_json::Value> = Vec::new();
            for (k, r) in s.rivals.iter().enumerate() {
                let town = maturities::Town::new(s, p);
                let x = position::position_of(s, if k % 3 == 0 { None } else { Some(&town) }, r);
                let t = &x.team;
                let st = &x.staff;
                let nn = |v: f64| crate::state::JsNum(v);
                out.push(serde_json::json!([nn(x.cash), nn(x.line), nn(x.committed), nn(x.uncalled), nn(x.debt), nn(x.maturing_n), nn(x.maturing_balance), x.maturing_first_m.map(nn),
                    nn(x.team_room), x.top_district.as_ref().map(|d| d.0.clone()), x.top_district.as_ref().map(|d| nn(d.1)),
                    x.book.iter().map(|(k, v)| serde_json::json!([k, nn(*v)])).collect::<Vec<_>>(),
                    x.clock.map(|c| [nn(c.0), nn(c.1)]), nn(x.noi12), nn(x.uses12), nn(x.reserve), nn(x.deployable), nn(x.lev), nn(x.ltv_target), nn(x.ltv_max),
                    x.deadlines.iter().map(|d| serde_json::json!([d.kind, d.bbl, nn(d.hardM), nn(d.exec), nn(d.slack), d.n.map(nn), d.gap.map(nn)])).collect::<Vec<_>>(),
                    [nn(t.hold_y), nn(t.equity_yr), nn(t.deal_equity), nn(t.sells_yr), nn(t.planned), nn(t.acq), nn(t.n), nn(t.slots), nn(t.l), nn(t.am)],
                    [st.acq, st.N, st.slots, st.L]]));
            }
            ret(&out)
        }),
        // comps.ts recordComp on a spread of deeds not the player's (buildings and lots, several prices, grades, plans and
        // terms), each with acquire.ts sellerKeyOf before and noteConcession after; test/rs-step.mjs asks the same
        // rivals.ts rivalBuys on a spread of deeds not the player's, at three prices, a living firm preferred in turn (or,
        // on a deed with no job, nobody); test/rs-step.mjs asks the same
        // not a step: plans.ts firmLimit with no view of the deal (planValues reads it at its market appraisal) on built
        // deeds not the player's, for every third living firm; test/rs-step.mjs asks the same
        // rivals.ts windDown for each living firm whose clock runs (a closed-end vehicle, or one called home or selling
        // for its heirs), each first given a package on the market (empty) so the one-package route declines, as it does
        // for a firm with one up; test/rs-step.mjs does the same
        // rivals.ts tickRivalAssembly on the city's adjacency, as sim.ts runs it
        "tickRivalAssembly" => lots::with_parcels(|p| assembly::tick_rival_assembly(s, p)),
        // devTeam.ts sizeDevTeam on every living firm, with the parcel table on every other one (tickDevTeams,
        // jobDelivered) and without it otherwise (firmSells); test/rs-step.mjs does the same
        "sizeDevTeamAll" => lots::with_parcels(|p| {
            for i in 0..s.rivals.len() {
                if s.rivals[i].failedM.is_some() { continue; }
                if i % 2 == 0 { let town = maturities::Town::new(s, p); transfer::size_dev_team_with(s, i, Some(&town)); } else { transfer::size_dev_team(s, i); }
            }
        }),
        "tickOffTape" => lots::with_parcels(|p| offtape::tick_off_tape(s, p)),
        "tickRivals" => lots::with_parcels(|p| rivalsmonth::tick_rivals(s, p)),
        "deskCallsAll" => return lots::with_parcels(|p| {
            let calls = deskcalls::desk_calls(s, p);
            let nn = |v: f64| crate::state::JsNum(v);
            let mut out: Vec<serde_json::Value> = Vec::new();
            for c in calls {
                let a = deskcalls::owner_answers_call(s, p, &c.rec, Some(&c.held), c.r);
                out.push(serde_json::json!([s.rivals[c.r].id, c.rec.bbl, c.held.id, nn(c.max), nn(c.keep),
                    a.map(|a| serde_json::json!([nn(a.reserve), a.quotes, a.ask.map(nn), nn(a.value), nn(a.unadvised)]))]));
            }
            ret(&out)
        }),
        "windDownAll" => return lots::with_parcels(|p| {
            let mut out: Vec<Vec<String>> = Vec::new();
            for i in 0..s.rivals.len() {
                let r = &s.rivals[i];
                if r.failedM.is_some() || r.stressMs.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) { continue; }
                let closed = mind::mind_of(s, r).horizon.get("kind").and_then(|x| x.as_str()) == Some("closed_end");
                if !closed && r.homeBy.is_none() && r.sellByM.is_none() { continue; }
                out.push(firmwinddown::wind_down(s, p, i));
            }
            ret(&out)
        }),
        "planNoViewAll" => return lots::with_parcels(|p| {
            let mut visit: Vec<String> = s.listings.iter().map(|l| l.bbl.clone()).collect();
            visit.extend(s.rivals.iter().flat_map(|r| r.bbls.iter().cloned()).enumerate().filter(|(i, _)| i % 4 == 1).map(|(_, b)| b));
            let mut seen = std::collections::HashSet::new();
            visit.retain(|b| seen.insert(b.clone()));
            visit.retain(|b| s.holdings.get(b).is_none());
            let town = maturities::Town::new(s, p);
            let mut out: Vec<(Option<crate::state::JsNum>, Option<&str>)> = Vec::new();
            let mut n = 0;
            for b in &visit {
                if n >= 10 { break; }
                let Some(rec) = town.rec(s, b) else { continue };
                if rec.class == crate::state::types::AssetClass::Land || !(rec.bldgArea.0 > 0.0) { continue; }
                n += 1;
                for (k, r) in s.rivals.iter().enumerate() {
                    if r.failedM.is_some() || k % 3 != 0 { continue; }
                    let o = firmplans::PlanOpts { owner: false, held_m: None, end_m: None, exit_px: None, income: false };
                    let l = town.read(s, |lp, recs, lot_for| { let lot = lot_for(&rec); firmplans::firm_limit(s, lp, recs, r, &rec, None, &o, lot.as_ref()) });
                    out.push(match l { Some(l) => (Some(crate::state::JsNum(l.max)), Some(l.plan.plan)), None => (None, None) });
                }
            }
            ret(&out)
        }),
        // rivals.ts rivalBuys with nobody preferred, on the city's jobs (a frame's buyer, frameBid), single-use frames
        // not the player's, at three prices; test/rs-step.mjs asks the same
        "frameBuysAll" => return lots::with_parcels(|p| {
            let jobs: Vec<(String, f64)> = s.cityJobs.as_deref().unwrap_or(&[]).iter().filter(|j| j.r#use != "mixed").map(|j| (j.bbl.clone(), j.spent.map_or(0.0, |v| v.0))).collect();
            let mut memo = firmend::StreetMemo::new();
            let mut out: Vec<Option<String>> = Vec::new();
            for (k, (b, spent)) in jobs.iter().enumerate().take(10) {
                if s.holdings.get(b).is_some() { continue; }
                let Some(rec) = maturities::Town::new(s, p).rec(s, b) else { continue };
                let price = crate::jsnum::max(1e5, spent * [0.3, 0.6, 1.0][k % 3]);
                let got = buying::rival_buys(s, p, &rec, price, None, None, false, None, false, &mut memo);
                out.push(got.map(|i| s.rivals[i].id.clone()));
            }
            ret(&out)
        }),
        "rivalBuysAll" => return lots::with_parcels(|p| {
            let live: Vec<usize> = (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none()).collect();
            if live.is_empty() { return ret(&Vec::<Option<String>>::new()); }
            let keys: Vec<&str> = p.keys().collect();
            let mut visit: Vec<String> = s.listings.iter().map(|l| l.bbl.clone()).collect();
            visit.extend(s.rivals.iter().flat_map(|r| r.bbls.iter().cloned()).enumerate().filter(|(i, _)| i % 5 == 0).map(|(_, b)| b));
            visit.extend(s.streetDeedHolder.as_ref().map_or(Vec::new(), |h| h.keys().take(6).map(String::from).collect::<Vec<_>>()));
            visit.extend(keys.iter().enumerate().filter(|(i, _)| i % 211 == 7).map(|(_, k)| k.to_string()));
            let mut seen = std::collections::HashSet::new();
            visit.retain(|b| seen.insert(b.clone()));
            visit.retain(|b| s.holdings.get(b).is_none());
            visit.truncate(14);
            let mut memo = firmend::StreetMemo::new();
            let mut out: Vec<Option<String>> = Vec::new();
            for (j, b) in visit.iter().enumerate() {
                let Some(rec) = maturities::Town::new(s, p).rec(s, b) else { out.push(Some("-".into())); continue };
                let base = match s.listings.iter().find(|l| &l.bbl == b) { Some(l) => l.ask.0, None => 1e6 + rec.bldgArea.0 * 150.0 + rec.lotArea.0 * 40.0 };
                let price = base * [1.0, 0.7, 1.2][j % 3];
                let no_prefer = j % 7 == 3 && !s.cityJobs.as_deref().unwrap_or(&[]).iter().any(|x| &x.bbl == b);
                let prefer = if no_prefer { None } else { Some(live[(j * 3) % live.len()]) };
                let got = buying::rival_buys(s, p, &rec, price, prefer, if j % 2 == 1 { Some("Some Estate") } else { None }, j % 4 == 1,
                    if j % 6 == 5 { Some("x:receiver") } else { None }, j % 5 == 4, &mut memo);
                out.push(got.map(|i| s.rivals[i].id.clone()));
            }
            ret(&out)
        }),
        "recordCompAll" => return lots::with_parcels(|p| {
            let keys: Vec<&str> = p.keys().collect();
            let mut visit: Vec<String> = keys.iter().filter(|k| p.get(k).is_some_and(|r| r.class == crate::state::types::AssetClass::Land)).take(4).map(|k| k.to_string()).collect();
            visit.extend(s.listings.iter().map(|l| l.bbl.clone()));
            visit.extend(s.rivals.iter().flat_map(|r| r.bbls.iter().cloned()).take(10));
            visit.extend(keys.iter().enumerate().filter(|(i, _)| i % 131 == 5).map(|(_, k)| k.to_string()));
            let mut seen = std::collections::HashSet::new();
            visit.retain(|b| seen.insert(b.clone()));
            visit.retain(|b| s.holdings.get(b).is_none());
            visit.truncate(16);
            let mut out: Vec<String> = Vec::new();
            for (j, b) in visit.iter().enumerate() {
                let Some(rec) = maturities::Town::new(s, p).rec(s, b) else { continue };
                let base = match s.listings.iter().find(|l| &l.bbl == b) { Some(l) => l.ask.0, None => 1e6 + rec.bldgArea.0 * 150.0 + rec.lotArea.0 * 50.0 };
                let price = base * [1.0, 0.6, 1.4, 0.9][j % 4];
                let cond = [None, Some("worn"), Some("good"), Some("standard")][j % 4];
                let plan = [None, Some("hold"), Some("build"), Some("lease_up_sell"), Some("reposition")][j % 5];
                out.push(comps::seller_key_of(s, p, b));
                comps::record_comp(s, &rec, price, &format!("buyer{j}"), &format!("seller{j}"), j % 3 == 1, cond, j % 5 == 2, plan);
                comps::note_concession(s, &format!("firm:x{}", j % 3), base, price);
            }
            ret(&out)
        }),
        "canCloseAll" => return lots::with_parcels(|p| {
            let mut out: Vec<serde_json::Value> = Vec::new();
            let keys: Vec<&str> = p.keys().collect();
            let mut visit: Vec<String> = s.listings.iter().map(|l| l.bbl.clone()).collect();
            visit.extend(s.holdings.0.iter().map(|(k, _)| k.to_string()));
            visit.extend(keys.iter().enumerate().filter(|(bi, _)| bi % 97 == 11).map(|(_, k)| k.to_string()));
            let mut seen = std::collections::HashSet::new();
            visit.retain(|b| seen.insert(b.clone()));
            let mut j = 0usize;
            for b in visit.iter().take(10) {
                let Some(rec) = maturities::Town::new(s, p).rec(s, b) else { continue };
                let base = match s.listings.iter().find(|l| &l.bbl == b) { Some(l) => l.ask.0, None => 1e6 + rec.bldgArea.0 * 150.0 };
                let price = base * [1.0, 0.5, 2.0][j % 3];
                for i in 0..s.rivals.len() {
                    if s.rivals[i].failedM.is_some() { continue; }
                    let bound = (i + j) % 5 == 0;
                    let can = closing::rival_can_close(s, p, i, &rec, price, bound);
                    let plan = if (i + j) % 4 == 1 { let town = maturities::Town::new(s, p); closing::has_plan_at(s, &town, &s.rivals[i], &rec, price) as i32 } else { -1 };
                    out.push(serde_json::json!([can as i32, plan]));
                }
                let who: Vec<String> = closing::rivals_who_can_close(s, p, &rec, price).into_iter().map(|i| s.rivals[i].id.clone()).collect();
                out.push(serde_json::json!(who));
                j += 1;
            }
            ret(&out)
        }),
        "deedTransfers" => return lots::with_parcels(|p| {
            let mut memo = firmend::StreetMemo::new();
            let mut out: Vec<serde_json::Value> = Vec::new();
            let live: Vec<usize> = (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none()).collect();
            for (k, &to) in live.iter().enumerate() {
                if k % 4 != 1 { continue; }
                let Some(&from) = live.iter().enumerate().find(|(j, &i)| *j > k && !s.rivals[i].bbls.is_empty()).map(|(_, i)| i) else { continue };
                let bbl = { let b = &s.rivals[from].bbls; b[k % b.len()].clone() };
                let town = maturities::Town::new(s, p);
                let rec = town.rec(s, &bbl);
                let mode = (k >> 2) % 3;
                let price = if mode == 0 { crate::jsnum::round(match &rec { Some(rc) => town.read(s, |lp, _, _| appraise::conveyed_value(s, lp, rc, false, None)), None => 1e6 } * 0.97) } else { 0.0 };
                transfer::transfer_deed(s, &town, &bbl, to, price, mode != 1, rec.as_ref(), &mut memo);
            }
            for (k, &i) in live.iter().enumerate() {
                if k % 5 != 3 || s.rivals[i].bbls.is_empty() { continue; }
                let b = s.rivals[i].bbls[0].clone();
                let town = maturities::Town::new(s, p);
                let rec = town.rec(s, &b);
                out.push(serde_json::json!(crate::state::JsNum(transfer::firm_sells(s, &town, i, &b, 2e6 + k as f64 * 1e5, true, rec.as_ref(), &mut memo))));
            }
            let keys: Vec<String> = s.streetDeedHolder.as_ref().map_or(Vec::new(), |h| h.keys().map(String::from).collect());
            for (i, b) in keys.iter().enumerate() {
                if i % 41 != 7 { continue; }
                out.push(serde_json::json!(transfer::owner_sells(s, p, b, 1e6 + i as f64 * 1e3)));
            }
            ret(&out)
        }),
        // rivals.ts tickMaturities for each living firm, after its money and office as tickRivals runs them
        "tickMaturities" => lots::with_parcels(|p| {
            let mut memo = firmend::StreetMemo::new();
            for i in 0..s.rivals.len() {
                if s.rivals[i].failedM.is_some() { continue; }
                let mo = rivalbook::rival_money(s, p, i);
                if !firmend::office_and_tax(s, i, &mo, &mut memo) { continue; }
                let land_v = s.rivals[i].markLand.map_or(0.0, |v| v.0);
                let town = maturities::Town::new(s, p);
                maturities::tick_maturities(s, &town, i, mo.aum, mo.noi, land_v);
            }
        }),
        "rivalOffice" => lots::with_parcels(|p| { let mut memo = firmend::StreetMemo::new(); for i in 0..s.rivals.len() { if s.rivals[i].failedM.is_none() { let mo = rivalbook::rival_money(s, p, i); firmend::office_and_tax(s, i, &mo, &mut memo); } } }),
        "closeRecordMonth" => { let mut rs = std::mem::take(&mut s.rivals); for r in rs.iter_mut() { if r.failedM.is_none() { rivalbook::close_record_month(s, r); } } s.rivals = rs; }
        "tickStreetFlats" => lots::with_parcels(|p| flats::tick_street_flats(s, p, None)),
        // over every lot, as sim.ts runs it each month
        "syncStreetRolls" => lots::with_parcels(|p| { let bbls = lots::town_lots(p); street::sync_street_rolls(s, p, &bbls) }),
        "noteStreetSubjectRents" => lots::with_parcels(|p| subject::note_street_subject_rents(s, p)),
        // propmarket.ts tickBrokerSurvey and tickLandSurvey, as sim.ts runs them each month
        "tickBrokerSurvey" => lots::with_parcels(|p| surveys::tick_broker_survey(s, p)),
        "tickLandSurvey" => lots::with_parcels(|p| surveys::tick_land_survey(s, p)),
        // portfolio.ts tickPortfolio: the player's portfolio desk
        "tickPortfolio" => lots::with_parcels(|p| portfolio::tick_portfolio(s, p)),
        // portfoliosale.ts tickPortfolios: the package market (books clear whole, walk their price, or break up)
        "tickPortfolios" => lots::with_parcels(|p| portfolios::tick_portfolios(s, p)),
        // sim.ts landSales, on the tape refreshListings has built so far (its `listed`: every listing on it)
        "landSales" => lots::with_parcels(|p| listings::land_sales(s, p)),
        // sim.ts refreshListings (the month's, not the opening's): the six steps below, in its order
        "refreshListings" => lots::with_parcels(|p| listings::refresh_listings(s, p)),
        // sim.ts listHolderExit (the month's): the register's lives (holderEvents.ts tickHolderLives) and pending exits
        "listHolderExit" => lots::with_parcels(|p| listings::list_holder_exit(s, p)),
        // sim.ts repriceTape: the tape as it stands, re-read at the top of refreshListings
        "repriceTape" => lots::with_parcels(|p| listings::reprice_tape(s, p)),
        // sim.ts listDefaults: the lenders' and the defaulting owners' listings, after the tape is re-read
        "listDefaults" => lots::with_parcels(|p| listings::list_defaults(s, p)),
        // sim.ts listReviews (the month's): the maturity window's sales, works delivered, the first reveal, the owners' reviews
        "listReviews" => lots::with_parcels(|p| listings::list_reviews(s, p)),
        // sim.ts listRebalance: the denominator effect's sales (holderAlloc.ts rebalanceSales)
        "listRebalance" => lots::with_parcels(|p| listings::list_rebalance(s, p)),
        "tickLenders" => lenders::tick_lenders(s),
        // streetLoans.ts readHolders, the quarterly read, on a state whose opening book is seeded
        // streetLoans.ts tickStreetLoans, on a state whose opening book is seeded
        // streetRolls.ts tickStreetRolls (the commissions it books are on the state: GameState.rivalOpex)
        "tickStreetRolls" => lots::with_parcels(|p| streetmonth::tick_street_rolls(s, p)),
        // households.ts tickHouseholdRegister, on a state whose register is seeded
        "signAll" => lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            for i in 0..s.lois.len() {
                let mut l = s.lois[i].clone();
                let Some(rec) = lots::resolve_rec(p, s, &mut snap, &l.bbl) else { continue };
                if s.holdings.get(&l.bbl).is_none() || l.kind.as_str() == "prelease" { continue; }
                let fee = signing::exclusive_fee_rate(s.holdings.get(&l.bbl), Some(&l));
                let b = l.bbl.clone();
                let _ = signing::sign_loi(s, &rec, &b, &mut l, fee);
                s.lois[i] = l;
            }
            let m = s.month.0;
            signing::withdraw_dead_letters(s, p, &mut snap, m, None);
        }),
        // not a step: what the auto desk reads of every letter (the market by the block's shape, the score, the street's
        // package, the rule, the caps, the market floor) and each building's rule today
        "autoReadsAll" => return lots::with_parcels(|p| {
            use autolease as al;
            credit::loc_memo_clear();
            let mut snap = lots::TownSnap::new(s, p);
            let mut nums: Vec<f64> = Vec::new();
            let lois = s.lois.clone();
            for l in &lois {
                if s.holdings.get(&l.bbl).is_none() || l.kind.as_str() == "prelease" { continue; }
                let Some(rec) = lots::resolve_rec(p, s, &mut snap, &l.bbl) else { nums.push(-1.0); continue };
                let mk = al::loi_market(s, &rec, &l.bbl, l);
                let a = al::auto_accept(s, &rec, &l.bbl, l);
                let c = al::auto_caps_of(s, s.holdings.get(&l.bbl).unwrap());
                let lim = al::auto_cap_limits(&c, l);
                let pk = al::street_package(s, &rec, s.holdings.get(&l.bbl).unwrap(), l);
                let mds = al::market_deal_share(s, &rec, &l.bbl, l);
                let floor = if c.mkt { al::auto_market_floor(s, &rec, &l.bbl, l) } else { -2.0 };
                nums.extend([mk, al::loi_mandate_score(l, mk), mds, pk.0, pk.1, pk.2, a.ask_psf, a.ask_ne, a.accept_ne, a.accept_psf, a.wait_m, a.rate_pct, a.carry_psf,
                    if al::is_major_lease(&rec, l) { 1.0 } else { 0.0 }, lim.0, lim.1, floor]);
            }
            let bbls: Vec<String> = s.holdings.keys().map(|b| b.to_string()).collect();
            for b in &bbls {
                let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
                nums.push(al::auto_accept_today(s, &rec, b).map_or(-3.0, |t| t.accept_psf));
            }
            ret(&nums)
        }),
        // leasing.ts autoLeaseDesk: the buildings on auto-lease answer their letters and their tenants' asks
        // leasing.ts tickLeasing: the player's leasing month (test/rs-step.mjs tickLeasing)
        "tickLeasing" => lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            leasingmonth::tick_leasing(s, p, &mut snap);
        }),
        // leasing.ts settleLeasingPayables (test/rs-step.mjs settleLeasingPayables)
        "settleLeasingPayables" => lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            leasingmonth::settle_leasing_payables(s, p, &mut snap);
        }),
        // tax.ts tickTaxAppeals (test/rs-step.mjs tickTaxAppeals)
        "tickTaxAppeals" => lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            leasingmonth::tick_tax_appeals(s, p, &mut snap);
        }),
        // leasehold.ts tickLeaseholds (test/rs-step.mjs tickLeaseholds)
        // value.ts annualAppraisals: the deeds' January values and the assessment roll (test/rs-step.mjs annualAppraisals)
        // the city's appraisals (cityappr.rs): of what changed since, as the month opens and once it is done
        "keepAppraisals" => lots::with_parcels(|p| cityappr::keep(s, p, false)),
        "annualAppraisals" => lots::with_parcels(|p| apprmonth::annual_appraisals(s, p)),
        // comps.ts tickLandComps: the quarter's land comps by district (test/rs-step.mjs tickLandComps)
        "tickLandComps" => lots::with_parcels(|p| { apprmonth::tick_land_comps(s, p); if s.month.0 % 12.0 == 0.0 { cityappr::keep(s, p, true); } apprmonth::tick_land_kept(s, p); }),
        // actions.ts tickGroundLeases: the player's ground leases (test/rs-step.mjs tickGroundLeases)
        "tickGroundLeases" => lots::with_parcels(|p| groundlease::tick_ground_leases(s, p)),
        // blackswans.ts tickBlackSwans: the shocks from outside the city (test/rs-step.mjs tickBlackSwans)
        "tickBlackSwans" => lots::with_parcels(|p| blackswans::tick_black_swans(s, p)),
        // firm.ts tickFirm: what the city says of the player firm (test/rs-step.mjs tickFirm)
        "tickFirm" => lots::with_parcels(|p| firmrep::tick_firm(s, p)),
        // blackswans.ts forceBlackSwan, one arm a kind: each start proved without waiting on the dice
        "forceSwanEmbargo" => lots::with_parcels(|p| blackswans::force_black_swan(s, p, "embargo", None)),
        "forceSwanArrivals" => lots::with_parcels(|p| blackswans::force_black_swan(s, p, "arrivals", None)),
        "forceSwanWave" => lots::with_parcels(|p| blackswans::force_black_swan(s, p, "wave", None)),
        "forceSwanPanic" => lots::with_parcels(|p| blackswans::force_black_swan(s, p, "panic", None)),
        "forceSwanAnchor" => lots::with_parcels(|p| blackswans::force_black_swan(s, p, "anchor", None)),
        "forceSwanNation" => lots::with_parcels(|p| {
            for k in ["pandemic", "war", "foreign", "techboom", "tradewar"] { blackswans::force_black_swan(s, p, k, None); }
        }),
        "tickLeaseholds" => lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            leasingmonth::tick_leaseholds(s, p, &mut snap);
        }),
        // leasing.ts stampApproaches: the paper on every open off-market conversation (test/rs-step.mjs stampApproaches)
        "stampApproaches" => lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            leasingmonth::stamp_approaches(s, p, &mut snap);
        }),
        "autoLeaseAll" => lots::with_parcels(|p| {
            credit::loc_memo_clear();
            let mut snap = lots::TownSnap::new(s, p);
            autolease::auto_lease_desk(s, p, &mut snap);
        }),
        // leasing.ts respondLOI on every live letter: accept, pass, or one of six counters (test/rs-step.mjs respondAll)
        "respondAll" => lots::with_parcels(|p| {
            use respond::{Action, Counter};
            let mut snap = lots::TownSnap::new(s, p);
            let ids: Vec<f64> = s.lois.iter().map(|l| l.id.0).collect();
            for id in ids {
                let Some(l) = s.lois.iter().find(|o| o.id.0 == id).cloned() else { continue };
                if l.kind.as_str() == "prelease" { continue; }
                let k = id % 9.0;
                let action = if k < 2.0 { Action::Accept } else if k == 2.0 { Action::Pass } else { Action::Counter };
                let d = Counter::default();
                let c = match k as i32 {
                    4 => Some(Counter { rent_psf: Some(l.rentPsf.0 * 1.03), free_m: Some(0.0), ..d }),
                    5 => Some(Counter { rent_psf: Some(l.rentPsf.0 * 1.10), best_final: true, ..d }),
                    6 => Some(Counter { rent_psf: Some(l.rentPsf.0 * 1.15), ti_psf: Some(l.tiPsf.0 * 0.5), due: true, ..d }),
                    7 => Some(Counter { term_m: Some(l.termM.0 + 24.0), bump_pct: Some(3.5), ..d }),
                    8 => Some(Counter { rent_psf: Some(l.rentPsf.0 * 0.98), term_m: Some(l.termM.0 - 12.0), free_m: Some(l.freeM.0 + 2.0), due: true, ..d }),
                    _ => None,
                };
                let _ = respond::respond_loi(s, p, &mut snap, id, action, c);
            }
        }),
        // credit.ts tickLoc: the line's month (review, interest, the shortfall drawn, idle cash swept, an over-advance called)
        // privateCredit.ts tickPrivateBorrow: the player's private quotes lapsing, and a new one where no cheaper desk clears
        "tickPrivateBorrow" => lots::with_parcels(|p| {
            credit::loc_memo_clear();
            let mut snap = lots::TownSnap::new(s, p);
            let mut dv = streetmonth::DeskViews::new(p);
            privatecredit::tick_private_borrow(s, &mut dv, p, &mut snap);
        }),
        // notes.ts paperWorth and bestPaperBuyer: each firm's worth for each of the first loans on the book, then the best
        "paperWorthAll" => return lots::with_parcels(|p| {
            let mut out: Vec<f64> = Vec::new();
            let rows: Vec<crate::state::types::CityLoan> = s.cityLoans.as_ref().map_or(Vec::new(), |c| c.0.iter().map(|(_, x)| x.clone()).filter(|x| x.balance.0 > 0.0).take(12).collect());
            let firms: Vec<usize> = (0..s.rivals.len().min(10)).collect();
            let town = maturities::Town::new(s, p);
            for x in &rows {
                let Some(rec) = town.rec(s, &x.bbl) else { out.push(-1.0); continue };
                let ob = s.rivals.iter().find(|r| r.id == x.obligorId);
                for perf in [false, true] {
                    for &i in &firms { out.push(paper::paper_worth(s, &town, &rec, &x.bbl, &s.rivals[i], ob, x.balance.0, perf, x.ratePct.0, x.maturityM.0)); }
                    let pool: Vec<usize> = firms.iter().copied().filter(|&i| s.rivals[i].id != x.obligorId).collect();
                    for k in [0.1, 0.5, 0.9] {
                        let b = paper::best_paper_buyer(s, &town, &rec, &x.bbl, &x.obligorId, x.balance.0, perf, x.ratePct.0, x.maturityM.0, x.balance.0 * k, &pool);
                        out.push(b.map_or(-1.0, |i| i as f64));
                    }
                }
            }
            ret(&out.into_iter().map(crate::state::JsNum).collect::<Vec<_>>())
        }),
        // notes.ts loanToOwnBids: the open defaulted offers bought by the hunter that values them most
        "loanToOwnBids" => lots::with_parcels(|p| paper::loan_to_own_bids(s, p)),
        // notes.ts bringPaperToMarket: a receiver's or a pressed desk's loan put on the offer sheet
        "bringPaperToMarket" => lots::with_parcels(|p| {
            if s.noteOffers.is_none() { s.noteOffers = Some(Vec::new()); }
            if s.notes.is_none() { s.notes = Some(Vec::new()); }
            paper::bring_paper_to_market(s, p);
        }),
        // notes.ts pCure and paperBuyers, then rivals.ts fundCheque on the first firms
        "paperAll" => return lots::with_parcels(|p| {
            let mut out: Vec<f64> = Vec::new();
            for r in &s.rivals { out.push(paper::p_cure(s, Some(r), 1e6)); out.push(paper::p_cure(s, Some(r), 3e7)); }
            out.push(paper::p_cure(s, None, 1e6));
            let bb: Vec<&String> = p.0.iter().filter(|(_, r)| r.lotArea.0 > 4000.0).map(|(b, _)| b).collect();
            let land = bb.iter().find(|b| p.get(b).is_some_and(|r| r.class == crate::state::types::AssetClass::Land)).copied().or(bb.get(1).copied());
            let town = maturities::Town::new(s, p);
            let recs = [None, bb.first().and_then(|b| town.rec(s, b)), land.and_then(|b| town.rec(s, b))];
            let ob = s.rivals.first().map(|r| r.id.clone());
            for px in [0.0, 5e6, 6e7] { for perf in [true, false] { for rec in &recs {
                let ids = paper::paper_buyers(s, &town, px, perf, ob.as_deref(), rec.as_ref());
                out.push(ids.len() as f64); out.extend(ids.iter().map(|&i| i as f64));
            } } }
            for i in 0..s.rivals.len().min(8) {
                let need = s.rivals[i].cash.0 + 3e6;
                let town = maturities::Town::new(s, p);
                out.push(paper::fund_cheque(s, &town, i, need)); out.push(s.rivals[i].cash.0);
            }
            ret(&out.into_iter().map(crate::state::JsNum).collect::<Vec<_>>())
        }),
        // notes.ts takeRivalNotes: the loans the firms bought, foreclosed on the steps when their files come due
        "takeRivalNotes" => lots::with_parcels(|p| playernotes::take_rival_notes(s, p)),
        // notes.ts takeDeed: a firm's deeds taken from it, by a deed in lieu and at the auction
        "takeDeedAll" => lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let mut dv = streetmonth::DeskViews::new(p);
            let rv: Vec<usize> = (0..s.rivals.len()).filter(|&i| !s.rivals[i].bbls.is_empty()).take(6).collect();
            for (k, &i) in rv.iter().enumerate() {
                let r = &s.rivals[i];
                // a deed a claim already took off this firm: TypeScript reads no record and does nothing
                let Some(bbl) = r.bbls.first().cloned() else { continue };
                let address = p.get(&bbl).map_or(bbl.clone(), |x| x.address.clone());
                let n: crate::state::types::Note = serde_json::from_value(serde_json::json!({ "id": format!("T{k}"), "bbl": bbl, "address": address,
                    "originator": "First Harbor Bank", "obligorId": if k == 5 { "gone".to_string() } else { r.id.clone() }, "obligor": r.name,
                    "face": 4e6 + k as f64 * 1e6, "ratePct": 7, "maturityM": s.month.0 + 12.0, "perf": "nonperforming", "boughtM": s.month.0 - 6.0,
                    "basis": 2.5e6 + k as f64 * 4e5, "collected": 0, "mods": 0 })).expect("a note");
                playernotes::take_deed(s, &mut dv, p, &mut snap, &n, if k % 2 == 1 { playernotes::DeedHow::Foreclosure } else { playernotes::DeedHow::Deed });
            }
        }),
        // credit.ts coverCashShortfall: a negative balance drawn from the line, and what it drew
        "coverCashShortfall" => return lots::with_parcels(|p| {
            credit::loc_memo_clear();
            let mut snap = lots::TownSnap::new(s, p);
            let mut dv = streetmonth::DeskViews::new(p);
            ret(&credit::cover_cash_shortfall(s, &mut dv, p, &mut snap))
        }),
        // streetLoans.ts retireFoldedLoans: the private owners' notes on lots folded into a site, paid off
        "retireFoldedLoans" => lots::with_parcels(|p| { streetloans::retire_folded_loans(s, p); }),
        "tickLoc" => lots::with_parcels(|p| {
            credit::loc_memo_clear();
            let mut snap = lots::TownSnap::new(s, p);
            let mut dv = streetmonth::DeskViews::new(p);
            loc::tick_loc(s, &mut dv, p, &mut snap);
        }),
        // debt.ts refiQuotes on every deed of the player's: each sheet's proceeds, coupon, sheet coupon and whether it is on
        // offer; the value and the payoff (test/rs-step.mjs refiQuotesAll)
        "refiQuotesAll" => return lots::with_parcels(|p| {
            credit::loc_memo_clear();
            let mut snap = lots::TownSnap::new(s, p);
            let mut dv = streetmonth::DeskViews::new(p);
            let bbls: Vec<String> = s.holdings.keys().map(|b| b.to_string()).collect();
            let mut v: Vec<f64> = Vec::new();
            for b in &bbls {
                if let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) { let h = s.holdings.get(b).unwrap().clone(); let c = balloon::debt_collateral(s, &mut dv, p, &mut snap, &h, &rec); v.extend([c.value, c.noi, c.hair, c.stab.map_or(-1.0, |v| v.value), c.cost_cap.unwrap_or(-1.0), if c.vacant_dirt { 1.0 } else { 0.0 }]); }
                let (qs, value, payoff) = refi::refi_quotes(s, &mut dv, p, &mut snap, b);
                v.extend([value, payoff, qs.len() as f64]);
                for q in &qs { v.extend([q.max_proceeds, q.rate_pct, q.sheet_pct, if q.available { 1.0 } else { 0.0 }]); }
            }
            ret(&v.into_iter().map(crate::state::JsNum).collect::<Vec<_>>())
        }),
        // the pieces of an exit the month's close reads (test/rs-step.mjs exitPartsAll): who gets what of the owners'
        // side, a pledged deed's release, the stack's payoff and penalty, whether the coupon clears; then marks on the record
        "exitPartsAll" => return lots::with_parcels(|p| {
            use crate::state::types::SponsorEventKind as K;
            credit::loc_memo_clear();
            let mut snap = lots::TownSnap::new(s, p);
            let mut dv = streetmonth::DeskViews::new(p);
            let bbls: Vec<String> = s.holdings.keys().map(|b| b.to_string()).collect();
            let mut v: Vec<f64> = Vec::new();
            for b in &bbls {
                for amt in [1.25e6, -3.3e5] { let r = playerexit::route_proceeds(s, s.holdings.get(b), amt); v.extend([r.0, r.1, r.2]); }
                let rc = refi::release_cost(s, &mut dv, p, &mut snap, b).total();
                let h = s.holdings.get(b).unwrap().clone();
                let (bal, pen) = facility::stack_payoff(&h, s.month.0, &s.econ);
                let pmt = h.loan.val().map_or(0.0, |l| l.monthlyPmt.0);
                let cf = if h.loan.val().is_some() && playerworkout::coupon_fundable(s, &mut dv, p, &mut snap, &h.bbl, pmt) { 1.0 } else { 0.0 };
                v.extend([rc, bal, pen, cf]);
            }
            for (i, k) in [K::Forced, K::Deficiency, K::Seized, K::Dpo].into_iter().enumerate() { playerexit::mark_sponsor(s, k, &format!("{} Main St", i + 1), 1e6 * (i as f64 + 0.3)); }
            ret(&v.into_iter().map(crate::state::JsNum).collect::<Vec<_>>())
        }),
        // rivals.ts maturityWindow for every firm, with its ltvAim: the deeds each listed
        "maturityWindowAll" => return lots::with_parcels(|p| {
            let mut out: Vec<(f64, Vec<String>)> = Vec::new();
            for i in 0..s.rivals.len() {
                let aim = firmdebt::ltv_aim(s, &s.rivals[i]);
                let town = maturities::Town::new(s, p);
                let mut own: Vec<String> = Vec::new();
                firmdebt::maturity_window(s, &town, i, &mut own);
                out.push((aim, own));
            }
            ret(&out)
        }),
        // rivalDebt.ts financePackage: six firms each take another's first four deeds on 55% debt
        "packageAll" => return lots::with_parcels(|p| {
            let out: Vec<f64> = Vec::new();
            let rv: Vec<usize> = (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none()).collect();
            for k in 0..rv.len().min(6) {
                let (i, from) = (rv[k], rv[(k + 1) % rv.len()]);
                let bbls: Vec<String> = s.rivals[from].bbls.iter().take(4).cloned().collect();
                let price = 4e6 * (k as f64 + 1.0) * (bbls.len().max(1) as f64);
                let town = maturities::Town::new(s, p);
                let debt = price * 0.55;
                let classes: Vec<Option<String>> = bbls.iter().map(|b| town.rec(s, b).map(|r| r.class.as_str().to_string())).collect();
                let marks: Vec<(&str, f64, f64, Option<&str>, quote::Reading)> = bbls.iter().enumerate().map(|(j, b)| (b.as_str(), price * (j as f64 + 1.0) / 10.0,
                    price * 0.05 / (j as f64 + 1.0), classes[j].as_deref(), (if j % 2 == 1 { Some("fair") } else { None }).into())).collect();
                package::finance_package(s, i, if k == 5 { 0.0 } else { debt }, &marks);
            }
            ret(&out.into_iter().map(crate::state::JsNum).collect::<Vec<_>>())
        }),
        // ledger.ts tickLedger: the street's loan rows squared, the firms' debt re-summed, the desks' books by class
        "tickLedger" => lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            ledgerbook::tick_ledger(s, p, &mut snap)
        }),
        // notes.ts serviceNotes: a month of the notes the player owns
        "serviceNotes" => lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            if s.notes.is_none() { s.notes = Some(Vec::new()); }
            playernotes::service_notes(s, p, &mut snap)
        }),
        // privateCredit.ts tickPrivateCredit: firms' asks for a private bridge, lapsing and new
        // notes.ts maybeSellYourLoan: a defaulted loan of the player's sold to a competitor, a performing one to a fund
        "maybeSellYourLoan" => lots::with_parcels(|p| {
            credit::loc_memo_clear();
            let mut snap = lots::TownSnap::new(s, p);
            let mut dv = streetmonth::DeskViews::new(p);
            sellyourloan::maybe_sell_your_loan(s, &mut dv, p, &mut snap)
        }),
        "tickPrivateCredit" => lots::with_parcels(|p| {
            credit::loc_memo_clear();
            let mut snap = lots::TownSnap::new(s, p);
            let mut dv = streetmonth::DeskViews::new(p);
            privatecredit::tick_private_credit(s, &mut dv, p, &mut snap)
        }),
        // facility.ts tickFacility: a month of the player's crossed facility, and the cash it took
        "tickFacility" => return lots::with_parcels(|p| {
            credit::loc_memo_clear();
            let mut snap = lots::TownSnap::new(s, p);
            let mut dv = streetmonth::DeskViews::new(p);
            ret(&crate::state::JsNum(facility::tick_facility(s, &mut dv, p, &mut snap)))
        }),
        // workout.ts tickWorkouts and reinstateFundedForeclosures: the player's default files
        "tickWorkouts" | "reinstateFundedForeclosures" => lots::with_parcels(|p| {
            credit::loc_memo_clear();
            let mut snap = lots::TownSnap::new(s, p);
            let mut dv = streetmonth::DeskViews::new(p);
            if name == "tickWorkouts" { playerworkout::tick_workouts(s, &mut dv, p, &mut snap); lenderfile::roll_yours(s) } else { playerworkout::reinstate_funded_foreclosures(s, &mut dv, p, &mut snap) }
        }),
        // debt.ts tickLoan on every deed, as sim.ts calls it (the deed's cash flow is its last booked month here),
        // and what each loan took, and of it the sweep's prepayment
        "tickLoanAll" => return lots::with_parcels(|p| {
            credit::loc_memo_clear();
            let mut snap = lots::TownSnap::new(s, p);
            let mut dv = streetmonth::DeskViews::new(p);
            let bbls: Vec<String> = s.holdings.keys().map(|b| b.to_string()).collect();
            let mut out: Vec<f64> = Vec::new();
            for b in &bbls {
                let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
                let cf = s.holdings.get(b).unwrap().noi12.as_ref().and_then(|v| v.last()).map_or(0.0, |v| v.0);
                let mut swept = 0.0;
                let paid = playerloans::tick_loan(s, &mut dv, p, &mut snap, Some(&rec), b, cf, &mut swept);
                out.extend([paid, swept]);
            }
            ret(&out)
        }),
        // broker.ts tickEarlyLooks: private windows that closed with nothing to show for them
        "tickEarlyLooks" => earlylooks::tick_early_looks(s),
        // not a step: the tape's talks' own pieces on every listing, then by turns (tapetalk.rs; test/rs-step.mjs tapeTalkAll)
        "tapeTalkAll" => return lots::with_parcels(|p| {
            use serde_json::Value as V;
            use tapetalk as TT;
            let num = |x: f64| if x.is_finite() { serde_json::json!(x) } else { V::Null };
            let mut out: Vec<V> = Vec::new();
            let live: Vec<usize> = (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none()).collect();
            for r in &s.rivals { out.push(num(TT::talk_room(s, r))); }
            let mut snap = lots::TownSnap::new(s, p);
            for li in &s.listings {
                let (k, name) = TT::seller_of(s, p, &mut snap, &li.bbl);
                let (px, firm, n) = TT::standing_top(s, &li.bbl);
                out.extend([V::String(k.as_str().into()), V::String(name), num(px), firm.map_or(V::Null, V::String), num(n as f64),
                    num(TT::last_month_of(s, li)), num(TT::listing_reserve(li)), V::Bool(TT::voluntary_at_reserve(li))]);
            }
            let bids_for = |ask: f64| -> Vec<TT::TapeBid> { live.iter().take(3).enumerate().map(|(k, &r)| TT::TapeBid { r, bid: crate::jsnum::round(ask * (0.6 + 0.1 * k as f64)),
                rd: 0.06 + 0.01 * k as f64, w: 0.55 + 0.05 * k as f64, kind: if k == 1 { "build" } else { "" } }).collect() };
            let lis: Vec<crate::state::types::Listing> = s.listings.clone();
            for (i, li) in lis.iter().enumerate() {
                let mut sn = lots::TownSnap::new(s, p);
                let Some(rec) = lots::resolve_rec(p, s, &mut sn, &li.bbl) else { continue };
                let building = rec.class != crate::state::types::AssetClass::Land && rec.bldgArea.0 > 0.0;
                let li = s.listings.iter().find(|l| l.bbl == li.bbl).cloned().unwrap();
                if i % 5 == 0 {
                    portfolios::settle_reo_sale(s, &li.bbl, li.receiverFor.as_deref(), li.reoBook.map(|v| v.0), li.reoLoss.map(|v| v.0), li.reoShare.map(|v| v.0), li.ask.0 * 0.8);
                    portfolios::settle_reo_surplus(s, &li.bbl, li.reoSurplus.as_ref(), li.ask.0 * 1.2);
                }
                if i % 7 == 1 {
                    let (k, name) = TT::seller_of(s, p, &mut sn, &li.bbl);
                    out.push(num(if TT::strike_deal(s, p, &li.bbl, li.ask.0, k, &name, &rec.address).is_err() { 1.0 } else { 0.0 }));
                }
                if i % 3 == 2 {
                    if building {
                        let m = land::market_of(&s.econ);
                        let lp = value::LandPx::new(&s.econ, m.as_ref());
                        let view = dealview::deal_view(s, &lp, &rec, &li.bbl, li.ask.0, None, None, false, false, false, false);
                        let bids = if i % 2 == 1 { bids_for(li.ask.0) } else { Vec::new() };
                        TT::note_round_failed(s, &rec, &li, &bids, 3.0, view.as_ref());
                    } else { TT::note_land_round_failed(s, &rec, &li, &bids_for(li.ask.0)); }
                }
            }
            let last = s.capTape.as_ref().and_then(|t| t.last()).map(|p| (p.bbl.clone(), p.c.0));
            if let Some((b, c)) = last {
                if let Some(li0) = s.listings.iter().find(|l| l.bbl == b).cloned() { TT::note_round_closed(s, &b, &bids_for(li0.ask.0), 4.0, if c > 6.0 { Some(7.25) } else { None }); }
            }
            for &r in live.iter().take(4) {
                let id = s.rivals[r].id.clone();
                let t = TT::tie(s, &id); t.beats = crate::state::JsNum(t.beats.0 + 1.0);
                out.push(num(TT::why_belief(s, Some(r), "office")));
            }
            out.push(num(TT::why_belief(s, None, "retail")));
            ret(&out)
        }),
        // firmDeals.ts reviewTape: the month's review of the tape (tickListingAbsorption's second half)
        "reviewTape" => lots::with_parcels(|p| reviewtape::review_tape(s, p)),
        // notes.ts tickNotes: the player's paper, a month of it
        "tickNotes" => lots::with_parcels(|p| {
            credit::loc_memo_clear();
            let mut snap = lots::TownSnap::new(s, p);
            let mut dv = streetmonth::DeskViews::new(p);
            notesmonth::tick_notes(s, &mut dv, p, &mut snap)
        }),
        "tickHouseholdRegister" => { if s.households.is_some() { lots::with_parcels(|p| households::tick_household_register(s, p)) } }
        "tickStreetLoans" => lots::with_parcels(|p| streetloans::tick_street_loans(s, p)),
        "readHolders" => lots::with_parcels(|p| streetloans::read_holders(s, p)),
        // not a step: the street's quotes on a grid of buildings, and each sheet's spread, advance, coverage and least loan
        // value.ts portfolioMark and what is under it (test/rs-step.mjs netWorthAll)
        "netWorthAll" => return lots::with_parcels(|p| {
            use networth as nwm;
            credit::loc_memo_clear();
            let mut snap = lots::TownSnap::new(s, p);
            let mut dv = streetmonth::DeskViews::new(p);
            let (nw, gav) = monthclose::portfolio_mark(s, p);
            let mut v = vec![nw, gav, nwm::net_worth(s, &mut dv, p, &mut snap)];
            let m = s.month.0;
            for (_, d) in s.syndications.as_ref().map_or(&[][..], |x| &x.0[..]).iter() {
                v.extend([nwm::sponsor_position(d, 2e6, m, true), nwm::sponsor_position(d, -3e5, m, false), nwm::sponsor_position(d, 4e7, m, true)]);
            }
            for (_, h) in s.holdings.0.iter() { v.extend([nwm::partner_share(s, h), nwm::cip_equity(s, &h.bbl)]); }
            let notes = s.notes.clone().unwrap_or_default();
            for n in &notes {
                if let Some(rec) = lots::resolve_rec(p, s, &mut snap, &n.bbl) { v.extend([nwm::collateral_as_is(&rec, &s.econ, 0.3), nwm::collateral_as_is(&rec, &s.econ, 0.95)]); }
            }
            ret(&v.into_iter().map(crate::state::JsNum).collect::<Vec<_>>())
        }),
        // debt.ts quote for the player on a grid of buildings at every sheet, and what may be written at all (test/rs-step.mjs playerQuoteAll)
        "playerQuoteAll" => {
            use playerquote as pq;
            let mut v: Vec<f64> = Vec::new();
            let klasses = [None, Some("office"), Some("multifamily"), Some("land")];
            let conds = [None, Some("good"), Some("standard"), Some("worn")];
            for (pi, p) in quote::products().enumerate() {
                let mut i = pi;
                for value in [2.5e6, 1.2e7, 6e7] { for y in [0.0, 0.045, 0.08] { for k in klasses {
                    i += 1;
                    let c = conds[i % 4];
                    let stab = if i % 3 == 1 { Some(pq::StabView { noi_yr: value * y * 1.4, value: value * 1.3 }) } else { None };
                    let g = if i % 5 == 0 { None } else { Some(value * [0.2, 0.9, 3.0, 40.0][i % 4]) };
                    let appr = if i % 7 < 3 { Some(value * (1.0 + (i % 7) as f64 * 0.4)) } else { None };
                    let q = pq::quote(s, &p, value, value * y, k, stab, c, g, appr);
                    // the whole Quote: flags (-1 absent), the legs (-2 not finite) and the desk's words (a hash; -1 absent)
                    let b = |x: Option<bool>| x.map_or(-1.0, |t| if t { 1.0 } else { 0.0 });
                    let n = |x: Option<f64>| x.map_or(-1.0, |t| if t.is_finite() { t } else { -2.0 });
                    let hs = |x: &Option<String>| x.as_ref().map_or(-1.0, |t| t.encode_utf16().enumerate().fold(0.0, |a, (j, c)| a + c as f64 * ((j % 7) as f64 + 1.0)));
                    v.extend([q.principal, q.rate_pct, b(Some(q.dscr_constrained)), b(q.model_constrained), b(Some(q.dy_constrained)), n(Some(q.debt_yield)),
                        hs(&q.conc_why), b(q.hold_capped), b(q.stab_constrained), n(q.advance_ltv_today), hs(&q.advance_why), n(q.stated_ltv), hs(&q.sheet_why),
                        b(q.guarantor_constrained), hs(&q.guarantor_why), n(q.by_ltv), n(q.by_dscr), n(q.by_cover), n(q.uw_dscr), n(q.by_debt_yield)]);
                } } }
                v.extend([pq::hold_max_of(s, &p).unwrap_or(-1.0), pq::rate_off(s, &p), if pq::product_open(s, &p) { 1.0 } else { 0.0 }]);
                for c in conds { for sp in [None, Some(0.1), Some(0.5), Some(0.9)] { v.push(if pq::condition_ok(&p, c, sp) { 1.0 } else { 0.0 }); } }
                for k in klasses { let r = pq::concentration_room(s, &p, k); v.extend([r.0, if r.1.is_finite() { r.1 } else { -1.0 }]); }
            }
            return ret(&v.into_iter().map(crate::state::JsNum).collect::<Vec<_>>());
        }
        "quotesAll" => {
            let mut v: Vec<f64> = Vec::new();
            let klasses = [None, Some("office"), Some("retail"), Some("multifamily"), Some("industrial"), Some("land")];
            let conds = [Some("standard"), Some("worn"), None];
            for value in QUOTE_VALUES { for y in QUOTE_YIELDS { for (ki, k) in klasses.iter().enumerate() { for (ci, c) in conds.iter().enumerate() {
                let stab = if (ki + ci) % 2 == 1 { Some(playerquote::StabView { noi_yr: value * y * 1.25, value: value * 1.25 }) } else { None };
                let qs = quote::desk_quotes(s, value, value * y, *k, stab, *c);
                v.push(qs.len() as f64);
                for q in &qs { v.extend([q.principal, q.rate_pct, q.term_m, quote::products().position(|p| p.id == q.product).unwrap() as f64]); }
                // ...and a contest on it: some desks short of room, the cheapest wins at the runner-up's price
                if let Some(first) = qs.first() {
                    let amount = first.principal * 0.9;
                    let cs: Vec<quote::Contest> = qs.iter().enumerate().map(|(i, q)| quote::Contest { lender: q.lender, product: q.product, rate_pct: q.rate_pct, principal: q.principal,
                        room: if i % 3 == 1 { Some(q.principal * 0.5) } else if i % 3 == 2 { None } else { Some(q.principal * 2.0) }, over: q.over }).collect();
                    let won = &cs[0];
                    let rate = quote::matched_rate(s, won, &cs, amount, value, *k);
                    v.push(rate);
                    quote::note_competition(s, &quote::Contest { lender: won.lender, product: won.product, rate_pct: rate, principal: won.principal, room: won.room, over: won.over }, &cs, amount, value, *k);
                }
            } } } }
            for p in quote::products() {
                for k in klasses {
                    v.extend([quote::product_spread(s, &p, None, k), quote::product_spread(s, &p, Some(0.6), k),
                        quote::stated_ltv(s, &p, k, Some("worn"), 0.0, quote::LossAt::default(), 1.0, false),
                        quote::street_quote(s, &p, 1.5e7, 1.5e7 * 0.065, k, Some(playerquote::StabView { noi_yr: 2e7 * 0.065, value: 2e7 }), Some("standard")).0]);
                }
                v.extend([quote::required_dscr(s, &p, Some("worn")), quote::loan_min(s, &p), if quote::window_open(s, &p) { 1.0 } else { 0.0 }]);
            }
            return ret(&v.into_iter().map(crate::state::JsNum).collect::<Vec<_>>());
        }
        "tickOilPrice" => inputs::tick_oil_price(s),
        "tickOpexInputs" => inputs::tick_opex_inputs(s),
        "tickApprLag" => appr::tick_appr_lag(s),
        "syncFiledPlans" => plans::sync_filed_plans(s),
        "stepCredit" => market::step_credit(s),
        "tickIndustryCycle" => market::tick_industry_cycle(s),
        "whyEcon" => why_econ::why_all(s),
        "tickSwans" => market::tick_swans(s),
        "tenantBooks" => tenant::tick_all_street_books(&mut s.econ),
        "tickNation" => nation::tick_nation(s),
        "tickCapitulation" => for k in appr::BUILT_CLASSES { market::tick_capitulation(&mut s.econ, k) },
        _ => return None,
    }
    Some(None)
}

/// The steps that take arguments, read from JSON.
fn run_step_args(name: &str, args: &str, s: &mut GameState) -> Option<Option<String>> {
    match name {
        // sim.ts holdingsMonth and debtClaims: handed the line's memo as the month left it (and debtClaims what the
        // line had drawn as the month opened); each returns the memo it leaves
        "holdingsMonth" | "debtClaims" => {
            let a: serde_json::Value = serde_json::from_str(args).ok()?;
            let memo: Option<[f64; 4]> = serde_json::from_value(a["locMemo"].clone()).expect("locMemo");
            credit::loc_memo_set(memo.map(|m| (m[0], m[1], m[2], m[3])));
            lots::with_parcels(|p| {
                let mut snap = lots::TownSnap::new(s, p);
                let mut dv = streetmonth::DeskViews::new(p);
                if name == "holdingsMonth" { holdingsmonth::holdings_month(s, &mut dv, p, &mut snap); }
                else { holdingsmonth::debt_claims(s, &mut dv, p, &mut snap, a["drawnAtOpen"].as_f64().unwrap_or(f64::NAN)); }
            });
            let left = credit::loc_memo_get().map(|m| [crate::state::JsNum(m.0), crate::state::JsNum(m.1), crate::state::JsNum(m.2), crate::state::JsNum(m.3)]);
            Some(Some(serde_json::to_string(&left).unwrap()))
        }
        _ => None,
    }
}

/// A step's return value written as JSON (a trait object for `run_step`'s arms).
mod erased {
    pub trait Ser { fn json(&self) -> String; }
    impl<T: serde::Serialize> Ser for T { fn json(&self) -> String { serde_json::to_string(self).unwrap() } }
}

/// A state's JSON, one step run on it in Rust, and its JSON again.
/// The runner (runner.rs) on a state's JSON from entry `from`, with the locals' JSON: the state, locals and stop.
pub fn month_run_json(text: &str, ctx: &str, from: usize) -> Result<String, String> {
    let mut s: GameState = crate::state::crossing(text).map_err(|e| format!("typed: {e}"))?;
    let mut c: runner::Ctx = serde_json::from_str(ctx).map_err(|e| format!("ctx: {e}"))?;
    let stop = runner::tick_month(&mut s, &mut c, from)?;
    Ok(format!("{{\"at\":{},\"ctx\":{},\"state\":{}}}", stop.at.map_or("null".to_string(), |i| i.to_string()),
        serde_json::to_string(&c).unwrap(), serde_json::to_string(&s).map_err(|e| e.to_string())?))
}

/// `name` run `n` times, each on a fresh copy of the state read once (lib.rs state_step_n).
pub fn step_n(name: &str, text: &str, n: u32) -> Result<u32, String> {
    let s0: GameState = crate::state::crossing(text).map_err(|e| format!("typed: {e}"))?;
    for _ in 0..n {
        let mut s = s0.clone();
        // "__clone": the copy alone, the baseline a step's time is read against
        if name != "__clone" && run_step(name, &mut s).is_none() { return Err(format!("no step {name} in Rust")); }
        std::hint::black_box(&s);
    }
    Ok(n)
}
thread_local! {
    /// THE STATE HELD IN RUST between ported steps (RUST_PORT_PLAN.md phase 2: the month's state lives here, and
    /// crosses back to TypeScript only where TypeScript still runs). `hold_json` reads it once, `step_held` runs
    /// steps on it with no crossing, `release_json` hands it back. A copy of the state is ~5 MB of JSON at month 6
    /// and a crossing ~0.15-0.3 s each way, so a month crossing at every step spent 25 s in copies.
    static HELD: std::cell::RefCell<Option<GameState>> = const { std::cell::RefCell::new(None) };
}
/// Read a state into Rust and keep it (replacing any held one). The old one goes first: the page's WebAssembly never
/// gives memory back, so two states side by side for a moment cost their size for good. A text that cannot be read
/// leaves nothing held.
pub fn hold_json(text: &str) -> Result<(), String> {
    HELD.with(|h| *h.borrow_mut() = None);
    let s: GameState = crate::state::crossing(text).map_err(|e| format!("typed: {e}"))?;
    HELD.with(|h| *h.borrow_mut() = Some(s));
    heldviews::new_hold();
    Ok(())
}
/// `hold_json` of a state whose big fields are marks, each read when something looks at it (state/later.rs).
#[cfg(target_arch = "wasm32")]
pub fn hold_marked(text: &str) -> Result<(), String> { crate::state::later::marked(|| hold_json(text)) }
#[cfg(target_arch = "wasm32")]
thread_local! { static NEXT: std::cell::RefCell<Option<GameState>> = const { std::cell::RefCell::new(None) }; }
/// THE STATE AFTER THE ONE HELD, A PIECE AT A TIME (src/iface/runtime.ts readReady): each piece is a patch that names all
/// the state's fields and sets some, their big ones as marks; the first starts from a copy of the held state, and once
/// every field is set nothing of that copy is left. It waits beside the held state until `next_take` holds it. An error
/// drops it.
#[cfg(target_arch = "wasm32")]
pub fn next_piece(patch: &str) -> Result<(), String> {
    let mut s = match NEXT.with(|n| n.borrow_mut().take()) { Some(s) => s, None => with_held(|s| Ok(s.clone()))? };
    crate::state::later::marked(|| crate::state::patch::apply(&mut s, patch))?;
    NEXT.with(|n| *n.borrow_mut() = Some(s));
    Ok(())
}
#[cfg(target_arch = "wasm32")]
pub fn next_take() -> Result<(), String> { hold_state(NEXT.with(|n| n.borrow_mut().take()).ok_or("no next state")?); Ok(()) }
#[cfg(target_arch = "wasm32")]
pub fn next_drop() { let s = NEXT.with(|n| n.borrow_mut().take()); drop(s); }
/// Keep a state Rust made (the interface's newGame, actions::make_held), replacing any held one.
pub fn hold_state(s: GameState) {
    HELD.with(|h| *h.borrow_mut() = Some(s));
    heldviews::new_hold();
}
/// One step on the held state: what it returned, if anything.
pub fn step_held(name: &str) -> Result<Option<String>, String> {
    HELD.with(|h| {
        let mut b = h.borrow_mut();
        let s = b.as_mut().ok_or("no state held")?;
        heldviews::on_held(s, |s| run_step(name, s)).ok_or_else(|| format!("no step {name} in Rust"))
    })
}
/// `f` on the held state (actions/mod.rs call_held: the interface's calls share the month's one copy).
/// Marked as the held state for its views (heldviews.rs), as step_held marks it.
pub fn with_held<R>(f: impl FnOnce(&mut GameState) -> Result<R, String>) -> Result<R, String> {
    HELD.with(|h| { let mut b = h.borrow_mut(); let s = b.as_mut().ok_or("no state held")?; heldviews::on_held(s, f) })
}
/// The held state's JSON; it stays held (the interface's after-state of an action).
pub fn held_json() -> Result<String, String> {
    with_held(|s| serde_json::to_string(s).map_err(|e| format!("write: {e}")))
}
/// The held state's JSON with its big fields marked off (state/mod.rs text_with_cuts).
pub fn held_with_cuts() -> Result<String, String> { with_held(|s| crate::state::text_with_cuts(s)) }
/// The runner (runner.rs) on the held state from entry `from`, with the locals' JSON: the locals and the stop,
/// `{"at": index | null, "ctx": ...}`. The month on the same copy the interface reads, with no crossing.
pub fn month_run_held(ctx: &str, from: usize) -> Result<String, String> {
    let mut c: runner::Ctx = serde_json::from_str(ctx).map_err(|e| format!("ctx: {e}"))?;
    let lots_cut = |s: &GameState| (s.cutOrder.as_ref().map_or(0, |c| c.len()), s.splits.iter().flatten().filter(|x| x.done == Some(true)).count());
    let _few = lanes::at_most(c.lanes);
    let run = with_held(|s| {
        let was = lots_cut(s);
        let stop = runner::tick_month(s, &mut c, from);
        Ok((stop, lots_cut(s) != was))
    });
    // the month's state goes back to the page as a new object, whose views TypeScript builds afresh
    heldviews::new_hold();
    let (stop, cut) = run?;
    let stop = match stop {
        Ok(stop) => stop,
        // a month dropped part-way is no state to read
        Err(e) => { let_go(); return Err(if cut { format!("{e}, lots cut") } else { e }); }
    };
    let over = with_held(|s| Ok(s.gameOver.val().is_some()))?;
    Ok(format!("{{\"at\":{},\"cut\":{cut},\"over\":{over},\"ctx\":{}}}", stop.at.map_or("null".to_string(), |i| i.to_string()), serde_json::to_string(&c).unwrap()))
}
/// The held state goes, unread.
pub fn let_go() { let s = HELD.with(|h| h.borrow_mut().take()); drop(s); }
/// A STATE ON ITS WAY FROM ONE ENGINE THREAD TO THE OTHER, under the key the page gave it (state/nativeMonth.ts): the
/// month ahead starts on a copy of the state the first thread holds, and hands the state it ends on back. It never
/// becomes text on the way, so the page posts no 34 MB state twice a month. The page says which one goes as
/// another comes; as many as a Year click's months may wait, with the state on screen and one more.
static PASSED: std::sync::Mutex<Vec<(String, std::sync::Arc<GameState>)>> = std::sync::Mutex::new(Vec::new());
/// `beside`: the others go on waiting, but for the one under this key ("": all of them); None: it is the only one now.
fn leave(key: &str, s: GameState, beside: Option<&str>) {
    let mut p = PASSED.lock().unwrap();
    let mut old: Vec<_> = Vec::new();
    match beside {
        None => old.append(&mut p),
        Some(k) => if let Some(i) = p.iter().position(|x| x.0 == k) { old.push(p.remove(i)); },
    }
    if p.len() > 13 { old.push(p.remove(0)); }
    p.push((key.to_string(), std::sync::Arc::new(s)));
    drop(p);
    drop(old);   // (a state takes a while to free: not while the other thread may be asking)
}
/// A copy of the held state waits under `key` for the other thread.
pub fn lend(key: &str) -> Result<(), String> { leave(key, with_held(|s| Ok(s.clone()))?, None); Ok(()) }
/// The same, beside the others that wait, in the place of the one under `old` only.
pub fn lend_beside(key: &str, old: &str) -> Result<(), String> { leave(key, with_held(|s| Ok(s.clone()))?, Some(old)); Ok(()) }
/// `f` with a copy of the state waiting under `key` held on this thread, which holds nothing after. The state goes on waiting.
pub fn with_passed<R>(key: &str, f: impl FnOnce() -> R) -> Result<R, String> {
    let s = PASSED.lock().unwrap().iter().find(|(k, _)| k == key).ok_or("no such state passed")?.1.clone();
    hold_state((*s).clone());
    drop(s);
    let r = f();
    let_go();
    heldviews::new_hold();
    Ok(r)
}
/// The JSON of the state waiting under `key`, its big fields marked off (state/mod.rs text_with_cuts): written on any
/// thread, while the one that left it plays on. The state goes on waiting.
pub fn passed_with_cuts(key: &str) -> Result<String, String> {
    let s = PASSED.lock().unwrap().iter().find(|(k, _)| k == key).ok_or("no such state passed")?.1.clone();
    crate::state::text_with_cuts(&s)
}
/// The state waiting under `key`, held here from now on. Only that one: an error where it is gone or another's.
pub fn take_passed(key: &str) -> Result<(), String> {
    let mut p = PASSED.lock().unwrap();
    let s = p.iter().position(|(k, _)| k == key).map(|i| p.remove(i));
    drop(p);
    // (where its text is still being written, that thread keeps this one)
    hold_state(std::sync::Arc::try_unwrap(s.ok_or("no such state passed")?.1).unwrap_or_else(|s| (*s).clone()));
    Ok(())
}
/// The held state's JSON, and it is no longer held.
pub fn release_json() -> Result<String, String> {
    let s = HELD.with(|h| h.borrow_mut().take()).ok_or("no state held")?;
    serde_json::to_string(&s).map_err(|e| format!("write: {e}"))
}

pub fn step_json(name: &str, text: &str) -> Result<String, String> {
    let mut s: GameState = crate::state::crossing(text).map_err(|e| format!("typed: {e}"))?;
    let Some(ret) = run_step(name, &mut s) else { return Err(format!("no step {name} in Rust")) };
    let out = serde_json::to_string(&s).map_err(|e| format!("write: {e}"))?;
    // what the step returned, after a \u{1} (which JSON never holds unescaped)
    Ok(match ret { Some(r) => format!("{out}\u{1}{r}"), None => out })
}
