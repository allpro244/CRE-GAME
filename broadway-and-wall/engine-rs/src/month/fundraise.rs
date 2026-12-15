//! THE PLAYER'S FUND RAISE at the month's close (fund.ts `tickFundRaise`, `closeFundRaise`), and what it reads:
//! rivals.ts `firmEntryPitch` (the street's test for any fund raise, a competitor's too), syndicate.ts
//! `ffAvailable` and reputation.ts `playerTerms`.

use crate::jsnum::{max, min, round};
use crate::state::types::*;

/// rivals.ts RATE_SPREAD, SPREAD_FULL, DISTRESS_PITCH, DEPLOY_YR.
const RATE_SPREAD: f64 = 1.9;
const SPREAD_FULL: f64 = 3.5;
const DISTRESS_PITCH: f64 = 0.3;
const DEPLOY_YR: f64 = 2.0;

/// rivals.ts livingRivals: the firms not failed, in the roster's order.
pub fn living_rivals(s: &GameState) -> impl Iterator<Item = &Rival> { s.rivals.iter().filter(|r| r.failedM.is_none()) }

/// rivals.ts firmEntryPitch: the street's appetite for a new fund (leverage × product × thin).
pub struct EntryPitch { pub leverage: f64, pub product: f64, pub thin: f64, pub pitch: f64, pub traded: f64, pub firms: f64, pub slots: f64, pub distress: bool }
pub(super) fn firm_entry_pitch(s: &GameState) -> EntryPitch {
    let c = |k: &str| s.econ.capRate.get(k).map_or(f64::NAN, |v| v.0);
    let cap = (c("office") + c("retail") + c("multifamily") + c("industrial")) / 4.0;
    let spread = cap + super::dealview::underwritten_growth_pct(&s.econ) - (s.econ.indexRate.0 + RATE_SPREAD);
    let leverage = if spread <= 0.0 { 0.0 } else { min(1.0, spread / SPREAD_FULL) };
    let distress = !(leverage > 0.0);
    let m = s.month.0;
    let mut traded = 0.0;
    for (_, v) in s.lastTradeM.as_ref().map_or(&[][..], |x| &x.0[..]) { if m - v.0 < 12.0 { traded += 1.0; } }
    for j in s.cityJobs.as_deref().unwrap_or(&[]) { if m - j.startM.0 < 12.0 { traded += 1.0; } }
    let firms = living_rivals(s).filter(|r| r.builderProf.is_none()).count() as f64;
    let product = min(1.0, traded / max(1.0, firms) / DEPLOY_YR);
    let thin = min(1.5, 1.0 / max(0.2, super::firmdeals::market_appetite(s)));
    let pitch = min(1.0, (if distress { DISTRESS_PITCH } else { leverage }) * product * thin);
    let slots = max(0.0, traded / DEPLOY_YR - firms);
    EntryPitch { leverage, product, thin, pitch, traded, firms, slots, distress }
}

/// syndicate.ts ffAvailable: what the friends-and-family network has not committed to live deals or a live fund.
pub fn ff_available(s: &GameState) -> f64 {
    let cap = s.ffNetwork.as_ref().map_or_else(|| max(0.0, round(s.nwHistory.first().map_or(0.0, |v| v.0))), |n| n.cap.0);
    let mut committed = 0.0;
    for (_, w) in s.syndications.as_ref().map_or(&[][..], |x| &x.0[..]) {
        let ff = match &w.sources { Some(src) => src.get("ff").map_or(0.0, |v| v.0) / max(1.0, w.lpCommit.0), None => 1.0 };
        committed += ff * max(0.0, w.lpCommit.0 - w.lpDist.0);
    }
    if let Some(f) = s.fund.as_ref().and_then(|f| f.val()) { if f.settled != Some(true) { committed += f.ffCommit.map_or(0.0, |v| v.0); } }
    max(0.0, cap - committed)
}

/// reputation.ts playerTerms(s).band: the band the player raises on today.
pub fn player_band(s: &GameState) -> &'static str { s.reputation.as_ref().map_or("Unknown", |r| r.band.as_str()) }
