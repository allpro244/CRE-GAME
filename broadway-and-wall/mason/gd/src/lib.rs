//! BwMason: whole buildings from rules (../src/lib.rs) as Godot mesh arrays. Every call is safe from a worker thread
//! (world.gd's mason.gd draws the city's blocks on Godot's own worker pool).
use godot::classes::mesh::ArrayType;
use godot::prelude::*;
use mason::out::{Place, Surface};
use mason::{Lot, Spec, Step};

struct Lib;
#[gdextension]
unsafe impl ExtensionLibrary for Lib {}

#[derive(GodotClass)]
#[class(base=RefCounted, init)]
struct BwMason {
    /// every lot of the town (set_lots), to tell which sides of a lot are streets
    lots: mason::fit::Lots,
}
fn ring(r: &PackedVector2Array) -> Vec<[f64; 2]> { r.as_slice().iter().map(|p| [p.x as f64, p.y as f64]).collect() }

/// A field of a building's dictionary as a number, or `d`.
fn num(v: &VarDictionary, k: &str, d: f64) -> f64 {
    match v.get(k) {
        Some(x) => x.try_to::<f64>().or_else(|_| x.try_to::<i64>().map(|i| i as f64)).unwrap_or(d),
        None => d,
    }
}
fn word(v: &VarDictionary, k: &str) -> String { v.get(k).and_then(|x| x.try_to::<GString>().ok()).map(|s| s.to_string()).unwrap_or_default() }
/// {key, w, d, floors, shape, ground, finish, roof, x, y, z, rot, quad: 4 corners (in place of x, y and rot), tone: Color,
/// upto: metres (a building going up is drawn to here), wings: the legs of an odd lot that are built on too, each its four
/// corners in the town with the number of its front side (mason::fit::Wing), yards: outlines in the town, planted once it stands,
/// steps: a player's own, from the ground up [[floors to its top, x0, y0, x1, y1 in the design's metres]]}
fn spec(v: &VarDictionary) -> Spec {
    let t = v.get("tone").and_then(|x| x.try_to::<Color>().ok()).unwrap_or(Color::WHITE);
    Spec {
        key: word(v, "key"),
        lot: Lot { w: num(v, "w", 20.0), d: num(v, "d", 20.0), floors: num(v, "floors", 1.0).max(1.0) as u32, shape: num(v, "shape", 1.0).clamp(1.0, 3.0) as u8, ground: num(v, "ground", 1.0).clamp(1.0, 3.0) as u8, ..Lot::default() },
        steps: v.get("steps").and_then(|s| s.try_to::<VarArray>().ok()).map_or(vec![], |s| s.iter_shared().filter_map(|q| q.try_to::<PackedFloat64Array>().ok()).filter(|q| q.len() == 5).map(|q| Step { to: q[0].max(1.0) as u32, plan: [q[1], q[2], q[3], q[4]] }).collect()),
        finish: num(v, "finish", 1.0).clamp(1.0, 6.0) as u8,
        roof: word(v, "roof"),
        at: Place {
            x: num(v, "x", 0.0), y: num(v, "y", 0.0), z: num(v, "z", 0.0), rot: num(v, "rot", 0.0), tone: [t.r as f64, t.g as f64, t.b as f64],
            quad: v.get("quad").and_then(|q| q.try_to::<PackedVector2Array>().ok()).filter(|q| q.len() == 4).map(|q| {
                let q = ring(&q);
                (num(v, "w", 20.0), num(v, "d", 20.0), [q[0], q[1], q[2], q[3]])
            }),
            upto: num(v, "upto", f64::INFINITY),
        },
        wings: v.get("wings").and_then(|y| y.try_to::<VarArray>().ok()).map_or(vec![], |y| y.iter_shared().filter_map(|p| p.try_to::<VarDictionary>().ok()).filter_map(|w| {
            let q = ring(&w.get("quad")?.try_to::<PackedVector2Array>().ok()?);
            (q.len() == 4).then(|| mason::fit::Wing { quad: [q[0], q[1], q[2], q[3]], front: num(&w, "front", 2.0).clamp(1.0, 3.0) as usize })
        }).collect()),
        yards: v.get("yards").and_then(|y| y.try_to::<VarArray>().ok()).map_or(vec![], |y| y.iter_shared().filter_map(|p| p.try_to::<PackedVector2Array>().ok()).map(|p| ring(&p)).collect()),
    }
}
fn arrays(s: &Surface, glass: bool) -> VarArray {
    let mut a = VarArray::new();
    a.resize(ArrayType::MAX.ord() as usize, &Variant::nil());
    let v3 = |x: &[[f32; 3]]| PackedVector3Array::from(x.iter().map(|p| Vector3::new(p[0], p[1], p[2])).collect::<Vec<_>>());
    let v2 = |x: &[[f32; 2]]| PackedVector2Array::from(x.iter().map(|p| Vector2::new(p[0], p[1])).collect::<Vec<_>>());
    a.set(ArrayType::VERTEX.ord() as usize, &v3(&s.v).to_variant());
    a.set(ArrayType::NORMAL.ord() as usize, &v3(&s.n).to_variant());
    let c: Vec<Color> = s.c.iter().map(|c| Color::from_rgba8(c[0], c[1], c[2], c[3])).collect();
    a.set(ArrayType::COLOR.ord() as usize, &PackedColorArray::from(c).to_variant());
    a.set(ArrayType::INDEX.ord() as usize, &PackedInt32Array::from(s.i.clone()).to_variant());
    if glass {
        a.set(ArrayType::TEX_UV.ord() as usize, &v2(&s.uv).to_variant());
        a.set(ArrayType::TEX_UV2.ord() as usize, &v2(&s.uv2).to_variant());
    }
    a
}

/// See `measure`: every upright face by its size, but for planting.
fn walls(m: &mason::mesh::Mesh, s: &Spec) -> Color {
    let light = |v: u8, k: usize| { let c = v as f64 * s.at.tone[k] / 255.0; if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) } };
    let (mut paint, mut sum, mut glass) = ([0.0f64; 3], 0.0f64, 0.0f64);
    for p in &m.polys {
        let q = &m.pts[p.first as usize..(p.first + p.n) as usize];
        let name = &m.mats[p.mat as usize];
        if m.soft.contains(name) { continue }
        let (mut nx, mut ny, mut nz) = (0.0f64, 0.0f64, 0.0f64);      // (twice the face's size along each axis)
        for i in 0..q.len() {
            let (a, b) = (q[i], q[(i + 1) % q.len()]);
            nx += (a[1] - b[1]) * (a[2] + b[2]);
            ny += (a[2] - b[2]) * (a[0] + b[0]);
            nz += (a[0] - b[0]) * (a[1] + b[1]);
        }
        let size = nx.hypot(ny);
        if size <= nz.abs() { continue }
        match mason::mats::find(&s.key, s.finish as usize, name) {
            Some(mason::mats::Mat::Paint(c, _)) => { sum += size; for k in 0..3 { paint[k] += light(c[k], k) * size } }
            Some(mason::mats::Mat::Wall(..)) => glass += size,
            None => {}
        }
    }
    let n = sum.max(1e-6);
    Color::from_rgba((paint[0] / n) as f32, (paint[1] / n) as f32, (paint[2] / n) as f32, (glass / (glass + sum).max(1e-6)) as f32)
}

/// See `measure`: how far the walls reach at half the height of each storey, runs of storeys alike put together. Planting and
/// what is thinner than a room (masts, a parapet's end) are left out.
fn masses(m: &mason::mesh::Mesh, s: &Spec, top: f64) -> VarArray {
    const ROW: f64 = 4.0;
    const NONE: [f64; 4] = [f64::MAX, f64::MAX, f64::MIN, f64::MIN];
    let mut rows = vec![NONE; (top / ROW).ceil().max(1.0) as usize];
    let hard: Vec<bool> = m.mats.iter().map(|n| !m.soft.contains(n)).collect();
    for p in m.polys.iter().filter(|p| hard[p.mat as usize]) {
        let q = &m.pts[p.first as usize..(p.first + p.n) as usize];
        let (lo, hi) = q.iter().fold((f64::MAX, f64::MIN), |z, v| (z.0.min(v[2]), z.1.max(v[2])));
        for f in (lo / ROW - 0.5).ceil().max(0.0) as usize..rows.len() {
            let z = (f as f64 + 0.5) * ROW;
            if z > hi { break }
            let mut hit = NONE;
            for i in 0..q.len() {
                let (a, b) = (q[i], q[(i + 1) % q.len()]);
                if (a[2] <= z) == (b[2] <= z) { continue }
                let t = (z - a[2]) / (b[2] - a[2]);
                let (x, y) = (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
                hit = [hit[0].min(x), hit[1].min(y), hit[2].max(x), hit[3].max(y)];
            }
            if (hit[2] - hit[0]).max(hit[3] - hit[1]) > 0.35 {
                let r = &mut rows[f];
                *r = [r[0].min(hit[0]), r[1].min(hit[1]), r[2].max(hit[2]), r[3].max(hit[3])];
            }
        }
    }
    let mut out: Vec<([f64; 4], f64)> = vec![];
    for (f, r) in rows.iter().enumerate() {
        if r[2] - r[0] < 4.0 || r[3] - r[1] < 4.0 { continue }
        let z = ((f + 1) as f64 * ROW).min(top);
        match out.last_mut() {
            Some(l) if (0..4).all(|k| (l.0[k] - r[k]).abs() < 1.5) => l.1 = z,
            _ => out.push((*r, z)),
        }
    }
    out.into_iter().map(|(r, z)| {
        let c = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].map(|p| { let q = s.at.stand([p[0], p[1], 0.0]); Vector2::new(q[0] as f32, q[1] as f32) });
        varray![&PackedVector2Array::from(c), z].to_variant()
    }).collect()
}

fn seated(s: &mason::fit::Seat) -> VarDictionary {
    vdict! { "w" => s.w, "d" => s.d, "x" => s.x, "y" => s.y, "rot" => s.rot, "fill" => s.fill, "corner" => s.street[1] > 4.0,
        "quad" => &PackedVector2Array::from(s.quad.map(|p| Vector2::new(p[0] as f32, p[1] as f32))) }
}

impl BwMason {
    fn on(&self, id: &str, footprint: &PackedVector2Array, site: &PackedVector2Array, inset: f64, seat: impl Fn(&[[f64; 2]], &[mason::fit::Front]) -> Option<mason::fit::Seat>) -> VarDictionary {
        let own = ring(footprint);
        let r: &[[f64; 2]] = if own.len() >= 3 { &own } else { self.lots.ring(id).unwrap_or(&[]) };
        let fronts = if site.len() >= 3 { self.lots.fronts_of(&ring(site)) } else { self.lots.fronts(id) };
        seat(r, &fronts).map_or_else(VarDictionary::new, |s| {
            let mut v = seated(&s);
            let town = |q: &[[f64; 2]]| PackedVector2Array::from(q.iter().map(|q| Vector2::new(q[0] as f32, q[1] as f32)).collect::<Vec<_>>());
            let (wings, rest) = mason::fit::wings(r, &s.quad, &fronts, inset);
            let rest: VarArray = rest.iter().map(|p| town(p).to_variant()).collect();
            v.set("legs", wings.iter().map(|w| mason::fit::area(&w.quad).abs()).sum::<f64>() / mason::fit::area(r).abs().max(1.0));
            let wings: VarArray = wings.iter().map(|w| vdict! { "quad" => &town(&w.quad), "front" => w.front as i64 }.to_variant()).collect();
            v.set("wings", &wings);
            v.set("rest", &rest);
            v
        })
    }
}

#[godot_api]
impl BwMason {
    /// The designs there are, and the rooftops.
    #[func]
    fn designs() -> PackedStringArray { mason::DESIGNS.iter().map(|d| GString::from(d.key)).collect() }
    #[func]
    fn roofs() -> PackedStringArray { mason::roofs::RECIPES.iter().map(|r| GString::from(*r)).collect() }
    /// mason.gdshader's table: roughness, metalness and grain of each kind of painted face.
    #[func]
    fn kinds() -> PackedVector3Array { mason::mats::kinds().iter().map(|k| Vector3::new(k[0], k[1], k[2])).collect() }
    /// Draws buildings (dictionaries, see `spec`) at one level of detail (0 near, 1 middle, 2 far) into shared
    /// surfaces: [{fam: "" painted or the wall family whose glass it is, fine: only for close up, arrays}].
    #[func]
    fn draw(buildings: VarArray, level: i64) -> VarArray {
        let specs: Vec<Spec> = buildings.iter_shared().filter_map(|b| b.try_to::<VarDictionary>().ok()).map(|b| spec(&b)).collect();
        let o = mason::draw(&specs, level.clamp(0, 2) as u8);
        for m in &o.missing { godot_warn!("mason: nothing for {m}") }
        let mut out = VarArray::new();
        let mut put = |s: &Surface, fam: &str, fine: bool| {
            if s.i.is_empty() { return }
            out.push(&vdict! { "fam" => fam, "fine" => fine, "arrays" => &arrays(s, !fam.is_empty()) }.to_variant());
        };
        put(&o.solid, "", false);
        put(&o.fine, "", true);
        for (fam, s) in &o.glass { put(s, fam, false) }
        out
    }
    /// The town's lots: their ids and their rings (east, north; metres).
    #[func]
    fn set_lots(&mut self, ids: PackedStringArray, rings: VarArray) {
        self.lots = Default::default();
        for (id, r) in ids.as_slice().iter().zip(rings.iter_shared()) {
            if let Ok(r) = r.try_to::<PackedVector2Array>() { self.lots.add(&id.to_string(), &ring(&r)) }
        }
    }
    /// Where a design stands on lot `id`, whose building may keep to `footprint` (its own ring if empty), `inset`
    /// metres in from its sides; `site` is the outline of a site put together from several lots, else empty. {w, d, x, y,
    /// rot, quad: the four corners it fills, fill: share of the footprint it covers, corner: a second street past its east
    /// side, wings: the legs of the footprint that are built on too, rest: outlines of what is left free of it}, or {} if none fits.
    #[func]
    fn seat(&self, id: GString, footprint: PackedVector2Array, inset: f64, site: PackedVector2Array) -> VarDictionary {
        self.on(&id.to_string(), &footprint, &site, inset, |r, fronts| mason::fit::seat(r, fronts, inset))
    }
    /// The same for a signature tower, which stands upright and is at most `most` metres long and `ratio` times as long as wide.
    #[func]
    fn tower(&self, id: GString, footprint: PackedVector2Array, inset: f64, site: PackedVector2Array, most: f64, ratio: f64) -> VarDictionary {
        self.on(&id.to_string(), &footprint, &site, inset, |r, fronts| mason::fit::tower(r, fronts, inset, most, ratio))
    }
    /// The same for the flat roof `footprint` of a building on lot `id`, in up to `most` pieces, the largest first: an L or
    /// a U is taken up by its wings.
    #[func]
    fn seats(&self, id: GString, footprint: PackedVector2Array, inset: f64, most: i64) -> VarArray {
        mason::fit::seats(&ring(&footprint), &self.lots.fronts(&id.to_string()), inset, most as usize, 0.12).iter().map(|s| seated(s).to_variant()).collect()
    }
    /// A building's plates from the ground up, for the frame of a job: [{from, to: floors, ring: its corners in
    /// the town, leg: whether it is one of a leg's}].
    #[func]
    fn plates(building: VarDictionary, storey: f64) -> VarArray {
        let s = spec(&building);
        let Some((m, _)) = s.made("", 1) else { return VarArray::new() };
        let on = |m: &mason::mesh::Mesh, floors: u32, at: &Place| -> Vec<Variant> { mason::out::plates(m, floors, storey).into_iter().map(|(a, b, r)| {
            let c = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].map(|p| { let q = at.stand([p[0], p[1], 0.0]); Vector2::new(q[0] as f32, q[1] as f32) });
            vdict! { "from" => a as i64, "to" => b as i64, "leg" => false, "ring" => &PackedVector2Array::from(c) }.to_variant()
        }).collect() };
        let mut out = on(&m, s.lot.floors, &s.at);
        for l in s.legs(2) {
            let q = l.place.quad.map_or([[0.0; 2]; 4], |q| q.2).map(|p| Vector2::new(p[0] as f32, p[1] as f32));
            out.push(vdict! { "from" => 0i64, "to" => l.floors as i64, "leg" => true, "ring" => &PackedVector2Array::from(q) }.to_variant());
        }
        out.into_iter().collect()
    }
    /// Its upper edge, in runs of points as Godot has them (east, up, south): where the gold line of a player's own lies.
    #[func]
    fn crest(building: VarDictionary) -> VarArray {
        spec(&building).crest().iter().map(|run| {
            PackedVector3Array::from(run.iter().map(|p| Vector3::new(p[0] as f32, (p[2] + num(&building, "z", 0.0)) as f32, -p[1] as f32)).collect::<Vec<_>>()).to_variant()
        }).collect()
    }
    /// What a building measures: its floor area (m2), its height, how high its own paving lies, and in its own metres its
    /// free roofs [x0, y0, x1, y1, z], its doors, the main one first, its boards [x, y, z, the way it looks, w, h],
    /// and how high each of its legs is (0: none can stand there). A building with a `stepped` of 1 also gets
    /// `walls`: the mean colour of its painted walls in linear light, and in alpha the share of its walls that is glass;
    /// `masses`: how its main block steps back, from the ground up: [the corners of that part in the town, the height it reaches].
    #[func]
    fn measure(building: VarDictionary) -> VarDictionary {
        let s = spec(&building);
        let Some((m, info)) = s.made("", 2) else { return VarDictionary::new() };
        let top = m.pts.iter().fold(0.0f64, |a, p| a.max(p[2]));
        let roofs: VarArray = info.trays.iter().map(|t| PackedFloat32Array::from([t.x0 as f32, t.y0 as f32, t.x1 as f32, t.y1 as f32, t.z as f32]).to_variant()).collect();
        let doors: Vec<Vector2> = info.doors.iter().map(|p| Vector2::new(p[0] as f32, p[1] as f32)).collect();
        let boards: VarArray = info.boards.iter().map(|b| PackedFloat32Array::from([b.x as f32, b.y as f32, b.z as f32, b.face as f32, b.w as f32, b.h as f32]).to_variant()).collect();
        let mut all = vdict! { "area" => info.area, "top" => top, "pave" => info.pave, "roofs" => &roofs, "doors" => &PackedVector2Array::from(doors), "boards" => &boards, "eaves" => info.eaves,
            "wings" => &{ let mut top = vec![0.0f32; s.wings.len()]; for l in s.legs(2) { top[l.of] = l.top as f32 } PackedFloat32Array::from(top) } };
        if num(&building, "stepped", 0.0) > 0.0 {
            all.set("walls", walls(&m, &s));
            all.set("masses", &masses(&m, &s, top));
        }
        all
    }
}
