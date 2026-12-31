//! BRONZE GLASS APARTMENTS, after the Olympic Tower on Fifth Avenue, 1975: brown glass in thin bronze lines, floor over floor, with a
//! stack of small balconies between every few windows. Shapes: the sheer block; a cut street corner; a set-back top.
use crate::curtain::*;
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const PANE: f64 = 1.5;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, 5.0, 3.3);
    let (slim, n) = (lot.w.min(lot.d), lot.floors as i32);
    let c = if lot.shape == 2 { cut((slim * 0.18).clamp(2.0, 5.0)) } else { Corner::default() };
    let ts = tiers(&lot, 0.40, c, if lot.shape == 3 { back(&lot) } else { 0.0 }, PANE * 2.0);
    let base = if n >= 12 { 2 } else { 1 };
    let g = Skin { low: 0.50, high: 2.86, bar: [0.032, 0.09], strong: 2, fin: [0.05, 0.18], ledge: "Metal", at: -0.06, line: [0.09, 0.07], ..SKIN };
    foot(&mut k, &ts[0].ring, c, &Foot { bay: PANE * 3.0, pier: 0.7, head: 0.85, thick: 0.34, ..FOOT }, lot.ground, base, 0.12);
    let all = raise(&mut k, &ts, &g, PANE, true, base, 1.9, false);
    for (t, fs) in ts.iter().zip(&all) { for f in fs {
        if f.n < 6 || !f.s.street() { continue }
        for b in stacks(f.n / 2) { balconies(&mut k, f, [2 * b, 2 * b + 2], [t.f[0].max(base), t.f[1]], 0.95, "Metal", "Metal", "Clear") }
    } }
    k.info
}
