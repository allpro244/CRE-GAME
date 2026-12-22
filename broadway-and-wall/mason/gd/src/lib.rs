//! BwMason: whole buildings from rules (../src/lib.rs) as Godot mesh arrays. Every call is safe from a worker thread
//! (world.gd's mason.gd draws the city's blocks on Godot's own worker pool).
use godot::classes::mesh::ArrayType;
use godot::prelude::*;
use mason::out::{Place, Surface};
use mason::{Lot, Spec};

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
/// upto: metres (a building going up is drawn to here), parts: Vector2i (several of it, across and deep), mixed: bool (each
/// in the next shape), yards: outlines in the town, planted once it stands}
fn spec(v: &VarDictionary) -> Spec {
    let t = v.get("tone").and_then(|x| x.try_to::<Color>().ok()).unwrap_or(Color::WHITE);
    Spec {
        key: word(v, "key"),
        lot: Lot { w: num(v, "w", 20.0), d: num(v, "d", 20.0), floors: num(v, "floors", 1.0).max(1.0) as u32, shape: num(v, "shape", 1.0).clamp(1.0, 3.0) as u8, ground: num(v, "ground", 1.0).clamp(1.0, 3.0) as u8 },
        finish: num(v, "finish", 1.0).clamp(1.0, 3.0) as u8,
        roof: word(v, "roof"),
        at: Place {
            x: num(v, "x", 0.0), y: num(v, "y", 0.0), z: num(v, "z", 0.0), rot: num(v, "rot", 0.0), tone: [t.r as f64, t.g as f64, t.b as f64],
            quad: v.get("quad").and_then(|q| q.try_to::<PackedVector2Array>().ok()).filter(|q| q.len() == 4).map(|q| {
                let q = ring(&q);
                (num(v, "w", 20.0), num(v, "d", 20.0), [q[0], q[1], q[2], q[3]])
            }),
            upto: num(v, "upto", f64::INFINITY),
        },
        parts: v.get("parts").and_then(|p| p.try_to::<Vector2i>().ok()).map_or([1, 1], |p| [p.x.clamp(1, 4) as usize, p.y.clamp(1, 4) as usize]),
        mixed: v.get("mixed").and_then(|m| m.try_to::<bool>().ok()).unwrap_or(false),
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

fn seated(s: &mason::fit::Seat) -> VarDictionary {
    vdict! { "w" => s.w, "d" => s.d, "x" => s.x, "y" => s.y, "rot" => s.rot, "fill" => s.fill, "corner" => s.street[1] > 4.0,
        "quad" => &PackedVector2Array::from(s.quad.map(|p| Vector2::new(p[0] as f32, p[1] as f32))) }
}

impl BwMason {
    fn on(&self, id: &str, footprint: &PackedVector2Array, site: &PackedVector2Array, seat: impl Fn(&[[f64; 2]], &[mason::fit::Front]) -> Option<mason::fit::Seat>) -> VarDictionary {
        let own = ring(footprint);
        let r: &[[f64; 2]] = if own.len() >= 3 { &own } else { self.lots.ring(id).unwrap_or(&[]) };
        let fronts = if site.len() >= 3 { self.lots.fronts_of(&ring(site)) } else { self.lots.fronts(id) };
        seat(r, &fronts).map_or_else(VarDictionary::new, |s| {
            let mut v = seated(&s);
            let rest: VarArray = mason::fit::rest(r, &s.quad, 16.0, 2.6).iter().map(|p| PackedVector2Array::from(p.iter().map(|q| Vector2::new(q[0] as f32, q[1] as f32)).collect::<Vec<_>>()).to_variant()).collect();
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
    /// side, rest: outlines of what it leaves free of the footprint}, or {} if none fits.
    #[func]
    fn seat(&self, id: GString, footprint: PackedVector2Array, inset: f64, site: PackedVector2Array) -> VarDictionary {
        self.on(&id.to_string(), &footprint, &site, |r, fronts| mason::fit::seat(r, fronts, inset))
    }
    /// The same for a signature tower, which stands upright and is at most `most` metres long and `ratio` times as long as wide.
    #[func]
    fn tower(&self, id: GString, footprint: PackedVector2Array, inset: f64, site: PackedVector2Array, most: f64, ratio: f64) -> VarDictionary {
        self.on(&id.to_string(), &footprint, &site, |r, fronts| mason::fit::tower(r, fronts, inset, most, ratio))
    }
    /// How many buildings of a design at most `most` metres long share a plot w by d: {n: across and deep, w, d: the
    /// smallest of them}.
    #[func]
    fn parts(w: f64, d: f64, most: f64) -> VarDictionary {
        let n = mason::parts(w, d, most);
        let all = mason::cells(Lot { w, d, floors: 1, shape: 1, ground: 1 }, n);
        let least = |k: usize| all.iter().map(|c| c[k]).fold(f64::MAX, f64::min);
        vdict! { "n" => Vector2i::new(n[0] as i32, n[1] as i32), "w" => least(2), "d" => least(3) }
    }
    /// The same for the flat roof `footprint` of a building on lot `id`, in up to `most` pieces, the largest first: an L or
    /// a U is taken up by its wings.
    #[func]
    fn seats(&self, id: GString, footprint: PackedVector2Array, inset: f64, most: i64) -> VarArray {
        mason::fit::seats(&ring(&footprint), &self.lots.fronts(&id.to_string()), inset, most as usize, 0.12).iter().map(|s| seated(s).to_variant()).collect()
    }
    /// A building's plates from the ground up, for the frame of a job: [{from, to: floors, ring: its corners in the town}].
    #[func]
    fn plates(building: VarDictionary, storey: f64) -> VarArray {
        let s = spec(&building);
        let mut out = VarArray::new();
        for ([x, y], one) in mason::each(&s) {
            let Some((m, _)) = mason::building(&s.key, one, "", 1) else { return out };
            for (a, b, r) in mason::out::plates(&m, s.lot.floors, storey) {
                let c = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].map(|p| { let q = s.at.stand([p[0] + x, p[1] + y, 0.0]); Vector2::new(q[0] as f32, q[1] as f32) });
                out.push(&vdict! { "from" => a as i64, "to" => b as i64, "ring" => &PackedVector2Array::from(c) }.to_variant());
            }
        }
        out
    }
    /// Its upper edge, in runs of points as Godot has them (east, up, south): where the gold line of a player's own lies.
    #[func]
    fn crest(building: VarDictionary) -> VarArray {
        let s = Spec { roof: String::new(), ..spec(&building) };
        let Some((m, _)) = mason::group(&s, 2, false) else { return VarArray::new() };
        mason::crest::crest(&m, s.lot.w, s.lot.d).iter().map(|run| {
            PackedVector3Array::from(run.iter().map(|p| { let q = s.at.stand(*p); Vector3::new(q[0] as f32, q[2] as f32, -q[1] as f32) }).collect::<Vec<_>>()).to_variant()
        }).collect()
    }
    /// What a building measures: its floor area (m2), its height, how high its own paving lies, and in its own metres its
    /// free roofs [x0, y0, x1, y1, z], its doors, the main one first, and its boards [x, y, z, the way it looks, w, h].
    #[func]
    fn measure(building: VarDictionary) -> VarDictionary {
        let s = Spec { roof: String::new(), ..spec(&building) };
        let Some((m, info)) = mason::group(&s, 2, false) else { return VarDictionary::new() };
        let top = m.pts.iter().fold(0.0f64, |a, p| a.max(p[2]));
        let roofs: VarArray = info.trays.iter().map(|t| PackedFloat32Array::from([t.x0 as f32, t.y0 as f32, t.x1 as f32, t.y1 as f32, t.z as f32]).to_variant()).collect();
        let doors: Vec<Vector2> = info.doors.iter().map(|p| Vector2::new(p[0] as f32, p[1] as f32)).collect();
        let boards: VarArray = info.boards.iter().map(|b| PackedFloat32Array::from([b.x as f32, b.y as f32, b.z as f32, b.face as f32, b.w as f32, b.h as f32]).to_variant()).collect();
        vdict! { "area" => info.area, "top" => top, "pave" => info.pave, "roofs" => &roofs, "doors" => &PackedVector2Array::from(doors), "boards" => &boards, "eaves" => info.eaves }
    }
}
