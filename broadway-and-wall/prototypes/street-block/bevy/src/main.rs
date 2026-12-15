//! Broadway & Wall — street-level prototype, Bevy side.
//!
//! Loads the block Blender built (../assets/block.glb) and lets you walk it.
//!   cargo run --release              walk: WASD, mouse to look (click to grab), Shift to run, Esc to release
//!   cargo run --release -- --shots   render every camera in ../shots.json to ../shots/bevy_*.png and quit
//!
//! Coordinates: the shared files are in Blender's frame (x, y, z-up); Bevy is
//! y-up, so a point (x, y, z) there is (x, z, -y) here.
use std::f32::consts::PI;

use bevy::{
    anti_alias::taa::TemporalAntiAliasing,
    camera::{Exposure, Hdr},
    core_pipeline::tonemapping::Tonemapping,
    input::mouse::AccumulatedMouseMotion,
    light::{
        atmosphere::ScatteringMedium, light_consts::lux, Atmosphere, AtmosphereEnvironmentMapLight,
        CascadeShadowConfigBuilder, SunDisk,
    },
    pbr::{AtmosphereSettings, ContactShadows, ScreenSpaceAmbientOcclusion},
    post_process::bloom::Bloom,
    prelude::*,
    render::view::screenshot::{save_to_disk, Screenshot},
    window::{CursorGrabMode, CursorOptions, PresentMode},
};
use serde::Deserialize;

#[derive(Deserialize, Clone)]
struct Shot {
    name: String,
    pos: [f32; 3],
    look: [f32; 3],
    fov_deg: f32,
}
#[derive(Deserialize)]
struct Sun {
    azimuth_deg: f32,
    elevation_deg: f32,
}
#[derive(Deserialize)]
struct Evening {
    azimuth_deg: f32,
    elevation_deg: f32,
    shots: Vec<String>,
}
#[derive(Deserialize)]
struct Shots {
    sun: Sun,
    evening: Evening,
    shots: Vec<Shot>,
}
#[derive(Deserialize)]
struct Bld {
    ring: Vec<[f32; 2]>,
    height: f32,
}
#[derive(Deserialize)]
struct BlockPart {
    buildings: Vec<Bld>,
}
#[derive(Deserialize)]
struct BlockFile {
    block: BlockPart,
    context: Vec<BlockPart>,
}

/// Building footprints in Bevy's ground plane (x, z), for walking collision.
#[derive(Resource)]
struct Footprints(Vec<Vec<Vec2>>);

#[derive(Resource)]
struct ShotRun {
    shots: Vec<Shot>,
    index: usize,
    frames: u32,
    frame_ms: Vec<f32>,
    prefix: String,
}

#[derive(Resource)]
struct Evening_(bool);

#[derive(Component)]
struct Walker {
    yaw: f32,
    pitch: f32,
}

const ROOT: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/..");
const EYE: f32 = 1.85;
/// Frames to let TAA, the atmosphere and auto-everything settle before a shot.
const SETTLE: u32 = 40;

fn blender_to_bevy(p: [f32; 3]) -> Vec3 {
    Vec3::new(p[0], p[2], -p[1])
}

fn main() {
    let shots: Shots =
        serde_json::from_str(&std::fs::read_to_string(format!("{ROOT}/shots.json")).unwrap()).unwrap();
    let block: BlockFile =
        serde_json::from_str(&std::fs::read_to_string(format!("{ROOT}/assets/block.json")).unwrap()).unwrap();
    let mut prints = Vec::new();
    for part in std::iter::once(&block.block).chain(block.context.iter()) {
        for b in &part.buildings {
            if b.height > 0.5 {
                prints.push(b.ring.iter().map(|p| Vec2::new(p[0], -p[1])).collect());
            }
        }
    }
    let shot_mode = std::env::args().any(|a| a == "--shots");
    let evening = std::env::args().any(|a| a == "--evening");
    let sun = if evening {
        Sun { azimuth_deg: shots.evening.azimuth_deg, elevation_deg: shots.evening.elevation_deg }
    } else {
        Sun { azimuth_deg: shots.sun.azimuth_deg, elevation_deg: shots.sun.elevation_deg }
    };

    let mut app = App::new();
    app.insert_resource(ClearColor(Color::BLACK))
        .insert_resource(GlobalAmbientLight::NONE)
        .insert_resource(Footprints(prints))
        .insert_resource(Evening_(evening))
        .add_plugins(
            DefaultPlugins
                .set(AssetPlugin { file_path: format!("{ROOT}/assets"), ..default() })
                .set(WindowPlugin {
                    primary_window: Some(Window {
                        title: "Broadway & Wall — street block (Bevy)".into(),
                        resolution: (1280, 720).into(),
                        present_mode: PresentMode::AutoNoVsync,
                        ..default()
                    }),
                    ..default()
                }),
        )
        .add_systems(Startup, move |c: Commands, a: Res<AssetServer>, m: ResMut<Assets<ScatteringMedium>>| {
            setup(c, a, m, &sun, evening)
        })
        .add_systems(Update, light_lamps);
    if shot_mode {
        let list: Vec<Shot> = if evening {
            shots.shots.iter().filter(|s| shots.evening.shots.contains(&s.name)).cloned().collect()
        } else {
            shots.shots.clone()
        };
        let prefix = if evening { "bevy_evening_" } else { "bevy_" }.to_string();
        app.insert_resource(ShotRun { shots: list, index: 0, frames: 0, frame_ms: vec![], prefix })
            .add_systems(Update, run_shots);
    } else {
        app.add_systems(Update, (grab_cursor, walk));
    }
    app.run();
}

fn setup(
    mut commands: Commands,
    assets: Res<AssetServer>,
    mut media: ResMut<Assets<ScatteringMedium>>,
    sun: &Sun,
    evening: bool,
) {
    // the block, as Blender exported it
    commands.spawn(WorldAssetRoot(assets.load(GltfAssetLabel::Scene(0).from_asset("block.glb"))));

    // sun: azimuth clockwise from Blender's +y, elevation above the horizon
    let (az, el) = (sun.azimuth_deg.to_radians(), sun.elevation_deg.to_radians());
    let to_sun = blender_to_bevy([az.sin() * el.cos(), az.cos() * el.cos(), el.sin()]);
    commands.spawn((
        DirectionalLight {
            illuminance: lux::RAW_SUNLIGHT,
            shadow_maps_enabled: true,
            contact_shadows_enabled: true,
            ..default()
        },
        Transform::from_translation(to_sun).looking_at(Vec3::ZERO, Vec3::Y),
        SunDisk::EARTH,
        CascadeShadowConfigBuilder {
            num_cascades: 4,
            first_cascade_far_bound: 12.0,
            maximum_distance: 260.0,
            ..default()
        }
        .build(),
    ));
    commands.spawn(Atmosphere::earth(media.add(ScatteringMedium::earth(256, 256))));

    // the walker's eyes
    let start = Vec3::new(-24.0, EYE, 37.6);
    commands.spawn((
        Camera3d::default(),
        Hdr,
        Projection::Perspective(PerspectiveProjection { fov: vfov(72.0), near: 0.05, ..default() }),
        Transform::from_translation(start).looking_at(Vec3::new(4.0, 7.5, 26.0), Vec3::Y),
        AtmosphereSettings::default(),
        // half-strength sky fill: at full strength it lifts every shadow and flattens contrast
        AtmosphereEnvironmentMapLight { intensity: 0.5, ..default() },
        // exposure set so mean frame brightness sits beside Godot's (measured round 2:
        // Bevy 93 / 136 at ev 13 / 10, Godot 53 / 95); auto exposure overshot to 190
        Exposure { ev100: if evening { 10.8 } else { 13.4 } },
        ContactShadows::default(),
        Tonemapping::TonyMcMapface,
        Bloom::NATURAL,
        Msaa::Off,
        TemporalAntiAliasing::default(),
        ScreenSpaceAmbientOcclusion::default(),
        Walker { yaw: 0.0, pitch: 0.0 },
    ));
}

/// Reports when the block has arrived, and in the evening puts a warm light in every lamp head.
fn light_lamps(
    mut commands: Commands,
    named: Query<(Entity, &Name), Added<Name>>,
    evening: Res<Evening_>,
    time: Res<Time>,
    mut seen: Local<bool>,
) {
    for (e, name) in &named {
        if !name.as_str().starts_with("lamp") {
            continue;
        }
        if !*seen {
            *seen = true;
            println!("BEVY scene loaded in {:.0} ms", time.elapsed_secs() * 1000.0);
        }
        if evening.0 {
            commands.entity(e).with_child((
                PointLight {
                    color: Color::srgb(1.0, 0.78, 0.5),
                    intensity: 150_000.0,
                    range: 20.0,
                    shadow_maps_enabled: false,
                    ..default()
                },
                Transform::from_xyz(0.0, 5.5, 0.0),
            ));
        }
    }
}

/// Horizontal FOV (as shots.json gives it, like Blender's) to Bevy's vertical FOV at 16:9.
fn vfov(hfov_deg: f32) -> f32 {
    2.0 * ((hfov_deg.to_radians() / 2.0).tan() * 9.0 / 16.0).atan()
}

fn run_shots(
    mut commands: Commands,
    mut run: ResMut<ShotRun>,
    mut cam: Single<(&mut Transform, &mut Projection), With<Camera3d>>,
    time: Res<Time>,
    mut exit: MessageWriter<AppExit>,
) {
    if run.index >= run.shots.len() {
        let ms = &run.frame_ms;
        let avg = ms.iter().sum::<f32>() / ms.len().max(1) as f32;
        println!("BEVY frame time (software renderer, mean of {} frames): {:.1} ms", ms.len(), avg);
        exit.write(AppExit::Success);
        return;
    }
    let shot = run.shots[run.index].clone();
    if run.frames == 0 {
        let pos = blender_to_bevy(shot.pos);
        *cam.0 = Transform::from_translation(pos).looking_at(blender_to_bevy(shot.look), Vec3::Y);
        if let Projection::Perspective(p) = &mut *cam.1 {
            p.fov = vfov(shot.fov_deg);
        }
    }
    run.frames += 1;
    if run.frames % 5 == 0 {
        println!("BEVY progress shot {} frame {} dt {:.0} ms", run.index, run.frames, time.delta_secs() * 1000.0);
    }
    if run.frames > 10 {
        run.frame_ms.push(time.delta_secs() * 1000.0);
    }
    if run.frames == SETTLE {
        let path = format!("{ROOT}/shots/{}{}.png", run.prefix, shot.name);
        println!("BEVY shot {path}");
        commands.spawn(Screenshot::primary_window()).observe(save_to_disk(path));
    }
    if run.frames == SETTLE + 8 {
        run.index += 1;
        run.frames = 0;
    }
}

fn grab_cursor(
    mut cursor: Single<&mut CursorOptions>,
    mouse: Res<ButtonInput<MouseButton>>,
    keys: Res<ButtonInput<KeyCode>>,
) {
    if mouse.just_pressed(MouseButton::Left) {
        cursor.grab_mode = CursorGrabMode::Locked;
        cursor.visible = false;
    }
    if keys.just_pressed(KeyCode::Escape) {
        cursor.grab_mode = CursorGrabMode::None;
        cursor.visible = true;
    }
}

fn walk(
    mut q: Single<(&mut Transform, &mut Walker), With<Camera3d>>,
    keys: Res<ButtonInput<KeyCode>>,
    motion: Res<AccumulatedMouseMotion>,
    cursor: Single<&CursorOptions>,
    prints: Res<Footprints>,
    time: Res<Time>,
) {
    let (tf, w) = &mut *q;
    if w.yaw == 0.0 && w.pitch == 0.0 {
        let (y, p, _) = tf.rotation.to_euler(EulerRot::YXZ);
        w.yaw = y;
        w.pitch = p;
    }
    if cursor.grab_mode == CursorGrabMode::Locked {
        w.yaw -= motion.delta.x * 0.0025;
        w.pitch = (w.pitch - motion.delta.y * 0.0025).clamp(-1.4, 1.4);
    }
    tf.rotation = Quat::from_euler(EulerRot::YXZ, w.yaw, w.pitch, 0.0);
    let fwd = Vec3::new(-w.yaw.sin(), 0.0, -w.yaw.cos());
    let right = Vec3::new(fwd.z * -1.0, 0.0, fwd.x);
    let mut dir = Vec3::ZERO;
    if keys.pressed(KeyCode::KeyW) { dir += fwd; }
    if keys.pressed(KeyCode::KeyS) { dir -= fwd; }
    if keys.pressed(KeyCode::KeyD) { dir += right; }
    if keys.pressed(KeyCode::KeyA) { dir -= right; }
    let speed = if keys.pressed(KeyCode::ShiftLeft) { 6.0 } else { 1.6 };
    let step = dir.normalize_or_zero() * speed * time.delta_secs();
    // move each axis separately so walls slide rather than stick
    for d in [Vec3::new(step.x, 0.0, 0.0), Vec3::new(0.0, 0.0, step.z)] {
        let next = tf.translation + d;
        if !prints.0.iter().any(|r| inside(Vec2::new(next.x, next.z), r, 0.3)) {
            tf.translation = next;
        }
    }
    tf.translation.y = EYE;
    let _ = PI;
}

/// Point within `pad` metres of (or inside) a footprint polygon.
fn inside(p: Vec2, ring: &[Vec2], pad: f32) -> bool {
    let mut c = false;
    let n = ring.len();
    for i in 0..n {
        let (a, b) = (ring[i], ring[(i + n - 1) % n]);
        if (a.y > p.y) != (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y + 1e-9) + a.x {
            c = !c;
        }
        let ab = b - a;
        let t = ((p - a).dot(ab) / ab.length_squared().max(1e-9)).clamp(0.0, 1.0);
        if (a + ab * t - p).length() < pad {
            return true;
        }
    }
    c
}
