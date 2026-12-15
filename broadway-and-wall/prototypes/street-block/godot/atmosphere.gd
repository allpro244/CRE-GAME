# Light and atmosphere for the city: time of day, sky, sun and moon, fog and haze,
# night lighting (lit windows, street lamps), seasons and weather, and what each
# quality tier turns on. city.gd makes one in _lights_and_sky() and hands it the
# sun and the environment; the game drives it from its month and turn:
#
#   atmo.set_time_of_day(hours)        0..24, local solar time (17.5 = half past five)
#   atmo.set_season(month_or_name)     1..12, or "winter" | "spring" | "summer" | "autumn"
#   atmo.set_weather(kind)             "clear" | "fair" | "overcast" | "rain" | "snow" | "fog"
#   atmo.set_sky(d)                    the game's own month and weather, as the bridge sends it:
#                                      {month: 1..12, weather, precipitation 0..1, overcast 0..1,
#                                      snow 0..1 lying} (src/map/cityVisuals.ts cityVisualState)
#
# The game has months, not hours, so the hour is the viewer's: an afternoon by default,
# [ and ] step it by half an hour, --time=H sets it for pictures.
#
# NO NIGHT (owner, 2026-12-15: "absolutely no night time in this game whatsoever"):
# the hour is held to daylight, the sun at least MIN_SUN_EL above the horizon for the
# month, so morning and golden hour exist but dusk and night never come.
#   atmo.set_tier(t)                   0 low, 1 medium, 2 high (city.apply_tier calls it)
#   atmo.attach_world(world)           after world.gd has built (lamps, water)
#
# The sun follows the real sun path at New York's latitude for the month, so a
# winter afternoon is low and golden, a summer noon high and white.
#
# What each tier turns on (lighting only; city.gd's apply_tier does the rest):
#   0 low     sun shadows 2 splits to 500 m, glow (cheap, 4 mips), fog and haze,
#             lamp glow sprites (no real lights), no SSAO/SSIL/SSR/SDFGI, no probe
#   1 medium  + SSAO, 4 splits to 1000 m, 6 real lamp lights near the camera,
#             one reflection probe (city in the glass, updated when time/place move)
#   2 high    + SSR (glass and water reflect the city), SSIL, SDFGI, 16 real lamp
#             lights, shadows to 1600 m
#
# Shared with other shaders: global uniforms city_night (0..1), city_wet (0..1),
# city_snow (0..1) — a wall, ground or roof shader may read them with
# `global uniform float city_wet;`.
extends Node3D

const LAT := 40.7                 # New York
const LAMP_HEAD := 3.32           # the glTF lamp's lantern, metres above its base
const LAMP_CELL := 60.0
const MIN_SUN_EL := 6.0          # degrees: the lowest the sun may be (golden hour, never dusk)

var sun: DirectionalLight3D
var env: Environment
var sky_mat: ShaderMaterial
var world: Node3D
var tier := 2

var hours := 15.5
var month := 5
var weather := "fair"
var game_sky: Dictionary = {}     # set_sky(): continuous weather from the game, overrides the preset

# derived state
var sun_el := 30.0                # degrees
var night := 0.0                  # 0 day .. 1 night
var lamps_on := 0.0
var _wet := 0.0
var _snow := 0.0
var _cover := 0.35
var _haze := 1.0
var _sat := 1.0
var _probe_hours := -100.0
var _probe_at := Vector3(INF, 0, INF)

# lamps
var lamp_pos: PackedVector3Array = PackedVector3Array()
var lamp_grid: Dictionary = {}    # Vector2i -> PackedInt32Array
var halo_mat: ShaderMaterial
var pool_mat: ShaderMaterial
var lamp_nodes: Array = []
var lamp_glass: Array = []        # the glTF lantern's materials, made to glow
var lights: Array = []            # OmniLight3D pool, moved to the lamps nearest the camera
var light_t := 0.0
var probe: ReflectionProbe
var water_mats: Array = []
var rain: GPUParticles3D

# Elevation-keyed palette (degrees of sun elevation -> colours). Linear HDR-ish values.
const EL := [-18.0, -10.0, -5.0, -1.5, 2.0, 6.0, 12.0, 25.0, 60.0]
const ZENITH := [
	Color(0.010, 0.016, 0.04), Color(0.016, 0.03, 0.075), Color(0.04, 0.08, 0.2), Color(0.09, 0.16, 0.36),
	Color(0.14, 0.26, 0.52), Color(0.17, 0.33, 0.64), Color(0.18, 0.37, 0.72), Color(0.16, 0.36, 0.76), Color(0.12, 0.31, 0.74)]
const HORIZON := [
	Color(0.03, 0.025, 0.028), Color(0.06, 0.06, 0.1), Color(0.26, 0.24, 0.36), Color(0.85, 0.48, 0.3),
	Color(1.0, 0.6, 0.34), Color(0.98, 0.74, 0.52), Color(0.86, 0.8, 0.76), Color(0.72, 0.8, 0.9), Color(0.66, 0.78, 0.92)]
const GLOW := [
	Color(0.0, 0.0, 0.0), Color(0.05, 0.03, 0.05), Color(0.45, 0.2, 0.12), Color(1.0, 0.42, 0.16),
	Color(1.0, 0.5, 0.2), Color(1.0, 0.62, 0.3), Color(1.0, 0.75, 0.5), Color(0.9, 0.85, 0.75), Color(0.8, 0.82, 0.85)]
const SUNCOL := [
	Color(1.0, 0.4, 0.2), Color(1.0, 0.4, 0.2), Color(1.0, 0.42, 0.2), Color(1.0, 0.45, 0.2),
	Color(1.0, 0.55, 0.28), Color(1.0, 0.7, 0.45), Color(1.0, 0.83, 0.66), Color(1.0, 0.93, 0.84), Color(1.0, 0.97, 0.93)]


static func _pal(tab: Array, el: float) -> Color:
	if el <= EL[0]:
		return tab[0]
	for i in range(1, EL.size()):
		if el <= EL[i]:
			var u: float = (el - EL[i - 1]) / (EL[i] - EL[i - 1])
			return (tab[i - 1] as Color).lerp(tab[i], smoothstep(0.0, 1.0, u))
	return tab[tab.size() - 1]


# ------------------------------------------------------------------ set-up

func setup(p_sun: DirectionalLight3D, p_env: Environment) -> void:
	sun = p_sun
	env = p_env
	if not Engine.has_meta("city_globals"):
		Engine.set_meta("city_globals", true)
		for gname in ["city_night", "city_wet", "city_snow"]:
			RenderingServer.global_shader_parameter_add(gname, RenderingServer.GLOBAL_VAR_TYPE_FLOAT, 0.0)
	sky_mat = ShaderMaterial.new()
	sky_mat.shader = load("res://sky.gdshader")
	var sky := Sky.new()
	sky.sky_material = sky_mat
	sky.process_mode = Sky.PROCESS_MODE_INCREMENTAL
	sky.radiance_size = Sky.RADIANCE_SIZE_128
	env.background_mode = Environment.BG_SKY
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_AGX
	env.tonemap_white = 12.0
	env.fog_enabled = true
	env.fog_mode = Environment.FOG_MODE_EXPONENTIAL
	env.fog_sky_affect = 0.0
	env.fog_height = 30.0
	env.fog_height_density = 0.0
	env.glow_enabled = true
	env.glow_blend_mode = Environment.GLOW_BLEND_MODE_SOFTLIGHT
	env.glow_hdr_threshold = 1.0
	env.glow_hdr_scale = 2.0
	env.adjustment_enabled = true
	env.ssao_radius = 2.0
	env.ssao_intensity = 2.2
	env.ssao_power = 1.6
	env.ssao_detail = 0.6
	env.ssao_horizon = 0.06
	env.ssao_light_affect = 0.15
	env.ssil_radius = 6.0
	env.ssil_intensity = 0.8
	env.ssr_max_steps = 64
	env.ssr_fade_in = 0.1
	env.ssr_fade_out = 2.0
	env.ssr_depth_tolerance = 0.5
	env.sdfgi_use_occlusion = true
	env.sdfgi_cascades = 6
	env.sdfgi_min_cell_size = 0.4
	env.sdfgi_energy = 0.8
	sun.shadow_enabled = true
	sun.shadow_blur = 1.2
	sun.shadow_normal_bias = 1.4
	sun.directional_shadow_blend_splits = true
	_make_lamp_materials()
	_make_lights()
	for a in OS.get_cmdline_user_args():
		var kv := a.split("=")
		if kv.size() < 2: continue
		match kv[0]:
			"--time": hours = float(kv[1])
			"--month": month = int(kv[1])
			"--weather": weather = kv[1]
	_update()


func attach_world(w: Node3D) -> void:
	if w == world or w == null:
		return
	world = w
	# the mainland lies where the old renderer put it: by the city's seed (src/map/real/sky.ts)
	var C = get_parent().get("C")
	var seed := 1.0
	if typeof(C) == TYPE_DICTIONARY and C.has("source"):
		seed = float(C["source"].get("seed", 1))
	sky_mat.set_shader_parameter("shore_az", fposmod(seed * 2.399963, TAU))
	sky_mat.set_shader_parameter("shore_seed", fposmod(seed, 97.0))
	_build_lamps()
	_take_water()
	_update()


# ------------------------------------------------------------------ the game's controls

func set_time_of_day(h: float) -> void:
	hours = fposmod(h, 24.0)
	_update()


# The hours the sun is at least MIN_SUN_EL up this month (solar time, symmetric about noon).
func _day_window() -> Vector2:
	var doy := (month - 1) * 30.4 + 15.0
	var dec := deg_to_rad(23.44 * sin(TAU * (284.0 + doy) / 365.0))
	var lat := deg_to_rad(LAT)
	var c := (sin(deg_to_rad(MIN_SUN_EL)) - sin(lat) * sin(dec)) / (cos(lat) * cos(dec))
	var half := rad_to_deg(acos(clampf(c, -1.0, 1.0))) / 15.0
	return Vector2(12.0 - half, 12.0 + half)


func set_season(s) -> void:
	if typeof(s) == TYPE_STRING:
		month = {"winter": 1, "spring": 4, "summer": 7, "autumn": 10, "fall": 10}.get(str(s).to_lower(), month)
	else:
		month = clampi(int(s), 1, 12)
	_update()


func set_weather(kind: String) -> void:
	weather = kind
	_update()


func set_sky(d: Dictionary) -> void:
	game_sky = d
	month = clampi(int(d.get("month", month)), 1, 12)
	weather = str(d.get("weather", weather))
	_update()


func _unhandled_input(e: InputEvent) -> void:
	if e is InputEventKey and e.pressed and not e.echo:
		if e.keycode == KEY_BRACKETRIGHT:
			set_time_of_day(hours + 0.5)
		elif e.keycode == KEY_BRACKETLEFT:
			set_time_of_day(hours - 0.5)


func set_tier(t: int) -> void:
	tier = t
	var vp := get_viewport()
	env.ssao_enabled = t >= 1
	env.ssil_enabled = t == 2
	env.ssr_enabled = t == 2
	env.sdfgi_enabled = t == 2
	env.glow_enabled = true
	for i in 7:
		env.set_glow_level(i, [0.0, 0.5, 0.8, 1.0, 0.6, 0.3, 0.0][i] if (t >= 1 or i < 5) else 0.0)
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS if t == 0 else DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS
	sun.directional_shadow_split_1 = 0.06
	sun.directional_shadow_split_2 = 0.18
	sun.directional_shadow_split_3 = 0.45
	sun.shadow_blur = [0.8, 1.2, 1.5][t]
	# soft contact-hardening sun shadows (PCSS) only on high
	sun.light_angular_distance = 0.5 if t == 2 else 0.0
	if vp:
		vp.positional_shadow_atlas_size = 0
	for i in lights.size():
		lights[i].visible = false
	_probe_hours = -100.0
	if probe:
		probe.visible = t >= 1
	_update()


# ------------------------------------------------------------------ sun path and the look of the hour

func _solar() -> Vector2:
	# (elevation, azimuth from north towards east), degrees
	var doy := (month - 1) * 30.4 + 15.0
	var dec := deg_to_rad(23.44 * sin(TAU * (284.0 + doy) / 365.0))
	var ha := deg_to_rad(15.0 * (hours - 12.0))
	var lat := deg_to_rad(LAT)
	var el := asin(sin(lat) * sin(dec) + cos(lat) * cos(dec) * cos(ha))
	var az := atan2(sin(ha), cos(ha) * sin(lat) - tan(dec) * cos(lat)) + PI
	return Vector2(rad_to_deg(el), rad_to_deg(az))


static func _dir(el_deg: float, az_deg: float) -> Vector3:
	var el := deg_to_rad(el_deg)
	var az := deg_to_rad(az_deg)
	# x east, y up, -z north
	return Vector3(sin(az) * cos(el), sin(el), -cos(az) * cos(el))


func _update() -> void:
	if sun == null:
		return
	var win := _day_window()
	hours = clampf(hours, win.x, win.y)
	var s := _solar()
	sun_el = s.x
	var sd := _dir(sun_el, s.y)
	var el := sun_el

	# weather
	_cover = {"clear": 0.12, "fair": 0.38, "overcast": 0.92, "rain": 0.97, "snow": 0.9, "fog": 0.75}.get(weather, 0.38)
	var dull := smoothstep(0.55, 0.95, _cover)          # how much the cloud flattens the light
	_haze = {"clear": 0.6, "fair": 1.0, "overcast": 1.8, "rain": 3.5, "snow": 4.5, "fog": 14.0}.get(weather, 1.0)
	_wet = 1.0 if weather == "rain" else 0.0
	_snow = 1.0 if weather == "snow" else (0.25 if month in [1, 2, 12] else 0.0)
	if not game_sky.is_empty():
		# the game's weather is continuous: cloud from its overcast, haze from what is falling
		var oc := clampf(float(game_sky.get("overcast", 0.0)), 0.0, 1.0)
		var pr := clampf(float(game_sky.get("precipitation", 0.0)), 0.0, 1.0)
		_cover = clampf(0.15 + oc * 1.15, 0.0, 0.98)
		dull = smoothstep(0.55, 0.95, _cover)
		_haze = 0.8 + oc * 1.2 + pr * (5.0 if weather == "snow" else 3.0)
		_wet = (0.5 + pr * 0.5) if weather == "rain" else 0.0
		_snow = clampf(float(game_sky.get("snow", 0.0)), 0.0, 1.0)
	var winter := 1.0 if month in [12, 1, 2] else (0.4 if month in [3, 11] else 0.0)
	var summer := 1.0 if month in [6, 7, 8] else (0.4 if month in [5, 9] else 0.0)

	night = 1.0 - smoothstep(-8.0, 1.0, el)
	lamps_on = 1.0 - smoothstep(-1.0, 6.0, el + dull * 6.0)
	var windows := clampf(1.0 - smoothstep(-7.0, 4.0, el + dull * 5.0), 0.0, 1.0)

	# sky
	var zen := _pal(ZENITH, el)
	var hor := _pal(HORIZON, el)
	var glow := _pal(GLOW, el)
	var grey := Color(0.5, 0.53, 0.58) * clampf(smoothstep(-10.0, 15.0, el) * 1.1 + 0.03, 0.0, 1.0)
	zen = zen.lerp(grey * 0.85, dull * 0.8)
	hor = hor.lerp(grey, dull * 0.75)
	glow = glow * (1.0 - dull * 0.85)
	# the city's own glow on the night haze (sodium and LED light pollution)
	hor += Color(0.075, 0.05, 0.032) * night * (1.0 + dull * 1.5)
	sky_mat.set_shader_parameter("zenith_col", zen)
	sky_mat.set_shader_parameter("horizon_col", hor)
	sky_mat.set_shader_parameter("glow_col", glow)
	sky_mat.set_shader_parameter("glow_amt", lerpf(0.25, 1.0, 1.0 - smoothstep(4.0, 30.0, el)) * (1.0 - night * 0.8))
	sky_mat.set_shader_parameter("ground_col", hor * 0.55)
	sky_mat.set_shader_parameter("sun_col", _pal(SUNCOL, el))
	sky_mat.set_shader_parameter("sun_dir", sd)
	var md := Vector3(-sd.x, 0.0, -sd.z).normalized() * 0.75 + Vector3(0, 0.66, 0)
	sky_mat.set_shader_parameter("moon_dir", md.normalized())
	sky_mat.set_shader_parameter("night", night)
	sky_mat.set_shader_parameter("cover", _cover)
	sky_mat.set_shader_parameter("cloud_dark", 1.0 if weather == "rain" else 0.0)
	var lit := _pal(SUNCOL, el).lerp(Color(1, 1, 1), 0.35) * (0.25 + 0.95 * smoothstep(-6.0, 6.0, el))
	lit += Color(0.07, 0.05, 0.035) * night
	sky_mat.set_shader_parameter("cloud_lit", lit * (1.0 - dull * 0.35))
	# the far shore: lit land by day, a dark silhouette at dusk, the towns' lights at night
	var land := Color(0.30, 0.34, 0.30).lerp(Color(0.38, 0.33, 0.27), winter) * smoothstep(-6.0, 12.0, el) * 0.8
	land = land.lerp(Color(0.6, 0.62, 0.66), _snow * 0.7)
	land += zen * 0.35
	sky_mat.set_shader_parameter("shore_col", land * (1.0 - dull * 0.3))
	sky_mat.set_shader_parameter("shore_lights", windows)
	sky_mat.set_shader_parameter("cloud_shade", (hor.lerp(zen, 0.4) * 0.75).lerp(grey * 0.7, dull))

	# sun by day, the moon by night: one directional light
	if el > -3.0:
		var e := maxf(el, 2.5)
		sun.look_at_from_position(Vector3.ZERO, -_dir(e, s.y), Vector3.UP if absf(e) < 89.0 else Vector3.FORWARD)
		sun.light_color = _pal(SUNCOL, el)
		# peak ~1.8: with AgX and exposure 1 a lit brick wall sits mid-curve and keeps its colour
		var energy := 1.6 * smoothstep(-3.0, 3.0, el) * lerpf(0.8, 1.0, smoothstep(3.0, 25.0, el))
		sun.light_energy = energy * (1.0 - dull * 0.82)
		sun.shadow_opacity = 1.0 - dull * 0.7
	else:
		sun.look_at_from_position(Vector3.ZERO, -md.normalized(), Vector3.UP)
		sun.light_color = Color(0.55, 0.66, 0.95)
		sun.light_energy = 0.3 * smoothstep(-3.0, -8.0, el) * (1.0 - dull * 0.8)
		sun.shadow_opacity = 0.7

	# ambient: the sky gives it by day. Near sunset the shade is lit by the blue zenith,
	# not the orange horizon, so shadows go cool while sunlit walls go gold. At night a
	# little moonlit sky and the city's own warm bounce keep the streets readable.
	var low_sun := smoothstep(-4.0, 3.0, el) * (1.0 - smoothstep(10.0, 24.0, el))
	var night_amb := Color(0.045, 0.05, 0.075).lerp(Color(0.07, 0.055, 0.045), 0.35)
	# blue hour (sun 4-10 degrees down) keeps a bright blue sky; deep night starts after
	var deep := 1.0 - smoothstep(-14.0, -6.0, el)
	# the whole dome lights the shade, not the deep zenith alone: half horizon, so shade is blue-grey, not ink
	env.ambient_light_color = zen.lerp(hor, 0.5).lerp(night_amb, deep)
	env.ambient_light_sky_contribution = clampf(0.55 - 0.3 * low_sun - 0.5 * deep, 0.0, 1.0)
	env.ambient_light_energy = lerpf(0.95, 1.0, night) * (1.0 + dull * 0.4)

	# haze and fog: aerial perspective makes distance read as distance
	# fog takes the horizon's hue but not its full strength, so a sunset hazes rather than drowns
	var fog_col := hor.lerp(zen, 0.3).lerp(Color(hor.get_luminance(), hor.get_luminance(), hor.get_luminance()), 0.35) * 0.85
	# under cloud the haze is lit by a grey sky, not the sun: darker, so the street keeps its contrast
	env.fog_light_color = fog_col * (1.0 - dull * 0.35)
	env.fog_light_energy = 1.0
	# 0.00012/m: extinction 3.9/visibility, a fair day's ~30 km
	env.fog_density = 0.00012 * _haze * (1.0 + 0.4 * smoothstep(-2.0, 8.0, el) * (1.0 - smoothstep(8.0, 25.0, el))) * (1.0 + night * 0.3)
	env.fog_aerial_perspective = 0.3 if night < 0.5 else 0.15
	env.fog_sun_scatter = 0.35 * (1.0 - smoothstep(5.0, 35.0, el)) * (1.0 - dull) * (1.0 - night)
	env.fog_height = 25.0
	env.fog_height_density = 0.0012 * _haze if weather in ["fog", "rain", "snow"] else 0.0008 * (1.0 + night)

	# exposure and grading: night is kept dark but readable; golden hour warm and rich
	# the eye opens up as the light falls: a little more exposure at low sun and dusk
	env.tonemap_exposure = (lerpf(1.0, 1.35, night) + 0.25 * low_sun + 0.6 * (night - deep) * (1.0 - deep)) * (1.0 + dull * 0.2)
	var golden := smoothstep(-2.0, 4.0, el) * (1.0 - smoothstep(10.0, 22.0, el))
	_sat = 1.06 + golden * 0.08 - dull * 0.18 - winter * 0.06 + summer * 0.04 - night * 0.05
	env.adjustment_saturation = _sat
	env.adjustment_contrast = 1.05 + golden * 0.04 - dull * 0.05
	env.adjustment_brightness = 1.0
	env.glow_intensity = lerpf(0.35, 0.9, night)
	env.glow_bloom = lerpf(0.02, 0.06, night)

	# night lighting: windows, lamps
	if world and world.has_method("set_night"):
		world.set_night(windows)
	RenderingServer.global_shader_parameter_set("city_night", windows)
	RenderingServer.global_shader_parameter_set("city_wet", _wet)
	RenderingServer.global_shader_parameter_set("city_snow", _snow)
	_dev_off()
	_lamps_update()
	for m in water_mats:
		m.set_shader_parameter("chop", 0.9 if weather == "rain" else (0.35 if weather == "fog" else 0.55))
		m.set_shader_parameter("rough", 0.12 if weather == "rain" else 0.035)
	if rain:
		_rain_kind(weather == "snow")
		rain.emitting = weather in ["rain", "snow"] and tier >= 1
		rain.visible = rain.emitting
	if probe and absf(hours - _probe_hours) > 0.25:
		_refresh_probe()


# For tuning pictures: --atmo-off=fog,glow,adjust,ssao,ssil,sdfgi,ssr turns effects off.
func _dev_off() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--atmo-off="):
			for k in a.split("=")[1].split(","):
				env.set(k + "_enabled", false)


# ------------------------------------------------------------------ street lamps at night

const HALO_SHADER := """
shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_disabled, shadows_disabled, fog_disabled;
uniform vec3 col : source_color = vec3(1.0, 0.78, 0.5);
uniform float amt = 1.0;
varying float far;
void vertex() {
	MODELVIEW_MATRIX = VIEW_MATRIX * mat4(INV_VIEW_MATRIX[0], INV_VIEW_MATRIX[1], INV_VIEW_MATRIX[2], MODEL_MATRIX[3]);
	float d = length((MODELVIEW_MATRIX * vec4(0.0, 0.0, 0.0, 1.0)).xyz);
	far = smoothstep(80.0, 1200.0, d);
	VERTEX *= max(1.0, d * 0.0045);
	MODELVIEW_NORMAL_MATRIX = mat3(MODELVIEW_MATRIX);
}
void fragment() {
	float r = length(UV - 0.5) * 2.0;
	float a = exp(-r * r * 7.0) * 0.9 + smoothstep(0.22, 0.0, r) * 2.5;
	// far lamps through the haze: a little dimmer and warmer
	ALBEDO = col * a * amt * mix(1.0, 0.7, far);
}
"""

const POOL_SHADER := """
shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_disabled, shadows_disabled, fog_disabled;
uniform vec3 col : source_color = vec3(1.0, 0.78, 0.5);
uniform float amt = 1.0;
void fragment() {
	float r = length(UV - 0.5) * 2.0;
	float a = pow(max(1.0 - r, 0.0), 2.4);
	ALBEDO = col * a * amt * 0.3;
}
"""


func _make_lamp_materials() -> void:
	halo_mat = ShaderMaterial.new()
	halo_mat.shader = Shader.new()
	halo_mat.shader.code = HALO_SHADER
	pool_mat = ShaderMaterial.new()
	pool_mat.shader = Shader.new()
	pool_mat.shader.code = POOL_SHADER


func _make_lights() -> void:
	for i in 16:
		var l := OmniLight3D.new()
		# a kerb lamp lights a pool ~10 m across and spills to ~20 m
		l.omni_range = 20.0
		l.omni_attenuation = 1.1
		l.light_energy = 7.0
		l.light_color = Color(1.0, 0.78, 0.52)
		l.shadow_enabled = false
		l.light_specular = 0.4
		l.visible = false
		add_child(l)
		lights.append(l)


func _build_lamps() -> void:
	for n in lamp_nodes:
		n.queue_free()
	lamp_nodes = []
	lamp_pos = PackedVector3Array()
	lamp_grid = {}
	var xf: Dictionary = world.get("prop_xf").get("lamp", {}) if world.get("prop_xf") != null else {}
	var halo_q := QuadMesh.new()
	halo_q.size = Vector2(1.1, 1.1)
	var pool_q := PlaneMesh.new()
	pool_q.size = Vector2(15.0, 15.0)
	for cell in xf:
		var xs: Array = xf[cell]
		if xs.is_empty():
			continue
		var c := Vector3.ZERO
		for x in xs: c += x.origin
		c /= xs.size()
		var mh := MultiMesh.new()
		mh.transform_format = MultiMesh.TRANSFORM_3D
		mh.mesh = halo_q
		mh.instance_count = xs.size()
		var mp := MultiMesh.new()
		mp.transform_format = MultiMesh.TRANSFORM_3D
		mp.mesh = pool_q
		mp.instance_count = xs.size()
		for i in xs.size():
			var o: Vector3 = (xs[i] as Transform3D).origin
			var head := o + Vector3(0, LAMP_HEAD, 0)
			mh.set_instance_transform(i, Transform3D(Basis(), head - c))
			mp.set_instance_transform(i, Transform3D(Basis(), o + Vector3(0, 0.06, 0) - c))
			var k := lamp_pos.size()
			lamp_pos.append(head)
			var g := Vector2i(floori(head.x / LAMP_CELL), floori(head.z / LAMP_CELL))
			if not lamp_grid.has(g):
				lamp_grid[g] = PackedInt32Array()
			lamp_grid[g].append(k)
		for pair in [[mh, halo_mat, 2600.0], [mp, pool_mat, 420.0]]:
			var mmi := MultiMeshInstance3D.new()
			mmi.multimesh = pair[0]
			mmi.material_override = pair[1]
			mmi.position = c
			mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			mmi.visibility_range_end = pair[2]
			mmi.visible = false
			add_child(mmi)
			lamp_nodes.append(mmi)
	# the lantern's own glass and bulb glow too (shared materials of the glTF prop)
	lamp_glass = []
	var meshes: Array = world.get("prop_meshes").get("lamp", []) if world.get("prop_meshes") != null else []
	for part in meshes:
		var m: Mesh = part[0]
		for si in m.get_surface_count():
			var mat := m.surface_get_material(si)
			if mat is StandardMaterial3D and (mat.resource_name.contains("glass") or mat.resource_name.contains("bulb")):
				lamp_glass.append(mat)


func _lamps_update() -> void:
	var on := lamps_on > 0.02
	var col := Color(1.0, 0.76, 0.48)
	for n in lamp_nodes:
		n.visible = on
	halo_mat.set_shader_parameter("amt", lamps_on * 1.4)
	halo_mat.set_shader_parameter("col", col)
	pool_mat.set_shader_parameter("amt", lamps_on * (1.0 + _wet * 0.8))
	pool_mat.set_shader_parameter("col", col)
	for mat in lamp_glass:
		mat.emission_enabled = on
		mat.emission = col
		mat.emission_energy_multiplier = 3.0 * lamps_on
	if not on:
		for l in lights:
			l.visible = false


func _process(delta: float) -> void:
	light_t -= delta
	if light_t > 0.0:
		return
	light_t = 0.25
	var cam := get_viewport().get_camera_3d()
	if cam == null:
		return
	# real lights on the lamps nearest the camera (tier 1: 6, tier 2: 16)
	var n_l: int = [0, 6, 8][tier]
	if lamps_on > 0.02 and n_l > 0 and not lamp_pos.is_empty() and cam.global_position.y < 260.0:
		var p := cam.global_position
		var fwd := -cam.global_transform.basis.z
		var at := p + fwd * clampf(p.y * 1.2, 10.0, 120.0)
		var g := Vector2i(floori(at.x / LAMP_CELL), floori(at.z / LAMP_CELL))
		var cand: Array = []
		for dx in range(-2, 3):
			for dz in range(-2, 3):
				for k in lamp_grid.get(g + Vector2i(dx, dz), PackedInt32Array()):
					cand.append([lamp_pos[k].distance_squared_to(at), k])
		cand.sort_custom(func(a, b): return a[0] < b[0])
		for i in lights.size():
			var l: OmniLight3D = lights[i]
			if i < n_l and i < cand.size():
				l.position = lamp_pos[cand[i][1]] - Vector3(0, 0.25, 0)
				l.light_energy = 7.0 * lamps_on
				l.visible = true
			else:
				l.visible = false
	else:
		for l in lights:
			l.visible = false
	if probe and tier >= 1:
		var f := Vector3(cam.global_position.x, 0, cam.global_position.z)
		if f.distance_to(_probe_at) > 350.0:
			_refresh_probe()


# ------------------------------------------------------------------ reflections and water

func _refresh_probe() -> void:
	if probe == null or tier == 0:
		return
	var cam := get_viewport().get_camera_3d() if is_inside_tree() else null
	var c := Vector3.ZERO if cam == null else Vector3(cam.global_position.x, 0, cam.global_position.z)
	_probe_at = c
	_probe_hours = hours
	probe.global_position = c + Vector3(0, 70, 0)
	# moving the probe re-renders it once (UPDATE_ONCE)
	probe.update_mode = ReflectionProbe.UPDATE_ONCE


func _take_water() -> void:
	water_mats = []
	if world == null:
		return
	if world.has_method("water_materials"):
		water_mats = world.water_materials()
	if probe == null:
		probe = ReflectionProbe.new()
		probe.size = Vector3(2400, 500, 2400)
		probe.max_distance = 2500.0
		probe.box_projection = false
		probe.interior = false
		probe.enable_shadows = false
		probe.intensity = 0.9
		probe.ambient_mode = ReflectionProbe.AMBIENT_DISABLED
		probe.mesh_lod_threshold = 8.0
		probe.update_mode = ReflectionProbe.UPDATE_ONCE
		probe.cull_mask = 1
		add_child(probe)
		probe.visible = tier >= 1
	_refresh_probe()
	_make_rain()


func _make_rain() -> void:
	if rain:
		return
	rain = GPUParticles3D.new()
	var pm := ParticleProcessMaterial.new()
	pm.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	pm.emission_box_extents = Vector3(40, 1, 40)
	pm.direction = Vector3(0.1, -1, 0.05)
	pm.spread = 3.0
	pm.initial_velocity_min = 22.0
	pm.initial_velocity_max = 28.0
	pm.gravity = Vector3(0, -9.8, 0)
	rain.process_material = pm
	var q := QuadMesh.new()
	q.size = Vector2(0.02, 0.7)
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.albedo_color = Color(0.8, 0.85, 0.95, 0.35)
	m.billboard_mode = BaseMaterial3D.BILLBOARD_FIXED_Y
	q.material = m
	rain.draw_pass_1 = q
	rain.amount = 6000
	rain.lifetime = 2.0
	rain.local_coords = false
	rain.visibility_aabb = AABB(Vector3(-50, -60, -50), Vector3(100, 80, 100))
	rain.emitting = false
	rain.visible = false
	add_child(rain)


# Rain falls in fast streaks; snow drifts down in slow flakes.
var _rain_is_snow := false
func _rain_kind(snow: bool) -> void:
	if rain == null or snow == _rain_is_snow:
		return
	_rain_is_snow = snow
	var pm: ParticleProcessMaterial = rain.process_material
	var q: QuadMesh = rain.draw_pass_1
	var m: StandardMaterial3D = q.material
	if snow:
		pm.initial_velocity_min = 1.0
		pm.initial_velocity_max = 2.0
		pm.gravity = Vector3(0.15, -0.12, 0.1)   # flakes fall at ~1-1.5 m/s, not accelerating
		pm.spread = 25.0
		pm.turbulence_enabled = true
		pm.turbulence_noise_strength = 0.6
		q.size = Vector2(0.09, 0.09)
		m.albedo_color = Color(0.95, 0.96, 1.0, 0.85)
		m.billboard_mode = BaseMaterial3D.BILLBOARD_ENABLED
		m.albedo_texture = _flake_tex()
		rain.lifetime = 14.0
		rain.amount = 16000
		pm.emission_box_extents = Vector3(16, 10, 16)   # ~1 flake per m3 round the camera
	else:
		pm.initial_velocity_min = 22.0
		pm.initial_velocity_max = 28.0
		pm.gravity = Vector3(0, -9.8, 0)
		pm.spread = 3.0
		pm.turbulence_enabled = false
		q.size = Vector2(0.02, 0.7)
		m.albedo_color = Color(0.8, 0.85, 0.95, 0.35)
		m.billboard_mode = BaseMaterial3D.BILLBOARD_FIXED_Y
		m.albedo_texture = null
		rain.lifetime = 2.0
		rain.amount = 6000
		pm.emission_box_extents = Vector3(25, 1, 25)
	# start full, not with the first drops still 25 m up
	rain.preprocess = rain.lifetime
	rain.restart()


static func _flake_tex() -> Texture2D:
	var g := Gradient.new()
	g.set_color(0, Color(1, 1, 1, 1))
	g.set_color(1, Color(1, 1, 1, 0))
	var t := GradientTexture2D.new()
	t.gradient = g
	t.fill = GradientTexture2D.FILL_RADIAL
	t.fill_from = Vector2(0.5, 0.5)
	t.fill_to = Vector2(0.5, 0.0)
	t.width = 32
	t.height = 32
	return t


func _physics_process(_d: float) -> void:
	if rain and rain.emitting:
		var cam := get_viewport().get_camera_3d()
		if cam:
			rain.global_position = cam.global_position + Vector3(0, 4.0 if _rain_is_snow else 25.0, 0)
