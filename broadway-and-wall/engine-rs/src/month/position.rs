// A firm's position (rivals.ts positionOf, readPosition): its money, its
// clocks and its book as the firm's month reads them. Read only. TypeScript
// remembers a position within the firms' window (windowPosition) and within
// the month; both memos are pure, so this reads it fresh every time.

use crate::jsnum::{max, min};
use crate::state::types::*;
use super::maturities::Town;
use super::tables as T;
use super::{bidder, firmbills, mind, room, team, workout};

/// rivals.ts Deadline.
#[derive(Clone, Debug, serde::Serialize)]
#[allow(non_snake_case)]
pub struct Deadline {
    pub kind: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")] pub bbl: Option<String>,
    pub hardM: f64,
    pub exec: f64,
    pub slack: f64,
    #[serde(skip_serializing_if = "Option::is_none")] pub n: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")] pub gap: Option<f64>,
    /// The month the fund that ends was raised: a firm can have two at once.
    #[serde(skip_serializing_if = "Option::is_none")] pub fundM: Option<f64>,
}

/// rivals.ts FirmPosition.
pub struct Position {
    pub cash: f64, pub line: f64, pub committed: f64, pub uncalled: f64, pub debt: f64,
    pub maturing_n: f64, pub maturing_balance: f64, pub maturing_first_m: Option<f64>,
    pub team_room: f64,
    pub top_district: Option<(String, f64)>,
    /// deeds by class ("land" for a lot), in the order first met
    pub book: Vec<(String, f64)>,
    /// (investLeftM, lifeLeftM) for a closed-end vehicle
    pub clock: Option<(f64, f64)>,
    pub noi12: f64, pub uses12: f64, pub reserve: f64, pub deployable: f64,
    pub lev: f64, pub ltv_target: f64, pub ltv_max: f64,
    pub deadlines: Vec<Deadline>,
    pub team: team::Team,
    pub staff: RivalTeam,
}

/// rivals.ts execSellM: the months a sale takes to execute (the premarket, a month on the market, the contract).
pub fn exec_sell_m() -> f64 { T::PREMARKET_M + 1.0 + T::CONTRACT_CLOSE_M }

/// rivals.ts staffOf: the team as staffed, else the one its plan calls for now.
pub fn staff_of(s: &GameState, r: &Rival) -> RivalTeam {
    match &r.team {
        Some(t) => t.clone(),
        None => { let t = team::team_of(s, r); staff_from(s, &t) }
    }
}
pub(super) fn staff_from(s: &GameState, t: &team::Team) -> RivalTeam {
    RivalTeam { acq: crate::state::JsNum(t.acq), N: crate::state::JsNum(t.n), slots: crate::state::JsNum(t.slots), L: crate::state::JsNum(t.l), am: Some(crate::state::JsNum(t.am)), deal: (t.deal > 0.0).then_some(crate::state::JsNum(t.deal)), sizedM: s.month }
}

fn horizon_kind(m: &FirmMind) -> &str { m.horizon.get("kind").and_then(|x| x.as_str()).unwrap_or("") }
fn horizon_num(m: &FirmMind, k: &str) -> f64 { m.horizon.get(k).and_then(|x| x.as_f64()).unwrap_or(f64::NAN) }

// Cash-only callers need the same bills, credit and commitments without
// building and sorting a firm's deadline, staffing and district reports.
pub(super) fn deployable(s: &GameState, town: &Town, r: &Rival) -> f64 {
    let rows = firmbills::rows_of(s, &r.id);
    town.read(s, |lp, recs, _| room::Purse::of(s, recs, r, &rows).after(firmbills::total(&firmbills::gaps_shared(s, lp, recs, r, &rows))))
}
/// What a firm could pay for a deal it has signed: a contract is met out of the reserve too.
pub(super) fn could_pay(s: &GameState, town: &Town, r: &Rival) -> f64 {
    let rows = firmbills::rows_of(s, &r.id);
    town.read(s, |_, recs, _| room::Purse::of(s, recs, r, &rows).all())
}
/// What a firm can put to work, kept from one question to the next while its money and its books stand still.
#[derive(Default)]
pub(super) struct Means { purse: Option<room::Purse>, read: Option<f64>, struck: firmbills::Struck }
impl Means {
    /// The firm's money moved, or what it owes, and no building did: its balloons are read again on the appraisals struck.
    pub fn money_moved(&mut self) { (self.purse, self.read) = (None, None); }
    /// `spend > deployable(..)` on the town `town` makes, its balloons' gaps read only where the answer turns on them.
    pub fn short_of<'p>(&mut self, s: &GameState, town: impl Fn() -> Town<'p>, r: &Rival, spend: f64) -> bool {
        let rows = || firmbills::rows_of(s, &r.id);
        let purse = self.purse.get_or_insert_with(|| town().read(s, |_, recs, _| room::Purse::of(s, recs, r, &rows())));
        let (least, most) = (purse.least(), purse.most());
        let short = if (spend > least) == (spend > most) { spend > most } else {
            let struck = &mut self.struck;
            spend > *self.read.get_or_insert_with(|| purse.after(town().read(s, |lp, recs, _| firmbills::total(&firmbills::gaps_struck(s, lp, recs, r, &rows(), struck)))))
        };
        debug_assert_eq!(short, spend > deployable(s, &town(), r));
        short
    }
}

fn funding(s: &GameState, town: Option<&Town>, r: &Rival, rows: &[&CityLoan], bills: &firmbills::Bills) -> (f64, f64, f64, f64) {
    let aum = r.aum.map_or(0.0, |v| v.0);
    let line = if town.is_some() { max(0.0, workout::line_room_with_rows(s, r, aum, bills.noi12, r.markLand.map_or(0.0, |v| v.0), Some(rows))) } else { 0.0 };
    let committed = match town { Some(t) => t.read(s, |_, recs, _| room::contracted_equity(s, recs, r, None)), None => 0.0 };
    let uncalled = room::deal_callable(s, r);
    (line, committed, uncalled, max(0.0, r.cash.0 + room::line_to_buy(s, r, line) + uncalled - committed - bills.home - bills.reserve))
}

/// rivals.ts positionOf(s, parcels, r): `town` None reads it as TypeScript does with no parcel table
/// (no balloon gaps, no line, nothing contracted, an empty book).
pub fn position_of(s: &GameState, town: Option<&Town>, r: &Rival) -> Position {
    let m = mind::mind_of(s, r);
    let aum = r.aum.map_or(0.0, |v| v.0);
    let n = r.bbls.len() as f64;
    let tm = team::team_of(s, r);
    let staff = staff_of(s, r);
    let sell = exec_sell_m();
    let month = s.month.0;
    let mut deadlines: Vec<Deadline> = Vec::new();
    let mut due = |kind: &'static str, hard_m: f64, exec: f64, bbl: Option<String>, n: Option<f64>, gap: Option<f64>| {
        deadlines.push(Deadline { kind, bbl, hardM: hard_m, exec, slack: hard_m - month - exec, n, gap, fundM: None });
    };
    let rows = firmbills::rows_of(s, &r.id);
    let bills = match town {
        Some(t) => t.read(s, |lp, recs, _| firmbills::Owing::of(s, r, &rows).with(firmbills::gaps_shared(s, lp, recs, r, &rows))),
        None => {
            let m = super::land::market_of(&s.econ);
            let lp = super::value::LandPx::new(&s.econ, m.as_ref());
            firmbills::bills_for_rows(s, &lp, &|_: &str| None, r, &rows)
        }
    };
    let (mut maturing_n, mut maturing_bal, mut first_m): (f64, f64, Option<f64>) = (0.0, 0.0, None);
    let mut gap_i = 0usize;
    for &x in &rows {
        if !(x.balance.0 > 0.0) { continue; }
        if x.maturityM.0 - month <= 24.0 {
            maturing_n += 1.0;
            maturing_bal += x.balance.0;
            first_m = Some(match first_m { None => x.maturityM.0, Some(f) => min(f, x.maturityM.0) });
        }
        if !r.bbls.contains(&x.bbl) { continue; }
        let hard = r.extendedTo.as_ref().and_then(|e| e.get(&x.bbl)).map_or(x.maturityM.0, |v| v.0);
        // billsOf's gap for this row: a balloon inside the lead whose lot resolves (the same order, the same test)
        let has_gap = hard - month <= T::REFI_LEAD_M && town.is_some_and(|t| t.rec(s, &x.bbl).is_some());
        let gap = if has_gap { let g = bills.gaps.get(gap_i).copied(); gap_i += 1; g } else { None };
        due("maturity", hard, sell, Some(x.bbl.clone()), None, gap);
    }
    let closed = horizon_kind(&m) == "closed_end";
    let invest_end = bidder::period_end_m(s, r);
    if closed { if let Some(e) = invest_end { due("invest_end", e, T::DEAL_WORK_M, None, None, None); } }
    let slots = max(1.0, staff.slots.0);
    let sell_all = sell + T::DEAL_WORK_M * ((n - 1.0) / slots).floor();
    if closed && n > 0.0 {
        let end_m = horizon_num(&m, "endM");
        let mut ends: Vec<(f64, f64)> = Vec::new();
        for b in &r.bbls {
            let e = team::deed_end_m(s, r, b).unwrap_or(end_m) + T::FUND_EXTENSION_M;
            match ends.iter_mut().find(|(k, _)| *k == e || (k.is_nan() && e.is_nan())) { Some(x) => x.1 += 1.0, None => ends.push((e, 1.0)) }
        }
        let mut keys: Vec<f64> = ends.iter().map(|x| x.0).collect();
        super::firmops::js_sort_by(&mut keys, |a, b| a - b);
        let mut k = 0.0;
        for e in keys {
            let nf = ends.iter().find(|(x, _)| *x == e || (x.is_nan() && e.is_nan())).unwrap().1;
            k += nf;
            due("fund_end", e, sell + T::DEAL_WORK_M * ((k - 1.0) / slots).floor(), None, Some(nf), None);
        }
    }
    // (each fund by its own month: a deed's end less the term it was raised for and its extensions)
    let term = horizon_num(&m, "endM") - horizon_num(&m, "vintageM") + T::FUND_EXTENSION_M;
    if let Some(h) = r.homeBy { if n > 0.0 { due("called_home", h.0 + T::FUND_EXTENSION_M, sell_all, None, Some(n), None); } }
    if let Some(h) = r.sellByM { if n > 0.0 { due("heirs", h.0, sell_all, None, Some(n), None); } }
    let debt = r.debt.0;
    let lev = if aum > 0.0 { debt / aum } else if debt > 0.0 { f64::INFINITY } else { 0.0 };
    if lev > m.ltvMax.0 { due("leverage", month + 2.0 - (((month % 3.0) + 3.0) % 3.0), 0.0, None, None, None); }
    for d in deadlines.iter_mut().filter(|d| d.kind == "fund_end") { d.fundM = Some(d.hardM - term); }
    super::firmops::js_sort_by(&mut deadlines, |a, b| { let d = a.slack - b.slack; if d != 0.0 && !d.is_nan() { d } else { a.hardM - b.hardM } });
    let (line, committed, uncalled, deployable) = funding(s, town, r, &rows, &bills);
    let mut book: Vec<(String, f64)> = Vec::new();
    let mut by_d: Vec<(String, f64)> = Vec::new();
    if let Some(t) = town {
        for b in &r.bbls {
            // parcels[b]: the table as loaded, not resolved
            let Some(rec) = t.p.get(b) else { continue };
            let k = if rec.class == AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { "land".to_string() } else { rec.class.as_str().to_string() };
            match book.iter_mut().find(|x| x.0 == k) { Some(x) => x.1 += 1.0, None => book.push((k, 1.0)) }
            let d = &rec.district;
            if !d.is_empty() {
                match by_d.iter_mut().find(|x| &x.0 == d) { Some(x) => x.1 += 1.0, None => by_d.push((d.clone(), 1.0)) }
            }
        }
    }
    let mut top: Option<(String, f64)> = None;
    for (key, c) in by_d { if top.as_ref().is_none_or(|t| c > t.1) { top = Some((key, c)); } }
    if let Some(t) = top.as_mut() { t.1 /= max(1.0, n); }
    Position {
        cash: r.cash.0, line, committed, uncalled, debt,
        maturing_n, maturing_balance: maturing_bal, maturing_first_m: first_m,
        team_room: room::deal_room(s, r, None, None),
        top_district: top, book,
        clock: if closed { Some((invest_end.map_or(0.0, |e| e - month), horizon_num(&m, "endM") - month)) } else { None },
        noi12: bills.noi12, uses12: bills.uses12, reserve: bills.reserve,
        deployable,
        lev, ltv_target: m.ltvTarget.0, ltv_max: m.ltvMax.0,
        deadlines, team: tm, staff,
    }
}
