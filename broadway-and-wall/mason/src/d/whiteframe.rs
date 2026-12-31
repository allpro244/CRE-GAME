//! WHITE FRAME APARTMENTS, after the glass house on Charles Street, 2006: homes behind tall clear glass in a frame of white metal,
//! a white line at every floor, and stacks of balconies. Shapes: the sheer block; a set-back top; a cut street corner.
use crate::curtain::*;
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const PANE: f64 = 1.5;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, 4.6, 3.4);
    let slim = lot.w.min(lot.d);
    let c = if lot.shape == 3 { cut((slim * 0.17).clamp(2.0, 4.2)) } else { Corner::default() };
    let ts = tiers(&lot, 0.44, c, if lot.shape == 2 { back(&lot) } else { 0.0 }, PANE * 2.0);
    let g = Skin { low: 0.34, high: 2.98, bar: [0.03, 0.06], strong: 2, fin: [0.10, 0.24], ledge: "Metal", at: -0.26, line: [0.36, 0.30], opens: 0, ..SKIN };
    foot(&mut k, &ts[0].ring, c, &Foot { bay: PANE * 3.0, pier: 0.5, ..FOOT }, lot.ground, 1, 0.10);
    let all = raise(&mut k, &ts, &g, PANE, true, 1, 1.5, false);
    for (t, fs) in ts.iter().zip(&all) { for f in fs {
        if f.n < 4 || slim < 14.0 && !f.s.street() { continue }
        for b in stacks(f.n / 2) { balconies(&mut k, f, [2 * b, 2 * b + 2], [t.f[0].max(1), t.f[1]], if f.s.street() { 1.35 } else { 1.2 }, "Metal", "Rail", "Clear") }
    } }
    k.info
}
