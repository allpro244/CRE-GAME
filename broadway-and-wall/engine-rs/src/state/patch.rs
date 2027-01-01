//! ONLY WHAT CHANGED CROSSES. The state is ~50 MB of JSON in the largest city, and most of what a player does touches a
//! few of its ~230 fields: a star on a building writes one short list. So between the page and the engine a state
//! crosses as the fields that differ, `{"keys": [...], "set": {field: value}}`: `keys` names every field the state has,
//! in its order (one that is not named is gone), `set` holds the new value of each that changed. The economy is ten
//! million of those characters (the street's rent rolls), and buying a building changes one short index in it: it
//! crosses as a patch of its own, `"in": {"econ": {"keys": [...], "set": {...}}}`. And the long lists and books of the
//! state cross by the records in them that differ, `"part": {field: ...}` (parts.rs): a purchase takes one of 800
//! listings away and writes in the books of one or two buildings, and those fields whole are 5 of the 5.3 MB it changes.
//!
//! `apply` puts such a patch into a state Rust holds; `between` writes one from a state before an action and after it.
//! Either way the state ends as it would by crossing whole (tests/state_patch.rs).
use serde::{de::{DeserializeSeed, Deserializer, Error, MapAccess, Visitor}, Serialize};
use std::marker::PhantomData;
use super::types::{Econ, GameState};
use super::parts::{into_part, Part};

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
    /// The fields that are not as `was` has them.
    fn differing(&self, was: &Self) -> Vec<&'static str>;
    /// A long field by the records in it that differ from `was`'s ("": none does); None where it crosses whole.
    fn part(&self, was: &Self, key: &str) -> Option<String>;
    fn set_part<'de, A: MapAccess<'de>>(&mut self, key: &str, from: &mut A) -> Result<(), A::Error>;
    /// A field patched in its turn ("in"): the state's `econ` alone.
    fn inner<'de, A: MapAccess<'de>>(&mut self, key: &str, _: &mut A) -> Result<(), A::Error> { Err(A::Error::custom(format!("no patch of {key}"))) }
}
macro_rules! fields {
    ($t:ident; optional: $($o:ident,)* ; nullable: $($n:ident,)* ; always: $($r:ident,)* ; parts: $($p:ident,)* ; $($more:tt)*) => {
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
            fn differing(&self, was: &Self) -> Vec<&'static str> {
                let mut v = Vec::new();
                $(if self.$o != was.$o { v.push(stringify!($o)); })*
                $(if self.$n != was.$n { v.push(stringify!($n)); })*
                $(if self.$r != was.$r { v.push(stringify!($r)); })*
                v
            }
            fn part(&self, was: &Self, key: &str) -> Option<String> {
                match key { $(stringify!($p) => Part::part(&self.$p, &was.$p),)* _ => None }
            }
            fn set_part<'de, A: MapAccess<'de>>(&mut self, key: &str, from: &mut A) -> Result<(), A::Error> {
                match key { $(stringify!($p) => from.next_value_seed(into_part(&mut self.$p)),)* _ => Err(A::Error::custom(format!("no parts of {key}"))) }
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
    poolBindMs, entryProgress, raises, reputation, fundPay, fundSplit, fundPicks, fundConflicts, platformSales, takePrivate,
    fundFailedM, founderBids, retiredHolders, holderIds, deedHolder, quietMs, opsPolicy, minLeaseDefault, lastTradeM, landKept, siteKept, cityAppr,
    firmStock0, dryHist, firmLive0, registerMix, holderAlloc, deedSalt, openingPipelineSeeded, recordPlan, lowballMs,
    btsProspects, lastUnsolicitedM, talks, negs, builders, nextBuilderId, builderOpenings, firstCloseYr, cityPlans,
    cityJobs, startDebt, merged, groundLeases, cityGroundLeases, specOf,
    gradesOf, renewedOf, stockVintage, distressWaveM, varianceApps, splits, splitSeq, cutOrder, splitRefusedM,
    varianceApp, landmarks, landmarkCalendar, landmarkCases, blockA, blockE, blockFoot, blockJ, blockOpen, blockSaid, lines, civicLand, poles, street,
    beaten, firmTalks, loanLog, psaTape, buyerRecord, bidRecord, lenders, cityLoans, streetLoans, withdrawn, leadSeen, holderCash, holderCfads, holderSaved,
    streetDeedHolder, registerBuys, streetDeedValue, loanTape, loanCompete, monthReserve, rivalOpex, firmLog, bankApp,
    creditNoted, creditLog, loanScale, workouts, holderRel, holderExit, holderPrem, deedCond, deedWorks, holdRevealM,
    lifeAnchorM, holderLife, holderPend, facility, notes, noteOffers, nextNoteId, privateAsks, nextPrivateAskId,
    privateBorrowQuotes, privateQuoteCool, brokerStops, clockStops, setup, goal, pastGoals, buyBox, spectator,
    fundsRaised, fundRaise, raiseLost, nextPrivateBorrowId, rivalNotes, firmHeldLoans, bankFcls, portfolioSale, firm, delivered,
    lenderFiles, payLog, creditRec, creditBook, exchangeBuys, salesTax, taxLossCarry, depositInterestYr, promoteIncomeYr, autoCaps, autoLeaseNew, brokerAll,
    noUnsolicited, noAutoCure, autoLeaseLog, brokersOff, brokerRel, beliefs, credK, booksMonthly, balanceHistory, pnl,
    prevGav, deedCf, propertyLog, builtRecords, comps, capTape, apprCheck, apprLag, landTape, compsTotal, compsVolume,
    salesTape, salesTapeFrom, why, watch, alerts, nextAlertId, swanLog, bankFails, tenantMoves, yearMarks, nwMark, nwMonths, nwYears, standing, standingLog,
    underwaterMs, locOverMs,
    ;
    nullable:
    fund, trustNote,
    ;
    always:
    v, seed, rng, month, cash, econ, holdings, listings, lois, nextLoiId, approaches, developments, built, cityBuilt,
    landAdj, blockD, sponsor, rivals, totalLots, builtAtStart, exchanges, taxesPaid, loc, books, nwHistory,
    exits, milestones, news, gameOver, insolventMs,
    ;
    parts:
    holdings, listings, lois, approaches, developments, talks, negs, rivals, cityLoans, streetLoans, withdrawn, landKept, siteKept, cityAppr,
    streetDeedHolder, streetDeedValue, holderPrem, holderLife, beliefs, deedCf, propertyLog, comps, capTape, landTape, salesTape,
    firmLog, booksMonthly, news, why, nwMonths, nwYears,
    ;
    fn inner<'de, A: MapAccess<'de>>(&mut self, key: &str, from: &mut A) -> Result<(), A::Error> {
        if key != INNER { return Err(A::Error::custom(format!("no patch of {key}"))); }
        from.next_value_seed(Patch(&mut self.econ))
    }
}
fields! { Econ;
    optional:
    assessRoll, shortIndex, population, jobs, unemployment, wageIdx, outputIdx, cpi, retExp, growthExp, rentAnchor,
    cityIntensity, cityIntensity0, builtSf0, pool, structTight, structTightPrev, districtHeat, landComps, landSales, siteShare, landSeedW,
    landSeedM, landForced, wage0, col0, constructionAppetite, constructionLender, deskPx, concIdx, pkgDeepM, rentPath,
    effRentIdx, locIdxMean, locIdxMeanBy, locIdxDevP90, nat, inflExp, priceRelPrev, shelter12, participation,
    natUnempPrev, indIdx, indShock, firmBooks, failedSf, streetCohorts, streetRolls, landLeases, preleased, streetFailShare,
    streetFailed, heldTenants, heldBooks, seekers, playerTours, shedOffAcc, nextFid, deals, comps, rentFilt,
    subjRent, locBands, rentClimb, postedPkg, capRead, islandHeld0, storeSf, floorShare, namesGiven, landReadOut, landSurveyTally, unletCut,
    capFit, capIdx, landIx, locSeen, classSeen, locRisk, flatRolls, flatBands, heldFlats, spaceLvl, spaceLvl0, spwRent0, shopSales, offRef,
    offWant, demandNote, firmJobs, firmJobs0, firmEmp0, eco, islandFill, eco0, tradeEmpPrev, indSlow, dzBar, shedRefPrev,
    jobsLogRef, online, manufIdx, onlineCat, migRate, jobsPrevYr, turnMeas, revAnchor, streetSpace, flatSpace,
    aggOcc, offMap, hhCredit, hhCreditRef, firmRef, indFortune, natTrend, boomBust, localIdx, cycIdx, cycDrift,
    cycHist, cycPeak, cycPeakM, cycOldPeak, cycLow, cycLowM, phaseAge, exportIdx, regionRent0, blackSwans, panic,
    taxMult, gov, govStamp, campus, anchors, anchorSeq, natSwans, natSw, swanSec, swanSpace, opexIdx, opexPrev,
    opexRate0, oilBaseLn, oilLn, oil, oilCpi0, bsJobPull, capWave, capitalWave, embargo, costShock, arrivals,
    bsMigPull, fiscalRel, bsArrivals, merchantTotals, merchantLog, jobsFilled0, regionPull, debtShut, ages, adults0,
    natWageIdx, natCpi, realPremEma, cpiXS, wagePremEma, classDrv, classDrvTrend, jobVac, rateEma, slackEma,
    forcedTurnM, buildEma, crewUtil, pkgDeepest, vacWorst, crewIdx, costInputsPrev, crewWorkforce, crewSteady,
    crewAway, crewOwed, gcs, tenderExp, costInputIdx, bidPremium, buildDemand, buildNorm, scarcity, rentExp, rentExpCpi,
    capExp, ltcNow, ltcUsual, ltcUsualM, inPlaceReal, effAnchor, landMkt, landBelief, parkingFill, landQueue,
    landQueuePrev, landQueueW, landSigma, landDrift, vintageMean, priceLevel, costAnchorReal, locEff, industryMom,
    indTrend, industryPhase, industryPhaseM, swanTrade, swanTradeTo, swanTradeM, swanTradeRef, swanUse, swanUseTo,
    swanUseM, swanJobDrift, openYear, uStar, jobs0, pop0, townLQ, industComp, secular, sectorShare, supplyPress,
    sitePencil, siteHurdle, siteUsual, tenureRef, cohorts, deliveryQueue, settledBbls, startOwed, cityBuildCash, rentWhy,
    entitling, brokeMonth, decidedMonth, filed, filedAt, filedStamp, planRho, planOutcomes, decided, completions12,
    rateRegime, rateAimTo, rateAimM, m, creditIdxMean, riskAsk, bondsUsual, ownersBy, baseStock, offMapSf, playerOcc, playerNow, streetVac, bands,
    bandStamp, tierCtx, darkSf, clearedLet, preVacMult, vacTellM, sectorPhase, sectorPhaseM, sublet,
    ;
    nullable:
    ;
    always:
    indexRate, phase, phaseMLeft, rumoredPhase, cycleDev, landIdx, capRate, rentIdx, costIdx, sectorMom, pipeline,
    starts, creditIdx, employIdx, stock, occupied, cityVac, absorb12, history,
    ;
    parts:
    streetRolls, flatRolls, heldTenants, heldBooks, streetCohorts, streetFailed, assessRoll, seekers, playerTours, deals, comps, locSeen,
    classSeen, deliveryQueue, history,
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
/// `part`: the fields that cross by the records that differ.
struct Parts<'a, T>(&'a mut T);
impl<'de, T: Fields> DeserializeSeed<'de> for Parts<'_, T> {
    type Value = ();
    fn deserialize<D: Deserializer<'de>>(self, d: D) -> Result<(), D::Error> { d.deserialize_map(self) }
}
impl<'de, T: Fields> Visitor<'de> for Parts<'_, T> {
    type Value = ();
    fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { f.write_str("the fields that cross in part") }
    fn visit_map<A: MapAccess<'de>>(self, mut m: A) -> Result<(), A::Error> {
        while let Some(k) = m.next_key::<String>()? { self.0.set_part(&k, &mut m)?; }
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
    fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { f.write_str("a patch {keys, set, part, in}") }
    fn visit_map<A: MapAccess<'de>>(self, mut m: A) -> Result<(), A::Error> {
        let mut keys: Option<Vec<String>> = None;
        while let Some(k) = m.next_key::<String>()? {
            match k.as_str() {
                "keys" => keys = Some(m.next_value()?),
                "set" => m.next_value_seed(Set(self.0))?,
                "part" => m.next_value_seed(Parts(self.0))?,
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

/// What a patch is written from: the names of all the fields a state has, in its order, and the JSON of those asked for.
#[derive(Default)]
struct Picked { keys: Vec<&'static str>, got: Vec<(&'static str, String)>, inner: Option<Box<Picked>> }
impl Picked {
    fn json(&self, key: &str) -> Option<&str> { self.got.iter().find(|(k, _)| *k == key).map(|(_, v)| v.as_str()) }
}
/// Hands `s`'s fields over one at a time: only those named are written out, and `INNER` in its turn (`within`).
fn pick<T: Serialize>(s: &T, fields: &[&'static str], within: Option<&[&'static str]>) -> Result<Picked, serde_json::Error> {
    let mut p = Pick { fields: Some(fields), within, out: Picked::default() };
    s.serialize(&mut p)?;
    Ok(p.out)
}
struct Pick<'a> { fields: Option<&'a [&'static str]>, within: Option<&'a [&'static str]>, out: Picked }
/// Every field a state has, in its order, with its JSON.
pub fn every_field(s: &GameState) -> Result<Vec<(&'static str, String)>, serde_json::Error> {
    let mut p = Pick { fields: None, within: None, out: Picked::default() };
    s.serialize(&mut p)?;
    Ok(p.out.got)
}
type Never = serde::ser::Impossible<(), serde_json::Error>;
impl serde::ser::SerializeStruct for &mut Pick<'_> {
    type Ok = ();
    type Error = serde_json::Error;
    fn serialize_field<T: ?Sized + Serialize>(&mut self, key: &'static str, v: &T) -> Result<(), Self::Error> {
        self.out.keys.push(key);
        if self.fields.is_some_and(|f| !f.contains(&key)) { return Ok(()); }
        match self.within {
            Some(fields) if key == INNER => self.out.inner = Some(Box::new(pick(&v, fields, None)?)),
            _ => self.out.got.push((key, serde_json::to_string(v)?)),
        }
        Ok(())
    }
    fn end(self) -> Result<(), Self::Error> { Ok(()) }
}
fn no_struct() -> serde_json::Error { serde::ser::Error::custom("a patch is of a struct's fields") }
macro_rules! none_of { ($($f:ident: $t:ty,)*) => { $(fn $f(self, _: $t) -> Result<(), serde_json::Error> { Err(no_struct()) })* } }
impl serde::Serializer for &mut Pick<'_> {
    type Ok = ();
    type Error = serde_json::Error;
    type SerializeStruct = Self;
    type SerializeSeq = Never;
    type SerializeTuple = Never;
    type SerializeTupleStruct = Never;
    type SerializeTupleVariant = Never;
    type SerializeMap = Never;
    type SerializeStructVariant = Never;
    fn serialize_struct(self, _: &'static str, _: usize) -> Result<Self, Self::Error> { Ok(self) }
    none_of! {
        serialize_bool: bool, serialize_i8: i8, serialize_i16: i16, serialize_i32: i32, serialize_i64: i64, serialize_u8: u8, serialize_u16: u16,
        serialize_u32: u32, serialize_u64: u64, serialize_f32: f32, serialize_f64: f64, serialize_char: char, serialize_str: &str,
        serialize_bytes: &[u8], serialize_unit_struct: &'static str,
    }
    fn serialize_none(self) -> Result<(), Self::Error> { Err(no_struct()) }
    fn serialize_unit(self) -> Result<(), Self::Error> { Err(no_struct()) }
    fn serialize_some<T: ?Sized + Serialize>(self, _: &T) -> Result<(), Self::Error> { Err(no_struct()) }
    fn serialize_unit_variant(self, _: &'static str, _: u32, _: &'static str) -> Result<(), Self::Error> { Err(no_struct()) }
    fn serialize_newtype_struct<T: ?Sized + Serialize>(self, _: &'static str, _: &T) -> Result<(), Self::Error> { Err(no_struct()) }
    fn serialize_newtype_variant<T: ?Sized + Serialize>(self, _: &'static str, _: u32, _: &'static str, _: &T) -> Result<(), Self::Error> { Err(no_struct()) }
    fn serialize_seq(self, _: Option<usize>) -> Result<Never, Self::Error> { Err(no_struct()) }
    fn serialize_tuple(self, _: usize) -> Result<Never, Self::Error> { Err(no_struct()) }
    fn serialize_tuple_struct(self, _: &'static str, _: usize) -> Result<Never, Self::Error> { Err(no_struct()) }
    fn serialize_tuple_variant(self, _: &'static str, _: u32, _: &'static str, _: usize) -> Result<Never, Self::Error> { Err(no_struct()) }
    fn serialize_map(self, _: Option<usize>) -> Result<Never, Self::Error> { Err(no_struct()) }
    fn serialize_struct_variant(self, _: &'static str, _: u32, _: &'static str, _: usize) -> Result<Never, Self::Error> { Err(no_struct()) }
}

/// The patch from the state `was` to `now`; None where they are the same. The two are compared as Rust holds them, and
/// only a field that differs is written out: writing the largest city's state whole, twice, to find the few fields a
/// decision changed was most of what the decision took.
pub fn between(was: &GameState, now: &GameState) -> Result<Option<String>, String> {
    let (fields, parts) = apart(was, now);
    if fields.is_empty() && parts.is_empty() { return Ok(None); }
    let (within, inner) = apart(&was.econ, &now.econ);
    let of = |s| pick(s, &fields, Some(&within)).map_err(|e| format!("write: {e}"));
    Ok(changes(&of(was)?, &of(now)?, &parts, &inner))
}
/// The fields of `now` that differ and cross whole, and the JSON of those that cross in part.
fn apart<T: Fields>(was: &T, now: &T) -> (Vec<&'static str>, String) {
    let (mut fields, mut parts) = (now.differing(was), String::new());
    fields.retain(|k| {
        let Some(p) = now.part(was, k) else { return true };
        if !p.is_empty() { parts += &format!("{}\"{k}\":{p}", if parts.is_empty() { "" } else { "," }); }
        false
    });
    (fields, parts)
}
/// (Numbers that differ in Rust can be the same JSON: a NaN is not even equal to itself, and crosses as null.)
fn changes(was: &Picked, now: &Picked, parts: &str, within: &str) -> Option<String> {
    let mut set = String::new();
    for (k, v) in &now.got {
        if was.json(k) == Some(v) { continue; }
        if !set.is_empty() { set.push(','); }
        set.push('"'); set.push_str(k); set.push_str("\":"); set.push_str(v);
    }
    let inner = match (&was.inner, &now.inner) { (Some(a), Some(b)) => changes(a, b, within, "").map(|p| format!(",\"in\":{{\"{INNER}\":{p}}}")), _ => None };
    if set.is_empty() && parts.is_empty() && inner.is_none() && was.keys == now.keys { return None; }
    let keys: Vec<String> = now.keys.iter().map(|k| format!("\"{k}\"")).collect();
    let part = if parts.is_empty() { String::new() } else { format!(",\"part\":{{{parts}}}") };
    Some(format!("{{\"keys\":[{}],\"set\":{{{set}}}{part}{}}}", keys.join(","), inner.unwrap_or_default()))
}
