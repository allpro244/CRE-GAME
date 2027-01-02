//! A deep stone frame over finer four-light bays. Balance the storey
//! groups so the final one is never a single leftover floor.
use super::{profiles, unit::*};
use crate::{curtain::*, kit::*, mesh::*, Info, Lot};
const GH: f64 = 5.4;
const FL: f64 = 3.65;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let c = outline_for(&lot);
    let ts = mass(&lot, 0.88, c, 1.72);
    let lobby = Foot {
        stone: "Face",
        column: "Face",
        bay: 6.9,
        pier: 0.86,
        thick: 0.42,
        head: 0.76,
        door: Entry { stone: "Face", frame: "Iron", head: 0.73, ..FOOT.door },
        round: false,
        ..FOOT
    };
    foot(&mut k, &ts[0].ring, c, &lobby, lot.ground, 1, 0.55);
    for (j, t) in ts.iter().enumerate() {
        let fs = bays(&t.ring, 6.9, 4);
        let (lo, hi) = (t.f[0].max(1), t.f[1]);
        let (base, top) = (k.z(lo), k.z(hi));
        let under = j + 1 < ts.len();
        let h = if under || lot.under { 1.1 } else { 1.72 };
        screen(&mut k, t, &fs, h, under);
        for f in &fs {
            let s = &f.s;
            lights(&mut k, f, [lo, hi], [0.42, 0.21]);
            caps(&mut k, f, [base, top], 4);
            for i in (4..f.n).step_by(4) {
                post(&mut k, s, profiles::JAMB, f.u(i), [base, top + h], [0.37, 0.68], "Face");
            }
            for u in [[s.u0(0.68), 0.44], [s.l - 0.44, s.u1(0.68)]] {
                k.bx(s, "Face", u, [-0.06, 0.68], [base, top + h], "k");
            }
        }
        let ss = sides(&t.ring);
        let groups = ((hi - lo) / 2).max(1);
        for i in 0..=groups {
            let level = lo + (hi - lo) * i / groups;
            let (z, depth) = if i == groups { (top + h - 0.79, 0.83) } else { (k.z(level) - 0.46, 0.67) };
            if k.m.mid() {
                k.steps(&ss, "Metal", z - 0.08, 0.0, &[[0.10, 0.44]]);
                k.steps(&ss, "Face", z, 0.0, &[[0.11, 0.58], [depth - 0.11, 0.745]]);
            } else {
                for s in &ss {
                    k.quad(s, "Face", s.span(0.7), [z, z + depth], 0.70);
                }
            }
        }
    }
    k.info
}
