//! What the land price reads: the market (`Econ`, the fields value.ts's
//! land path reads, picked in src/engine/landRs.ts) and the lots.
//!
//! An absent field is `None`, as `undefined` is in the TypeScript. The
//! encoder (landRs.ts) refuses a null, a NaN or an infinity anywhere in what
//! it sends, so `None` here never stands for anything but `undefined`, and
//! `??` and `?.` read the same both sides.
#![allow(non_snake_case)]

use serde::Deserialize;

/// BUILT_CLASSES order (types.ts), which is also RESIDUAL_USES (value.ts).
pub const OFFICE: usize = 0;
pub const RETAIL: usize = 1;
pub const MULTIFAMILY: usize = 2;
pub const INDUSTRIAL: usize = 3;

/// `Partial<Record<BuiltClass, T>>`.
#[derive(Deserialize, Default, Clone, Debug)]
pub struct PerClass<T> {
    pub office: Option<T>,
    pub retail: Option<T>,
    pub multifamily: Option<T>,
    pub industrial: Option<T>,
}
impl<T> PerClass<T> {
    #[inline]
    pub fn get(&self, k: usize) -> Option<&T> {
        match k { OFFICE => self.office.as_ref(), RETAIL => self.retail.as_ref(), MULTIFAMILY => self.multifamily.as_ref(), _ => self.industrial.as_ref() }
    }
}
/// `econ.dict?.[k]` for a dictionary of numbers.
#[inline]
pub fn at(d: &Option<PerClass<f64>>, k: usize) -> Option<f64> {
    d.as_ref().and_then(|d| d.get(k).copied())
}

/// `bend`: the job size, gross feet, where the bid stops climbing (value.rs tender_bend).
#[derive(Deserialize, Debug, Clone)]
#[serde(from = "TenderRead")]
pub struct TenderExp { pub loads: Vec<f64>, pub markup: Vec<f64>, pub bend: Option<f64> }
#[derive(Deserialize)]
struct TenderRead { loads: Vec<f64>, markup: Vec<f64> }
impl From<TenderRead> for TenderExp { fn from(t: TenderRead) -> Self { Self::new(t.loads, t.markup) } }
impl TenderExp {
    pub fn new(loads: Vec<f64>, markup: Vec<f64>) -> Self { let bend = super::value::tender_bend(&loads, &markup); Self { loads, markup, bend } }
}

#[derive(Deserialize, Debug, Clone)]
pub struct LandQueue { pub psf: Vec<f64>, pub ahead: Vec<f64>, pub total: f64, pub absYr: f64, pub r: f64 }

#[derive(Deserialize, Debug, Clone)]
pub struct Bands { pub stock: Vec<f64>, pub occ: Vec<f64>, pub rent: Vec<f64>, pub read: Option<Vec<f64>> }

#[derive(Deserialize, Debug, Clone)]
pub struct LocBands { pub w: Vec<f64>, pub rent: Vec<f64>, pub read: Option<Vec<f64>> }

#[derive(Deserialize, Debug, Clone)]
pub struct RentClimb { pub by: f64, pub at: f64 }

#[derive(Deserialize, Debug, Clone)]
pub struct LocRisk { pub prem: Vec<f64> }

#[derive(Deserialize, Debug, Clone)]
pub struct TierCtx { pub month: f64, pub vintage: Option<PerClass<f64>> }

#[derive(Deserialize, Debug, Clone)]
pub struct OpexIdx { pub labour: f64, pub energy: f64, pub ins: f64 }

/// The construction lender's desk price (`econ.deskPx[CONSTRUCTION_LENDER]`).
#[derive(Deserialize, Debug, Clone)]
pub struct DeskPx { pub fund: f64, pub opex: f64, pub el: LossBy, pub cap: LossBy }
#[derive(Deserialize, Debug, Clone)]
pub struct LossBy { pub construction: Option<f64>, pub land: Option<f64> }

/// The month's cheapest construction lender (month/devdesk.rs `lender_now`): its points over the short rate while a building
/// goes up and over the ten-year once it stands, its fee, and what it lends of the cost.
#[derive(Deserialize, Debug, Clone)]
pub struct Builder { pub spread: f64, pub open_spread: f64, pub points: f64, pub scale: f64, pub cap: f64 }

#[derive(Deserialize, Debug, Clone)]
pub struct Abate { pub pct: f64, pub years: f64 }

#[derive(Deserialize, Debug, Clone)]
pub struct Market {
    /// Which market this is, for the land prices struck on it (month::value::LandPx): month::land::market_of stamps
    /// each market it makes from the econ's fields (0: one made elsewhere, whose prices are kept only by its LandPx).
    #[serde(skip)]
    pub gen: u64,
    pub locIdxMean: Option<f64>,
    pub landIdx: f64,
    pub cpi: Option<f64>,
    pub costIdx: f64,
    pub costInputIdx: Option<f64>,
    pub indexRate: Option<f64>,
    pub landSeedW: Option<f64>,
    pub locIdxDevP90: Option<f64>,
    pub creditIdx: Option<f64>,
    pub constructionAppetite: Option<f64>,
    pub taxMult: Option<f64>,
    pub priceLevel: Option<f64>,
    pub tenderExp: Option<TenderExp>,
    pub locIdxMeanBy: Option<PerClass<f64>>,
    pub cityVac: Option<PerClass<f64>>,
    pub streetVac: Option<PerClass<f64>>,
    pub sublet: Option<PerClass<f64>>,
    pub stock: Option<PerClass<f64>>,
    pub pipeline: Option<PerClass<f64>>,
    pub classDrvTrend: Option<PerClass<f64>>,
    pub rentIdx: PerClass<f64>,
    pub effRentIdx: Option<PerClass<f64>>,
    pub rentExp: Option<PerClass<f64>>,
    pub capRate: PerClass<f64>,
    pub occupied: Option<PerClass<f64>>,
    pub absorb12: Option<PerClass<f64>>,
    pub turnMeas: Option<PerClass<f64>>,
    pub pool: Option<PerClass<f64>>,
    pub darkSf: Option<PerClass<f64>>,
    pub landSigma: Option<PerClass<f64>>,
    pub filed: Option<PerClass<f64>>,
    pub planRho: Option<PerClass<f64>>,
    pub capFit: Option<PerClass<Vec<f64>>>,
    pub locRisk: Option<PerClass<LocRisk>>,
    pub landQueue: Option<PerClass<LandQueue>>,
    pub bands: Option<PerClass<Bands>>,
    pub locBands: Option<PerClass<LocBands>>,
    pub rentClimb: Option<PerClass<RentClimb>>,
    pub tierCtx: Option<TierCtx>,
    pub opexIdx: Option<OpexIdx>,
    /// `econ.deskPx?.[CONSTRUCTION_LENDER]`
    pub desk: Option<DeskPx>,
    pub builder: Option<Builder>,
    /// the short rate, which construction and land loans float over
    pub shortIndex: Option<f64>,
    /// `econ.gov?.policy.abate ?? null`
    pub abate: Option<Abate>,
}

/// The rents a reading prices at: the market's own, or an underwriter's
/// (`underwritingEcon`, proforma.ts: its rent beliefs over the same market).
#[derive(Clone, Debug)]
pub struct Rents {
    pub rent: [Option<f64>; 4],
    pub eff: Option<[Option<f64>; 4]>,
}
impl Rents {
    pub fn of(m: &Market) -> Rents {
        let p = |d: &PerClass<f64>| [d.office, d.retail, d.multifamily, d.industrial];
        Rents { rent: p(&m.rentIdx), eff: m.effRentIdx.as_ref().map(p) }
    }
}

/// WHAT THE TOWN'S SALES SAY OF ONE LOT (month/apprmonth.rs tick_land_comps): how the logarithm of its price a foot, and how
/// much stands behind that reading, turn on the last thing known of it, the logarithm of its income approach (today's money
/// less inflation, `x`). All but that is worked out already.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SaleFit { pub a: f64, pub b: f64, pub q: [f64; 3], pub q0: [f64; 3] }
/// The numbers of a SaleFit, as they are laid out behind a lot's own (month/land.rs PRICE_STRIDE).
pub const SALE_FIT: usize = std::mem::size_of::<SaleFit>() / std::mem::size_of::<f64>();
/// What sales are told apart by, but for the income approach: the going rate, the address, the feet that may be built and the lot's size.
pub type LotX = [f64; 4];
pub const LOT_X: usize = std::mem::size_of::<LotX>() / std::mem::size_of::<f64>();
impl SaleFit {
    /// None for a lot nothing may be built on: no lot that sold is like it.
    pub fn lot_x(demand: f64, far: f64, lot_area: f64) -> Option<LotX> {
        (far > 0.0 && lot_area > 0.0).then(|| [1.0, demand / 100.0, crate::fmath::log(far), crate::fmath::log(lot_area / 5000.0)])
    }
    fn read(x: &[f64]) -> Option<SaleFit> {
        let x: &[f64; SALE_FIT] = x.try_into().ok()?;
        x[0].is_finite().then(|| SaleFit { a: x[0], b: x[1], q: [x[2], x[3], x[4]], q0: [x[5], x[6], x[7]] })
    }
    /// The price a foot the sales give a lot whose income approach is `income`, and how many sales' worth of evidence that is:
    /// one over the reading's own spread, less what stood there before any sale. A lot like many that sold lately has much
    /// behind it, one like none of them next to nothing.
    pub fn says(&self, income: f64, cpi: f64) -> (f64, f64) {
        let x = crate::fmath::log(income / cpi);
        let at = |q: &[f64; 3]| 1.0 / (q[0] + 2.0 * q[1] * x + q[2] * x * x);
        (crate::fmath::exp(self.a + self.b * x) * cpi, at(&self.q) - at(&self.q0))
    }
}

/// One lot, as landRs.ts `landRecRs` lays it out (REC_STRIDE numbers).
#[derive(Clone, Debug)]
pub struct Rec {
    /// District share of potential parking stalls used, absent on legacy kernel calls.
    pub parking_fill: Option<f64>,
    pub lot_area: f64,
    pub far_comm: f64,
    pub far_res: f64,
    /// `rec.lotFront ?? 0`, `rec.lotDepth ?? 0`
    pub lot_front: f64,
    pub lot_depth: f64,
    pub demand: f64,
    pub retail_draw: Option<f64>,
    pub land_psf: f64,
    /// NaN when absent (it is only ever read through `||`).
    pub year_built: f64,
    pub is_land: bool,
    pub bldg_area: f64,
    /// `rec.siteAt?.ground ?? 1`
    pub ground: f64,
    /// index into PRODUCTS, of `rec.product`
    pub product: Option<usize>,
    /// `rec.cornice !== undefined && rec.maturity !== undefined`
    pub known: bool,
    /// `econ.landComps?.[rec.district ?? "—"]`: r, w
    pub comps: Option<(f64, f64)>,
    /// `econ.filedAt?.[rec.bbl]?.[k] ?? 0`, by class
    pub filed_own: [f64; 4],
    /// `rec.tradeDraw?.[radius]` at 4800, 8000, 12000 m
    pub trade_draw: [Option<f64>; 3],
    /// a landmark's own floor area to its lot, which it keeps
    pub frozen_far: Option<f64>,
    /// what the town's sales say of a lot like this one, once its income approach is known
    pub sold: Option<SaleFit>,
    /// what a foot of the lot has been priced at over the past year, today's dollars (GameState.landKept)
    pub kept: Option<f64>,
}

pub const REC_STRIDE: usize = 24;
pub const RESIDUAL_BITS: usize = 25;

impl Rec {
    /// Every number a residual reads of a lot, by its bits (NaN's for an absent one): all but `kept` and `sold`, which
    /// only the price made of the residual reads (land_read_whole). Taken apart by name, so a new field has to be placed here.
    pub fn residual_bits(&self) -> [u64; RESIDUAL_BITS] {
        let Rec { parking_fill, lot_area, far_comm, far_res, lot_front, lot_depth, demand, retail_draw, land_psf, year_built, is_land, bldg_area, ground, product, known, comps, filed_own, trade_draw, frozen_far, sold: _, kept: _ } = self;
        let n = |v: &Option<f64>| v.unwrap_or(f64::NAN);
        let (r, w) = comps.unwrap_or((f64::NAN, f64::NAN));
        [n(parking_fill), *lot_area, *far_comm, *far_res, *lot_front, *lot_depth, *demand, n(retail_draw), *land_psf, *year_built, *is_land as u8 as f64, *bldg_area, *ground,
            product.map_or(-1.0, |p| p as f64), *known as u8 as f64, r, w, filed_own[0], filed_own[1], filed_own[2], filed_own[3], n(&trade_draw[0]), n(&trade_draw[1]), n(&trade_draw[2]), n(frozen_far)].map(f64::to_bits)
    }
    /// Absent optionals arrive as NaN (the encoder refuses a NaN value).
    pub fn read(x: &[f64]) -> Rec {
        let opt = |v: f64| if v.is_nan() { None } else { Some(v) };
        Rec {
            parking_fill: x.get(REC_STRIDE).copied().filter(|v| v.is_finite()),
            lot_area: x[0], far_comm: x[1], far_res: x[2], lot_front: x[3], lot_depth: x[4],
            demand: x[5], retail_draw: opt(x[6]), land_psf: x[7], year_built: x[8],
            is_land: x[9] != 0.0, bldg_area: x[10], ground: x[11],
            product: if x[12] < 0.0 { None } else { Some(x[12] as usize) },
            known: x[13] != 0.0,
            comps: if x[14] != 0.0 { Some((x[15], x[16])) } else { None },
            filed_own: [x[17], x[18], x[19], x[20]],
            trade_draw: [opt(x[21]), opt(x[22]), opt(x[23])],
            frozen_far: x.get(REC_STRIDE + 1).copied().filter(|v| v.is_finite()),
            sold: x.get(REC_STRIDE + 3..).and_then(SaleFit::read),
            kept: x.get(REC_STRIDE + 2).copied().filter(|v| v.is_finite()),
        }
    }
}
