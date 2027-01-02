//! A pleated skin with a level glass lobby and a serrated roof edge.
//! Each fold is two planar curtain walls. Their normals, not a tint,
//! turn the reflected street. A triangular soffit closes each projection.
use super::{profiles, unit::*};
use crate::{curtain::*, kit::*, mesh::*, Info, Lot};
const GH: f64 = 5.4;
const FL: f64 = 3.65;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    // A custom tier must fit inside the previous parapet. A full-depth
    // recess at each tier would pinch the core on a long, narrow site.
    let gap = if lot.step() { (lot.w.min(lot.d) * 0.16).min(0.88) } else { 1.58 };
    let ts = mass(&lot, gap, Corner::default(), 1.64);
    foot(
        &mut k,
        &ts[0].ring,
        Corner::default(),
        &Foot {
            bay: 4.9,
            pier: 0.35,
            stone: "Metal",
            head: 0.46,
            door: Entry { head: 0.85, cover: Cover::None, ..FOOT.door },
            ..FOOT
        },
        lot.ground,
        1,
        0.0,
    );
    for (j, t) in ts.iter().enumerate() {
        let (lo, hi) = (t.f[0].max(1), t.f[1]);
        let (base, top) = (k.z(lo), k.z(hi));
        let under = j + 1 < ts.len();
        let h = if under || lot.under { 1.02 } else { 2.85 };
        k.roof(&t.ring, top, h, "Edge", "Metal", "Roof", under);
        // A player's next tier can meet the valley of a fold. End each
        // projecting bay at terrace level, in front of the straight parapet.
        let lip = if lot.under { top } else { top + h };
        let mut first = 0;
        for s in sides(&t.ring) {
            let count = (s.l / if lot.shape == 3 { 5.6 } else { 8.1 }).round().max(1.0) as usize;
            let pitch = s.l / count as f64;
            let reach = (pitch * 0.211).min((gap - 0.12).max(0.06));
            // A short return catches low sun while the wider plane reflects the street.
            let crease = if lot.shape == 3 { 0.5 } else { 0.36 };
            for idx in 0..count {
                let x = idx as f64 * pitch;
                let tri = [s.p(x, 0.0), s.p(x + pitch * crease, reach), s.p(x + pitch, 0.0)];
                let mut planes = sides(&tri);
                let angle = planes[0].e[1];
                planes[0].e[0] = if idx == 0 { 0.0 } else { -angle };
                planes[1].e[1] = if idx + 1 == count { 0.0 } else { -angle };
                for p in &planes[..2] {
                    let n = (p.l / 1.7).round().max(1.0) as usize;
                    let f = Front { s: *p, n, first };
                    first += n;
                    if k.m.l == 2 {
                        sheet(
                            &mut k,
                            &f,
                            "Glass",
                            [0, n],
                            [base, top],
                            [3.55 * lo as f64 + 0.5, 3.55 * hi as f64 + 0.5],
                            0.0,
                        );
                    } else {
                        lights(&mut k, &f, [lo, hi], [0.49, 0.22]);
                        caps(&mut k, &f, [base, top], 0);
                    }
                    if lip > top {
                        sheet(&mut k, &f, "Span", [0, n], [top, lip], [1.0, 3.0], 0.012);
                    }
                    post(&mut k, p, profiles::FOLD, 0.0, [base, lip], [0.066, 0.11], "Face");
                    if k.m.mid() {
                        for z in [base, lip - 0.13] {
                            k.quad(p, "Face", p.span(0.025), [z, z + 0.13], 0.025);
                        }
                    }
                }
                k.m.poly("Metal", &tri.map(|p| at(p, lip)));
                k.m.poly("Ceiling", &[at(tri[2], base), at(tri[1], base), at(tri[0], base)]);
            }
        }
        k.area(&t.ring, t.f[1] - t.f[0]);
    }
    k.info
}
