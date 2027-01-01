//! The register of deeds (owners.ts): who holds every building and lot that
//! no firm and not the player owns. Derived by hash from the deed table and
//! the seed, never stored; memoised per town as the TypeScript memoises it.
use std::cell::RefCell;
use crate::fmt::number_to_string;
use crate::jsnum::{max, min, round};
use crate::state::types::{AssetClass, GameState, Holder, HolderTier, ParcelRecord, SellerKind};
use crate::state::{JsMap, JsNum};
use super::lots;
use super::tables as T;

/// hash01 (owners.ts): FNV-1a, folded to six decimals. Never touches the RNG stream.
pub fn hash01(s: &str) -> f64 {
    let mut h: u32 = 2166136261;
    for c in s.encode_utf16() { h ^= c as u32; h = h.wrapping_mul(16777619); }
    (h % 1_000_000) as f64 / 1_000_000.0
}

const SURNAMES: [&str; 48] = [
    "Ainsworth", "Battersby", "Calloway", "Devereaux", "Ellsworth", "Fairbairn",
    "Grantham", "Holloway", "Isherwood", "Jarrow", "Kestrel", "Lockridge",
    "Marchetti", "Nolan", "Ockenden", "Pemberly", "Quillan", "Radcliffe",
    "Sutcliffe", "Tarrant", "Ulverston", "Vandermeer", "Whitlock", "Yeardley",
    "Abernathy", "Braddock", "Cavanagh", "Delaney", "Emsworth", "Fitzhugh",
    "Gallagher", "Hargreaves", "Ivory", "Jessamine", "Kilcannon", "Lindquist",
    "Mowbray", "Northcote", "Orsini", "Pelletier", "Quintrell", "Rosewood",
    "Sandoval", "Thorne", "Umbridge", "Vasquez", "Wexley", "Yarborough",
];
const FAMILY_FORM: [&str; 6] = ["Family Trust", "& Sons", "Brothers", "Estate", "Holdings", "& Daughters"];
const PARTNER_FORM: [&str; 5] = ["Partners", "Associates", "Group", "Property Partners", "Realty Partners"];
const INSTITUTION_FORM: [&str; 6] = ["Life Assurance", "Pension Board", "Endowment", "Mutual Trust", "Insurance Company", "Investment Trust"];
const DEVELOPER_FORM: [&str; 4] = ["Development Co.", "Builders", "Construction & Realty", "Development Partners"];
const PLACE: [&str; 12] = ["Harbour", "Northgate", "Old Mill", "Cathedral", "Stonebridge", "Fairhaven", "Kingsway", "Riverside", "Beacon", "Copperworks", "Guildhall", "Saltmarsh"];
const MIX_KINDS: [SellerKind; 4] = [SellerKind::Institution, SellerKind::Local, SellerKind::Estate, SellerKind::Partnership];
const TIERS: [HolderTier; 3] = [HolderTier::Major, HolderTier::Middle, HolderTier::Small];

fn kind_for(mix: &[f64], r: f64) -> SellerKind {
    let mut acc = 0.0;
    for (i, k) in MIX_KINDS.iter().enumerate() { acc += mix.get(i).copied().unwrap_or(f64::NAN); if r < acc { return *k; } }
    MIX_KINDS[MIX_KINDS.len() - 1]
}

fn name_for(kind: SellerKind, si: i64, r: f64, place: &str, k: i64) -> String {
    let n = SURNAMES.len() as i64;
    let sn = |i: i64| SURNAMES[(((i % n) + n) % n) as usize];
    let surname = sn(si + k / 6);
    match kind {
        SellerKind::Institution => {
            let f = INSTITUTION_FORM[(((r * 1000.0).floor() as i64 + k) % 6) as usize];
            if r < 0.45 { format!("{place} {f}") } else { format!("{surname} {f}") }
        }
        SellerKind::Estate => if k % 2 == 0 { format!("the {surname} Estate") } else { format!("the {surname} Family Estate") },
        SellerKind::Developer => format!("{surname} {}", DEVELOPER_FORM[(((r * 4801.0).floor() as i64 + k) % 4) as usize]),
        SellerKind::Partnership => {
            let other = sn(si + 7 + k);
            let f = PARTNER_FORM[(((r * 3313.0).floor() as i64 + k) % 5) as usize];
            if r < 0.5 { format!("{surname} & {other}") } else { format!("{surname} {f}") }
        }
        _ => format!("{surname} {}", FAMILY_FORM[(((r * 2381.0).floor() as i64 + k) % 6) as usize]),
    }
}

fn note_for(kind: SellerKind, since: f64, tier: HolderTier, r: f64) -> String {
    let long = T::START_YEAR - since;
    let s = number_to_string(since);
    match kind {
        SellerKind::Institution => if r < 0.5 {
            format!("Has owned in this city since {s}. Sales go through an investment committee, with a set mandate and hold period.")
        } else {
            format!("A {} allocation to real estate, reviewed every year by the head office.", if long > 50.0 { "very old" } else { "long-standing" })
        },
        SellerKind::Estate => "Held by an estate. The executors decide for the heirs, on the estate's deadline.".to_string(),
        SellerKind::Developer => if r < 0.5 {
            format!("Built most of what they own in {s}. Everything is for sale at the right price.")
        } else { "A builder that kept a few of its projects. Knows what they cost and what they are worth.".to_string() },
        SellerKind::Partnership => if r < 0.45 {
            format!("Two partners in a dispute since {}. Agreement takes time.", number_to_string(since + 20.0))
        } else { format!("A partnership formed in {s}. Every decision needs more than one signature.") },
        _ => if tier == HolderTier::Major {
            format!("Owners in this part of the city since {s}. No need to sell.")
        } else { format!("A local family, owners since {s}. Will talk, but knows the property's value.") },
    }
}

fn counts(built: f64) -> [usize; 3] {
    [
        max(3.0, min(12.0, round(built / 60.0))) as usize,
        max(8.0, min(55.0, round(built / 9.0))) as usize,
        max(20.0, min(150.0, round(built / 3.2))) as usize,
    ]
}

fn is_building(p: &ParcelRecord) -> bool { p.class != AssetClass::Land && p.bldgArea.0 > 0.0 }

/// owners.ts holderIdOf: the tier's letter (major "M", middle "m", small "s") and the place in the tier.
pub fn holder_id_of(tier: HolderTier, i: usize) -> String {
    let p = match tier { HolderTier::Major => "M", HolderTier::Middle => "m", HolderTier::Small => "s" };
    format!("{p}{i}")
}

/// buildRegister: pure in (parcels, seed, mix).
pub fn build_register(parcels: &JsMap<ParcelRecord>, seed: f64, mix: &[Vec<f64>; 3]) -> Vec<Holder> {
    build_from_count(building_count(parcels), seed, mix)
}

fn build_from_count(built: usize, seed: f64, mix: &[Vec<f64>; 3]) -> Vec<Holder> {
    let built = built as f64;
    let n = counts(built);
    let mut out = Vec::new();
    let mut used: std::collections::HashSet<String> = std::collections::HashSet::new();
    let seed_s = number_to_string(seed);
    for (ti, tier) in TIERS.iter().enumerate() {
        for i in 0..n[ti] {
            let base = format!("{}:{}:{}", tier.as_str(), i, seed_s);
            let r = hash01(&base);
            let r2 = hash01(&format!("{base}:k"));
            let r3 = hash01(&format!("{base}:y"));
            let si = (hash01(&format!("{base}:n")) * SURNAMES.len() as f64).floor() as i64;
            let kind = kind_for(&mix[ti], r2);
            let place = PLACE[(hash01(&format!("{base}:p")) * PLACE.len() as f64).floor() as usize];
            let mut name = name_for(kind, si, r, place, 0);
            let mut k = 1;
            while used.contains(&name) && k < 400 { name = name_for(kind, si, r, place, k); k += 1; }
            used.insert(name.clone());
            let since = if kind == SellerKind::Institution { T::START_YEAR - round(20.0 + r3 * 45.0) }
                else if *tier == HolderTier::Major { T::START_YEAR - round(45.0 + r3 * 60.0) }
                else { T::START_YEAR - round(15.0 + r3 * 55.0) };
            let note = note_for(kind, since, *tier, hash01(&format!("{base}:note")));
            out.push(Holder { id: holder_id_of(*tier, i), name, kind, tier: *tier, since: crate::state::JsNum(since), note });
        }
    }
    out
}

pub(crate) fn tier_of(rec: &ParcelRecord, r: f64) -> HolderTier {
    use HolderTier::*;
    let sf = rec.bldgArea.0;
    if sf >= 150_000.0 { return Major; }
    if sf >= 60_000.0 { return if r < 0.72 { Major } else { Middle }; }
    if sf >= 25_000.0 { return if r < 0.30 { Major } else if r < 0.85 { Middle } else { Small }; }
    if sf >= 9_000.0 { return if r < 0.06 { Major } else if r < 0.52 { Middle } else { Small }; }
    if r < 0.14 { Middle } else { Small }
}
fn land_tier_of(rec: &ParcelRecord, r: f64) -> HolderTier {
    use HolderTier::*;
    let lot = rec.lotArea.0;
    if lot >= 40_000.0 { return if r < 0.70 { Major } else { Middle }; }
    if lot >= 12_000.0 { return if r < 0.25 { Major } else if r < 0.80 { Middle } else { Small }; }
    if lot >= 4_000.0 { return if r < 0.08 { Major } else if r < 0.45 { Middle } else { Small }; }
    if r < 0.12 { Middle } else { Small }
}

/// The register and its pools by tier (all, and the dirt pools with no institutions).
pub struct Reg { pub holders: Vec<Holder>, all: [Vec<usize>; 3], dirt: [Vec<usize>; 3] }

impl Reg {
    /// The hash-derived holder of this id (`holder_id_of`, turned round).
    fn by_id(&self, id: &str) -> Option<&Holder> {
        let tier = match id.as_bytes().first()? { b'M' => HolderTier::Major, b'm' => HolderTier::Middle, b's' => HolderTier::Small, _ => return None };
        let i: usize = id[1..].parse().ok()?;
        let h = &self.holders[*self.all[TIERS.iter().position(|t| *t == tier)?].get(i)?];
        (h.id == id).then_some(h)
    }
}

thread_local! {
    static BUILT: std::cell::Cell<Option<usize>> = const { std::cell::Cell::new(None) };
    static REG: RefCell<Option<(Vec<u64>, std::sync::Arc<Reg>)>> = const { RefCell::new(None) };
}

/// What a lane reads of it (month::lanes).
#[derive(Clone, Default)]
pub(super) struct Lent { built: Option<usize>, reg: Option<(Vec<u64>, std::sync::Arc<Reg>)> }
pub(super) fn lend() -> Lent { Lent { built: BUILT.get(), reg: REG.with(|r| r.borrow().clone()) } }
pub(super) fn borrow(l: Lent) { BUILT.set(l.built); REG.with(|r| *r.borrow_mut() = l.reg); }

// Only the immutable loaded parcel table has a lifetime tied to forget_table.
// Creation and tests can pass independent tables with the same lot count.
pub(super) fn forget_table() { BUILT.set(None); }

fn building_count(parcels: &JsMap<ParcelRecord>) -> usize {
    let count = || parcels.0.iter().filter(|(_, p)| is_building(p)).count();
    let loaded = super::lots::is_loaded(parcels);
    if !loaded { return count(); }
    if let Some(n) = BUILT.get() { return n; }
    let n = count();
    BUILT.set(Some(n));
    n
}

/// baseRegister: the hash-derived register alone, memoised on the town and the mix.
pub fn base_register(s: &GameState, parcels: &JsMap<ParcelRecord>) -> std::sync::Arc<Reg> {
    let m = s.registerMix.as_ref().expect("owners: no registerMix on the state (a bare state's mix is not ported)");
    let mix = TIERS.map(|t| m.get(t.as_str()).map_or(&[][..], |v| v.as_slice()));
    let built = building_count(parcels);
    // Compare borrowed rows on hits. Keep the original key including JS zero/NaN semantics.
    let canon = |x: f64| if x == 0.0 { 0 } else if x.is_nan() { f64::NAN.to_bits() } else { x.to_bits() };
    let key = || [canon(s.seed.0), parcels.0.len() as u64, built as u64].into_iter()
        .chain(mix.iter().flat_map(|r| std::iter::once(r.len() as u64).chain(r.iter().map(|x| canon(x.0)))));
    REG.with(|c| {
        if let Some((k, r)) = c.borrow().as_ref() { if k.iter().copied().eq(key()) { return r.clone(); } }
        let key = key().collect();
        let owned = mix.map(|r| r.iter().map(|x| x.0).collect());
        let holders = build_from_count(built, s.seed.0, &owned);
        let mut all: [Vec<usize>; 3] = Default::default();
        for (i, h) in holders.iter().enumerate() { all[TIERS.iter().position(|t| *t == h.tier).unwrap()].push(i); }
        let dirt = [0, 1, 2].map(|t| {
            let d: Vec<usize> = all[t].iter().copied().filter(|&i| holders[i].kind != SellerKind::Institution).collect();
            if d.is_empty() { all[t].clone() } else { d }
        });
        let r = std::sync::Arc::new(Reg { holders, all, dirt });
        *c.borrow_mut() = Some((key, r.clone()));
        r
    })
}

/// register: the hash-derived holders, then the families that used to be firms.
pub fn register(s: &GameState, parcels: &JsMap<ParcelRecord>) -> Vec<Holder> {
    let mut out = base_register(s, parcels).holders.clone();
    if let Some(r) = &s.retiredHolders { out.extend(r.iter().cloned()); }
    out
}

/// The holder of this id on the register: `register(..).find(id)` without a copy of every holder.
pub fn holder_by_id(s: &GameState, parcels: &JsMap<ParcelRecord>, id: &str) -> Option<Holder> {
    let reg = base_register(s, parcels);
    reg.by_id(id).or_else(|| reg.holders.iter().chain(s.retiredHolders.iter().flatten()).find(|h| h.id == id)).cloned()
}

/// firms.ts ownerFirm is not null: the player's deed, or one in a firm's book.
pub fn firm_owned(s: &GameState, bbl: &str) -> bool {
    s.holdings.get(bbl).is_some() || crate::state::firm_of(&s.rivals, bbl).is_some()
}

/// holderOf for a resolved record.
pub fn holder_of_rec(s: &GameState, parcels: &JsMap<ParcelRecord>, bbl: &str, rec: &ParcelRecord) -> Option<Holder> {
    if firm_owned(s, bbl) { return None; }
    holder_of_unowned(s, parcels, bbl, rec)
}
/// The family a firm that wound up left the deed to, until it trades. The register has them only from its next read.
pub fn kept_by<'a>(s: &'a GameState, bbl: &str) -> Option<&'a Holder> {
    let pin = s.deedHolder.as_ref()?.get(bbl)?;
    let last = s.lastTradeM.as_ref().and_then(|l| l.get(bbl)).map_or(-1.0, |v| v.0);
    if last <= pin.m.0 { s.retiredHolders.as_ref()?.iter().find(|x| x.id == pin.id) } else { None }
}
/// WHO THE REGISTER LAST FOUND HOLDING THE DEED (streetloans.rs read_holders), until it is sold: a sale by its holder, or a
/// lender taking it, strikes the entry off, and a buyer off the street's books is noted in `registerBuys` till the next read.
/// Below, a buyer is picked by the lot's class and size, so without this a building torn down or a lot added to was sold:
/// its owner was paid the appraisal and its loan paid off, by nobody, and a lot it had listed stayed on the tape in its name.
fn on_record<'a>(s: &'a GameState, reg: &'a Reg, bbl: &str) -> Option<&'a Holder> {
    let id = s.streetDeedHolder.as_ref()?.get(bbl)?;
    if s.registerBuys.as_ref().is_some_and(|b| b.get(bbl).is_some()) { return None; }
    reg.by_id(id).or_else(|| s.retiredHolders.as_ref()?.iter().find(|h| h.id == *id))
}
/// The lots `on_record` puts with any holder but one.
pub struct Others<'a> { s: &'a GameState, id: &'a str, known: crate::fxhash::FxMap<String, ()> }
impl<'a> Others<'a> {
    pub fn than(s: &'a GameState, parcels: &JsMap<ParcelRecord>, id: &'a str) -> Others<'a> {
        let known = base_register(s, parcels).holders.iter().chain(s.retiredHolders.iter().flatten()).map(|h| (h.id.clone(), ())).collect();
        Others { s, id, known }
    }
    /// Whether the lot is surely another's (or the city's): false says nothing. A family's pin (`kept_by`) comes before the
    /// record, and a lot sold since it was written, or held by someone no longer on the register, is read in full.
    pub fn holds(&self, bbl: &str) -> bool {
        let Some(of) = self.s.streetDeedHolder.as_ref().and_then(|d| d.get(bbl)) else { return false };
        of != self.id && !self.s.registerBuys.as_ref().is_some_and(|x| x.get(bbl).is_some())
            && !self.s.deedHolder.as_ref().is_some_and(|x| x.get(bbl).is_some()) && self.known.contains_key(of)
    }
}
/// holderOf for a record the caller has already found on no firm's or the player's books (`firm_owned` false): the
/// same answer without walking every firm's deeds again (CPU_USE_REPORT.md).
pub fn holder_of_unowned(s: &GameState, parcels: &JsMap<ParcelRecord>, bbl: &str, rec: &ParcelRecord) -> Option<Holder> {
    if s.civicLand.as_ref().is_some_and(|c| c.get(bbl).is_some()) { return None; }
    if let Some(h) = kept_by(s, bbl) { return Some(h.clone()); }
    let reg = base_register(s, parcels);
    if reg.holders.is_empty() { return None; }
    if let Some(h) = on_record(s, &reg, bbl) { return Some(h.clone()); }
    let dirt = rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0);
    let key = match s.deedSalt.as_ref().and_then(|d| d.get(bbl)) { Some(v) => format!("{bbl}:sold{}", number_to_string(v.0)), None => bbl.to_string() };
    let r = hash01(&format!("{key}:t"));
    let tier = if dirt { land_tier_of(rec, r) } else { tier_of(rec, r) };
    let ti = TIERS.iter().position(|t| *t == tier).unwrap();
    let pool = if dirt { &reg.dirt[ti] } else { &reg.all[ti] };
    if pool.is_empty() { return Some(reg.holders[(hash01(&key) * reg.holders.len() as f64).floor() as usize].clone()); }
    let u = hash01(&format!("{key}:h"));
    let at = min((pool.len() - 1) as f64, (pool.len() as f64 * u * u).floor()) as usize;
    Some(reg.holders[pool[at]].clone())
}

/// holderOf: who holds this deed (none for the player's, a firm's, or the city's land).
pub fn holder_of(s: &GameState, parcels: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str) -> Option<Holder> {
    let rec = lots::resolve_rec(parcels, s, snap, bbl)?;
    holder_of_rec(s, parcels, bbl, &rec)
}
/// WHO A DEED'S SELLER OR OWNER IS SAID TO BE, on a page or in a deal: the register's owner, or the lender, trust or receiver selling it
/// (portfolios.rs lenders_sales), which is nobody's owner. The register names an owner for every deed no firm has, and that one is
/// not the seller's: a quarrel with them, their books and their estate have nothing to do with the sale.
pub fn named_on(s: &GameState, parcels: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str) -> Option<Holder> {
    let h = holder_of(s, parcels, snap, bbl)?;
    let Some(who) = super::portfolios::sells_for(s, bbl) else { return Some(h) };
    let since = s.lastTradeM.as_ref().and_then(|t| t.get(bbl)).map_or(s.month.0, |m| m.0);
    Some(Holder { id: format!("x:{who}"), name: super::talks::cap(who), kind: SellerKind::Lender, tier: HolderTier::Small, since: JsNum(super::holdertax::year_of_month(since).floor()), note: format!("{} has it for sale.", super::talks::cap(who)) })
}
