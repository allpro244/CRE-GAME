//! STRIPED GLASS APARTMENTS, after One57 on West 57th Street, 2014: one glass from the street level to the roof, some panes a shade
//! lighter or darker than the rest in upright stripes one hardly sees. Shapes: the sheer tower; a set-back top; round corners.
use crate::curtain::*;
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const PANE: f64 = 1.35;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, 5.4, 3.5);
    let (slim, n) = (lot.w.min(lot.d), lot.floors as i32);
    let c = if lot.shape == 3 { round(k.m, (slim * 0.15).clamp(1.4, 4.0)) } else { Corner::default() };
    let ts = tiers(&lot, 0.42, c, if lot.shape == 2 { back(&lot) } else { 0.0 }, PANE);
    let base = if n >= 14 { 2 } else { 1 };
    let g = Skin { low: 0.66, high: 3.06, bar: [0.035, 0.09], rail: 0.60, opens: 5, mix: &[["Glass", "SpanB"], ["Glass", "SpanC"]], far: "SpanFar", ..SKIN };
    foot(&mut k, &ts[0].ring, c, &Foot { bay: PANE * 3.2, pier: 0.62, head: 0.8, ..FOOT }, lot.ground, base, 0.12);
    raise(&mut k, &ts, &g, PANE, false, base, 2.0 + 1.6 * ((n as f64 - 14.0) / 30.0).clamp(0.0, 1.0), true);
    k.info
}
