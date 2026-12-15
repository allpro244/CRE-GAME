//! rivals.ts firmEntryPitch: whether the street takes a new real estate fund this month, and how hard. The
//! product is the year's deals per firm against what a sponsor must deploy; the leverage is the cap rate plus
//! the underwritten growth over the coupon a firm pays; the pitch is their product, thinned by the money
//! already chasing deals. Read by the firms' entry, successor funds, land funds and foreign money, and by the
//! fund raise (month close).

use crate::jsnum::{max, min};
use crate::state::types::GameState;
use super::{dealview, firmdeals, tables as T};

/// rivals.ts firmEntryPitch's answer.
#[derive(Clone, Copy, Debug)]
pub struct EntryPitch { pub leverage: f64, pub product: f64, pub thin: f64, pub pitch: f64, pub traded: f64, pub firms: f64, pub slots: f64, pub distress: bool }

/// rivals.ts firmEntryPitch.
pub fn firm_entry_pitch(s: &GameState) -> EntryPitch {
    let c = &s.econ.capRate;
    let k = |n: &str| c.get(n).map_or(f64::NAN, |v| v.0);
    let cap = (k("office") + k("retail") + k("multifamily") + k("industrial")) / 4.0;
    let spread = cap + dealview::underwritten_growth_pct(&s.econ) - (s.econ.indexRate.0 + T::RATE_SPREAD);
    let leverage = if spread <= 0.0 { 0.0 } else { min(1.0, spread / T::SPREAD_FULL) };
    let distress = !(leverage > 0.0);
    let month = s.month.0;
    let mut traded = 0.0;
    if let Some(l) = s.lastTradeM.as_ref() { for (_, m) in l.0.iter() { if month - m.0 < 12.0 { traded += 1.0; } } }
    for j in s.cityJobs.iter().flatten() { if month - j.startM.0 < 12.0 { traded += 1.0; } }
    let firms = s.rivals.iter().filter(|r| r.failedM.is_none() && r.builderProf.is_none()).count() as f64;
    let product = min(1.0, traded / max(1.0, firms) / T::DEPLOY_YR);
    let thin = min(1.5, 1.0 / max(0.2, firmdeals::market_appetite(s)));
    let pitch = min(1.0, (if distress { T::DISTRESS_PITCH } else { leverage }) * product * thin);
    let slots = max(0.0, traded / T::DEPLOY_YR - firms);
    EntryPitch { leverage, product, thin, pitch, traded, firms, slots, distress }
}
