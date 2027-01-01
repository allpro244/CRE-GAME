//! A BUILDING ON AN L, A T OR A U. A design stands on the largest part of its lot with four corners, and what is left of the
//! lot is no garden where there is room to build (fit.rs `wings`): each leg is a plain block of the same design, with the
//! same street level, walls and storeys, and the two are one building. The leg goes a little way into the main block and what
//! either would have inside the other is left out, so that walls, cornices and roofs run on from one to the other.
use crate::fit::Wing;
use crate::mesh::{at, dot, lerp, lerp2, Mesh, Poly, V2, V3};
use crate::out::Place;
use crate::{building, crest, design, roofs, stack, Design, Info, Lot, Spec};

/// how far behind the wall of the main block the joint lies: its parapet stands before it
const JOINT: f64 = 0.65;
/// How far in from its plot the main block can stand for a leg to be built up to it, and how far one with a yard or a
/// forecourt of its own there.
const REACH: f64 = 6.5;
const YARD: f64 = 19.0;

/// What lies on the near side of all of these planes: p . n <= c.
type Room = Vec<(V3, f64)>;

/// The main block as one side of its plot sees it, from the ground up: [from, to: metres; how far in its wall stands; from
/// where to where that wall reaches along the side], as far as the leg is wide.
struct Slab { lo: f64, hi: f64, deep: f64, from: f64, to: f64 }
/// The line a leg stands on: from its first corner along the plot, `u`, and into the main block, `n`.
#[derive(Clone, Copy)]
struct Line { a: V2, u: V2, n: V2, l: f64 }
impl Line {
    fn of(w: &Wing) -> Line {
        let (a, b) = (w.quad[0], w.quad[1]);
        let l = (b[0] - a[0]).hypot(b[1] - a[1]).max(1e-9);
        let u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
        Line { a, u, n: [u[1], -u[0]], l }
    }
    fn on(&self, p: V3) -> V2 { let (x, y) = (p[0] - self.a[0], p[1] - self.a[1]); [x * self.u[0] + y * self.u[1], x * self.n[0] + y * self.n[1]] }
    /// no farther along the side than `s`; `sign` -1: no nearer
    fn along(&self, s: f64, sign: f64) -> (V3, f64) { let n = [self.u[0] * sign, self.u[1] * sign, 0.0]; (n, dot(n, at(self.a, 0.0)) + s * sign) }
    /// no farther in than `t`; `sign` -1: no farther out
    fn deep(&self, t: f64, sign: f64) -> (V3, f64) { let n = [self.n[0] * sign, self.n[1] * sign, 0.0]; (n, dot(n, at(self.a, 0.0)) + t * sign) }
}
const UP: V3 = [0.0, 0.0, 1.0];
const DOWN: V3 = [0.0, 0.0, -1.0];

/// How many floors a leg has, and whether it is as high as the main block and ends as that does.
struct Plan { floors: u32, even: bool, slabs: Vec<Slab>, joint: f64 }

/// Height of floor `f` of a building.
fn level_of(i: &Info, f: f64) -> f64 { if f >= i.foot.floors as f64 { i.foot.z + (f - i.foot.floors as f64) * i.foot.each } else { i.foot.z * f / i.foot.floors.max(1) as f64 } }

/// Which materials of a mesh are building and not plants.
fn hard(m: &Mesh) -> Vec<bool> { m.mats.iter().map(|n| !m.soft.contains(n) && !["Green", "Leaf", "Bloom"].iter().any(|g| n.starts_with(g))).collect() }
/// The walls of a building at height `z`, seen from above: each from where to where, along the line and in from it.
fn walls(m: &Mesh, hard: &[bool], line: Line, z: f64) -> Vec<(V2, V2)> {
    m.polys.iter().filter(|p| hard[p.mat as usize]).filter_map(|p| {
        let q = &m.pts[p.first as usize..(p.first + p.n) as usize];
        let mut c = (0..q.len()).filter_map(|i| { let (a, b) = (q[i], q[(i + 1) % q.len()]); ((a[2] <= z) != (b[2] <= z)).then(|| line.on(lerp(a, b, (z - a[2]) / (b[2] - a[2])))) });
        Some((c.next()?, c.next()?))
    }).collect()
}
/// How high a building's roof is over most of a strip along the line, from `t0` to `t1` metres in from it.
fn deck(m: &Mesh, line: Line, t0: f64, t1: f64) -> f64 {
    let hard = hard(m);
    let up: Vec<Vec<V3>> = m.polys.iter().filter(|p| hard[p.mat as usize]).filter_map(|p| {
        let q: Vec<V3> = m.pts[p.first as usize..(p.first + p.n) as usize].iter().map(|c| { let l = line.on(*c); [l[0], l[1], c[2]] }).collect();
        let area = (0..q.len()).map(|i| { let (a, b) = (q[i], q[(i + 1) % q.len()]); a[0] * b[1] - a[1] * b[0] }).sum::<f64>().abs() / 2.0;
        (area > 2.0).then_some(q)
    }).collect();
    let mut at: Vec<f64> = (0..20).map(|i| {
        let (s, t) = (line.l * ((i % 5) as f64 + 0.5) / 5.0, t0 + (t1 - t0) * (i / 5) as f64 / 3.0);
        up.iter().filter_map(|q| {
            let inside = (0..q.len()).filter(|i| { let (a, b) = (q[*i], q[(i + 1) % q.len()]); (a[1] > t) != (b[1] > t) && s < a[0] + (b[0] - a[0]) * (t - a[1]) / (b[1] - a[1]) }).count() % 2 == 1;
            inside.then(|| q.iter().map(|c| c[2]).sum::<f64>() / q.len() as f64)
        }).fold(0.0, f64::max)
    }).collect();
    at.sort_by(f64::total_cmp);
    at[10]
}
/// What most of the main block's wall is made of there, its glass aside.
fn face_of(m: &Mesh, hard: &[bool], line: Line, (lo, hi): (f64, f64), deep: f64) -> String {
    let mut sum = vec![0.0; m.mats.len()];
    for p in m.polys.iter().filter(|p| hard[p.mat as usize]) {
        let q = &m.pts[p.first as usize..(p.first + p.n) as usize];
        let (z0, z1) = q.iter().fold((f64::MAX, f64::MIN), |a, c| (a.0.min(c[2]), a.1.max(c[2])));
        let (s, t) = q.iter().map(|c| line.on(*c)).fold(((f64::MAX, f64::MIN), (f64::MAX, f64::MIN)), |a, c| ((a.0.0.min(c[0]), a.0.1.max(c[0])), (a.1.0.min(c[1]), a.1.1.max(c[1]))));
        if t.1 - t.0 < 0.2 && (t.0 - deep).abs() < 1.5 { sum[p.mat as usize] += (z1.min(hi) - z0.max(lo)).max(0.0) * (s.1 - s.0) }
    }
    let glass = |n: &str| ["Glass", "Shop", "Lobby", "Pane", "Window"].iter().any(|g| n.contains(g));
    (0..sum.len()).filter(|i| !glass(&m.mats[*i])).max_by(|a, b| sum[*a].total_cmp(&sum[*b])).map_or_else(|| "Wall".into(), |i| m.mats[i].clone())
}
/// From where to where along the line those walls are, `t` metres in from it.
fn wide(walls: &[(V2, V2)], t: f64) -> Option<(f64, f64)> {
    walls.iter().filter(|(a, b)| (a[1] <= t) != (b[1] <= t)).map(|(a, b)| a[0] + (b[0] - a[0]) * (t - a[1]) / (b[1] - a[1])).fold(None, |o, s| Some(o.map_or((s, s), |(a, b): (f64, f64)| (a.min(s), b.max(s)))))
}

/// `beside`: what it is built against is itself a leg, and it goes as high as that.
fn plan(d: &Design, main: &Mesh, info: &Info, lot: Lot, line: Line, beside: bool) -> Option<Plan> {
    let hard = hard(main);
    let mut seen: Vec<(f64, f64, f64)> = vec![]; // (how far in the wall stands, from, to) for each floor
    for f in 0..lot.floors {
        let z = level_of(info, f as f64 + 0.5);
        let mut cuts: Vec<(f64, f64, f64)> = vec![];
        for (a, b) in walls(main, &hard, line, z) {
            // (a wall that runs along the side, on the main block's own part of the lot)
            if (a[1] - b[1]).abs() > 0.4 * (a[0] - b[0]).abs() || a[1].max(b[1]) < -1.0 || a[1].min(b[1]) > YARD + 3.0 { continue }
            let (s, t) = (a[0].min(b[0]).max(0.0), a[0].max(b[0]).min(line.l));
            if t - s > 0.05 { cuts.push(((a[1] + b[1]) / 2.0, s, t)) }
        }
        cuts.sort_by(|a, b| a.0.total_cmp(&b.0));
        // the first plane that, with what stands out of it, covers most of the leg's width
        // (a round corner of the leg beside it takes much of that)
        let mut on: Vec<[f64; 2]> = vec![];
        let mut wall = (f64::MAX, 0.0, 0.0);
        for (t, a, b) in &cuts {
            let (mut a, mut b) = (*a, *b);
            on.retain(|o| if o[0] <= b + 0.02 && o[1] >= a - 0.02 { a = a.min(o[0]); b = b.max(o[1]); false } else { true });
            on.push([a, b]);
            let sum: f64 = on.iter().map(|o| o[1] - o[0]).sum();
            if wall.0 == f64::MAX && sum > if beside { 0.1 } else { 0.45 } * line.l { wall.0 = *t }
            if *t > wall.0 + 0.8 { break }
            (wall.1, wall.2) = (on.iter().fold(f64::MAX, |m, o| m.min(o[0])), on.iter().fold(f64::MIN, |m, o| m.max(o[1])));
        }
        seen.push((wall.0.max(0.0), wall.1, wall.2));
    }
    let foot = (info.foot.floors as usize).min(seen.len().saturating_sub(1));
    // (where only its base stands beside the leg, that is how high the leg goes)
    let nearest = |from: usize| seen[from..].iter().map(|s| s.0).fold(f64::MAX, f64::min);
    let low = nearest(foot) > YARD;
    let first = nearest(if low { 0 } else { foot });
    let up = |most: f64| (foot..seen.len()).find(|f| seen[*f].0 > most).unwrap_or(seen.len()) as u32;
    if first > YARD { return None }
    let reach = REACH.max(first + 1.5);
    let (flush, near) = (up(first + 0.6).max(1), up(reach).max(1));
    let all = lot.floors;
    let top = all.saturating_sub(d.step.edge.0).max(1);
    let signature = d.key.starts_with("t_");
    let even = !beside && !signature && !low && flush >= all && (d.step.edge.0 == 0 || top <= 1);
    let floors = if even { all }
        else if beside { near.min(all) }
        else if low { (foot as u32).max(2).min(all) }
        // (beside a tower of the player's pride the leg stays low)
        else if signature { near.min((all as f64 * 0.22).round().clamp(3.0, 16.0) as u32).min(all) }
        // (up to where the main block steps back, or beside it as far as looks like one building)
        else { let a = flush.min(top); if a * 20 >= all * 9 { a } else { a.max(near.min(top).min((all as f64 * 0.6).round() as u32)) } };
    let mut slabs: Vec<Slab> = vec![];
    for (f, s) in seen.iter().enumerate().take(floors as usize) {
        let (lo, hi) = (level_of(info, f as f64), level_of(info, f as f64 + 1.0));
        let deep = if s.0 > reach { slabs.last().map_or(0.0, |l| l.deep) } else { s.0 };
        let s = if s.0 < f64::MAX { *s } else { slabs.last().map_or((0.0, 0.0, line.l), |l| (0.0, l.from, l.to)) };
        match slabs.last_mut() {
            Some(l) if (l.deep - deep).abs() < 0.35 && (l.from - s.1).abs() < 0.6 && (l.to - s.2).abs() < 0.6 => { l.hi = hi; l.deep = l.deep.max(deep) }
            _ => slabs.push(Slab { lo, hi, deep, from: s.1, to: s.2 }),
        }
    }
    // (over a roof that is level with the leg's own the main block's parapet leaves the way open; a wall that goes on stays)
    let over = (floors as usize) < seen.len() && seen[floors as usize].0 < seen[floors as usize - 1].0 + 0.6;
    let n = slabs.len();
    if let Some(l) = slabs.last_mut() { l.hi = if even { 1e6 } else if over { l.hi - 0.02 } else { l.hi + 1.7 } }
    if let Some(l) = slabs.first_mut() { l.lo = -1e6 }
    debug_assert!(n > 0);
    // (a deep parapet, or two: what runs along the side over the last windows goes, as far in as that is)
    let mut joint = JOINT;
    if even {
        let (z, deep) = (level_of(info, all as f64), slabs.last().map_or(0.0, |s| s.deep));
        for (a, b) in [0.2, 0.45, 0.8, 1.15, 1.5, 1.9].into_iter().flat_map(|h| walls(main, &hard, line, z + h)) {
            let t = a[1].max(b[1]) - deep;
            if (a[1] - b[1]).abs() < 0.1 * (a[0] - b[0]).abs() && t > joint && t < 3.4 && a[0].max(b[0]).min(line.l) - a[0].min(b[0]).max(0.0) > 0.6 * line.l { joint = t + 0.12 }
        }
    }
    Some(Plan { floors, even, slabs, joint })
}

/// `m` less what lies in any of these rooms.
fn without(m: &Mesh, rooms: &[Room]) -> Mesh {
    let mut o = Mesh::new(m.l);
    (o.mats, o.soft) = (m.mats.clone(), m.soft.clone());
    let soft: Vec<bool> = m.mats.iter().map(|n| m.soft.contains(n)).collect();
    let far = |q: &V3, h: &(V3, f64)| dot(*q, h.0) - h.1;
    for f in &m.polys {
        let r = f.first as usize..(f.first + f.n) as usize;
        let mut left: Vec<(Vec<V3>, Vec<V2>)> = vec![(m.pts[r.clone()].to_vec(), m.uv[r].to_vec())];
        for room in rooms {
            let mut next = vec![];
            for (p, u) in left {
                if room.iter().any(|h| p.iter().all(|q| far(q, h) > -1e-6)) { next.push((p, u)); continue }
                if room.iter().all(|h| p.iter().all(|q| far(q, h) < 1e-6)) { continue }
                // (a leaf is not cut in two)
                if soft[f.mat as usize] { let c = p.iter().fold([0.0; 3], |a, q| [a[0] + q[0], a[1] + q[1], a[2] + q[2]]).map(|v| v / p.len() as f64); if !room.iter().all(|h| far(&c, h) < 0.0) { next.push((p, u)) } continue }
                let (mut p, mut u) = (p, u);
                for h in room {
                    let (a, b) = split(&p, &u, h);
                    if a.0.len() > 2 { next.push(a) }
                    (p, u) = b;
                    if p.len() < 3 { break }
                }
            }
            left = next;
        }
        for (p, u) in left {
            o.polys.push(Poly { first: o.pts.len() as u32, n: p.len() as u32, ..*f });
            o.pts.extend(p);
            o.uv.extend(u);
        }
    }
    o
}
/// The two parts of a face: past a plane, and on its near side.
fn split(p: &[V3], u: &[V2], h: &(V3, f64)) -> ((Vec<V3>, Vec<V2>), (Vec<V3>, Vec<V2>)) {
    let (mut a, mut b): ((Vec<V3>, Vec<V2>), (Vec<V3>, Vec<V2>)) = Default::default();
    for i in 0..p.len() {
        let j = (i + 1) % p.len();
        let (s, t) = (dot(p[i], h.0) - h.1, dot(p[j], h.0) - h.1);
        if s >= -1e-6 { a.0.push(p[i]); a.1.push(u[i]) }
        if s <= 1e-6 { b.0.push(p[i]); b.1.push(u[i]) }
        if (s > 1e-6 && t < -1e-6) || (s < -1e-6 && t > 1e-6) {
            let k = s / (s - t);
            let (q, v) = (lerp(p[i], p[j], k), lerp2(u[i], u[j], k));
            a.0.push(q); a.1.push(v); b.0.push(q); b.1.push(v);
        }
    }
    // (a face that only touches the plane has no part on its other side)
    let thin = |q: &Vec<V3>, sign: f64| q.iter().all(|c| (dot(*c, h.0) - h.1) * sign < 1e-6);
    if thin(&a.0, 1.0) { a = Default::default() }
    if thin(&b.0, -1.0) { b = Default::default() }
    (a, b)
}
/// The points of a mesh where its building stands in the town.
fn stood(mut m: Mesh, place: &Place) -> Mesh { let p = Place { z: 0.0, ..*place }; for q in &mut m.pts { *q = p.stand(*q) } m }

/// The roof of a leg: an ordinary one, of the kind and the colours the main block has.
fn plain(roof: &str) -> String {
    let mut p = roof.split(':');
    let kind = p.next().unwrap_or("");
    format!("{}:{}", if ["old", "mid", "late", "works", "home"].contains(&kind) { kind } else { "late" }, p.next().unwrap_or("0"))
}

/// A leg as it is built: which of the building's wings it is, its mesh in the town, over its building's own foot, how high it is, its plot with the part that
/// goes into the main block, the design's measures of it, and what is left out of it and of the main block.
pub struct Leg { pub of: usize, mesh: Mesh, pub info: Info, pub top: f64, pub floors: u32, pub lot: Lot, pub place: Place, own: Vec<Room>, main: Vec<Room>, seal: Mesh }

/// The legs of a building, `main` being its main block at the far level, in the town.
fn legs(s: &Spec, info: &Info, main: &Mesh, level: u8) -> Vec<Leg> {
    let Some(d) = design(&s.key) else { return vec![] };
    let mut out: Vec<Leg> = (0..s.wings.len()).filter_map(|of| leg(s, d, info, main, s.lot.floors, of, level, false)).collect();
    // (an arm that stands past the end of the main block is built against the leg that stands there)
    for of in 0..s.wings.len() {
        if out.iter().any(|l| l.of == of) { continue }
        for k in 0..out.len() {
            if out[k].main.is_empty() || out[k].floors < 2 || s.wings[of].along(&s.wings[out[k].of].quad) < 0.45 { continue }
            let far = if level == 2 { None } else { leg(s, d, info, main, s.lot.floors, out[k].of, 2, false) };
            let Some(mut l) = leg(s, d, info, far.as_ref().map_or(&out[k].mesh, |f| &f.mesh), out[k].floors, of, level, true) else { continue };
            let gone = std::mem::take(&mut l.main);
            out[k].own.extend(gone);
            out.push(l);
            break;
        }
    }
    out
}
/// One leg: `main` is what it is built against, at the far level, in the town, and `all` how many floors that has.
#[allow(clippy::too_many_arguments)]
fn leg(s: &Spec, d: &Design, info: &Info, main: &Mesh, all: u32, of: usize, level: u8, beside: bool) -> Option<Leg> {
    let w = &s.wings[of];
    {
        let line = Line::of(w);
        let mut p = plan(d, main, info, Lot { floors: all, ..s.lot }, line, beside)?;
        // (a leg as high as the main block, whose own roof rises over the leg's, stands against that and not open to it)
        let mut seal_to = level_of(info, p.floors as f64);
        if p.even {
            let long = ((w.quad[2][0] - w.quad[1][0]).hypot(w.quad[2][1] - w.quad[1][1]) + 3.0).max(7.0);
            let leg = building(&s.key, Lot { w: line.l, d: long, floors: p.floors, shape: d.step.shape, ..s.lot }, "", 2)?.0;
            let own = deck(&leg, Line { a: [-line.l / 2.0, -long / 2.0], u: [1.0, 0.0], n: [0.0, 1.0], l: line.l }, 2.5, long - 2.5);
            let theirs = deck(main, line, 2.5, 7.0);
            if theirs > own + 0.9 { p.joint = JOINT; if let Some(l) = p.slabs.last_mut() { l.hi = own + 1.7 } }
            seal_to = seal_to.max(own.max(theirs).min(seal_to + 5.0));
        }
        // on into the main block, as far as its wall and at least so far that the leg is a building's size
        let q = w.quad;
        let out = |i: usize| -line.on(at(q[i], 0.0))[1];
        let deep = p.slabs.iter().map(|s| s.deep).fold(0.0, f64::max) + p.joint + 2.4;
        let deep = deep.max(7.0 - out(2).min(out(3)));
        let want = level_of(info, p.floors as f64);
        let slab = |f: u32| { let z = level_of(info, f as f64 + 0.5); p.slabs.iter().position(|s| z < s.hi).unwrap_or(p.slabs.len() - 1) };
        let stand = |deep: f64, level: u8| -> Option<(Mesh, Info, f64, Lot, Place)> {
            // (straight in where it runs out in a point and has no side to go on with)
            let on = |a: V2, b: V2| -> V2 {
                let l = (a[0] - b[0]).hypot(a[1] - b[1]).max(1e-9);
                let e = if l < 1.5 { line.n } else { [(a[0] - b[0]) / l, (a[1] - b[1]) / l] };
                let k = deep / (e[0] * line.n[0] + e[1] * line.n[1]).max(0.3);
                [a[0] + e[0] * k, a[1] + e[1] * k]
            };
            // (a tapering leg can lean out of the main block's sides: what is past them is left out below)
            let q = [on(q[0], q[3]), on(q[1], q[2]), q[2], q[3]];
            let r: [V2; 4] = std::array::from_fn(|k| q[(w.front + k) % 4]);
            let len = |i: usize| (r[(i + 1) % 4][0] - r[i][0]).hypot(r[(i + 1) % 4][1] - r[i][1]);
            let lot = Lot { w: (len(0) + len(2)) / 2.0, d: (len(1) + len(3)) / 2.0, floors: p.floors, shape: d.step.shape, ..s.lot };
            let (mut m, own, roof) = if p.even { let (m, i) = building(&s.key, lot, "", level)?; let z = i.foot.z(p.floors); (m, i, z) } else { stack::block(d, lot, &s.roof, level) };
            // its floors are level with the main block's
            if roof > 0.0 && (want / roof - 1.0).abs() > 1e-4 && (want / roof - 1.0).abs() < 0.25 { for q in &mut m.pts { q[2] *= want / roof } }
            Some((m, own, roof, lot, Place { quad: Some((lot.w, lot.d, r)), z: 0.0, ..s.at }))
        };
        // Where its own walls stand back from its plot, or its corners are cut, it goes on until they reach the main block's
        // wall; and that is open only as wide as the leg is there.
        let mut deep = deep;
        let mut spans: Vec<(f64, f64)> = vec![];
        for turn in 0..3 {
            let (m, _, _, _, place) = stand(deep, 2)?;
            let (m, mut short) = (stood(m, &place), 0f64);
            let hard = hard(&m);
            spans = (0..p.floors).map(|f| {
                let (cut, t) = (walls(&m, &hard, line, level_of(info, f as f64 + 0.5)), p.slabs[slab(f)].deep + p.joint);
                // (as its sides run on from where it is still whole)
                let (a, b) = (wide(&cut, t - 6.5), wide(&cut, t - 5.0));
                let full = match (a, b) { (Some(a), Some(b)) => (b.0 + ((b.0 - a.0) / 1.5 * 5.0).clamp(-1.5, 1.5), b.1 + ((b.1 - a.1) / 1.5 * 5.0).clamp(-1.5, 1.5)), _ => b.or(wide(&cut, 0.0)).unwrap_or((0.0, line.l)) };
                let fits = |t: f64| wide(&cut, t).is_some_and(|s| s.1 - s.0 > (full.1 - full.0) * 0.97 - 0.1);
                if let Some(back) = (0..40).map(|i| i as f64 * 0.25).find(|b| fits(t + 0.2 - b)) { short = short.max(back) }
                full
            }).collect();
            if short <= 0.0 || turn == 2 { break }
            deep += short.min(6.0) + 0.2;
        }
        let (mut m, own, roof, lot, place) = stand(deep, level)?;
        if !s.roof.is_empty() { for t in own.trays.iter().take(1) { let r = roofs::layout(t.x1 - t.x0, t.y1 - t.y0, &plain(&s.roof), level); m.join(&r, (t.x0 + t.x1) / 2.0, (t.y0 + t.y1) / 2.0, t.z * want / roof.max(0.1), 0.0) } }
        let m = stood(m, &place);
        let top = m.pts.iter().fold(0.0f64, |a, p| a.max(p[2]));
        let (mut mine, mut theirs) = (vec![], vec![]);
        let (mut seal, hard_main) = (Mesh::new(level), hard(main));
        for (i, s) in p.slabs.iter().enumerate() {
            // what of the leg is behind the main block's wall, on each side as far as that wall goes
            let mut a: Room = vec![line.deep(s.deep + p.joint, -1.0)];
            if s.lo > -1e5 { a.push((DOWN, -s.lo)) }
            if i + 1 < p.slabs.len() { a.push((UP, s.hi)) }
            if s.from > 0.9 { a.push(line.along(s.from + 0.3, -1.0)) }
            if s.to < line.l - 0.9 { a.push(line.along(s.to - 0.3, 1.0)) }
            mine.push(a);
        }
        // what of the main block is in the leg: its wall, and all that stands before it. Where the two are flush the leg's own
        // wall goes on to the joint
        let flush = |by: f64, open: bool| if open { -0.3 } else if by < 0.9 { 0.9 } else { 0.0 };
        let past = |s: f64, sign: f64| main.pts.iter().any(|p| { let q = line.on(*p); (q[0] - s) * sign > 1.0 && q[1] > -0.2 && q[1] < 3.0 });
        let (open, near) = ([past(0.0, -1.0), past(line.l, 1.0)], out(2).max(out(3)) + 0.1);
        let mut f = 0;
        while f < p.floors {
            let (i, at) = (slab(f), spans[f as usize]);
            let mut to = f + 1;
            while to < p.floors && slab(to) == i && (spans[to as usize].0 - at.0).abs() < 0.3 && (spans[to as usize].1 - at.1).abs() < 0.3 { to += 1 }
            let sl = &p.slabs[i];
            // (no wider than the leg is, where that stands back from the sides of its plot)
            let from = if at.0 > 0.9 { at.0 + 0.02 } else { -flush(sl.from, open[0]) };
            let till = if at.1 < line.l - 0.9 { at.1 - 0.02 } else { line.l + flush(line.l - sl.to, open[1]) };
            let mut b: Room = vec![line.deep(sl.deep + p.joint - 0.05, 1.0), line.along(from, -1.0), line.along(till, 1.0), line.deep(-near, -1.0)];
            let hi = if to == p.floors || slab(to) != i { sl.hi } else { level_of(info, to as f64) };
            let lo = if f == 0 { -1e6 } else if slab(f - 1) != i { sl.lo } else { level_of(info, f as f64) };
            b.push((UP, hi));
            if f > 0 { b.push((DOWN, -lo)) }
            theirs.push(b);
            // (a plain wall between the two, so that no slit where their walls meet looks into either)
            let (a, b) = (sl.from.max(at.0).max(0.0) + 0.05, sl.to.min(at.1).min(line.l) - 0.05);
            let (lo, hi) = (lo.max(0.0), if hi > 1e5 { seal_to } else { hi });
            if b - a > 0.5 && hi - lo > 0.5 {
                let on = |s: f64, z: f64| { let t = sl.deep + p.joint - 0.02; [line.a[0] + line.u[0] * s + line.n[0] * t, line.a[1] + line.u[1] * s + line.n[1] * t, z] };
                let c = [on(a, lo), on(b, lo), on(b, hi), on(a, hi)];
                let mat = face_of(main, &hard_main, line, (lo, hi), sl.deep);
                seal.quad(&mat, c[0], c[1], c[2], c[3]);
                seal.quad(&mat, c[1], c[0], c[3], c[2]);
            }
            f = to;
        }
        Some(Leg { of, mesh: m, info: own, top, floors: p.floors, lot, place, own: mine, main: theirs, seal })
    }
}

impl Spec {
    /// The main block at the far level in the town, and its legs at this one.
    pub fn legs(&self, level: u8) -> Vec<Leg> {
        if self.wings.is_empty() { return vec![] }
        let Some((m, info)) = self.made("", 2) else { return vec![] };
        legs(self, &info, &stood(m, &self.at), level)
    }
    /// The whole building with its legs, its points in the town, over its own foot.
    pub fn whole(&self, m: Mesh, level: u8) -> Mesh {
        let legs = self.legs(level);
        let rooms: Vec<Room> = legs.iter().flat_map(|l| l.main.iter().cloned()).collect();
        let mut all = without(&stood(m, &self.at), &rooms);
        for l in &legs { all.join(&without(&l.mesh, &l.own), 0.0, 0.0, 0.0, 0.0); all.join(&l.seal, 0.0, 0.0, 0.0, 0.0) }
        all
    }
    /// Its upper edge (crest.rs) in the town, over its own foot, the legs' with it.
    pub fn crest(&self) -> Vec<Vec<V3>> {
        let Some((m, _)) = self.made("", 2) else { return vec![] };
        let at = Place { z: 0.0, ..self.at };
        let run = |m: &Mesh, lot: Lot, at: &Place| -> Vec<Vec<V3>> { crest::crest(m, lot.w, lot.d).into_iter().map(|r| r.into_iter().map(|p| at.stand(p)).collect()).collect() };
        let main = run(&m, self.lot, &at);
        let legs = self.legs(2);
        if legs.is_empty() { return main }
        // (none of either inside the other)
        let clear = |runs: Vec<Vec<V3>>, rooms: Vec<&Room>, low: bool| -> Vec<Vec<V3>> {
            let gone = |p: &V3| rooms.iter().any(|r| r.iter().all(|h| (low && h.0[2] != 0.0) || dot(*p, h.0) < h.1 + 0.35));
            let mut out: Vec<Vec<V3>> = vec![];
            for r in runs { let mut now: Vec<V3> = vec![]; for p in r { if gone(&p) { if now.len() > 1 { out.push(std::mem::take(&mut now)) } now.clear() } else { now.push(p) } } if now.len() > 1 { out.push(now) } }
            out
        };
        let mut out = clear(main, legs.iter().filter(|l| l.floors >= self.lot.floors).flat_map(|l| l.main.iter()).collect(), true);
        for l in &legs {
            let m = if l.floors >= self.lot.floors { building(&self.key, l.lot, "", 2).map(|m| m.0) } else { design(&self.key).map(|d| stack::block(d, l.lot, "", 2).0) };
            if let Some(m) = m { out.extend(clear(run(&m, l.lot, &l.place), l.own.iter().collect(), true)) }
        }
        out
    }
}
