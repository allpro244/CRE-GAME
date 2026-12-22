//! ONLY WHAT CHANGED CROSSES. The state is ~50 MB of JSON in the largest city, and most of what a player does touches a
//! few of its ~230 fields: a star on a building writes one short list. So between the page and the engine a state
//! crosses as the fields that differ, `{"keys": [...], "set": {field: value}}`: `keys` names every field the state has,
//! in its order (one that is not named is gone), `set` holds the new value of each that changed. The economy is ten
//! million of those characters (the street's rent rolls), and buying a building changes one short index in it: it
//! crosses as a patch of its own, `"in": {"econ": {"keys": [...], "set": {...}}}`.
//!
//! `apply` puts such a patch into a state Rust holds; `delta` writes one from a state's JSON before and after an action.
//! Either way the state ends as it would by crossing whole (tests/state_patch.rs).
use serde::{de::{DeserializeSeed, Deserializer, Error, MapAccess, Visitor}, Serialize};
use std::marker::PhantomData;
use super::types::{Econ, GameState};

/// An optional field's new value, refused where it is null, as a whole state's is (mod.rs opt_strict).
struct Strict<T>(PhantomData<T>);
impl<'de, T: serde::Deserialize<'de>> DeserializeSeed<'de> for Strict<T> {
    type Value = Option<T>;
    fn deserialize<D: Deserializer<'de>>(self, d: D) -> Result<Option<T>, D::Error> { super::opt_strict(d) }
}

/// A state's fields by name, for the patch.
trait Fields: Sized {
    fn set<'de, A: MapAccess<'de>>(&mut self, key: &str, from: &mut A) -> Result<(), A::Error>;
    /// The optional fields `keys` does not name, gone; an error where it leaves out one that is always there.
    fn drop_unnamed(&mut self, keys: &std::collections::HashSet<&str>) -> Result<(), String>;
    /// A field patched in its turn ("in"): the state's `econ` alone.
    fn inner<'de, A: MapAccess<'de>>(&mut self, key: &str, _: &mut A) -> Result<(), A::Error> { Err(A::Error::custom(format!("no patch of {key}"))) }
}
macro_rules! fields {
    ($t:ident; optional: $($o:ident,)* ; nullable: $($n:ident,)* ; always: $($r:ident,)* ; $($more:tt)*) => {
        impl Fields for $t {
            fn set<'de, A: MapAccess<'de>>(&mut self, key: &str, from: &mut A) -> Result<(), A::Error> {
                // never called: it names every field, so one added to the struct and not below does not compile
                #[allow(dead_code)]
                fn every_field_is_here(s: $t) { let $t { $($o: _,)* $($n: _,)* $($r: _,)* } = s; }
                match key {
                    $(stringify!($o) => self.$o = from.next_value_seed(Strict(PhantomData))?,)*
                    $(stringify!($n) => self.$n = Some(from.next_value()?),)*
                    $(stringify!($r) => self.$r = from.next_value()?,)*
                    _ => return Err(A::Error::custom(format!("no field {key}"))),
                }
                Ok(())
            }
            fn drop_unnamed(&mut self, keys: &std::collections::HashSet<&str>) -> Result<(), String> {
                $(if self.$o.is_some() && !keys.contains(stringify!($o)) { self.$o = None; })*
                $(if self.$n.is_some() && !keys.contains(stringify!($n)) { self.$n = None; })*
                $(if !keys.contains(stringify!($r)) { return Err(format!("no {}", stringify!($r))); })*
                Ok(())
            }
            $($more)*
        }
    };
}
fields! { GameState;
    optional:
    bankId, cashMgmt, debtPolicy, depositCover, receivership, seizures, demolished, portfolios, nextPortfolioId,
    citySeed, cityIsland, citySize, cityLots, cityDev, cityPlan, cityParks, cityStreets, streams, households, economy,
    leasingPayables, asks, nextAskId, leaseReplies, nextTourId, syndications, synClosed, ffNetwork,
    feeIncomeYr, investorPool, fundHistory, recaps, poolEntry, rivalReputation, rivalDealTerms, builderFirms,
    poolBindMs, entryProgress, raises, reputation, fundPay, fundSplit, fundConflicts, platformSales, takePrivate,
    fundFailedM, founderBids, retiredHolders, holderIds, deedHolder, quietMs, opsPolicy, minLeaseDefault, lastTradeM,
    firmStock0, dryHist, firmLive0, registerMix, holderAlloc, deedSalt, openingPipelineSeeded, recordPlan, lowballMs,
    btsProspects, lastUnsolicitedM, talks, negs, builders, nextBuilderId, builderOpenings, firstCloseYr, cityPlans,
    cityJobs, startDebt, merged, groundLeases, cityGroundLeases, zoneAdj, zoneUse, zoneLog, variance, specOf,
    gradesOf, stockVintage, distressWaveM, varianceLog, varianceApps, splits, splitSeq, cutOrder, splitRefusedM,
    varianceApp, landmarks, landmarkCalendar, blockA, blockE, blockFoot, blockJ, lines, civicLand, poles, street,
    beaten, psaTape, buyerRecord, lenders, cityLoans, streetLoans, withdrawn, leadSeen, holderCash, holderCfads,
    streetDeedHolder, registerBuys, streetDeedValue, loanTape, loanCompete, monthReserve, rivalOpex, firmLog, bankApp,
    creditNoted, loanScale, workouts, holderRel, holderExit, holderPrem, deedCond, deedWorks, holdRevealM,
    lifeAnchorM, holderLife, holderPend, facility, notes, noteOffers, nextNoteId, privateAsks, nextPrivateAskId,
    privateBorrowQuotes, privateQuoteCool, brokerStops, clockStops, setup, goal, pastGoals, buyBox, spectator,
    fundsRaised, fundRaise, nextPrivateBorrowId, rivalNotes, firmHeldLoans, bankFcls, portfolioSale, firm, delivered,
    creditRec, creditBook, exchangeBuys, taxLossCarry, depositInterestYr, promoteIncomeYr, autoCaps, autoLeaseNew,
    noUnsolicited, noAutoCure, autoLeaseLog, brokersOff, brokerRel, beliefs, credK, booksMonthly, balanceHistory, pnl,
    prevGav, deedCf, propertyLog, builtRecords, comps, capTape, apprCheck, apprLag, landTape, compsTotal, compsVolume,
    salesTape, salesTapeFrom, why, watch, alerts, nextAlertId, swanLog, bankFails, tenantMoves, yearMarks,
    underwaterMs, locOverMs,
    ;
    nullable:
    fund, trustNote,
    ;
    always:
    v, seed, rng, month, cash, econ, holdings, listings, lois, nextLoiId, approaches, developments, built, cityBuilt,
    landAdj, blockD, sponsor, rivals, lenderRel, totalLots, builtAtStart, exchanges, taxesPaid, loc, books, nwHistory,
    exits, milestones, news, gameOver, insolventMs,
    ;
    fn inner<'de, A: MapAccess<'de>>(&mut self, key: &str, from: &mut A) -> Result<(), A::Error> {
        if key != INNER { return Err(A::Error::custom(format!("no patch of {key}"))); }
        from.next_value_seed(Patch(&mut self.econ))
    }
}
fields! { Econ;
    optional:
    assessRoll, shortIndex, population, jobs, unemployment, wageIdx, outputIdx, cpi, retExp, growthExp, rentAnchor,
    cityIntensity, cityIntensity0, builtSf0, pool, structTight, structTightPrev, districtHeat, landComps, landSeedW,
    landSeedM, landForced, wage0, col0, infillShare, constructionAppetite, deskPx, concIdx, pkgDeepM, rentPath,
    effRentIdx, locIdxMean, locIdxMeanBy, locIdxDevP90, nat, inflExp, priceRelPrev, shelter12, participation,
    natUnempPrev, indIdx, indShock, firmBooks, failedSf, streetCohorts, streetRolls, preleased, streetFailShare,
    streetFailed, heldTenants, heldBooks, seekers, playerTours, shedOffAcc, nextFid, deals, comps, rentFilt,
    subjRent, locBands, postedPkg, capRead, exitAvg, islandHeld0, landReadOut, landSurveyTally, capFit, capIdx,
    landIx, locSeen, classSeen, locRisk, flatRolls, flatBands, heldFlats, spaceLvl, spaceLvl0, spwRent0, offRef,
    offWant, demandNote, firmJobs, firmJobs0, firmEmp0, eco, islandFill, eco0, tradeEmpPrev, dzBar, shedRefPrev,
    jobsLogRef, online, manufIdx, onlineCat, migRate, jobsPrevYr, turnMeas, revAnchor, streetSpace, flatSpace,
    aggOcc, offMap, hhCredit, hhCreditRef, firmRef, indFortune, natTrend, boomBust, localIdx, cycIdx, cycDrift,
    cycHist, cycPeak, cycPeakM, cycOldPeak, cycLow, cycLowM, phaseAge, exportIdx, regionRent0, blackSwans, panic,
    taxMult, gov, govStamp, campus, anchors, anchorSeq, natSwans, natSw, swanSec, swanSpace, opexIdx, opexPrev,
    opexRate0, oilBaseLn, oilLn, oil, oilCpi0, bsJobPull, capWave, capitalWave, embargo, costShock, arrivals,
    bsMigPull, fiscalRel, bsArrivals, merchantTotals, merchantLog, jobsFilled0, regionPull, debtShut, ages, adults0,
    natWageIdx, natCpi, realPremEma, cpiXS, wagePremEma, classDrv, classDrvTrend, jobVac, rateEma, slackEma,
    forcedTurnM, buildEma, crewUtil, pkgDeepest, vacWorst, crewIdx, costInputsPrev, crewWorkforce, crewSteady,
    crewOwed, gcs, tenderExp, costInputIdx, bidPremium, buildDemand, buildNorm, scarcity, rentExp, rentExpCpi,
    capExp, ltcNow, ltcUsual, ltcUsualM, inPlaceReal, effAnchor, landMkt, landBelief, parkingFill, landQueue,
    landQueuePrev, landQueueW, landSigma, landDrift, vintageMean, priceLevel, costAnchorReal, locEff, industryMom,
    indTrend, industryPhase, industryPhaseM, swanTrade, swanTradeTo, swanTradeM, swanTradeRef, swanUse, swanUseTo,
    swanUseM, swanJobDrift, openYear, uStar, jobs0, pop0, townLQ, industComp, secular, sectorShare, supplyPress,
    sitePencil, siteHurdle, tenureRef, cohorts, deliveryQueue, settledBbls, startOwed, cityBuildCash, rentWhy,
    entitling, brokeMonth, decidedMonth, filed, filedAt, filedStamp, planRho, planOutcomes, decided, completions12,
    rateRegime, rateAimTo, rateAimM, m, creditIdxMean, baseStock, offMapSf, playerOcc, playerNow, streetVac, bands,
    bandStamp, tierCtx, darkSf, preVacMult, vacTellM, sectorPhase, sectorPhaseM, sublet,
    ;
    nullable:
    ;
    always:
    indexRate, phase, phaseMLeft, rumoredPhase, cycleDev, landIdx, capRate, rentIdx, costIdx, sectorMom, pipeline,
    starts, creditIdx, employIdx, stock, occupied, cityVac, absorb12, history,
    ;
}
/// The one field patched inside.
const INNER: &str = "econ";

/// `set`, read straight into the state.
struct Set<'a, T>(&'a mut T);
impl<'de, T: Fields> DeserializeSeed<'de> for Set<'_, T> {
    type Value = ();
    fn deserialize<D: Deserializer<'de>>(self, d: D) -> Result<(), D::Error> { d.deserialize_map(self) }
}
impl<'de, T: Fields> Visitor<'de> for Set<'_, T> {
    type Value = ();
    fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { f.write_str("the changed fields") }
    fn visit_map<A: MapAccess<'de>>(self, mut m: A) -> Result<(), A::Error> {
        while let Some(k) = m.next_key::<String>()? { self.0.set(&k, &mut m)?; }
        Ok(())
    }
}
/// `in`: the fields patched in their turn.
struct In<'a, T>(&'a mut T);
impl<'de, T: Fields> DeserializeSeed<'de> for In<'_, T> {
    type Value = ();
    fn deserialize<D: Deserializer<'de>>(self, d: D) -> Result<(), D::Error> { d.deserialize_map(self) }
}
impl<'de, T: Fields> Visitor<'de> for In<'_, T> {
    type Value = ();
    fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { f.write_str("the fields patched inside") }
    fn visit_map<A: MapAccess<'de>>(self, mut m: A) -> Result<(), A::Error> {
        while let Some(k) = m.next_key::<String>()? { self.0.inner(&k, &mut m)?; }
        Ok(())
    }
}
struct Patch<'a, T>(&'a mut T);
impl<'de, T: Fields> DeserializeSeed<'de> for Patch<'_, T> {
    type Value = ();
    fn deserialize<D: Deserializer<'de>>(self, d: D) -> Result<(), D::Error> { d.deserialize_map(self) }
}
impl<'de, T: Fields> Visitor<'de> for Patch<'_, T> {
    type Value = ();
    fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { f.write_str("a patch {keys, set, in}") }
    fn visit_map<A: MapAccess<'de>>(self, mut m: A) -> Result<(), A::Error> {
        let mut keys: Option<Vec<String>> = None;
        while let Some(k) = m.next_key::<String>()? {
            match k.as_str() {
                "keys" => keys = Some(m.next_value()?),
                "set" => m.next_value_seed(Set(self.0))?,
                "in" => m.next_value_seed(In(self.0))?,
                _ => return Err(A::Error::custom(format!("a patch has no {k}"))),
            }
        }
        let keys = keys.ok_or_else(|| A::Error::custom("a patch names its keys"))?;
        self.0.drop_unnamed(&keys.iter().map(String::as_str).collect()).map_err(A::Error::custom)
    }
}

/// A patch into `s`, read as strictly as a whole state (mod.rs crossing). On an error `s` may hold part of it: the
/// caller lets go of it.
pub fn apply(s: &mut GameState, text: &str) -> Result<(), String> {
    super::crossing_into(Patch(s), text).map_err(|e| format!("patch: {e}"))
}

/// The marks written before each of the state's own fields, and before each of `INNER`'s: control characters, which
/// JSON never holds unescaped.
const MARK: char = '\u{2}';
const MARK_IN: char = '\u{3}';
#[derive(Default)]
struct Marked { depth: usize, naming: bool, inner: bool }
impl serde_json::ser::Formatter for Marked {
    fn begin_object<W: ?Sized + std::io::Write>(&mut self, w: &mut W) -> std::io::Result<()> { self.depth += 1; w.write_all(b"{") }
    fn end_object<W: ?Sized + std::io::Write>(&mut self, w: &mut W) -> std::io::Result<()> { self.depth -= 1; w.write_all(b"}") }
    fn begin_object_key<W: ?Sized + std::io::Write>(&mut self, w: &mut W, first: bool) -> std::io::Result<()> {
        if self.depth == 1 { self.naming = true; w.write_all(&[MARK as u8]) }
        else if self.depth == 2 && self.inner { w.write_all(&[MARK_IN as u8]) }
        else if first { Ok(()) } else { w.write_all(b",") }
    }
    fn write_string_fragment<W: ?Sized + std::io::Write>(&mut self, w: &mut W, x: &str) -> std::io::Result<()> {
        if self.naming { self.inner = x == INNER; self.naming = false; }
        w.write_all(x.as_bytes())
    }
}
/// A state's JSON with its own fields marked, for `delta`.
pub fn marked(s: &GameState) -> Result<String, String> {
    let mut out = Vec::new();
    s.serialize(&mut serde_json::Serializer::with_formatter(&mut out, Marked::default())).map_err(|e| format!("write: {e}"))?;
    String::from_utf8(out).map_err(|e| format!("write: {e}"))
}
/// Each field's name and value in a marked object. (Every value inside starts a level down, so only its own are split.)
fn pieces(marked: &str, mark: char) -> impl Iterator<Item = (&str, &str)> {
    let inner = marked.strip_prefix('{').and_then(|m| m.strip_suffix('}')).unwrap_or("");
    inner.split(mark).skip(1).map(|p| p[1..].split_once("\":").unwrap_or(("", "")))
}
/// The patch from one marked state to another; None where they are the same.
pub fn delta(before: &str, after: &str) -> Option<String> {
    if before == after { None } else { Some(changes(before, after, MARK)) }
}
fn changes(before: &str, after: &str, mark: char) -> String {
    let was: std::collections::HashMap<&str, &str> = pieces(before, mark).collect();
    let (mut keys, mut set, mut inner) = (String::new(), String::new(), String::new());
    for (k, v) in pieces(after, mark) {
        if !keys.is_empty() { keys.push(','); }
        keys.push('"'); keys.push_str(k); keys.push('"');
        let old = was.get(k);
        if old == Some(&v) { continue; }
        if mark == MARK && k == INNER {
            inner = format!(",\"in\":{{\"{k}\":{}}}", changes(old.unwrap_or(&""), v, MARK_IN));
            continue;
        }
        if !set.is_empty() { set.push(','); }
        set.push('"'); set.push_str(k); set.push_str("\":"); set.push_str(v);
    }
    format!("{{\"keys\":[{keys}],\"set\":{{{set}}}{inner}}}")
}
