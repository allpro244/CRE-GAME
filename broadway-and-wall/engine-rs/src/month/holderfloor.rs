//! A private holder's read of its own deed (RUST_PORT_PLAN.md phase 3, the
//! private owners' mortgages): holderFloor.ts `holderView`, on leasing.ts
//! `conveyedDeed` / `ownerDisclosure` and plans.ts `ownRead` through the
//! street's reader. Each is the TypeScript function of the same name, line for
//! line, its operations in the same order.

use crate::jsnum::max;
use crate::state::types::*;
use super::dealview::{self, DealView};
use super::value::LandPx;
use super::{appraise, firmplans, holding};

/// holderView: the deal on the roll the holder holds, struck at its own read of what the market pays,
/// and that read (the conveyed value where it reads nothing). None where the deed conveys nothing or is dirt.
pub fn holder_view(s: &GameState, lp: &LandPx, rec: &ParcelRecord, bbl: &str, holder_id: Option<&str>) -> Option<(DealView, f64)> {
    let (value, vessel) = appraise::conveyed_deed(s, lp, rec, false, None);
    if !(value > 0.0) { return None; }
    let own = || if holding::disclosure_for(s, bbl).is_some() { None } else { appraise::owner_disclosure(rec, &vessel, None) };
    // v0 is read for its income only (ownRead): no desk is asked (dealView noLoan)
    let v0 = dealview::deal_view_own(s, lp, rec, bbl, value, None, None, false, false, own(), true, false)?;
    let reader = firmplans::street_reader(&holder_id.map_or_else(|| "street".to_string(), |id| format!("holder:{id}")), None);
    let read = max(lp.value(rec), firmplans::own_read(s, &reader, rec, Some(&v0)));
    let view = if read > 0.0 { dealview::deal_view_own(s, lp, rec, bbl, read, None, None, false, false, own(), false, false).unwrap_or(v0) } else { v0 };
    Some((view, if read > 0.0 { read } else { value }))
}
