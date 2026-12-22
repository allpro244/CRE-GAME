//! ONLY WHAT CHANGED CROSSES. The state is ~50 MB of JSON in the largest city, and most of what a player does touches a
//! few of its ~230 fields: a star on a building writes one short list. So between the page and the engine a state
//! crosses as the fields that differ, `{"keys": [...], "set": {field: value}}`: `keys` names every field the state has,
//! in its order (one that is not named is gone), `set` holds the new value of each that changed.
//!
//! `apply` puts such a patch into a state Rust holds; `delta` writes one from a state's JSON before and after an action.
//! Either way the state ends as it would by crossing whole (tests/state_patch.rs).
use serde::{de::{DeserializeSeed, Deserializer, Error, MapAccess, Visitor}, Serialize};
use std::marker::PhantomData;
use super::types::GameState;

/// An optional field's new value, refused where it is null, as a whole state's is (mod.rs opt_strict).
struct Strict<T>(PhantomData<T>);
impl<'de, T: serde::Deserialize<'de>> DeserializeSeed<'de> for Strict<T> {
    type Value = Option<T>;
    fn deserialize<D: Deserializer<'de>>(self, d: D) -> Result<Option<T>, D::Error> { super::opt_strict(d) }
}

macro_rules! fields {
    (optional: $($o:ident,)* ; nullable: $($n:ident,)* ; always: $($r:ident,)*) => {
        /// Never called: it names every field of the state, so one added to the struct and not below does not compile.
        #[allow(dead_code)]
        fn every_field_is_here(s: GameState) { let GameState { $($o: _,)* $($n: _,)* $($r: _,)* } = s; }
        fn set<'de, A: MapAccess<'de>>(s: &mut GameState, key: &str, from: &mut A) -> Result<(), A::Error> {
            match key {
                $(stringify!($o) => s.$o = from.next_value_seed(Strict(PhantomData))?,)*
                $(stringify!($n) => s.$n = Some(from.next_value()?),)*
                $(stringify!($r) => s.$r = from.next_value()?,)*
                _ => return Err(A::Error::custom(format!("no field {key}"))),
            }
            Ok(())
        }
        /// The optional fields `keys` does not name, gone; an error where it leaves out one a state always has.
        fn drop_unnamed(s: &mut GameState, keys: &std::collections::HashSet<&str>) -> Result<(), String> {
            $(if s.$o.is_some() && !keys.contains(stringify!($o)) { s.$o = None; })*
            $(if s.$n.is_some() && !keys.contains(stringify!($n)) { s.$n = None; })*
            $(if !keys.contains(stringify!($r)) { return Err(format!("no {}", stringify!($r))); })*
            Ok(())
        }
    };
}
fields! {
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
}

/// `set`, read straight into the state.
struct Set<'a>(&'a mut GameState);
impl<'de> DeserializeSeed<'de> for Set<'_> {
    type Value = ();
    fn deserialize<D: Deserializer<'de>>(self, d: D) -> Result<(), D::Error> { d.deserialize_map(self) }
}
impl<'de> Visitor<'de> for Set<'_> {
    type Value = ();
    fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { f.write_str("the changed fields") }
    fn visit_map<A: MapAccess<'de>>(self, mut m: A) -> Result<(), A::Error> {
        while let Some(k) = m.next_key::<String>()? { set(self.0, &k, &mut m)?; }
        Ok(())
    }
}
struct Patch<'a>(&'a mut GameState);
impl<'de> DeserializeSeed<'de> for Patch<'_> {
    type Value = ();
    fn deserialize<D: Deserializer<'de>>(self, d: D) -> Result<(), D::Error> { d.deserialize_map(self) }
}
impl<'de> Visitor<'de> for Patch<'_> {
    type Value = ();
    fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { f.write_str("a patch {keys, set}") }
    fn visit_map<A: MapAccess<'de>>(self, mut m: A) -> Result<(), A::Error> {
        let mut keys: Option<Vec<String>> = None;
        while let Some(k) = m.next_key::<String>()? {
            match k.as_str() {
                "keys" => keys = Some(m.next_value()?),
                "set" => m.next_value_seed(Set(self.0))?,
                _ => return Err(A::Error::custom(format!("a patch has no {k}"))),
            }
        }
        let keys = keys.ok_or_else(|| A::Error::custom("a patch names its keys"))?;
        drop_unnamed(self.0, &keys.iter().map(String::as_str).collect()).map_err(A::Error::custom)
    }
}

/// A patch into `s`, read as strictly as a whole state (mod.rs crossing). On an error `s` may hold part of it: the
/// caller lets go of it.
pub fn apply(s: &mut GameState, text: &str) -> Result<(), String> {
    super::crossing_into(Patch(s), text).map_err(|e| format!("patch: {e}"))
}

/// The mark written before each of the state's own fields: a control character, which JSON never holds unescaped.
const MARK: char = '\u{2}';
struct Marked { depth: usize }
impl serde_json::ser::Formatter for Marked {
    fn begin_object<W: ?Sized + std::io::Write>(&mut self, w: &mut W) -> std::io::Result<()> { self.depth += 1; w.write_all(b"{") }
    fn end_object<W: ?Sized + std::io::Write>(&mut self, w: &mut W) -> std::io::Result<()> { self.depth -= 1; w.write_all(b"}") }
    fn begin_object_key<W: ?Sized + std::io::Write>(&mut self, w: &mut W, first: bool) -> std::io::Result<()> {
        if self.depth == 1 { w.write_all(&[MARK as u8]) } else if first { Ok(()) } else { w.write_all(b",") }
    }
}
/// A state's JSON with its own fields marked, for `delta`.
pub fn marked(s: &GameState) -> Result<String, String> {
    let mut out = Vec::new();
    s.serialize(&mut serde_json::Serializer::with_formatter(&mut out, Marked { depth: 0 })).map_err(|e| format!("write: {e}"))?;
    String::from_utf8(out).map_err(|e| format!("write: {e}"))
}
/// Each field's `"name":value` in a marked state. (Every value inside starts a level down, so only the state's own are split.)
fn pieces(marked: &str) -> impl Iterator<Item = (&str, &str)> {
    let inner = marked.strip_prefix('{').and_then(|m| m.strip_suffix('}')).unwrap_or("");
    inner.split(MARK).skip(1).map(|p| (p[1..].split_once('"').map_or("", |x| x.0), p))
}
/// The patch from one marked state to another; None where they are the same.
pub fn delta(before: &str, after: &str) -> Option<String> {
    if before == after { return None; }
    let was: std::collections::HashMap<&str, &str> = pieces(before).collect();
    let (mut keys, mut set) = (String::new(), String::new());
    for (k, p) in pieces(after) {
        if !keys.is_empty() { keys.push(','); }
        keys.push('"'); keys.push_str(k); keys.push('"');
        if was.get(k) == Some(&p) { continue; }
        if !set.is_empty() { set.push(','); }
        set.push_str(p);
    }
    Some(format!("{{\"keys\":[{keys}],\"set\":{{{set}}}}}"))
}
