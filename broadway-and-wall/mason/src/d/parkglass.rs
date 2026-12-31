//! PARK AVENUE GLASS, after the glass block of Park Avenue, 1952: ribbons of clear blue-green glass and panels of darker glass in
//! turn, in a fine grid of steel, the whole block held up on steel columns. Shapes: the sheer block; a set-back top; a cut
//! street corner. The street level: a lobby, shops, or open behind columns.
use crate::curtain::*;
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const PANE: f64 = 1.45;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, 5.0, 3.6);
    let slim = lot.w.min(lot.d);
    let c = if lot.shape == 3 { cut((slim * 0.16).clamp(1.8, 4.0)) } else { Corner::default() };
    let ts = tiers(&lot, 0.40, c, if lot.shape == 2 { back(&lot) } else { 0.0 }, PANE);
    let base = if lot.floors >= 14 { 2 } else { 1 };
    let g = Skin { low: 0.98, high: 2.92, bar: [0.028, 0.075], ledge: "Metal", at: -0.02, line: [0.07, 0.05], ..SKIN };
    foot(&mut k, &ts[0].ring, c, &Foot { bay: 2.0 * PANE * 1.5, pier: 0.42, column: "Metal", thick: 0.26, round: false, ..FOOT }, lot.ground, base, 0.06);
    raise(&mut k, &ts, &g, PANE, false, base, 2.3, true);
    k.info
}
