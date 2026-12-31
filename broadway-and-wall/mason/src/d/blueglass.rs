//! BLUE GLASS APARTMENTS, after The Orion on West 42nd Street, 2006: a tall house of blue glass with small panes, some of them
//! open, and stacks of balconies up its corners. Shapes: the sheer tower; a set-back top; a cut street corner.
use crate::curtain::*;
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const PANE: f64 = 1.3;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, 4.8, 3.2);
    let (slim, n) = (lot.w.min(lot.d), lot.floors as i32);
    let c = if lot.shape == 3 { cut((slim * 0.17).clamp(2.0, 4.6)) } else { Corner::default() };
    let ts = tiers(&lot, 0.42, c, if lot.shape == 2 { back(&lot) } else { 0.0 }, PANE * 2.0);
    let base = if n >= 16 { 2 } else { 1 };
    let g = Skin { low: 0.62, high: 2.74, bar: [0.03, 0.06], strong: 4, fin: [0.075, 0.20], ledge: "Metal", at: -0.12, line: [0.14, 0.09], rail: 0.62, opens: 4, ..SKIN };
    foot(&mut k, &ts[0].ring, c, &Foot { bay: PANE * 3.4, pier: 0.5, ..FOOT }, lot.ground, base, 0.10);
    let all = raise(&mut k, &ts, &g, PANE, true, base, 2.4, false);
    // two panes of balcony at each end of a street front, and between them every so often on a long one
    for (t, fs) in ts.iter().zip(&all) { for f in fs {
        // (a small house has them on its streets only, and none on a top that stands back)
        if f.n < 6 || t.f[0] > 0 || slim < 16.0 && !f.s.street() { continue }
        let mut at = vec![0, f.n - 3];
        if f.n > 28 { at.push(f.n / 2 - 1) }
        for i in at { balconies(&mut k, f, [i, i + 3], [t.f[0].max(base), t.f[1]], if f.s.street() { 1.35 } else { 1.1 }, "Slab", "Rail", "Clear") }
    } }
    k.info
}
