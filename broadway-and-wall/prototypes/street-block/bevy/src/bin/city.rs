//! Broadway & Wall — whole-city engine test, Bevy side. Spec: ../CITY_TEST.md.
//!
//! The whole city Blender built from the game's generator (assets/city.glb), with
//! the things the game's map needs: detail by distance, a map camera from the
//! overview down to the street, picking a building, a value overlay, labels that
//! follow the camera, quality tiers, a frame counter and a benchmark.
//!
//!   cargo run --release --bin city                    explore
//!   cargo run --release --bin city -- --bench         fly the route at each tier, save the numbers, quit
//!   cargo run --release --bin city -- --shots         route keyframes 0, 2, 4 to ../shots/city_bevy_<k>.png
//!   ... --bench-seconds=N                             shorter benchmark (default from city_view.json)
//!
//! Coordinates: the shared files are in Blender's frame (x east, y north, z up);
//! Bevy is y-up, so (x, y, z) there is (x, z, -y) here.
use std::{
    path::PathBuf,
    time::Instant,
};

use bevy::{
    anti_alias::taa::TemporalAntiAliasing,
    asset::RenderAssetUsages,
    camera::{Exposure, Hdr, visibility::VisibilityRange},
    core_pipeline::tonemapping::Tonemapping,
    input::mouse::{AccumulatedMouseMotion, AccumulatedMouseScroll},
    light::{
        atmosphere::ScatteringMedium, light_consts::lux, Atmosphere, AtmosphereEnvironmentMapLight,
        CascadeShadowConfigBuilder, DirectionalLightShadowMap, SunDisk,
    },
    mesh::{Indices, PrimitiveTopology},
    pbr::{AtmosphereSettings, ContactShadows, ScreenSpaceAmbientOcclusion},
    post_process::bloom::Bloom,
    prelude::*,
    render::{
        renderer::RenderAdapterInfo,
        view::screenshot::{save_to_disk, Screenshot},
    },
    text::FontSize,
    window::PresentMode,
    world_serialization::{WorldAssetRoot, WorldInstanceReady},
};
use serde::Deserialize;

// ------------------------------------------------------------------ shared files

#[derive(Deserialize, Clone)]
struct Parcel {
    bbl: String,
    address: Option<String>,
    cls: Option<String>,
    district: Option<String>,
    #[serde(rename = "landPsf")]
    land_psf: Option<f32>,
    demand: Option<f32>,
    assessed: Option<f64>,
    floors: Option<f32>,
    year: Option<f32>,
    ring: Vec<[f32; 2]>,
}
#[derive(Deserialize, Clone)]
struct Bld {
    bbl: String,
    cls: Option<String>,
    base: f32,
    height: f32,
    ring: Vec<[f32; 2]>,
}
#[derive(Deserialize, Clone)]
struct Label {
    kind: String,
    name: String,
    at: [f32; 2],
}
#[derive(Deserialize)]
struct CityFile {
    parcels: Vec<Parcel>,
    buildings: Vec<Bld>,
    labels: Vec<Label>,
}
#[derive(Deserialize, Clone)]
struct Key {
    t: f32,
    pos: [f32; 3],
    look: [f32; 3],
}
#[derive(Deserialize, Clone)]
struct Tiers {
    name: Vec<String>,
    hi_end: Vec<f32>,
    prop_end: Vec<f32>,
    label_far: f32,
}
#[derive(Deserialize, Clone)]
struct CamCfg {
    min_dist: f32,
    max_dist: f32,
    eye: f32,
}
#[derive(Deserialize, Clone)]
struct SunCfg {
    azimuth_deg: f32,
    elevation_deg: f32,
}
#[derive(Deserialize, Clone)]
struct View {
    sun: SunCfg,
    tiers: Tiers,
    camera: CamCfg,
    route: Vec<Key>,
    bench_seconds: f32,
}

/// Where the files are: beside the program when packaged, the source tree otherwise.
fn root() -> (PathBuf, bool) {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            if dir.join("city_view.json").exists() {
                return (dir.to_path_buf(), true);
            }
        }
    }
    (PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/..")), false)
}

fn b2b(p: [f32; 3]) -> Vec3 {
    Vec3::new(p[0], p[2], -p[1])
}

// ------------------------------------------------------------------ resources

#[derive(Resource)]
struct City {
    labels: Vec<Label>,
    parcels: Vec<Parcel>,
    buildings: Vec<Bld>,
    by_bbl: std::collections::HashMap<String, usize>,
}
#[derive(Resource, Clone)]
struct Cfg {
    view: View,
    out_dir: PathBuf,
    start: Instant,
}
#[derive(Resource)]
struct State {
    tier: usize,
    applied_tier: Option<usize>,
    loaded_ms: Option<f32>,
    frame_ms: Vec<f32>,
    last: Instant,
    overlay: usize,
    selected: Option<usize>,
    hover: Option<usize>,
    press_at: Option<Vec2>,
    report: String,
}
#[derive(Resource)]
struct MapCam {
    focus: Vec3,
    dist: f32,
    yaw: f32,
    pitch_off: f32,
    manual: bool,
}
#[derive(Resource)]
struct Bench {
    running: bool,
    quit_after: bool,
    seconds: f32,
    tier: usize,
    t0: Instant,
    settling: bool,
    ms: Vec<(f32, f32)>, // (frame ms, camera height)
    results: Vec<serde_json::Value>,
}
#[derive(Resource)]
struct ShotRun {
    keys: Vec<usize>,
    index: usize,
    frames: u32,
}

#[derive(Component, Clone, Copy, PartialEq)]
enum Lod {
    Hi,
    Lo,
    Prop,
}
#[derive(Component)]
struct Hud;
#[derive(Component)]
struct Card;
#[derive(Component)]
struct HoverTip;
#[derive(Component)]
struct Overlay(usize);
#[derive(Component)]
struct Highlight;
#[derive(Component)]
struct WorldLabel {
    at: Vec3,
    district: bool,
}
#[derive(Component)]
struct Sun;

const SETTLE: u32 = 40;

fn main() {
    let (dir, packaged) = root();
    let view: View = serde_json::from_str(&std::fs::read_to_string(dir.join("city_view.json")).unwrap()).unwrap();
    let city: CityFile =
        serde_json::from_str(&std::fs::read_to_string(dir.join("assets/city.json")).unwrap()).unwrap();
    let out_dir = if packaged { dir.clone() } else { dir.join("shots") };
    let args: Vec<String> = std::env::args().collect();
    let bench = args.iter().any(|a| a == "--bench");
    let shots = args.iter().any(|a| a == "--shots");
    let mut seconds = view.bench_seconds;
    let mut overlay = 0usize;
    let mut shot_keys = vec![0usize, 2, 4];
    for a in &args {
        if let Some(v) = a.strip_prefix("--overlay=") {
            overlay = v.parse().unwrap_or(0).min(2);
        }
        if let Some(v) = a.strip_prefix("--shot-keys=") {
            shot_keys = v.split(',').filter_map(|x| x.parse().ok()).collect();
        }
        if let Some(v) = a.strip_prefix("--bench-seconds=") {
            seconds = v.parse().unwrap_or(seconds);
        }
    }
    let by_bbl = city.parcels.iter().enumerate().map(|(i, p)| (p.bbl.clone(), i)).collect();
    let start = Instant::now();
    let cfg = Cfg { view: view.clone(), out_dir, start };

    let mut app = App::new();
    app.insert_resource(ClearColor(Color::BLACK))
        .insert_resource(GlobalAmbientLight::NONE)
        .insert_resource(DirectionalLightShadowMap { size: 8192 })
        .insert_resource(City { labels: city.labels, parcels: city.parcels, buildings: city.buildings, by_bbl })
        .insert_resource(cfg)
        .insert_resource(State {
            tier: 2,
            applied_tier: None,
            loaded_ms: None,
            frame_ms: vec![],
            last: Instant::now(),
            overlay,
            selected: None,
            hover: None,
            press_at: None,
            report: String::new(),
        })
        .insert_resource(MapCam { focus: Vec3::new(-33.0, 0.0, -75.0), dist: 1700.0, yaw: 0.0, pitch_off: 0.0, manual: true })
        .insert_resource(Bench {
            running: false,
            quit_after: bench,
            seconds,
            tier: 0,
            t0: Instant::now(),
            settling: true,
            ms: vec![],
            results: vec![],
        })
        .add_plugins(
            DefaultPlugins
                .set(AssetPlugin { file_path: dir.join("assets").to_string_lossy().into_owned(), ..default() })
                .set(WindowPlugin {
                    primary_window: Some(Window {
                        title: "Broadway & Wall — whole city (Bevy)".into(),
                        resolution: (1280, 720).into(),
                        present_mode: PresentMode::AutoNoVsync,
                        ..default()
                    }),
                    ..default()
                }),
        )
        .add_systems(Startup, (setup, build_overlays, spawn_labels))
        .add_systems(
            Update,
            (
                frame_clock,
                apply_tier,
                keys,
                map_camera,
                pick,
                position_labels,
                shadow_reach,
                hud,
            )
                .chain(),
        );
    if shots {
        app.insert_resource(ShotRun { keys: shot_keys, index: 0, frames: 0 })
            .add_systems(Update, run_shots.after(map_camera));
    } else {
        app.add_systems(Update, run_bench.after(map_camera).before(hud));
    }
    app.run();
}

// ------------------------------------------------------------------ set-up

fn setup(
    mut commands: Commands,
    assets: Res<AssetServer>,
    mut media: ResMut<Assets<ScatteringMedium>>,
    cfg: Res<Cfg>,
) {
    commands
        .spawn(WorldAssetRoot(assets.load(GltfAssetLabel::Scene(0).from_asset("city.glb"))))
        .observe(on_city_ready);

    let s = &cfg.view.sun;
    let (az, el) = (s.azimuth_deg.to_radians(), s.elevation_deg.to_radians());
    let to_sun = b2b([az.sin() * el.cos(), az.cos() * el.cos(), el.sin()]);
    commands.spawn((
        DirectionalLight {
            illuminance: lux::RAW_SUNLIGHT,
            shadow_maps_enabled: true,
            contact_shadows_enabled: true,
            ..default()
        },
        Transform::from_translation(to_sun).looking_at(Vec3::ZERO, Vec3::Y),
        SunDisk::EARTH,
        CascadeShadowConfigBuilder { num_cascades: 4, first_cascade_far_bound: 20.0, maximum_distance: 600.0, ..default() }
            .build(),
        Sun,
    ));
    commands.spawn(Atmosphere::earth(media.add(ScatteringMedium::earth(256, 256))));
    commands.spawn((
        Camera3d::default(),
        Hdr,
        Projection::Perspective(PerspectiveProjection { fov: 50f32.to_radians(), near: 0.1, far: 12000.0, ..default() }),
        Transform::from_xyz(0.0, 1200.0, 1200.0).looking_at(Vec3::ZERO, Vec3::Y),
        AtmosphereSettings::default(),
        AtmosphereEnvironmentMapLight { intensity: 0.5, ..default() },
        Exposure { ev100: 13.4 },
        Tonemapping::TonyMcMapface,
        Msaa::Off,
    ));

    // HUD (top left), building card (top right), hover tip (follows the cursor)
    let txt = |px: f32| TextFont::from_font_size(FontSize::Px(px));
    commands.spawn((
        Hud,
        Text::new(""),
        txt(14.0),
        TextColor(Color::WHITE),
        Node { position_type: PositionType::Absolute, left: Val::Px(10.0), top: Val::Px(8.0), padding: UiRect::all(Val::Px(6.0)), ..default() },
        BackgroundColor(Color::srgba(0.0, 0.0, 0.0, 0.55)),
        GlobalZIndex(10),
    ));
    commands.spawn((
        Card,
        Text::new(""),
        txt(15.0),
        TextColor(Color::WHITE),
        Node { position_type: PositionType::Absolute, right: Val::Px(10.0), top: Val::Px(8.0), padding: UiRect::all(Val::Px(8.0)), ..default() },
        BackgroundColor(Color::srgba(0.05, 0.05, 0.08, 0.8)),
        Visibility::Hidden,
        GlobalZIndex(10),
    ));
    commands.spawn((
        HoverTip,
        Text::new(""),
        txt(13.0),
        TextColor(Color::srgb(1.0, 0.95, 0.7)),
        Node { position_type: PositionType::Absolute, left: Val::Px(0.0), top: Val::Px(0.0), padding: UiRect::all(Val::Px(3.0)), ..default() },
        BackgroundColor(Color::srgba(0.0, 0.0, 0.0, 0.6)),
        Visibility::Hidden,
        GlobalZIndex(9),
    ));
}

/// When the city has spawned: tag every mesh under hi_ / lo_ / prop nodes with its LOD kind.
fn on_city_ready(
    ev: On<WorldInstanceReady>,
    mut commands: Commands,
    children: Query<&Children>,
    names: Query<&Name>,
    meshes: Query<(), With<Mesh3d>>,
    cfg: Res<Cfg>,
    mut st: ResMut<State>,
) {
    let mut n = [0usize; 3];
    for e in children.iter_descendants(ev.entity) {
        let Ok(name) = names.get(e) else { continue };
        let s = name.as_str();
        let kind = if s.starts_with("hi_") {
            Lod::Hi
        } else if s.starts_with("lo_") {
            Lod::Lo
        } else if s.starts_with("tree") || s.starts_with("lamp") || s.starts_with("ac") {
            Lod::Prop
        } else {
            continue;
        };
        // the node itself and every mesh below it
        for m in std::iter::once(e).chain(children.iter_descendants(e)) {
            if meshes.get(m).is_ok() {
                commands.entity(m).insert(kind);
                n[kind as usize] += 1;
            }
        }
    }
    st.applied_tier = None; // apply the tier's ranges to the new meshes
    let ms = cfg.start.elapsed().as_secs_f32() * 1000.0;
    st.loaded_ms = Some(ms);
    println!("BEVY city loaded in {ms:.0} ms  (meshes: hi {}  lo {}  props {})", n[0], n[1], n[2]);
}

// ------------------------------------------------------------------ overlays (value tint) and the highlight

/// Simple ear clipping for a (possibly concave) ring; returns triangles as index triples.
fn earcut(ring: &[Vec2]) -> Vec<[usize; 3]> {
    let n = ring.len();
    if n < 3 {
        return vec![];
    }
    let area: f32 = (0..n).map(|i| ring[i].perp_dot(ring[(i + 1) % n])).sum::<f32>() / 2.0;
    let mut idx: Vec<usize> = if area > 0.0 { (0..n).collect() } else { (0..n).rev().collect() };
    let mut out = vec![];
    let mut guard = 0;
    while idx.len() > 3 && guard < 10_000 {
        guard += 1;
        let m = idx.len();
        let mut cut = false;
        for i in 0..m {
            let (a, b, c) = (idx[(i + m - 1) % m], idx[i], idx[(i + 1) % m]);
            let (pa, pb, pc) = (ring[a], ring[b], ring[c]);
            if (pb - pa).perp_dot(pc - pb) <= 0.0 {
                continue;
            }
            let inside = idx.iter().any(|&k| {
                if k == a || k == b || k == c {
                    return false;
                }
                let p = ring[k];
                (pb - pa).perp_dot(p - pa) >= 0.0 && (pc - pb).perp_dot(p - pb) >= 0.0 && (pa - pc).perp_dot(p - pc) >= 0.0
            });
            if inside {
                continue;
            }
            out.push([a, b, c]);
            idx.remove(i);
            cut = true;
            break;
        }
        if !cut {
            break; // degenerate ring: give up on the rest
        }
    }
    if idx.len() == 3 {
        out.push([idx[0], idx[1], idx[2]]);
    }
    out
}

#[derive(Default)]
struct MeshBuf {
    pos: Vec<[f32; 3]>,
    nrm: Vec<[f32; 3]>,
    col: Vec<[f32; 4]>,
    idx: Vec<u32>,
}
impl MeshBuf {
    /// A prism over a Blender-frame ring, pushed out by `grow` metres, in Bevy's frame.
    fn prism(&mut self, ring: &[[f32; 2]], z0: f32, z1: f32, grow: f32, c: [f32; 4]) {
        let n = ring.len();
        if n < 3 {
            return;
        }
        let cen = ring.iter().fold(Vec2::ZERO, |s, p| s + Vec2::new(p[0], p[1])) / n as f32;
        let r: Vec<Vec2> = ring
            .iter()
            .map(|p| {
                let v = Vec2::new(p[0], p[1]);
                v + (v - cen).normalize_or_zero() * grow
            })
            .collect();
        let at = |p: Vec2, z: f32| [p.x, z, -p.y];
        for i in 0..n {
            let (a, b) = (r[i], r[(i + 1) % n]);
            let d = (b - a).normalize_or_zero();
            let nn = [d.y, 0.0, d.x];
            let base = self.pos.len() as u32;
            self.pos.extend([at(a, z0), at(b, z0), at(b, z1), at(a, z1)]);
            self.nrm.extend([nn; 4]);
            self.col.extend([c; 4]);
            self.idx.extend([base, base + 1, base + 2, base, base + 2, base + 3]);
        }
        let base = self.pos.len() as u32;
        for p in &r {
            self.pos.push(at(*p, z1));
            self.nrm.push([0.0, 1.0, 0.0]);
            self.col.push(c);
        }
        for t in earcut(&r) {
            self.idx.extend([base + t[0] as u32, base + t[2] as u32, base + t[1] as u32]);
        }
    }
    fn mesh(self) -> Mesh {
        Mesh::new(PrimitiveTopology::TriangleList, RenderAssetUsages::default())
            .with_inserted_attribute(Mesh::ATTRIBUTE_POSITION, self.pos)
            .with_inserted_attribute(Mesh::ATTRIBUTE_NORMAL, self.nrm)
            .with_inserted_attribute(Mesh::ATTRIBUTE_COLOR, self.col)
            .with_inserted_indices(Indices::U32(self.idx))
    }
}

/// Low → high: blue, pale yellow, red (the usual diverging choropleth ramp).
fn ramp(t: f32) -> [f32; 4] {
    let (a, b, c) = (Vec3::new(0.17, 0.48, 0.71), Vec3::new(1.0, 1.0, 0.75), Vec3::new(0.84, 0.10, 0.11));
    let v = if t < 0.5 { a.lerp(b, t * 2.0) } else { b.lerp(c, (t - 0.5) * 2.0) };
    let l = Color::srgb(v.x, v.y, v.z).to_linear();
    [l.red, l.green, l.blue, 0.6]
}

fn build_overlays(
    mut commands: Commands,
    city: Res<City>,
    st: Res<State>,
    mut meshes: ResMut<Assets<Mesh>>,
    mut mats: ResMut<Assets<StandardMaterial>>,
) {
    let mat = mats.add(StandardMaterial {
        base_color: Color::WHITE,
        unlit: true,
        alpha_mode: AlphaMode::Blend,
        cull_mode: None,
        ..default()
    });
    let with_bld: std::collections::HashSet<&str> = city.buildings.iter().map(|b| b.bbl.as_str()).collect();
    for (k, value) in [(1usize, 0usize), (2, 1)] {
        // rank (quantile) of each lot's value, so the colours spread over the city
        let v = |p: &Parcel| if value == 0 { p.land_psf.unwrap_or(0.0) } else { p.demand.unwrap_or(0.0) };
        let mut sorted: Vec<f32> = city.parcels.iter().map(v).collect();
        sorted.sort_by(|a, b| a.partial_cmp(b).unwrap());
        let q = |x: f32| sorted.partition_point(|s| *s < x) as f32 / sorted.len().max(1) as f32;
        let mut buf = MeshBuf::default();
        for b in &city.buildings {
            if let Some(&i) = city.by_bbl.get(&b.bbl) {
                buf.prism(&b.ring, b.base + 0.15, b.height + 0.6, 0.35, ramp(q(v(&city.parcels[i]))));
            }
        }
        for p in &city.parcels {
            if !with_bld.contains(p.bbl.as_str()) {
                buf.prism(&p.ring, 0.1, 0.9, 0.0, ramp(q(v(p))));
            }
        }
        commands.spawn((Mesh3d(meshes.add(buf.mesh())), MeshMaterial3d(mat.clone()), Transform::default(), if st.overlay == k { Visibility::Visible } else { Visibility::Hidden }, Overlay(k)));
    }
}

fn spawn_labels(mut commands: Commands, city: Res<City>) {
    for l in city.labels.clone() {
        let (size, color, y) = match l.kind.as_str() {
            "district" => (22.0, Color::srgb(1.0, 1.0, 1.0), 60.0),
            "water" => (16.0, Color::srgb(0.75, 0.9, 1.0), 5.0),
            "station" => (13.0, Color::srgb(1.0, 0.85, 0.5), 8.0),
            _ => (14.0, Color::srgb(0.8, 1.0, 0.8), 6.0),
        };
        commands.spawn((
            WorldLabel { at: b2b([l.at[0], l.at[1], y]), district: l.kind == "district" },
            Text::new(l.name.clone()),
            TextFont::from_font_size(FontSize::Px(size)),
            TextColor(color),
            Node { position_type: PositionType::Absolute, ..default() },
        ));
    }
    // badges over the 25 most valuable lots, on their tallest building
    let mut order: Vec<usize> = (0..city.parcels.len()).collect();
    order.sort_by(|a, b| city.parcels[*b].assessed.unwrap_or(0.0).partial_cmp(&city.parcels[*a].assessed.unwrap_or(0.0)).unwrap());
    for &i in order.iter().take(25) {
        let p = &city.parcels[i];
        let (mut top, mut cen) = (2.0f32, Vec2::ZERO);
        for b in city.buildings.iter().filter(|b| b.bbl == p.bbl) {
            if b.height >= top {
                top = b.height;
                cen = b.ring.iter().fold(Vec2::ZERO, |s, q| s + Vec2::new(q[0], q[1])) / b.ring.len() as f32;
            }
        }
        if cen == Vec2::ZERO {
            cen = p.ring.iter().fold(Vec2::ZERO, |s, q| s + Vec2::new(q[0], q[1])) / p.ring.len() as f32;
        }
        commands.spawn((
            WorldLabel { at: b2b([cen.x, cen.y, top + 6.0]), district: false },
            Text::new(format!("${:.1}M", p.assessed.unwrap_or(0.0) / 1e6)),
            TextFont::from_font_size(FontSize::Px(12.0)),
            TextColor(Color::srgb(1.0, 0.9, 0.4)),
            Node { position_type: PositionType::Absolute, padding: UiRect::axes(Val::Px(4.0), Val::Px(1.0)), ..default() },
            BackgroundColor(Color::srgba(0.1, 0.08, 0.02, 0.75)),
        ));
    }
}

// ------------------------------------------------------------------ per frame

fn frame_clock(mut st: ResMut<State>) {
    let now = Instant::now();
    let ms = (now - st.last).as_secs_f32() * 1000.0;
    st.last = now;
    st.frame_ms.push(ms);
    if st.frame_ms.len() > 600 {
        st.frame_ms.remove(0);
    }
}

fn stats(ms: &[f32]) -> (f32, f32, f32) {
    if ms.is_empty() {
        return (0.0, 0.0, 0.0);
    }
    let mut s = ms.to_vec();
    s.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let avg = s.iter().sum::<f32>() / s.len() as f32;
    let p99 = s[((s.len() as f32 * 0.99) as usize).saturating_sub(1).min(s.len() - 1)];
    (1000.0 / avg, 1000.0 / p99, avg)
}

fn apply_tier(
    mut commands: Commands,
    mut st: ResMut<State>,
    cfg: Res<Cfg>,
    lods: Query<(Entity, &Lod)>,
    cam: Single<Entity, With<Camera3d>>,
    mut sun: Single<&mut DirectionalLight, With<Sun>>,
    mut shadow_map: ResMut<DirectionalLightShadowMap>,
) {
    if st.applied_tier == Some(st.tier) || st.loaded_ms.is_none() && st.applied_tier.is_some() {
        return;
    }
    let t = st.tier;
    st.applied_tier = Some(t);
    let tiers = &cfg.view.tiers;
    let (h, p) = (tiers.hi_end[t], tiers.prop_end[t]);
    for (e, kind) in &lods {
        let r = match kind {
            Lod::Hi => VisibilityRange { start_margin: 0.0..0.0, end_margin: (h - 20.0)..h, use_aabb: false },
            Lod::Lo => VisibilityRange { start_margin: (h - 20.0)..h, end_margin: 1.0e6..1.0e6, use_aabb: false },
            Lod::Prop => VisibilityRange { start_margin: 0.0..0.0, end_margin: (p - 10.0)..p, use_aabb: false },
        };
        commands.entity(e).insert(r);
    }
    let mut c = commands.entity(*cam);
    match t {
        0 => {
            c.remove::<(TemporalAntiAliasing, ScreenSpaceAmbientOcclusion, ContactShadows, Bloom)>().insert(Msaa::Sample4); // 4x: the only MSAA count every adapter must support (2x fails on some)
        }
        1 => {
            c.remove::<ContactShadows>()
                .insert((Msaa::Off, TemporalAntiAliasing::default(), ScreenSpaceAmbientOcclusion::default(), Bloom::NATURAL));
        }
        _ => {
            c.insert((
                Msaa::Off,
                TemporalAntiAliasing::default(),
                ScreenSpaceAmbientOcclusion::default(),
                Bloom::NATURAL,
                ContactShadows::default(),
            ));
        }
    }
    sun.contact_shadows_enabled = t == 2;
    shadow_map.size = [2048, 4096, 8192][t];
    st.frame_ms.clear();
}

/// The sun's shadow reach follows the camera's height, so the overview has shadows and
/// the street has sharp ones.
fn shadow_reach(mut commands: Commands, sun: Single<Entity, With<Sun>>, cam: Single<&Transform, With<Camera3d>>, st: Res<State>, mut last: Local<f32>) {
    let h = cam.translation.y.max(2.0);
    if (h - *last).abs() < (*last * 0.15).max(2.0) {
        return;
    }
    *last = h;
    let cascades = if st.tier == 0 { 2 } else { 4 };
    commands.entity(*sun).insert(
        CascadeShadowConfigBuilder {
            num_cascades: cascades,
            first_cascade_far_bound: (h * 0.6 + 12.0).min(800.0),
            maximum_distance: (h * 3.0 + 200.0).clamp(250.0, 4000.0),
            ..default()
        }
        .build(),
    );
}

fn keys(
    k: Res<ButtonInput<KeyCode>>,
    mut st: ResMut<State>,
    mut bench: ResMut<Bench>,
    mut overlays: Query<(&Overlay, &mut Visibility)>,
    mut hud: Single<&mut Visibility, (With<Hud>, Without<Overlay>)>,
    mut exit: MessageWriter<AppExit>,
) {
    if bench.running {
        return;
    }
    if k.just_pressed(KeyCode::Digit1) { st.tier = 0; }
    if k.just_pressed(KeyCode::Digit2) { st.tier = 1; }
    if k.just_pressed(KeyCode::Digit3) { st.tier = 2; }
    if k.just_pressed(KeyCode::KeyV) {
        st.overlay = (st.overlay + 1) % 3;
        for (o, mut v) in &mut overlays {
            *v = if o.0 == st.overlay { Visibility::Visible } else { Visibility::Hidden };
        }
    }
    if k.just_pressed(KeyCode::KeyH) {
        **hud = if **hud == Visibility::Hidden { Visibility::Visible } else { Visibility::Hidden };
    }
    if k.just_pressed(KeyCode::KeyB) && st.loaded_ms.is_some() {
        bench.running = true;
        bench.tier = 0;
        bench.settling = true;
        bench.t0 = Instant::now();
        bench.ms.clear();
        bench.results.clear();
        st.tier = 0;
        st.report.clear();
    }
    if k.just_pressed(KeyCode::Escape) {
        exit.write(AppExit::Success);
    }
}

fn pitch_for(dist: f32, c: &CamCfg) -> f32 {
    let h = ((dist / c.min_dist).ln() / (c.max_dist / c.min_dist).ln()).clamp(0.0, 1.0);
    (4.0 + 58.0 * (h * 1.5).min(1.0).powf(0.8)).to_radians()
}

fn map_camera(
    mut mc: ResMut<MapCam>,
    mut cam: Single<&mut Transform, With<Camera3d>>,
    cfg: Res<Cfg>,
    bench: Res<Bench>,
    shots: Option<Res<ShotRun>>,
    scroll: Res<AccumulatedMouseScroll>,
    motion: Res<AccumulatedMouseMotion>,
    mouse: Res<ButtonInput<MouseButton>>,
    k: Res<ButtonInput<KeyCode>>,
    st: Res<State>,
) {
    if bench.running || shots.is_some() || !mc.manual {
        return;
    }
    let c = &cfg.view.camera;
    let dt = (st.frame_ms.last().copied().unwrap_or(16.0) / 1000.0).min(0.1);
    if scroll.delta.y != 0.0 {
        mc.dist = (mc.dist * (1.0 - scroll.delta.y.signum() * 0.12 * scroll.delta.y.abs().min(3.0))).clamp(c.min_dist, c.max_dist);
    }
    if mouse.pressed(MouseButton::Right) {
        mc.yaw -= motion.delta.x * 0.005;
        mc.pitch_off = (mc.pitch_off + motion.delta.y * 0.004).clamp(-0.5, 0.8);
    }
    let fwd = Vec3::new(-mc.yaw.sin(), 0.0, -mc.yaw.cos());
    let right = Vec3::new(-fwd.z, 0.0, fwd.x);
    if mouse.pressed(MouseButton::Left) {
        let s = mc.dist * 0.0015;
        mc.focus += (-right * motion.delta.x + fwd * motion.delta.y) * s;
    }
    let mut d = Vec3::ZERO;
    if k.pressed(KeyCode::KeyW) { d += fwd; }
    if k.pressed(KeyCode::KeyS) { d -= fwd; }
    if k.pressed(KeyCode::KeyD) { d += right; }
    if k.pressed(KeyCode::KeyA) { d -= right; }
    let speed = (mc.dist * 0.8).max(6.0) * if k.pressed(KeyCode::ShiftLeft) { 3.0 } else { 1.0 };
    mc.focus += d.normalize_or_zero() * speed * dt;
    mc.focus.y = c.eye * (1.0 - (mc.dist - c.min_dist) / 60.0).clamp(0.0, 1.0);
    let pitch = (pitch_for(mc.dist, c) + mc.pitch_off).clamp(0.02, 1.5);
    let back = Vec3::new(mc.yaw.sin() * pitch.cos(), pitch.sin(), mc.yaw.cos() * pitch.cos());
    let pos = mc.focus + back * mc.dist;
    **cam = Transform::from_translation(pos).looking_at(mc.focus, Vec3::Y);
}

/// Ray (Bevy frame) against the building prisms; nearest hit's building index.
fn ray_pick(city: &City, o: Vec3, d: Vec3) -> Option<usize> {
    // to Blender frame: (x, -z, y)
    let (ox, oy, oz) = (o.x, -o.z, o.y);
    let (dx, dy, dz) = (d.x, -d.z, d.y);
    let mut best: Option<(f32, usize)> = None;
    for (i, b) in city.buildings.iter().enumerate() {
        let top = b.height + 0.15;
        let r = &b.ring;
        let n = r.len();
        // roof
        if dz.abs() > 1e-6 {
            let t = (top - oz) / dz;
            if t > 0.0 && best.map_or(true, |(bt, _)| t < bt) {
                let (px, py) = (ox + dx * t, oy + dy * t);
                let mut inside = false;
                for k in 0..n {
                    let (a, c) = (r[k], r[(k + n - 1) % n]);
                    if (a[1] > py) != (c[1] > py) && px < (c[0] - a[0]) * (py - a[1]) / (c[1] - a[1] + 1e-9) + a[0] {
                        inside = !inside;
                    }
                }
                if inside {
                    best = Some((t, i));
                }
            }
        }
        // walls
        for k in 0..n {
            let (a, c) = (Vec2::new(r[k][0], r[k][1]), Vec2::new(r[(k + 1) % n][0], r[(k + 1) % n][1]));
            let e = c - a;
            let dd = Vec2::new(dx, dy);
            let den = dd.perp_dot(e);
            if den.abs() < 1e-9 {
                continue;
            }
            let w = a - Vec2::new(ox, oy);
            let t = w.perp_dot(e) / den;
            let u = w.perp_dot(dd) / den;
            if t <= 0.0 || !(0.0..=1.0).contains(&u) {
                continue;
            }
            let z = oz + dz * t;
            if z >= b.base && z <= top && best.map_or(true, |(bt, _)| t < bt) {
                best = Some((t, i));
            }
        }
    }
    best.map(|(_, i)| i)
}

fn pick(
    mut commands: Commands,
    city: Res<City>,
    mut st: ResMut<State>,
    window: Single<&Window>,
    cam: Single<(&Camera, &GlobalTransform)>,
    mouse: Res<ButtonInput<MouseButton>>,
    old: Query<Entity, With<Highlight>>,
    mut meshes: ResMut<Assets<Mesh>>,
    mut mats: ResMut<Assets<StandardMaterial>>,
    mut card: Single<(&mut Text, &mut Visibility), (With<Card>, Without<HoverTip>)>,
    mut tip: Single<(&mut Text, &mut Node, &mut Visibility), (With<HoverTip>, Without<Card>)>,
    bench: Res<Bench>,
) {
    let Some(cur) = window.cursor_position() else {
        *tip.2 = Visibility::Hidden;
        return;
    };
    if bench.running {
        return;
    }
    let (camera, gt) = *cam;
    let Ok(ray) = camera.viewport_to_world(gt, cur) else { return };
    let hit = ray_pick(&city, ray.origin, *ray.direction);
    st.hover = hit;
    match hit.and_then(|i| city.by_bbl.get(&city.buildings[i].bbl)) {
        Some(&pi) => {
            tip.0 .0 = city.parcels[pi].address.clone().unwrap_or_default();
            tip.1.left = Val::Px(cur.x + 14.0);
            tip.1.top = Val::Px(cur.y + 10.0);
            *tip.2 = Visibility::Visible;
        }
        None => *tip.2 = Visibility::Hidden,
    }
    if mouse.just_pressed(MouseButton::Left) {
        st.press_at = Some(cur);
    }
    if mouse.just_released(MouseButton::Left) {
        let click = st.press_at.map_or(false, |p| p.distance(cur) < 5.0);
        st.press_at = None;
        if !click {
            return;
        }
        for e in &old {
            commands.entity(e).despawn();
        }
        st.selected = hit;
        let Some(i) = hit else {
            *card.1 = Visibility::Hidden;
            return;
        };
        let b = &city.buildings[i];
        // highlight every piece of the same lot
        let mut buf = MeshBuf::default();
        let col = [1.0, 0.85, 0.2, 0.35];
        for bb in city.buildings.iter().filter(|x| x.bbl == b.bbl && !b.bbl.is_empty()) {
            buf.prism(&bb.ring, bb.base, bb.height + 0.9, 0.7, col);
        }
        if buf.pos.is_empty() {
            buf.prism(&b.ring, b.base, b.height + 0.9, 0.7, col);
        }
        commands.spawn((
            Mesh3d(meshes.add(buf.mesh())),
            MeshMaterial3d(mats.add(StandardMaterial { base_color: Color::WHITE, unlit: true, alpha_mode: AlphaMode::Blend, cull_mode: None, ..default() })),
            Highlight,
        ));
        card.0 .0 = match city.by_bbl.get(&b.bbl) {
            Some(&pi) => {
                let p = &city.parcels[pi];
                format!(
                    "{}\n{}  |  {} floors  |  built {}\nland ${:.0}/sf  |  assessed ${:.2}M\n{}  |  lot {}",
                    p.address.clone().unwrap_or_default(),
                    p.cls.clone().or(b.cls.clone()).unwrap_or_default(),
                    p.floors.unwrap_or(0.0) as i32,
                    p.year.unwrap_or(0.0) as i32,
                    p.land_psf.unwrap_or(0.0),
                    p.assessed.unwrap_or(0.0) / 1e6,
                    p.district.clone().unwrap_or_default(),
                    p.bbl
                )
            }
            None => format!("civic building\n{:.0} m tall", b.height),
        };
        *card.1 = Visibility::Visible;
    }
}

fn position_labels(
    cam: Single<(&Camera, &GlobalTransform)>,
    cfg: Res<Cfg>,
    mut labels: Query<(&WorldLabel, &mut Node, &mut Visibility, &ComputedNode)>,
) {
    let (camera, gt) = *cam;
    let h = gt.translation().y;
    for (l, mut node, mut vis, cn) in &mut labels {
        if l.district && h < cfg.view.tiers.label_far {
            *vis = Visibility::Hidden;
            continue;
        }
        let in_front = (l.at - gt.translation()).dot(*gt.forward()) > 0.0;
        match camera.world_to_viewport(gt, l.at) {
            Ok(p) if in_front => {
                let sz = cn.size() * cn.inverse_scale_factor();
                node.left = Val::Px(p.x - sz.x / 2.0);
                node.top = Val::Px(p.y - sz.y / 2.0);
                *vis = Visibility::Visible;
            }
            _ => *vis = Visibility::Hidden,
        }
    }
}

fn hud(
    mut hud: Single<&mut Text, With<Hud>>,
    st: Res<State>,
    cfg: Res<Cfg>,
    bench: Res<Bench>,
    info: Option<Res<RenderAdapterInfo>>,
    cam: Single<&Transform, With<Camera3d>>,
) {
    let (fps, low, ms) = stats(&st.frame_ms);
    let gpu = info.map(|i| i.name.clone()).unwrap_or_default();
    let mut s = String::new();
    if bench.running {
        s += &format!(
            "BENCHMARK running: {} quality, {:.0} of {:.0} s  (hands off)\n",
            cfg.view.tiers.name[bench.tier].to_uppercase(),
            if bench.settling { 0.0 } else { bench.t0.elapsed().as_secs_f32() },
            bench.seconds
        );
    }
    s += &format!(
        "Bevy 0.20 | {}   tier {}   load {}\n{:.0} fps   {:.1} ms   1% low {:.0} fps   camera {:.0} m up\n(draw calls and triangles: not reported by Bevy)\nwheel zoom | right-drag turn | left-drag pan | click a building | WASD\n1/2/3 quality  V overlay ({})  B benchmark  H hide  Esc quit",
        gpu,
        cfg.view.tiers.name[st.tier].to_uppercase(),
        st.loaded_ms.map_or("…".into(), |m| format!("{:.1} s", m / 1000.0)),
        fps,
        ms,
        low,
        cam.translation.y,
        ["off", "land $/sf", "demand"][st.overlay],
    );
    if !st.report.is_empty() {
        s += "\n\n";
        s += &st.report;
    }
    hud.0 = s;
}

// ------------------------------------------------------------------ benchmark and screenshots

fn route_at(keys: &[Key], u: f32) -> (Vec3, Vec3) {
    let u = u.clamp(0.0, 1.0);
    let mut i = 0;
    while i + 2 < keys.len() && u > keys[i + 1].t {
        i += 1;
    }
    let (a, b) = (&keys[i], &keys[i + 1]);
    let f = ((u - a.t) / (b.t - a.t).max(1e-6)).clamp(0.0, 1.0);
    let f = f * f * (3.0 - 2.0 * f);
    (b2b(a.pos).lerp(b2b(b.pos), f), b2b(a.look).lerp(b2b(b.look), f))
}

fn run_bench(
    mut bench: ResMut<Bench>,
    mut st: ResMut<State>,
    cfg: Res<Cfg>,
    mut cam: Single<&mut Transform, With<Camera3d>>,
    info: Option<Res<RenderAdapterInfo>>,
    window: Single<&Window>,
    mut exit: MessageWriter<AppExit>,
) {
    if !bench.running {
        if bench.quit_after && st.loaded_ms.is_some() && bench.results.is_empty() && bench.tier == 0 {
            bench.running = true;
            bench.settling = true;
            bench.t0 = Instant::now();
            st.tier = 0;
        }
        return;
    }
    let route = &cfg.view.route;
    if bench.settling {
        let (p, l) = route_at(route, 0.0);
        **cam = Transform::from_translation(p).looking_at(l, Vec3::Y);
        if bench.t0.elapsed().as_secs_f32() > 2.0 {
            bench.settling = false;
            bench.t0 = Instant::now();
            bench.ms.clear();
        }
        return;
    }
    let el = bench.t0.elapsed().as_secs_f32();
    let (p, l) = route_at(route, el / bench.seconds);
    **cam = Transform::from_translation(p).looking_at(l, Vec3::Y);
    if let Some(&ms) = st.frame_ms.last() {
        bench.ms.push((ms, p.y));
    }
    if el < bench.seconds {
        return;
    }
    let all: Vec<f32> = bench.ms.iter().map(|x| x.0).collect();
    let band = |lo: f32, hi: f32| {
        let v: Vec<f32> = bench.ms.iter().filter(|x| x.1 >= lo && x.1 < hi).map(|x| x.0).collect();
        stats(&v).0
    };
    let (fps, low, ms) = stats(&all);
    let name = cfg.view.tiers.name[bench.tier].clone();
    let r = serde_json::json!({
        "tier": name, "fps": fps, "low1_fps": low, "avg_ms": ms, "frames": all.len(),
        "fps_above_150m": band(150.0, 1e9), "fps_15_150m": band(15.0, 150.0), "fps_below_15m": band(-1e9, 15.0),
    });
    println!("PERF {name:<6} {fps:7.1} fps avg  {low:7.1} fps 1% low  {ms:6.1} ms   high {:.1} / mid {:.1} / street {:.1} fps",
        band(150.0, 1e9), band(15.0, 150.0), band(-1e9, 15.0));
    bench.results.push(r);
    bench.tier += 1;
    if bench.tier < 3 {
        st.tier = bench.tier;
        bench.settling = true;
        bench.t0 = Instant::now();
        return;
    }
    // done
    bench.running = false;
    let gpu = info.map(|i| i.name.clone()).unwrap_or_else(|| "unknown".into());
    let out = serde_json::json!({
        "engine": "bevy 0.20.1", "gpu": gpu, "cpu": std::env::var("PROCESSOR_IDENTIFIER").unwrap_or_default(),
        "resolution": format!("{}x{}", window.physical_width(), window.physical_height()),
        "load_ms": st.loaded_ms, "bench_seconds": bench.seconds, "results": bench.results,
    });
    let safe: String = gpu.to_lowercase().chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '_' }).take(40).collect();
    let _ = std::fs::create_dir_all(&cfg.out_dir);
    let path = cfg.out_dir.join(format!("perf_city_bevy_{safe}.json"));
    let text = serde_json::to_string_pretty(&out).unwrap();
    let saved = std::fs::write(&path, &text).is_ok();
    let mut rep = format!("BENCHMARK DONE  {gpu}, {}x{}", window.physical_width(), window.physical_height());
    for r in &bench.results {
        rep += &format!(
            "\n{:<6} {:5.0} fps  1% low {:4.0}  |  high {:.0} / mid {:.0} / street {:.0}",
            r["tier"].as_str().unwrap_or(""),
            r["fps"].as_f64().unwrap_or(0.0),
            r["low1_fps"].as_f64().unwrap_or(0.0),
            r["fps_above_150m"].as_f64().unwrap_or(0.0),
            r["fps_15_150m"].as_f64().unwrap_or(0.0),
            r["fps_below_15m"].as_f64().unwrap_or(0.0)
        );
    }
    rep += &format!("\n{} {}", if saved { "saved to" } else { "could not save to" }, path.display());
    println!("PERF results saved to {}", path.display());
    st.report = rep;
    st.tier = 2;
    if bench.quit_after {
        exit.write(AppExit::Success);
    }
}

fn run_shots(
    mut commands: Commands,
    mut run: ResMut<ShotRun>,
    st: Res<State>,
    cfg: Res<Cfg>,
    mut cam: Single<&mut Transform, With<Camera3d>>,
    mut exit: MessageWriter<AppExit>,
) {
    if st.loaded_ms.is_none() {
        return;
    }
    if run.index >= run.keys.len() {
        let (fps, _, ms) = stats(&st.frame_ms);
        println!("BEVY frame time (software renderer, meaningless): {ms:.0} ms ({fps:.1} fps)");
        exit.write(AppExit::Success);
        return;
    }
    let k = &cfg.view.route[run.keys[run.index]];
    **cam = Transform::from_translation(b2b(k.pos)).looking_at(b2b(k.look), Vec3::Y);
    run.frames += 1;
    if run.frames % 10 == 0 {
        println!("BEVY shot {} frame {}", run.index, run.frames);
    }
    if run.frames == SETTLE {
        let tag = if st.overlay > 0 { format!("_overlay{}", st.overlay) } else { String::new() };
        let path = cfg.out_dir.join(format!("city_bevy_{}{tag}.png", run.keys[run.index]));
        println!("BEVY shot {}", path.display());
        let _ = std::fs::create_dir_all(&cfg.out_dir);
        commands.spawn(Screenshot::primary_window()).observe(save_to_disk(path));
    }
    if run.frames == SETTLE + 6 {
        run.index += 1;
        run.frames = 0;
    }
}
