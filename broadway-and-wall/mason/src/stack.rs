//! A BUILDING WITH THE PLAYER'S OWN STEPS: one stepped block in one design. Every step is the design itself, in its plain
//! shape, on the plan of that step and as many floors high as the step. One that stands on another is built a street level
//! taller and drawn without it; one that carries another is built a crown taller and ends in a plain parapet in its place
//! (Plain::edge). So windows, piers and cornices are whole, the crown is on top alone, and nothing hidden is drawn.
use crate::mesh::{lerp, rect, Mesh, Poly, V2, V3};
use crate::{design, out, roofs, Board, Design, Info, Lot, Tray};

/// One step: the building's floors up to its top, counted from the street, and its plan [x0, y0, x1, y1] in the design's metres.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Step { pub to: u32, pub plan: [f64; 4] }
impl Step {
    /// The same distance inside the lot on all sides.
    pub fn inset(lot: Lot, to: u32, by: f64) -> Step { let (x, y) = (lot.w / 2.0 - by, lot.d / 2.0 - by); Step { to, plan: [-x, -y, x, y] } }
}

/// how far under the roof the wall of a step ends and its edge begins, how high its parapet stands over it, how thick it is
const LAST: f64 = 0.34;
const PARAPET: f64 = 0.95;
const THICK: f64 = 0.42;
/// how far in from its walls a step can still have a parapet or a cornice of the design's own
const DEEP: f64 = 1.6;

pub fn stepped(key: &str, lot: Lot, steps: &[Step], roof: &str, level: u8) -> Option<(Mesh, Info)> {
    let d = design(key)?;
    let (mut all, mut told) = (Mesh::new(level), Info::default());
    let (mut z, mut from, mut room) = (0.0, 0, [f64::MIN, f64::MIN, f64::MAX, f64::MAX]);
    for (i, s) in steps.iter().enumerate() {
        let (mut p, floors) = (s.plan, s.to.saturating_sub(from).max(1));
        let on = |p: [f64; 4]| grown(d, Lot { w: p[2] - p[0], d: p[3] - p[1], floors, shape: d.step.shape, ground: if i == 0 { lot.ground } else { d.step.street }, under: i + 1 < steps.len(), raised: i > 0 }, level);
        let mut g = on(p);
        if i > 0 {
            // never past the walls of the step it stands on, which can stand back from its lot further than its own do
            let (x, y, b) = ((p[0] + p[2]) / 2.0, (p[1] + p[3]) / 2.0, bounds(&outline(&g.m, g.low + 1.2).0));
            let by = [room[0] - b[0] - x, room[1] - b[1] - y, b[2] + x - room[2], b[3] + y - room[3]].map(|e| if e.is_finite() { e.max(0.0) } else { 0.0 });
            if by.iter().any(|e| *e > 0.02) { p = [p[0] + by[0], p[1] + by[1], p[2] - by[2], p[3] - by[3]]; g = on(p) }
        }
        let (x, y, w, dp) = ((p[0] + p[2]) / 2.0, (p[1] + p[3]) / 2.0, p[2] - p[0], p[3] - p[1]);
        let (up, info) = (z - g.low, &g.info);
        let mut m = part(&g.m, g.low, if g.edge.is_some() { g.roof - LAST } else { f64::MAX }, up, i == 0);
        if i == 0 {
            told = Info {
                pave: info.pave, doors: info.doors.iter().map(|p| [p[0] + x, p[1] + y]).collect(),
                boards: info.boards.iter().filter(|b| b.z + b.h / 2.0 < g.roof).map(|b| Board { x: b.x + x, y: b.y + y, ..*b }).collect(), ..Info::default()
            };
        }
        told.area += info.area * floors as f64 / g.floors as f64;
        match steps.get(i + 1) {
            Some(next) => {
                let ((ring, out), q) = (outline(&g.m, g.roof - LAST - 0.02), next.plan);
                let (mut b, q) = (bounds(&ring), [q[0] - x, q[1] - y, q[2] - x, q[3] - y]);
                if ring.len() < 4 { b = [-w / 2.0, -dp / 2.0, w / 2.0, dp / 2.0] } // (open just under its roof)
                let free = match g.edge {
                    Some((wall, cap)) => { edge(&mut m, &ring, &out, g.roof, wall, cap); offset(&ring, -THICK) }
                    None => {
                        let t = info.trays.iter().max_by(|a, b| a.area().total_cmp(&b.area())).map_or([1.0 - w / 2.0, 1.0 - dp / 2.0, w / 2.0 - 1.0, dp / 2.0 - 1.0], |t| [t.x0, t.y0, t.x1, t.y1]);
                        // (a parapet of its own can stand back from the walls: the next step stands inside it)
                        let top = outline(&g.m, g.roof + 0.4).0;
                        let p = bounds(&top);
                        let whole = (0..4).all(|k| (p[k] - b[k]).abs() < DEEP);
                        if whole { b = [b[0].max(p[0]), b[1].max(p[1]), b[2].min(p[2]), b[3].min(p[3])] }
                        // (cut or round corners: the free roof has them too)
                        let ring = if whole { &top } else { &ring };
                        let free = if ring.len() > 4 { offset(ring, -1.9) } else { rect(t[0], t[1], t[2], t[3]) };
                        clear(&mut m, &free, [q[0].max(b[0] + DEEP), q[1].max(b[1] + DEEP), q[2].min(b[2] - DEEP), q[3].min(b[3] - DEEP)], g.roof + 0.05);
                        free
                    }
                };
                all.join(&m, x, y, up, 0.0);
                room = [b[0] + THICK + x, b[1] + THICK + y, b[2] - THICK + x, b[3] - THICK + y];
                all.join(&roofs::terrace(&free, q, roof, level), x, y, g.roof + up, 0.0);
            }
            None => {
                all.join(&m, x, y, up, 0.0);
                told.trays = info.trays.iter().map(|t| Tray { x0: t.x0 + x, y0: t.y0 + y, x1: t.x1 + x, y1: t.y1 + y, z: t.z + up }).collect();
                if info.eaves > 0.0 { told.eaves = info.eaves + up }
            }
        }
        (z, from) = (g.roof + up, s.to);
    }
    crate::dress(&mut all, &told, roof);
    Some((all, told))
}
/// A plain block of a design `lot.floors` floors high, that ends in a plain parapet or as the design itself does: a leg of a
/// building (wing.rs). With the height of its roof and what the design says of it, its free roof among it.
pub fn block(d: &Design, lot: Lot, roof: &str, level: u8) -> (Mesh, Info, f64) {
    let g = grown(d, Lot { under: true, raised: false, shape: d.step.shape, ..lot }, level);
    let mut m = part(&g.m, 0.0, if g.edge.is_some() { g.roof - LAST } else { f64::MAX }, 0.0, true);
    let mut info = g.info;
    if let Some((wall, cap)) = g.edge {
        let (mut ring, out) = outline(&g.m, g.roof - LAST - 0.02);
        if ring.len() < 4 { ring = rect(-lot.w / 2.0, -lot.d / 2.0, lot.w / 2.0, lot.d / 2.0) }
        edge(&mut m, &ring, &out, g.roof, wall, cap);
        let (free, b) = (offset(&ring, -THICK), bounds(&ring));
        m.join(&roofs::terrace(&free, bounds(&free), roof, level), 0.0, 0.0, g.roof, 0.0);
        // (as large as fits inside its round or cut corners)
        let holds = |by: f64| [[b[0] + by, b[1] + by], [b[2] - by, b[1] + by], [b[2] - by, b[3] - by], [b[0] + by, b[3] - by]].iter().all(|p| ring.len() == 4 || crate::fit::inside(&free, *p));
        info.trays = (0..12).map(|i| 0.7 + 0.45 * i as f64).find(|by| holds(*by)).filter(|by| b[2] - b[0] > 2.0 * by + 4.0 && b[3] - b[1] > 2.0 * by + 4.0)
            .map(|by| Tray { x0: b[0] + by, y0: b[1] + by, x1: b[2] - by, y1: b[3] - by, z: g.roof + 0.02 }).into_iter().collect();
    }
    (m, info, g.roof)
}
/// A step as its design draws it: what it says of it, how many floors that has, the heights it is seen between, and how it
/// ends where that is not in the design's own way.
struct Grown { m: Mesh, info: Info, floors: u32, low: f64, roof: f64, edge: Option<(&'static str, &'static str)> }
fn grown(d: &Design, lot: Lot, level: u8) -> Grown {
    let (mut over, wall, cap) = d.step.edge;
    // (a first step of one floor has no room for the design's own top)
    let own = over == 0;
    if own && !lot.raised && !wall.is_empty() { over = 2u32.saturating_sub(lot.floors) }
    let edge = (lot.under && over > 0).then_some((wall, cap));
    if edge.is_none() { over = 0 }
    let made = |low: u32, over: u32, level: u8| { let mut m = Mesh::of(d.key, level, lot.w, lot.d); let i = (d.build)(&mut m, Lot { floors: lot.floors + low + over, ..lot }); (m, i) };
    let mut low = 0;
    if lot.raised {
        // (how many floors a street level has goes by those over it)
        low = 1.max(d.step.least.saturating_sub(lot.floors + over));
        for _ in 0..4 { let l = made(low, over, 2).1.foot.floors; if l <= low { break } low = l }
    }
    let (m, info) = made(low, over, level);
    // a first step that is no higher than the street level of a taller building has one of its own height, and its own top
    // (where the design can be as low as that)
    if !lot.raised && edge.is_some() && !own && info.foot.floors > lot.floors && lot.floors >= d.step.least {
        let (m, info) = made(0, 0, level);
        return Grown { low: 0.0, roof: info.foot.z(lot.floors), m, info, floors: lot.floors, edge: None };
    }
    Grown { low: if lot.raised { info.foot.z(low) } else { 0.0 }, roof: info.foot.z(low + lot.floors), m, info, floors: lot.floors + low + over, edge }
}
/// Is it a leaf of a plant?
fn leaf(m: &Mesh, f: &Poly) -> bool { ["Green", "Leaf", "Bloom"].iter().any(|n| m.mats[f.mat as usize].starts_with(n)) }
/// What of a step is seen: between two heights. `up`: how far it will be lifted, for the walls that know their height.
/// `trees`: those that stand on the ground keep the tops they have over a low roof.
fn part(m: &Mesh, low: f64, roof: f64, up: f64, trees: bool) -> Mesh {
    let mut o = Mesh::new(m.l);
    (o.mats, o.soft) = (m.mats.clone(), m.soft.clone());
    let (mut p, mut u, mut q, mut v): (Vec<V3>, Vec<V2>, Vec<V3>, Vec<V2>) = (vec![], vec![], vec![], vec![]);
    let (mut tree, mut whole) = (0, false);
    for (i, f) in m.polys.iter().enumerate() {
        let r = f.first as usize..(f.first + f.n) as usize;
        // (the leaves of one tree follow each other and touch)
        if trees && i >= tree && roof < f64::MAX && leaf(m, f) {
            tree = i;
            let mut span = [f64::MAX, f64::MAX, f64::MAX, f64::MIN, f64::MIN, f64::MIN];
            while let Some(g) = m.polys.get(tree) {
                let q = &m.pts[g.first as usize..(g.first + g.n) as usize];
                if g.mat != f.mat || tree > i && !q.iter().any(|q| (0..3).all(|k| q[k] > span[k] - 0.05 && q[k] < span[k + 3] + 0.05)) { break }
                for q in q { for k in 0..3 { span[k] = span[k].min(q[k]); span[k + 3] = span[k + 3].max(q[k]) } }
                tree += 1;
            }
            whole = span[2] < roof && span[5] > roof;
        }
        let roof = if whole && i < tree { f64::MAX } else { roof };
        p.clear(); p.extend_from_slice(&m.pts[r.clone()]);
        u.clear(); u.extend_from_slice(&m.uv[r]);
        let (lo, hi) = p.iter().fold((f64::MAX, f64::MIN), |a, q| (a.0.min(q[2]), a.1.max(q[2])));
        if low > 0.0 && hi < low + 1e-6 || lo > roof - 1e-6 { continue }
        if lo < low { out::cut(&p, &u, low, true, &mut q, &mut v); std::mem::swap(&mut p, &mut q); std::mem::swap(&mut u, &mut v) }
        if hi > roof { out::cut(&p, &u, roof, false, &mut q, &mut v); std::mem::swap(&mut p, &mut q); std::mem::swap(&mut u, &mut v) }
        if p.len() < 3 { continue }
        let glass = f.uv2[0] != 0.0;
        o.polys.push(Poly { first: o.pts.len() as u32, n: p.len() as u32, uv2: if glass { [f.uv2[0], f.uv2[1] + up as f32] } else { f.uv2 }, ..*f });
        o.pts.extend_from_slice(&p);
        o.uv.extend(u.iter().map(|q| if glass { [q[0], q[1] + up] } else { *q }));
    }
    o
}
/// Takes away what stands on a roof higher than `z`, all of it on its free part or some of it in the way of the next step
/// `on`: the huts, tanks and lights of a step that carries another.
fn clear(m: &mut Mesh, free: &[V2], on: [f64; 4], z: f64) {
    let pts = &m.pts;
    m.polys.retain(|f| {
        let q = &pts[f.first as usize..(f.first + f.n) as usize];
        let lies = |q: &V3| (0..free.len()).all(|i| { let (a, b) = (free[i], free[(i + 1) % free.len()]); (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0.5 * (b[0] - a[0]).hypot(b[1] - a[1]) });
        let under = |q: &V3| q[0] > on[0] - 0.02 && q[0] < on[2] + 0.02 && q[1] > on[1] - 0.02 && q[1] < on[3] + 0.02 && (free.len() == 4 || lies(q));
        !(q.iter().all(|q| q[2] > z - 0.1) && q.iter().any(|q| q[2] > z) && (q.iter().all(lies) || q.iter().any(under)))
    });
}
/// Where the walls of a building stand at the height `z`: a ring, and what stands out of it (bay windows, piers) as boxes in
/// the plan. A plan with round corners is one ring with all that stands out.
fn outline(m: &Mesh, z: f64) -> (Vec<V2>, Vec<[f64; 4]>) {
    let mut cuts: Vec<[V2; 2]> = vec![];
    for f in m.polys.iter().filter(|f| !f.fine && !leaf(m, f)) {
        let q = &m.pts[f.first as usize..(f.first + f.n) as usize];
        let mut c = (0..q.len()).filter_map(|i| { let (a, b) = (q[i], q[(i + 1) % q.len()]); ((a[2] <= z) != (b[2] <= z)).then(|| { let c = lerp(a, b, (z - a[2]) / (b[2] - a[2])); [c[0], c[1]] }) });
        // (a pole or a pipe is no wall)
        if let (Some(a), Some(b)) = (c.next(), c.next()) { if (b[0] - a[0]).abs().max((b[1] - a[1]).abs()) > 0.12 { cuts.push([a, b]) } }
    }
    // (to a tenth of a millimetre: two corners a hair apart would turn the ring round)
    let mut p: Vec<V2> = cuts.concat().iter().map(|q| q.map(|v| (v * 1e4).round() / 1e4)).collect();
    p.sort_by(|a, b| a[0].total_cmp(&b[0]).then(a[1].total_cmp(&b[1])));
    let turn = |a: V2, b: V2, c: V2| (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    let half = |p: &mut dyn Iterator<Item = &V2>| { let mut h: Vec<V2> = vec![]; for q in p { while h.len() > 1 && turn(h[h.len() - 2], h[h.len() - 1], *q) < 1e-9 { h.pop(); } h.push(*q) } h.pop(); h };
    let mut h = [half(&mut p.iter()), half(&mut p.iter().rev())].concat();
    if h.len() < 4 { return (h, vec![]) }
    // (a corner that hardly shows is no corner)
    let mut i = 0;
    while h.len() > 4 && i < h.len() {
        let (a, b, c) = (h[(i + h.len() - 1) % h.len()], h[i], h[(i + 1) % h.len()]);
        if turn(a, b, c) / (c[0] - a[0]).hypot(c[1] - a[1]).max(1e-9) < 0.05 { h.remove(i); i = i.saturating_sub(1) } else { i += 1 }
    }
    // the plane of each wall is where most of it stands
    let mut r = [0.0; 4];
    for (k, r) in r.iter_mut().enumerate() {
        let (up, sign) = (k % 2, if k < 2 { -1.0 } else { 1.0 });
        let far = p.iter().fold(f64::MIN, |a, q| a.max(q[up] * sign));
        let mut at: std::collections::BTreeMap<i64, f64> = Default::default();
        for [a, b] in cuts.iter().filter(|c| (c[0][up] - c[1][up]).abs() < 0.02 && c[0][up] * sign > far - 2.2) { *at.entry((a[up] * 50.0).round() as i64).or_default() += (a[1 - up] - b[1 - up]).abs() }
        *r = at.iter().max_by(|a, b| a.1.total_cmp(b.1)).map_or(far * sign, |a| *a.0 as f64 / 50.0);
    }
    // (no wall at a corner of those planes: it is cut or round)
    if [[0, 1], [2, 1], [2, 3], [0, 3]].iter().any(|k| !p.iter().any(|q| (q[0] - r[k[0]]).abs() < 0.4 && (q[1] - r[k[1]]).abs() < 0.4)) { return (h, vec![]) }
    let mut out = vec![];
    for k in 0..4 {
        let (up, sign) = (k % 2, if k < 2 { -1.0 } else { 1.0 });
        let past = |q: V2| (q[up] - r[k]) * sign;
        let mut own: Vec<[f64; 3]> = cuts.iter().filter(|c| past(c[0]).max(past(c[1])) > 0.085).map(|[a, b]| [a[1 - up].min(b[1 - up]), a[1 - up].max(b[1 - up]), past(*a).max(past(*b))]).collect();
        own.sort_by(|a, b| a[0].total_cmp(&b[0]));
        let mut all: Vec<[f64; 3]> = vec![];
        for o in own { match all.last_mut() { Some(l) if o[0] < l[1] + 0.25 => { l[1] = l[1].max(o[1]); l[2] = l[2].max(o[2]) } _ => all.push(o) } }
        for [a, b, by] in all { let (s, t) = if sign < 0.0 { (r[k] - by, r[k]) } else { (r[k], r[k] + by) }; out.push(if up == 0 { [s, a, t, b] } else { [a, s, b, t] }) }
    }
    (rect(r[0], r[1], r[2], r[3]), out)
}
fn bounds(p: &[V2]) -> [f64; 4] { p.iter().fold([f64::MAX, f64::MAX, f64::MIN, f64::MIN], |r, p| [r[0].min(p[0]), r[1].min(p[1]), r[2].max(p[0]), r[3].max(p[1])]) }
/// A ring moved outwards by `by`, its corners mitred.
fn offset(p: &[V2], by: f64) -> Vec<V2> {
    let n = p.len();
    let out = |i: usize| { let (a, b) = (p[i], p[(i + 1) % n]); let l = (b[0] - a[0]).hypot(b[1] - a[1]).max(1e-9); [(b[1] - a[1]) / l, (a[0] - b[0]) / l] };
    (0..n).map(|i| { let (a, b) = (out((i + n - 1) % n), out(i)); let k = by / (1.0 + a[0] * b[0] + a[1] * b[1]).max(0.3); [p[i][0] + (a[0] + b[0]) * k, p[i][1] + (a[1] + b[1]) * k] }).collect()
}
/// A plain parapet on the outline `ring` round a roof at `z`: a string course over the last windows, the wall, a coping. What
/// stands out of the wall ends under the string course, with a cap of its own.
fn edge(m: &mut Mesh, ring: &[V2], out: &[[f64; 4]], z: f64, wall: &str, cap: &str) {
    // (from afar a course as deep as the piers covers them all)
    let far = if m.l == 2 { out.iter().map(|b| (b[2] - b[0]).min(b[3] - b[1])).filter(|by| *by < 0.7).fold(0.0, f64::max) } else { 0.0 };
    let line: &[(f64, f64, &str)] = match m.l {
        0 => &[(-0.6, -LAST, ""), (0.09, -LAST, cap), (0.09, -0.12, cap), (0.0, -0.12, cap), (0.0, PARAPET, wall), (0.08, PARAPET, cap), (0.08, PARAPET + 0.13, cap), (-THICK - 0.06, PARAPET + 0.13, cap), (-THICK - 0.06, PARAPET, cap), (-THICK, PARAPET, cap), (-THICK, 0.0, wall)],
        1 => &[(-0.6, -LAST, ""), (0.09, -LAST, cap), (0.09, -0.12, cap), (0.0, -0.12, cap), (0.0, PARAPET, wall), (0.08, PARAPET, cap), (0.08, PARAPET + 0.13, cap), (-THICK, PARAPET + 0.13, cap), (-THICK, 0.0, wall)],
        _ => &[(-0.6, -LAST, ""), (0.04 + far, -LAST, cap), (0.04 + far, -0.05, cap), (0.0, -0.05, cap), (0.0, PARAPET, wall), (0.0, PARAPET + 0.13, cap), (-THICK, PARAPET + 0.13, cap), (-THICK, 0.0, wall)],
    };
    for q in line.windows(2) { m.loft(q[1].2, &offset(ring, q[0].0), &offset(ring, q[1].0), z + q[0].1, z + q[1].1) }
    for [x0, y0, x1, y1] in out { if (x1 - x0).min(y1 - y0) > far { m.bx(cap, x0 - 0.07, y0 - 0.07, z - LAST - 0.03, x1 + 0.07, y1 + 0.07, z - 0.10, "") } }
}
