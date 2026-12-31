//! VERTICAL FIN TOWER, after the west tower of Manhattan West, 2019: blue and silver glass with softly rounded corners, an upright
//! fin of metal between every two panes, and the fins going on past the roof. Shapes: round corners; a set-back top; square
//! corners with the street corner cut.
use crate::curtain::*;
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const PANE: f64 = 1.6;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, 5.8, 3.9);
    let (slim, n) = (lot.w.min(lot.d), lot.floors as i32);
    let c = if lot.shape == 3 { cut((slim * 0.17).clamp(2.0, 5.0)) } else { round(k.m, (slim * 0.17).clamp(1.5, 5.0)) };
    let ts = tiers(&lot, 0.50, c, if lot.shape == 2 { back(&lot) } else { 0.0 }, PANE);
    let base = if n >= 22 { 3 } else if n >= 9 { 2 } else { 1 };
    let g = Skin { low: 0.55, high: 3.30, bar: [0.045, 0.30], ..SKIN };
    foot(&mut k, &ts[0].ring, c, &Foot { stone: "Metal", bay: PANE * 3.0, pier: 0.36, head: 0.5, column: "Metal", thick: 0.36, ..FOOT }, lot.ground, base, 0.12);
    raise(&mut k, &ts, &g, PANE, false, base, 2.0 + 2.4 * ((n as f64 - 10.0) / 30.0).clamp(0.0, 1.0), true);
    k.info
}
