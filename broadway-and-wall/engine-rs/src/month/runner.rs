//! THE MONTH'S OWN GLUE (RUST_PORT_PLAN.md phase 4, "the phase-4 runner"): sim.ts `tickMonthSteps` as a table, in
//! its order, with the conditions around its steps and the locals it carries between them. `tick_month` runs the
//! ported stretch from an entry to the next TypeScript one and says where it stopped; the caller runs that stretch
//! in TypeScript and calls again from the entry after it. Wired into nothing in the game yet: test/rs-month.mjs
//! checks every stretch against the TypeScript month.

use crate::state::types::GameState;
use crate::state::JsNum;

/// What an entry is: a ported step (run_step's arm), or a stretch the month still runs in TypeScript (named as
/// sim.ts names it: its viaTs, or its monthMark pair).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind { Rs, Ts }

/// When an entry runs (sim.ts's conditions, read on the month after it has turned).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum When {
    Always,
    /// `s.month % 3 === 0`
    Quarter,
    /// `s.month % 12 === 0 && s.month > 0`
    JanNotFirst,
    /// `!s.stockVintage || s.month % 12 === 0`
    StockVintage,
    /// `!s.econ.assessRoll || s.month % 12 === 0`
    AssessRoll,
    /// `!s.econ.bandStamp || s.month % 12 === 0`
    BandStamp,
    /// advanceMonth's prologue: only when the caller asks for it (Ctx.prologue)
    Prologue,
    /// a goal is picked and not yet decided
    Goal,
}

pub struct Entry { pub name: &'static str, pub kind: Kind, pub when: When }
const fn rs(name: &'static str) -> Entry { Entry { name, kind: Kind::Rs, when: When::Always } }
const fn rs_if(name: &'static str, when: When) -> Entry { Entry { name, kind: Kind::Rs, when } }
const fn ts(name: &'static str) -> Entry { Entry { name, kind: Kind::Ts, when: When::Always } }

/// The month, in sim.ts tickMonthSteps' order.
pub const MONTH: &[Entry] = &[
    // advanceMonth's prologue (a Month click; a run of months, advanceUntilAttention, has none): an older save's
    // register ids and mix. The copy advanceMonth ticks is no step: the held state is Rust's own, never the caller's.
    rs_if("migrateHolderIds", When::Prologue),
    rs_if("registerMix", When::Prologue),
    // the month's set-up: TypeScript's module memory (Rust keeps none), a save's cut lots, a save's economy
    rs("freshMonthViews"),
    rs("restoreCuts"),
    rs("setRivalAdjacency"),
    rs("migrateEconomy"),
    // what you changed since last month, appraised as it stood on the day (cityappr.rs)
    rs("keepAppraisals"),
    rs("monthOpens"),
    rs("reconcileSupplyQueue"),
    rs("fundJobs"),
    rs("reconcileSupplyQueue"),
    rs("refreshDevelopmentFeasibility"),
    rs("refreshLandQueue"),
    rs("playerSpace"),
    rs("syncStreetRolls"),
    rs("tickStreetRolls"),
    rs("noteStreetSubjectRents"),
    rs("tickEcon"),
    rs("syncFiledPlans"),
    rs("tickOilPrice"),
    rs("tickOpexInputs"),
    rs("tickStreetFlats"),
    rs("tickEconFirms"),
    rs("tickHouseholdRegister"),
    rs("tickEconomy"),
    rs("economyToEngine"),
    rs("tickDemand"),
    rs("tickApprLag"),
    rs("tickBeliefs"),
    rs("tickForecasts"),
    rs("tickLetEdges"),
    rs("tickFund"),
    rs("windDownFund"),
    rs("tickFundRaise"),
    rs("tickTrustNote"),
    rs("tickStreetLoans"),
    rs("tickLenders"),
    rs("tickPortfolio"),
    rs("tickFirm"),
    // the firms' turn opens: no TypeScript stretch (sim.ts tickMonthSteps yields without a mark; helpers, where a
    // month has them and is not held in Rust, read the state inside viaTs and seed TypeScript's land memo only)
    // the firms' window (rivals.ts withFirmWindow: TypeScript's caches, each checked against a fresh read)
    rs("tickRivals"),
    rs("tickRivalAssembly"),
    rs("tickRivalTakeovers"),
    rs("tickCorporate"),
    rs("tickOffTape"),
    rs("tickLedger"),
    rs("tickAuction"),
    rs("tickPrivateCredit"),
    rs("tickPrivateBorrow"),
    rs("tickNotes"),
    rs("maybeSellYourLoan"),
    rs("tickFirmHeldLoans"),
    rs("tickPlanning"),
    rs("tickSplits"),
    rs("tickBlackSwans"),
    rs("tickCityGov"),
    rs("tickCityGrowth"),
    rs("tickDevelopments"),
    rs("clawbackSlippedDeliveries"),
    rs("tickConstructionLeasing"),
    rs_if("stampStockVintage", When::StockVintage),
    rs_if("annualAppraisals", When::AssessRoll),
    rs_if("stampBands", When::BandStamp),
    rs("distressWaveNews"),
    rs("tickPrograms"),
    rs("tickAutoReplace"),
    rs("tickLeasing"),
    rs("tickGroundLeases"),
    rs("tickLeaseholds"),
    rs("tickBuildToSuit"),
    rs("tickSales"),
    rs("tickLandComps"),
    rs("tickBrokerCalls"),
    rs("tickEarlyLooks"),
    rs("reviewTape"),
    rs("tickBrokerSurvey"),
    rs("tickLandSurvey"),
    rs("tickPortfolios"),
    rs("tickTakePrivateApproach"),
    rs("tickTalks"),
    rs("closeExchanges"),
    rs("holdingsMonth"),
    rs("debtClaims"),
    rs("tickWorkouts"),
    rs("chargeFirmMonth"),
    rs("expireApproaches"),
    rs_if("yearEndTax", When::JanNotFirst),
    rs("tickTaxAppeals"),
    rs("tickLoc"),
    rs("settleLeasingPayables"),
    // the insolvency clocks and the seizure, the liquidity notice, the deal-by-deal raises
    rs("insolvencyMonth"),
    rs("liquidityNotice"),
    rs("tickRaises"),
    rs("settleSyndications"),
    rs_if("reviewSyndications", When::Quarter),
    rs_if("updateReputation", When::Quarter),
    rs("markMonth"),
    rs("maybeStampYearEndBalance"),
    rs("stampPnlMonth"),
    rs("checkMilestones"),
    rs("stampYearMark"),
    rs("quietDeskAndCentury"),
    // Listing residuals depend on the supply pipeline and expected contractor
    // bids. Publish both before pricing the tape the player will see.
    rs("reconcileSupplyQueue"),
    rs("strikeExpectedTenders"),
    rs("refreshListings"),
    rs("reconcileContracts"),
    rs("closeDeedsMonth"),
    rs("retireFoldedLoans"),
    // forgetMonthViews (module memory) sits here
    rs("recordDryPowder"),
    rs_if("judgeGoal", When::Goal),
    // last, on the town as the month leaves it: nothing in the month reads it
    rs("keepAppraisals"),
];

/// The locals sim.ts carries between the month's steps.
#[derive(Clone, Debug, Default, serde::Serialize, serde::Deserialize)]
#[allow(non_snake_case)]
pub struct Ctx {
    /// what the line had drawn as the month opened (debtClaims)
    pub drawnAtOpen: Option<JsNum>,
    /// the line's memo between holdingsMonth and debtClaims (credit.ts locMemoOf)
    pub locMemo: Option<[JsNum; 4]>,
    /// the month's net worth, as markMonth struck it (checkMilestones, stampYearMark)
    pub nw: Option<serde_json::Value>,
    /// the month is advanceMonth's (a Month click), so its prologue runs; a run of months ticks without one
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prologue: Option<bool>,
    /// the number of a month played ahead: a guess, which `drop_guesses` stops between two entries
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub guess: Option<u64>,
    /// the most cores the month may use (absent: as many as the PC gives, lanes.rs)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lanes: Option<usize>,
    /// the entry a check stops the month before, to see the town as that entry met it (test/state-checks.mjs)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub until: Option<String>,
}

/// Every month played ahead under this number or a lower one is wanted no more.
static DROPPED: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
/// The guesses up to number `n` stop at their next entry: called from any thread, and not queued behind them.
pub fn drop_guesses(n: u64) { DROPPED.fetch_max(n, std::sync::atomic::Ordering::Relaxed); }

/// Where the runner stopped: the index of the TypeScript entry it met, or of `Ctx.until` (None at the month's end).
pub struct Stop { pub at: Option<usize> }

fn runs(s: &GameState, ctx: &Ctx, w: When) -> bool {
    let m = s.month.0;
    let jan = m % 12.0 == 0.0;
    match w {
        When::Always => true,
        When::Quarter => m % 3.0 == 0.0,
        When::JanNotFirst => jan && m > 0.0,
        When::StockVintage => s.stockVintage.is_none() || jan,
        When::AssessRoll => s.econ.assessRoll.is_none() || jan,
        When::BandStamp => s.econ.bandStamp.is_none() || jan,
        When::Goal => s.goal.as_ref().is_some_and(|g| g.doneM.is_none() && g.failedM.is_none()),
        When::Prologue => ctx.prologue == Some(true),
    }
}

/// One ported entry on the state, with the locals it reads and writes.
fn run_entry(name: &'static str, s: &mut GameState, ctx: &mut Ctx) -> Result<(), String> {
    match name {
        "monthOpens" => {
            super::monthclose::open_month(s);
            // `const drawnAtOpen = s.loc?.drawnTotal ?? 0`
            ctx.drawnAtOpen = Some(JsNum(s.loc.drawnTotal.0));
            Ok(())
        }
        "holdingsMonth" | "debtClaims" => {
            let args = serde_json::json!({ "drawnAtOpen": ctx.drawnAtOpen, "locMemo": ctx.locMemo });
            let ret = super::run_step(&format!("{name}\u{2}{args}"), s).ok_or_else(|| format!("no step {name} in Rust"))?;
            ctx.locMemo = ret.and_then(|t| serde_json::from_str(&t).ok()).flatten();
            Ok(())
        }
        "markMonth" => {
            let ret = super::run_step(name, s).ok_or_else(|| format!("no step {name} in Rust"))?;
            ctx.nw = ret.and_then(|t| serde_json::from_str(&t).ok());
            Ok(())
        }
        _ => super::run_step(name, s).map(|_| ()).ok_or_else(|| format!("no step {name} in Rust")),
    }
}

/// sim.ts tickMonthSteps from entry `from`: each ported entry whose condition holds, in order, until a TypeScript
/// entry (its index returned) or the month's end. A game already over does not turn the month.
pub fn tick_month(s: &mut GameState, ctx: &mut Ctx, from: usize) -> Result<Stop, String> {
    if from == 0 && s.gameOver.val().is_some() { return Ok(Stop { at: None }); }
    // THE LINE'S MEMO IS THE STRETCH'S TOO (credit.ts locAvailable's cache): any step that reads the line's room
    // (liquidityNotice, insolvencyMonth, fundCashNeed...) leaves it, and the next one in the month may read it, as
    // in TypeScript. The stretch starts from the one it is handed and hands back the one it leaves.
    super::credit::loc_memo_set(ctx.locMemo.map(|m| (m[0].0, m[1].0, m[2].0, m[3].0)));
    let mut i = from;
    let stop = loop {
        if i >= MONTH.len() { break None; }
        if ctx.guess.is_some_and(|n| n <= DROPPED.load(std::sync::atomic::Ordering::Relaxed)) { return Err("dropped".into()); }
        let e = &MONTH[i];
        if e.kind == Kind::Ts || ctx.until.as_deref() == Some(e.name) { break Some(i); }
        if runs(s, ctx, e.when) {
            let t0 = PROFILE.with(|p| p.borrow().as_ref().map(|p| p.0)).map(|clock| { super::lanes::time_batches(Some(clock)); (clock, clock()) });
            run_entry(e.name, s, ctx)?;
            if let Some((clock, t0)) = t0 {
                let all = clock() - t0;
                let [shared, two, four, eight] = super::lanes::time_batches(None).unwrap_or_default();
                PROFILE.with(|p| if let Some(v) = p.borrow_mut().as_mut() { v.1.push((e.name, [all, all - shared, all - shared + two, all - shared + four, all - shared + eight])) });
            }
        }
        i += 1;
    };
    ctx.locMemo = super::credit::loc_memo_get().map(|m| [JsNum(m.0), JsNum(m.1), JsNum(m.2), JsNum(m.3)]);
    Ok(Stop { at: stop })
}

thread_local! {
    /// THE MONTH'S TIMES, ENTRY BY ENTRY (CPU_USE_REPORT.md; src/bin/month-bench): off (None) unless a bench turns it on
    /// with `profile_start`. The engine has no clock of its own (test/rng-discipline.mjs): the bench hands it one.
    static PROFILE: std::cell::RefCell<Option<(super::lanes::Clock, Vec<(&'static str, [f64; 5])>)>> = const { std::cell::RefCell::new(None) };
}
/// Start timing each entry the runner runs on this thread, by the bench's `clock`.
pub fn profile_start(clock: super::lanes::Clock) { PROFILE.with(|p| *p.borrow_mut() = Some((clock, Vec::new()))); }
/// The entries run since `profile_start`, in order, with their ms on this one core, the part of it outside every batch, and
/// what each would take on 2, 4 and 8 lanes (with BW_LANES=1: lanes.rs `timed`); timing goes off.
pub fn profile_take() -> Vec<(&'static str, [f64; 5])> { PROFILE.with(|p| p.borrow_mut().take().map_or_else(Vec::new, |p| p.1)) }

/// The month's entries still in TypeScript, in order.
pub fn month_ts_left() -> Vec<&'static str> { MONTH.iter().filter(|e| e.kind == Kind::Ts).map(|e| e.name).collect() }
