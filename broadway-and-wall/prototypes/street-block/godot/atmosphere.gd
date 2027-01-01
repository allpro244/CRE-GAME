# Light and atmosphere for the city: the daylight hour, sky, sun, fog and haze, the far
# shore, seasons and weather, and what each
# quality tier turns on. city.gd makes one in _lights_and_sky() and hands it the
# sun and the environment; the game drives it from its month and turn:
#
#   atmo.set_time_of_day(hours)        the game's clock, 07:00..19:00 (17.5 = half past five)
#   atmo.set_season(month_or_name)     1..12, or "winter" | "spring" | "summer" | "autumn"
#   atmo.set_weather(kind)             "clear" | "fair" | "overcast" | "rain" | "snow" | "fog"
#   atmo.set_sky(d)                    the game's own month and weather, as the bridge sends it:
#                                      {month: 1..12, weather, precipitation 0..1, overcast 0..1,
#                                      snow 0..1 lying} (src/map/cityVisuals.ts cityVisualState)
#
# The game has months, not hours, so the hour is the viewer's: an afternoon by default,
# [ and ] step it by half an hour, --time=H sets it for pictures.
#
# THE DAY CLOCK: the playable day runs 07:00 to 19:00 every month, and that span is laid over
# the month's daylight window (the hours the sun is at least MIN_SUN_EL up): 07:00 is the
# early-morning sun, 19:00 golden hour, never dark, in June and in December alike. Everything
# that follows (sun, sky, exposure, grade) is a smooth function of the sun's height, so moving
# the clock never pops.
#
# NO NIGHT (owner, 2026-12-15: "absolutely no night time in this game whatsoever"):
# the hour is held to daylight, the sun at least MIN_SUN_EL above the horizon for the
# month, so morning and golden hour exist but dusk and night never come.
#   atmo.set_tier(t)                   0 low, 1 medium, 2 high (city.apply_tier calls it)
#   atmo.attach_world(world)           after world.gd has built (water, the probe)
#
# The sun follows the real sun path at New York's latitude for the month, so a
# winter afternoon is low and golden, a summer noon high and white.
#
# What each tier turns on (lighting only; city.gd's apply_tier does the rest):
#   0 low     sun shadows 2 splits to 500 m, glow (cheap, 4 mips), fog and haze,
#             no SSAO/SSIL/SSR/SDFGI, no probe
#   1 medium  + SSAO, SSR (32 steps), 4 splits to 1000 m,
#             one reflection probe (city in the glass, updated when time/place move)
#   2 high    + SSR (glass and water reflect the city), SSIL, light modelled in the shade, soft (PCSS) sun
#             shadows, volumetric clouds, light shafts and bounded auto-exposure
#
# Shared with other shaders: global uniforms city_season (0 spring green, 0.25 summer,
# 0.6 autumn colour, 0.75 falling, 1 bare winter), city_wet (0..1),
# city_snow (0..1) — a wall, ground or roof shader may read them with
# `global uniform float city_wet;`.
extends Node3D

const LAT := 40.7                 # New York
const DAY_START := 7.0            # the game's playable day, clock hours
const DAY_END := 19.0
const MIN_SUN_EL := 4.0          # degrees: the lowest the sun may be (golden hour, never dusk)

var sun: DirectionalLight3D
var env: Environment
var sky_mat: ShaderMaterial
var world: Node3D
var tier := 2
var software_renderer := false
var probes_enabled := true

var hours := 16.5                 # late enough for the sun to rake the blocks: long shadows, pale gold light
var month := 5
var weather := "fair"
var game_sky: Dictionary = {}     # set_sky(): continuous weather from the game, overrides the preset

# derived state
var sun_el := 30.0                # degrees
var _wet := 0.0
var _snow := 0.0
var _cover := 0.35
var _haze := 1.0
var view_dist := 0.0            # the map camera's distance (city.gd); 0 at street level and walking
var _eye_off := 0.0             # the same, but 1.6 times the eye's height where it looks along a street from just above it
var _fog_street: Array = []     # the weather's haze as seen from the street: begin, end, density, height density
var _sat := 1.0
var _captured_revision := -1
var _probe_refresh_ms := 0
var _probe_hours := -100.0
var _probe_at := Vector3(INF, 0, INF)

var probe: ReflectionProbe
var hold_reflection := false    # the benchmark: no new captures, to time what they cost (bench.gd)
# wet streets: a small box-projected probe at eye height that follows the camera, so wet
# asphalt and puddles mirror the facades, lamps and people around them, not the sky
var street_probe: ReflectionProbe
var _sprobe_at := Vector3(INF, 0, INF)
var clouds: Decal               # cloud shadows drifting over the city
var _cloud_noise: FastNoiseLite
var _cloud_drift := Vector2.ZERO
var water_mats: Array = []
var leaf_mats: Array = []          # the tree prop's leaves: tinted by the season
var leaf_nodes: Array = []         # [multimesh, leafy mesh, bare mesh]: the bare one when out of leaf
var rain: GPUParticles3D

# Elevation-keyed palette (degrees of sun elevation -> colours). Linear HDR-ish values.
const EL := [2.0, 6.0, 12.0, 25.0, 60.0]
const ZENITH := [
	Color(0.14, 0.26, 0.52), Color(0.17, 0.33, 0.64), Color(0.13, 0.27, 0.56), Color(0.11, 0.25, 0.56), Color(0.1, 0.24, 0.55)]
const HORIZON := [
	Color(0.86, 0.78, 0.72), Color(0.82, 0.8, 0.8), Color(0.86, 0.8, 0.76), Color(0.72, 0.8, 0.9), Color(0.66, 0.78, 0.92)]
const GLOW := [
	Color(1.0, 0.5, 0.2), Color(1.0, 0.62, 0.3), Color(1.0, 0.75, 0.5), Color(0.9, 0.85, 0.75), Color(0.8, 0.82, 0.85)]
const SUN_CLEAR := 2.3             # the sun's light on a clear day; 1.6 under cloud and at the day's ends
const SUN_CLEAR_TOP := 3.0         # ... where the shade has lights of its own (_shade)
const SUNCOL := [
	Color(1.0, 0.48, 0.2), Color(1.0, 0.55, 0.26), Color(1.0, 0.66, 0.4), Color(1.0, 0.92, 0.82), Color(1.0, 0.95, 0.89)]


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
	# On llvmpipe a populated city probe turns the whole harbor black.
	# Keep the procedural sky and SSR there. Hardware retains both probes.
	var adapter := RenderingServer.get_video_adapter_name().to_lower()
	software_renderer = adapter.contains("llvmpipe") or adapter.contains("lavapipe") or adapter.contains("swiftshader")
	# (--reflection-probes: have them there too, for pictures. They carry the shade's light as well: atmosphere.gd _update)
	probes_enabled = (not software_renderer or OS.get_cmdline_user_args().has("--reflection-probes")) and not OS.get_cmdline_user_args().has("--no-reflection-probes")
	PhotoLook.from_args()
	PhotoLook.apply()
	sun = p_sun
	env = p_env
	# the shared globals, guarded by metas that streets.gd and life.gd use too ("city_globals":
	# wet and snow; "city_season_global": season). Not global_shader_parameter_get_list():
	# that is editor-only and stalls a running game.
	if not Engine.has_meta("city_globals"):
		Engine.set_meta("city_globals", true)
		for gname in ["city_wet", "city_snow"]:
			RenderingServer.global_shader_parameter_add(gname, RenderingServer.GLOBAL_VAR_TYPE_FLOAT, 0.0)
	if not Engine.has_meta("city_season_global"):
		Engine.set_meta("city_season_global", true)
		RenderingServer.global_shader_parameter_add("city_season", RenderingServer.GLOBAL_VAR_TYPE_FLOAT, 0.0)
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
	# contact shade: a tight radius so kerbs, steps and building bases sit on the ground,
	# and a little of it on direct light too (real contact shadows darken sunlit corners)
	env.ssao_radius = 1.2
	env.ssao_intensity = 3.0
	env.ssao_power = 1.5
	env.ssao_detail = 1.0
	env.ssao_horizon = 0.06
	env.ssao_light_affect = 0.3
	env.ssil_radius = 6.0
	env.ssil_intensity = 0.8
	env.ssr_max_steps = 64
	env.ssr_fade_in = 0.1
	env.ssr_fade_out = 2.0
	env.ssr_depth_tolerance = 0.5
	sun.shadow_enabled = true
	sun.shadow_blur = 1.2
	sun.shadow_normal_bias = 1.4
	sun.directional_shadow_blend_splits = true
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
	var t0 := Time.get_ticks_usec()
	# the mainland lies where the old renderer put it: by the city's seed (src/map/real/sky.ts)
	var C = get_parent().get("C")
	var seed := 1.0
	if typeof(C) == TYPE_DICTIONARY and C.has("source"):
		seed = float(C["source"].get("seed", 1))
	sky_mat.set_shader_parameter("shore_az", fposmod(seed * 2.399963, TAU))
	sky_mat.set_shader_parameter("shore_seed", fposmod(seed, 97.0))
	_take_coast(C)
	_take_water()
	var t1 := Time.get_ticks_usec()
	_update()
	print("WORLD light attach %.0f ms (water, shore field, leaves, snow, clouds, probe) + update %.0f ms" % [(t1 - t0) / 1000.0, (Time.get_ticks_usec() - t1) / 1000.0])


# ------------------------------------------------------------------ the game's controls

func set_time_of_day(h: float) -> void:
	hours = clampf(h, DAY_START, DAY_END)
	_update()


# The clock (07:00..19:00) as solar time inside this month's daylight window.
func solar_hours() -> float:
	var win := _day_window()
	return lerpf(win.x, win.y, clampf((hours - DAY_START) / (DAY_END - DAY_START), 0.0, 1.0))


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


# Canvas layer -1 is above the 3D viewport and below weather overlays,
# native labels and the webview. Keep it hidden when both effects are off
# so the renderer can skip the screen copy entirely.
var photo_pass: ColorRect
var photo_mat: ShaderMaterial
var photo_grade := false
var photo_clarity := 0.0

func set_post(graded: bool, strength: float) -> void:
	photo_grade = graded
	photo_clarity = clampf(strength,0.0,1.0)
	var active := graded or photo_clarity>0.0
	if active and photo_pass == null:
		var layer := CanvasLayer.new()
		layer.name = "CityFinish"
		layer.layer = -1
		add_child(layer)
		photo_pass = ColorRect.new()
		photo_pass.mouse_filter = Control.MOUSE_FILTER_IGNORE
		photo_pass.set_anchors_preset(Control.PRESET_FULL_RECT)
		photo_mat = ShaderMaterial.new()
		photo_mat.shader = preload("res://photographic.gdshader")
		photo_pass.material = photo_mat
		layer.add_child(photo_pass)
	if photo_pass != null:
		photo_pass.visible = active

func set_tier(t: int, disabled: Array = []) -> void:
	tier = t
	var vp := get_viewport()
	# Tier 2 glass gets a finer environment map. Reuse it across changes
	# between Max, Extreme and Ultra so the sky filter need not restart.
	var radiance := Sky.RADIANCE_SIZE_256 if t==2 else Sky.RADIANCE_SIZE_128
	if env.sky and env.sky.radiance_size!=radiance:
		env.sky.radiance_size=radiance
	_corners = t >= 1 and "ao" not in disabled
	_spread = t == 2 and "gi" not in disabled
	_near_light()
	sky_mat.set_shader_parameter("volume_enabled", t == 2 and not OS.get_cmdline_user_args().has("--flat-clouds"))
	# SSR from tier 1 (cheaper: fewer steps) so the harbour reflects quays, boats and buildings
	env.ssr_enabled = t >= 1 and "ssr" not in disabled
	env.ssr_max_steps = 32 if t == 1 else 64
	env.sdfgi_enabled = false     # (the city's probe hid it wherever it reached: see _shade)
	shade_lit = t == 2 and "gi" not in disabled
	# light shafts (sun through volumetric haze) on high only: they cost a froxel pass
	shafts = t == 2 and "fog" not in disabled
	env.volumetric_fog_length = 260.0
	env.volumetric_fog_detail_spread = 2.0
	env.volumetric_fog_anisotropy = 0.7          # forward-scattering: beams toward the sun
	env.volumetric_fog_sky_affect = 0.0
	env.glow_enabled = "glow" not in disabled
	for i in 7:
		env.set_glow_level(i, [0.0, 0.5, 0.8, 1.0, 0.6, 0.3, 0.0][i] if (t >= 1 or i < 5) else 0.0)
	_sun_layers()
	if vp:
		vp.positional_shadow_atlas_size = 0
	_probe_hours = -100.0
	if probe:
		probe.visible = t >= 1
	if street_probe and t == 0:
		street_probe.visible = false
	_far_look()
	_update()


# ------------------------------------------------------------------ sun path and the look of the hour

func _solar() -> Vector2:
	# (elevation, azimuth from north towards east), degrees
	var doy := (month - 1) * 30.4 + 15.0
	var dec := deg_to_rad(23.44 * sin(TAU * (284.0 + doy) / 365.0))
	var ha := deg_to_rad(15.0 * (solar_hours() - 12.0))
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
	hours = clampf(hours, DAY_START, DAY_END)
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
		# The desktop sends 0.16 on dry overcast days, below the cloud dimming threshold.
		if weather == "overcast":
			_cover = maxf(_cover, 0.88)
		dull = smoothstep(0.55, 0.95, _cover)
		_haze = 0.6 + oc * 1.5 + pr * (5.0 if weather == "snow" else 3.0)
		# A dry month's sky has its clouds: a few in one month, a field of them in the next. The page sends no cloud for it at all,
		# so the town never had a cloud over it or a cloud's shade on it.
		if weather == "clear":
			var more := fposmod(month * 0.618, 1.0)
			# (as measured: New York has as many cloudless days in a year as days with some cloud)
			_cover = 0.30 * smoothstep(0.25, 1.0, more) if PhotoLook.has("sun") else maxf(_cover, 0.27 + 0.10 * more)
		_wet = (0.5 + pr * 0.5) if weather == "rain" else 0.0
		_snow = clampf(float(game_sky.get("snow", 0.0)), 0.0, 1.0)
	if is_instance_valid(world) and world.has_method("set_finish_quality"):
		world.set_finish_quality(world.finish_quality, _snow>0.1 or month in [12,1,2])
	var winter := 1.0 if month in [12, 1, 2] else (0.4 if month in [3, 11] else 0.0)

	# Warm the direct daylight between golden hour and high noon. Leave
	# overcast and precipitation palettes intact, including bridge weather.
	var daylight := smoothstep(16.0, 25.0, el) * (1.0 - smoothstep(36.0, 58.0, el))
	daylight *= (1.0 - smoothstep(0.4, 0.72, _cover)) * (1.0 - 0.5 * winter)
	if weather not in ["clear", "fair"]:
		daylight = 0.0
	var sunlight := _pal(SUNCOL, el)
	var beam := sunlight * Color(1.0, 1.0 - 0.028 * daylight, 1.0 - 0.082 * daylight)

	# sky
	var zen := _pal(ZENITH, el)
	var hor := _pal(HORIZON, el)
	var glow := _pal(GLOW, el)
	var grey := Color(0.5, 0.53, 0.58) * clampf(smoothstep(-10.0, 15.0, el) * 1.1 + 0.03, 0.0, 1.0)
	zen = zen.lerp(grey * 0.85, dull * 0.8)
	hor = hor.lerp(grey, dull * 0.75)
	var day := {}      # the photographic look's: one day's light for all (photo_look.gd)
	if PhotoLook.has("sun"):
		day = PhotoLook.day(el, sd, dull, PhotoLook.clearness(_haze, month))
		PhotoLook.publish(day)
		beam = day.color
		zen = PhotoLook.screen(day.sky_top * 0.55 + day.sun * 0.03)
		hor = PhotoLook.screen(day.sky_level + day.sun * 0.1)
	# Compatibility can retain the preset flag without rendering SDFGI.
	var forward_plus := RenderingServer.get_current_rendering_method()=="forward_plus"
	var indirect := shade_lit and forward_plus
	var drift := Vector2(-CLOUD_WIND.x,CLOUD_WIND.y)/1500.0
	if is_instance_valid(world) and world.get("wall_mat") is ShaderMaterial:
		var detailed := tier >= 1 and str(world.get("finish_quality")) not in ["low", "medium"]
		var blend := (0.56 if probes_enabled else 0.92) if detailed else 0.0
		var steps: int = {"ultra":16, "extreme":12, "max":10}.get(str(world.get("finish_quality")),8)
		# The game clock stops at a 4 degree sun. Fade the light behind
		# upper glazing continuously as exterior illumination falls.
		var shelter := (0.56 if indirect else 1.0) if detailed and _corners else 0.0
		if world.get("roofs_mat") is ShaderMaterial:
			world.roofs_mat.set_shader_parameter("canyon_strength",shelter)
		var room_gain := lerpf(0.91, 0.09 + 0.04*dull, smoothstep(4.0, 25.0, el))
		var fixed: Dictionary = world.get("wall_mats")
		for walls in [world.get("wall_mat")] + fixed.values():
			walls.set_shader_parameter("room_gain", room_gain)
			walls.set_shader_parameter("indirect_fill",0.48 if indirect else 1.0)
			walls.set_shader_parameter("canyon_strength",shelter)
			walls.set_shader_parameter("district_horizon", hor)
			walls.set_shader_parameter("district_zenith", zen)
			walls.set_shader_parameter("district_cover", _cover)
			walls.set_shader_parameter("wind", drift)
			walls.set_shader_parameter("district_sun", sd)
			walls.set_shader_parameter("district_clear", 1.0 - dull)
			walls.set_shader_parameter("district_mix", blend)
			walls.set_shader_parameter("district_steps", steps)
	glow = glow * (1.0 - dull * 0.85)
	sky_mat.set_shader_parameter("zenith_col", zen)
	sky_mat.set_shader_parameter("horizon_col", hor)
	sky_mat.set_shader_parameter("glow_col", glow)
	sky_mat.set_shader_parameter("glow_amt", lerpf(0.25, 1.0, 1.0 - smoothstep(4.0, 30.0, el)))
	sky_mat.set_shader_parameter("ground_col", hor * 0.55)
	# Match the far ocean to the sky continuation at the clip plane.
	var sea_color := hor.lerp(zen,0.32).lerp(Color(0.30,0.40,0.44),0.39)
	sea_color = sea_color.lerp(grey,0.65*dull)
	var sea_glare := 0.54*(1.0-smoothstep(5.0,26.0,el))*(1.0-dull)
	sky_mat.set_shader_parameter("distant_sea",sea_color)
	sky_mat.set_shader_parameter("sea_glare",sea_glare)
	sky_mat.set_shader_parameter("sun_col", beam)
	sky_mat.set_shader_parameter("sun_dir", sd)
	sky_mat.set_shader_parameter("cover", _cover)
	# Bound the optical depth for the sky independently of ground visibility.
	sky_mat.set_shader_parameter("aerosol_depth", clampf(0.085 * sqrt(_haze),0.045,0.19))
	var ultra_air: bool = tier == 2 and is_instance_valid(world) and world.get("finish_quality") == "ultra"
	sky_mat.set_shader_parameter("cloud_steps",10 if ultra_air else 6)
	# The sampling coordinates move against the wind. Keep the sky and
	# water drifting east/north with the ground shadows.
	sky_mat.set_shader_parameter("wind",drift)
	sky_mat.set_shader_parameter("cloud_dark", 1.0 if weather == "rain" else 0.0)
	var lit := beam.lerp(Color(1, 1, 1), 0.35) * (0.25 + 0.95 * smoothstep(-6.0, 6.0, el))
	sky_mat.set_shader_parameter("cloud_lit", lit * (1.0 - dull * 0.35))
	# the far shore: green or brown land by season, white under snow, greyed by the air
	var land := Color(0.30, 0.34, 0.30).lerp(Color(0.38, 0.33, 0.27), winter) * smoothstep(-6.0, 12.0, el) * 0.8
	land = land.lerp(Color(0.6, 0.62, 0.66), _snow * 0.7)
	land += zen * 0.35
	sky_mat.set_shader_parameter("shore_col", land * (1.0 - dull * 0.3))
	sky_mat.set_shader_parameter("cloud_shade", (hor.lerp(zen, 0.4) * 0.75).lerp(grey * 0.7, dull))
	if day: _photo_sky(day, land, dull)

	# the sun (never below MIN_SUN_EL)
	sun.look_at_from_position(Vector3.ZERO, -sd, Vector3.UP if absf(el) < 89.0 else Vector3.FORWARD)
	# Preserve pale gold on the lit side of masonry at low elevations.
	var late_light := (1.0 - smoothstep(8.0, 24.0, el)) * (1.0 - dull)
	sun.light_color = beam.lerp(Color(1.0, 0.81, 0.55), late_light * 0.64)
	# peak 1.6: with AgX and exposure 1 a lit brick wall sits mid-curve and keeps its colour
	# golden-hour light stays strong against the cooling shade (it is the contrast that reads golden)
	# On a clear day the sun gives some five times the light of the open sky. At 1.6 beside the fill below it gave under three,
	# and a pale wall in shade came out as bright as one in the sun. (The lower looks have less of it: their shade is one flat fill.)
	sun.light_energy = lerpf(lerpf(1.6, SUN_CLEAR_TOP if indirect else SUN_CLEAR, smoothstep(6.0, 15.0, el)), 1.6, dull) * (1.0 + 0.3 * (1.0 - smoothstep(10.0, 16.0, el))) * (1.0 - dull * 0.82)
	# Compensate only the energy lost to the warmer tint in linear light.
	# Keep the camera meter and AgX curve independent of sun colour.
	if daylight > 0.0:
		var reference := sunlight.lerp(Color(1.0, 0.81, 0.55), late_light * 0.64)
		sun.light_energy *= reference.srgb_to_linear().get_luminance() / sun.light_color.srgb_to_linear().get_luminance()
	# Keep direct light distinct from the sky fill between late afternoon
	# and sunset. Do not boost the diffuse sky or brighten overcast days.
	var raking_sun := (1.0 - smoothstep(13.0, 26.0, el)) * (1.0 - dull)
	sun.light_energy *= 1.0 + 1.05 * raking_sun
	if day:
		sun.light_color = beam
		sun.light_energy = day.energy
	# Use a wider filter as the beam diffuses. Keep the full receiver
	# offset on low-slope roofs and paving at city-camera distances.
	sun.shadow_blur = [0.8, 1.2, 1.5][tier] + 0.48*dull
	if _fine_shadows(): sun.shadow_blur = 1.0 + 0.48*dull if tier == 2 else 0.5 + 0.3*dull
	# A solid cloud deck removes the sharp solar shadow before it
	# removes all directional light. Spread part of the remaining beam
	# over the sky so north and south faces converge under heavy cloud.
	var deck := smoothstep(0.78,0.96,_cover)
	var scattered := sun.light_energy*0.50*deck
	sun.light_energy -= scattered
	sun.shadow_opacity = (1.0 - dull * 0.7)*(1.0 - 0.82*deck)

	# ambient: the whole dome lights the shade, not the deep zenith alone (half horizon,
	# so shade is blue-grey, not ink). Near sunset the shade leans to the blue zenith,
	# not the orange horizon, so shadows go cool while sunlit walls go gold.
	var low_sun := 1.0 - smoothstep(10.0, 24.0, el)
	# Plus the light bounced off sunlit walls and paving into the shade: warm, and the
	# reason a shaded street is never ink-blue. SDFGI (tier 2) computes it; below that this
	# stands in for it (sunlit masonry reflects ~30% of a warm sun).
	var bounce := sunlight * Color(0.62, 0.56, 0.5) * (1.0 - dull * 0.6)
	# the open sky's share is kept small: a large sky term flattens lit and shaded faces
	# into one colour. The rest is a neutral daylight fill plus the warm bounce.
	# the shade's sky fill, bluer at golden hour so warm sun and cool shade pull apart
	var fill := Color(0.58, 0.65, 0.74).lerp(Color(0.5, 0.58, 0.74), low_sun * 0.8).lerp(grey, dull)
	# A little more sky fill on the shaded face, without lifting black levels.
	fill = fill.lerp(Color(0.56, 0.66, 0.79), daylight * 0.48)
	# at low sun the bounce is orange: keep less of it, so the shade stays blue-grey while lit faces glow
	var bounce_share := lerpf(0.26, 0.16, low_sun) * (1.0 - winter * 0.5) * (1.0 - dull)
	# Diffuse sky is cooler than the sunlit pavement. Keep warm
	# reflected light local to the lower, sheltered parts of the wall.
	var clear_day := daylight * (1.0 - dull) * (1.0 - low_sun)
	fill = fill.lerp(Color(0.49,0.61,0.78), 0.62 * clear_day)
	bounce_share *= 1.0 - 0.35 * clear_day
	env.ambient_light_color = fill.lerp(bounce, bounce_share * (0.38 if indirect else 1.0))
	env.ambient_light_sky_contribution = 0.25 - 0.15 * low_sun
	# measured: shade at street level must land ~35-45% of sunlit on screen (it was 20%)
	# a little more fill at low sun: warm light off the sunlit street and facades lifts the shade
	env.ssil_intensity = 0.62 + 0.18 * dull
	var share := (1.0 + dull * 0.24 + winter * 0.1) * (1.0 + 0.2 * low_sun - 0.28 * late_light) * (1.0 - 0.17 * raking_sun)
	# The hemispheric mean of the positive cosine is one half.
	env.ambient_light_energy = (lerpf(0.52, 1.2, dull) if indirect else lerpf(1.45, 1.85, dull)) * share + 0.5*scattered
	_shade(indirect, sd, sunlight, fill, dull)
	# the same without SDFGI, for a picture that is drawn in one frame (desk_preview.gd)
	env.set_meta("fill", [fill.lerp(bounce, bounce_share), lerpf(1.15 if indirect else 1.45, 1.85, dull) * share + 0.5*scattered])
	if day:
		# (what does not read the streets' own light: plain materials in the town, and the desk's building in the open)
		var even := PhotoLook.shade(day, 0.5)
		env.ambient_light_color = even[0]
		env.ambient_light_energy = even[1]
		env.ambient_light_sky_contribution = 0.0
		env.set_meta("fill", PhotoLook.shade(day))
	if probe:
		probe.ambient_color = env.ambient_light_color
		probe.ambient_color_energy = env.ambient_light_energy

	# haze: aerial perspective makes distance read as distance. The horizon's hue but
	# not its full strength, so a low sun hazes rather than drowns.
	# haze: a clean blue-grey of the horizon's brightness (never the horizon's own hue,
	# which went lavender), warmer at low sun
	var hl := hor.get_luminance()
	var fog_col := Color(0.66, 0.74, 0.86).lerp(Color(0.95, 0.8, 0.62), low_sun * 0.3) * clampf(hl * 1.1, 0.4, 1.0)
	# under cloud the haze is lit by a grey sky, not the sun: a little darker, so the street keeps its
	# contrast, but never a dark grey wash (from above the haze is what the whole city sits in)
	env.fog_light_color = fog_col.lerp(grey, dull * 0.6) * (1.0 - dull * 0.12)
	env.fog_light_energy = 1.0
	# Delay the clear-day veil until well beyond the foreground blocks.
	env.fog_mode = Environment.FOG_MODE_DEPTH
	env.fog_depth_begin = 240.0 / _haze
	# At grazing light, separate the far blocks without moving the clear foreground boundary.
	env.fog_depth_end = minf(lerpf(4350.0, 2750.0, raking_sun) / _haze, 3400.0)
	env.fog_depth_curve = 0.75 if weather == "fog" else lerpf(lerpf(0.36, 0.55, raking_sun), 1.04, dull)   # (Godot raises a smoothstep to this: 0.36 tells within a few blocks and then climbs slowly)
	env.fog_density = clampf(1.15 * sqrt(sqrt(_haze)) * (1.0 - 0.35 * raking_sun), 0.0, 1.0)
	env.fog_aerial_perspective = 0.32 - 0.22*dull      # (a grey sky lights its haze evenly: its warm side turned the far blocks pink)
	if weather in ["rain", "snow"]:
		# Flakes and rain already show precipitation up close. Spread the
		# distance haze over the skyline instead of whitening nearby blocks.
		var falling := clampf(float(game_sky.get("precipitation",1.0)),0.0,1.0)
		env.fog_depth_begin = 220.0
		env.fog_depth_end = lerpf(3600.0,2400.0 if weather == "snow" else 2900.0,falling)
		env.fog_depth_curve = 1.2
		env.fog_density = lerpf(0.52,0.68,falling)
		env.fog_aerial_perspective = 0.2
	# (the haze lit from behind by a low sun. It goes with the sun's own strength, which is greatest then: a little is enough.)
	env.fog_sun_scatter = 0.30 * (1.0 - smoothstep(5.0, 35.0, el)) * lerpf(0.2, 1.0, smoothstep(5.0, 15.0, el)) * (1.0 - dull)
	env.fog_height = 25.0
	env.fog_height_density = 0.0012 * _haze if weather == "fog" else 0.0
	_photo_air(day)
	_fog_street = [env.fog_depth_begin, env.fog_depth_end, env.fog_density, env.fog_height_density]
	_view_fog()

	# Keep daylight neutral so the sun, rather than the grade, warms lit faces.
	env.tonemap_exposure = (1.0 + 0.25 * low_sun - 0.13 * late_light) * (1.0 + dull * 0.32) * lerpf(1.0 + (0.38 if indirect else 0.3) * (1.0 - low_sun), 1.0, dull)
	if weather == "rain": env.tonemap_exposure *= 1.8      # (a wet noon is grey; it read as nightfall)
	# (that picture shows one building, not a town of dark streets: its sunlit front is as bright as it was under a sun of 1.6)
	env.set_meta("studio_exposure", env.tonemap_exposure * lerpf(0.57 if indirect else 0.68, 1.0, maxf(dull, low_sun)))
	var golden := 1.0 - smoothstep(10.0, 22.0, el)
	_sat = 0.99 + golden * 0.02 - dull * 0.06 - (0.1 if weather in ["rain", "snow"] else 0.0) - winter * 0.02
	env.adjustment_saturation = _sat
	# falling rain or snow: softer contrast and colour, so the weather reads at a glance
	var precip := 1.0 if weather in ["rain", "snow"] else 0.0
	# Linear contrast clips dim windows and clouds before the LUT. Put
	# midtone contrast into a bounded curve, preserving both endpoints.
	var contrast := 0.11 + raking_sun * 0.09 + golden * 0.025 + dull * 0.04 - precip * 0.08
	env.adjustment_contrast = 1.0
	# under a grey sky there are no sun shadows: the form has to come from contact shadow
	# (doorways, cornices, under cars), so ambient occlusion deepens as the cloud closes
	# Keep the occlusion radius local on GI tiers to avoid a second dark
	# halo around parapets. Narrower sun penumbra under clear skies.
	env.ssao_radius = 0.72 if tier == 2 else 1.2
	env.ssao_intensity = (2.3 + 1.5 * dull) if tier == 2 else (3.0 + 2.0 * dull)
	# (Godot takes this for the sun's radius, which is 0.265 degrees: today's look has it twice as wide)
	sun.light_angular_distance = lerpf(0.265 if _fine_shadows() else 0.53, 1.1, dull) if tier == 2 else 0.0
	_sun_layers()
	env.ssao_light_affect = 0.3 + 0.3 * dull
	env.adjustment_brightness = 1.0
	if not PhotoLook.has("camera"): _grade(golden * (1.0 - dull), dull, contrast)
	if photo_pass != null and photo_pass.visible:
		var visibility := (1.0-0.42*dull)*(1.0-0.30*precip)
		if weather=="fog": visibility*=0.45
		photo_mat.set_shader_parameter("clarity",photo_clarity*(1.0-precip*0.45))
		photo_mat.set_shader_parameter("grade",visibility if photo_grade else 0.0)
		photo_mat.set_shader_parameter("warm_light",golden*(1.0-dull))
	# a soft warm bloom off sunlit facades as the sun goes golden
	env.glow_intensity = 0.24 + 0.16 * low_sun * (1.0 - dull)
	env.glow_bloom = 0.02 + 0.04 * low_sun * (1.0 - dull)
	env.glow_hdr_threshold = 1.0 - 0.25 * low_sun
	env.glow_hdr_luminance_cap = 12.0
	env.glow_blend_mode = Environment.GLOW_BLEND_MODE_SOFTLIGHT
	env.tonemap_mode = Environment.TONE_MAPPER_AGX
	if meter != null:
		meter.auto_exposure_min_sensitivity = 120.0
		meter.auto_exposure_max_sensitivity = 164.0
		meter.auto_exposure_scale = 0.18
		meter.auto_exposure_speed = 1.6

	RenderingServer.global_shader_parameter_set("city_wet", _wet)
	RenderingServer.global_shader_parameter_set("city_snow", _snow)
	_season_look()
	# golden-hour shafts: a thin warm haze the low sun cuts into beams down the cross streets
	# Keep the integrated optical depth stable when Ultra extends the
	# froxel volume. Use tighter forward scatter only with direct sun.
	env.volumetric_fog_length = 420.0 if ultra_air else 260.0
	env.volumetric_fog_anisotropy = lerpf(0.32,0.72,(1.0-dull)*(0.58+0.42*low_sun))
	env.volumetric_fog_density = (0.038 + 0.24 * low_sun) * (1.0 - dull * 0.7) / env.volumetric_fog_length
	# Broad sky fill in cloud and precipitation, with directional shafts
	# reserved for breaks of sun. Keep the clear foreground nearly transparent.
	env.volumetric_fog_density += 0.025 * precip / env.volumetric_fog_length
	env.volumetric_fog_albedo = Color(1.0, 0.94, 0.86).lerp(Color(0.81, 0.89, 1.0), maxf(dull, winter * 0.6))
	env.volumetric_fog_ambient_inject = 0.12 + 0.18 * dull
	env.volumetric_fog_gi_inject = 0.35
	# (what a shaft gains from a low sun is in the density above and in the sun's own strength: a third time whites out the town)
	sun.light_volumetric_fog_energy = (1.0 - 0.6 * low_sun) * (1.0 - 0.95 * dull)
	_street_light(indirect, day)
	if PhotoLook.has("camera"): _photo_camera(el, dull)
	# (half a step of noise, or the sky and the haze show the 256 steps of the screen as bands)
	if is_inside_tree(): get_viewport().use_debanding = PhotoLook.has("camera")
	_dev_off()
	_dev_tonemap()
	_cloud_shadow_look(dull)
	# ice: New York's ponds skin over in December and freeze through in January and
	# February (a judgement from the city's mean temperatures, ~0-2 C in Jan-Feb); lying
	# snow means a cold spell, so it thickens the ice. The harbour's shelf ice needs the top
	# of this range (water.gdshader).
	var ice_m: float = {12: 0.45, 1: 1.0, 2: 0.9, 3: 0.15}.get(month, 0.0)
	var ice := clampf(ice_m + 0.3 * _snow, 0.0, 1.0) if ice_m > 0.0 else 0.0
	var plain := tier == 0 or (is_instance_valid(world) and str(world.get("finish_quality")) in ["low", "medium"])
	harbour.wear(water_mats, PhotoLook.has("sea"), 0.0 if plain else 60.0 if tier == 2 else 30.0, self)
	for m in water_mats:
		m.set_shader_parameter("sky_tint", zen.lerp(hor, 0.34))
		m.set_shader_parameter("distant_sea",sea_color)
		m.set_shader_parameter("sea_glare",sea_glare)
		m.set_shader_parameter("cross_swell",tier==2)
		m.set_shader_parameter("sun_tint",beam)
		m.set_shader_parameter("sun_power",sun.light_energy*(1.0-dull))
		m.set_shader_parameter("cloud_cover", _cover)
		m.set_shader_parameter("wind",drift)
		m.set_shader_parameter("local_reflections", env.ssr_enabled)
		m.set_shader_parameter("sun_direction", sd)
		m.set_shader_parameter("horizon", hor)
		m.set_shader_parameter("ice", ice)
		m.set_shader_parameter("ice_snow", _snow if ice > 0.3 else 0.0)
		m.set_shader_parameter("chop", 0.9 if weather == "rain" else (0.35 if weather == "fog" else 0.55))
		# low tier has no TAA: a little rougher, or the far waves alias into glitter
		m.set_shader_parameter("rough", (0.12 if weather == "rain" else 0.035) + (0.05 if tier == 0 else 0.0))
	if rain:
		_rain_kind(weather == "snow")
		rain.emitting = weather in ["rain", "snow"] and tier >= 1
		rain.visible = rain.emitting
	if veil:
		veil.visible = weather == "rain"
		veil_mat.set_shader_parameter("amt", 1.0 if weather == "rain" else 0.0)
	if probe and absf(hours - _probe_hours) > 0.25:
		_refresh_probe()


var _is_shot := -1
func _shot_run() -> bool:
	if _is_shot == -1:
		_is_shot = 0
		for a in OS.get_cmdline_user_args():
			if a.begins_with("--shot"):
				_is_shot = 1
	return _is_shot == 1


# THE LIGHT IN THE SHADE. One flat fill gives a wall in shade a single tone from kerb to cornice whichever way it faces, and
# shade is half of a city seen from above. Two lights without shadows model it: what the sunlit fronts and paving across the
# street throw back, warm, from below and opposite the sun; and the open sky, cool, from overhead, which also gives an
# overcast day its form. They took the place of SDFGI on 27 December 2026: the harbour's reflection probe covers the whole
# town and lays its own even ambient light over whatever SDFGI worked out, so that cost 7 ms a frame and nobody saw it.
var shade_lit := false
var bounce_light: DirectionalLight3D
var sky_light: DirectionalLight3D
func _shade(on: bool, sd: Vector3, sunlight: Color, fill: Color, dull: float) -> void:
	if on and bounce_light == null:
		bounce_light = DirectionalLight3D.new()
		sky_light = DirectionalLight3D.new()
		for l in [bounce_light, sky_light]:
			l.shadow_enabled = false
			l.light_specular = 0.0
			l.light_volumetric_fog_energy = 0.0
			l.sky_mode = DirectionalLight3D.SKY_MODE_LIGHT_ONLY
			add_child(l)
		sky_light.look_at_from_position(Vector3.ZERO, Vector3(0.0, -1.0, 0.0), Vector3.FORWARD)
	if bounce_light == null: return
	bounce_light.visible = on and dull < 0.95
	sky_light.visible = on
	if not on: return
	# (it travels back toward the sun, rising a little: off the street and the lower floors)
	var back := Vector3(sd.x, 0.0, sd.z).normalized()
	bounce_light.look_at_from_position(Vector3.ZERO, back + Vector3(0.0, 0.35, 0.0), Vector3.UP)
	bounce_light.light_color = sunlight * Color(1.0, 0.93, 0.84)
	bounce_light.light_energy = 0.07 * sun.light_energy * (1.0 - dull)
	sky_light.light_color = fill
	sky_light.light_energy = lerpf(0.45, 0.55, dull)


# For the cost table: --frame-ms prints the mean frame time over 60 frames after 30 to warm up
# (run with --frames=100 or more so the picture waits for it).
var _mf := -1
var _mt := 0
func _measure() -> void:
	if _mf == -1:
		_mf = 0 if OS.get_cmdline_user_args().has("--frame-ms") else -2
	if _mf < 0:
		return
	_mf += 1
	if _mf == 30:
		_mt = Time.get_ticks_usec()
	elif _mf == 90:
		print("WORLD frame_ms tier=%d %.1f on %s" % [tier, (Time.get_ticks_usec() - _mt) / 60000.0, RenderingServer.get_video_adapter_name()])
		_mf = -2


# For tuning pictures: --tonemap=agx|aces|filmic picks the tone mapper.
func _dev_tonemap() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--tonemap="):
			env.tonemap_mode = {"agx": Environment.TONE_MAPPER_AGX, "aces": Environment.TONE_MAPPER_ACES, "filmic": Environment.TONE_MAPPER_FILMIC}.get(a.split("=")[1], env.tonemap_mode)


# For tuning pictures: --atmo-off=fog,glow,adjust,ssao,ssil,sdfgi,ssr turns effects off.
func _dev_off() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--atmo-off="):
			for k in a.split("=")[1].split(","):
				env.set(k + "_enabled", false)


# The colour grade, after tone mapping: a split tone, highlights a little warm and
# shadows a little cool (the look of a sunny afternoon on film), warmer at golden hour,
# flatter under cloud. Rebuilt only when it changes.
var _grade_key := Vector3(-1, -1, -1)
func _grade(gold: float, dull: float, contrast: float) -> void:
	var k := Vector3(snappedf(gold, 0.05), snappedf(dull, 0.05), snappedf(contrast, 0.005))
	if k == _grade_key:
		return
	_grade_key = k
	var warm := (0.006 + 0.026 * k.x) * (1.0 - k.y * 0.7)
	var cool := 0.02 * (1.0 - k.y * 0.5)
	var g := Gradient.new()
	g.set_color(0, Color(0.0, 0.0, cool * 0.5))
	g.set_color(1, Color(1.0, 1.0 - warm * 0.4, 1.0 - warm * 1.6))
	for i in range(1,32):
		var x := i/32.0
		var y := x + k.z * x * (1.0-x) * (4.0*x-2.0)
		var shade := cool * (1.0-smoothstep(0.18,0.56,x))
		var light := warm * smoothstep(0.46,0.92,x)
		g.add_point(x,Color(y - shade*x*0.5 + light*(1.0-x),
				y - light*0.4*x, y + shade*(0.5+x) - light*1.6*x))
	var t := GradientTexture1D.new()
	t.gradient = g
	t.width = 256
	env.adjustment_color_correction = t


# For pictures and bisecting cost: --hide=<script name part> hides (and stops) every node whose
# script path contains it, e.g. --hide=life drops traffic and crowds.
var _hid := false
const LongFrames := preload("res://long_frames.gd")
const Layers := preload("res://layers.gd")

func _process(delta: float) -> void:
	var t := Time.get_ticks_usec()
	_frame_work(delta)
	LongFrames.add("sky", t)


func _frame_work(delta: float) -> void:
	_street_light_step()
	harbour.step(delta, get_parent().get("city_drawn") != false)
	if _air_day: _look_fog()
	if not _hid:
		_hid = true
		for a in OS.get_cmdline_user_args():
			if a.begins_with("--hide="):
				var want := a.split("=")[1]
				var n := 0
				for nd in get_tree().root.find_children("*", "", true, false):
					var sc = nd.get_script()
					if sc and sc.resource_path.contains(want):
						nd.process_mode = Node.PROCESS_MODE_DISABLED
						if nd is Node3D: nd.visible = false
						n += 1
				print("WORLD hid ", n, " ", want)
	_cloud_shadow_step(delta)
	_look_up(delta)
	_measure()
	# the reflection probe follows the camera across the city
	if probe and tier >= 1 and not hold_reflection:
		var cam := get_viewport().get_camera_3d()
		if cam:
			var f := Vector3(cam.global_position.x, 0, cam.global_position.z)
			# Capture nearby construction only once its meshes have settled.
			# Keep the water's shared probe on the original vertical datum.
			var rebuilt: bool = is_instance_valid(world) and world.get("reflection_revision") != null and int(world.reflection_revision)!=_captured_revision and world.all_stand()
			var moved := f.distance_to(_probe_at) > (150.0 if tier==2 else 350.0)
			if (rebuilt or moved) and Time.get_ticks_msec()>=_probe_refresh_ms:
				_refresh_probe()
			_street_probe_step(f)


# THE LIGHT IN THE STREETS (city_light.gd): every spot's own shade, from the sky its street leaves open and the sunlit walls
# across from it. It stands in for the two lights of _shade, for the probe's even fill, and for what walls and roofs guess of
# their neighbours' shelter.
const CityLight := preload("res://city_light.gd")
const PhotoLook := preload("res://photo_look.gd")
var street_light := CityLight.new()
var street_light_on := false

func lights_streets(t: int) -> bool: return t == 2 and CityLight.possible() and PhotoLook.has("light")
func mirrors_windows(t: int) -> bool: return t >= 1 and not PhotoLook.lean and PhotoLook.has("glass")


# Does the water find the town in its mirror by itself (sea_waves.gd)? Not on Medium, nor on a card without compute.
func _own_mirror() -> bool: return PhotoLook.has("sea") and not PhotoLook.lean and harbour.possible()


func _street_light(on: bool, day: Dictionary) -> void:
	on = on and lights_streets(tier) and not day.is_empty()
	street_light_on = on
	if is_instance_valid(world) and world.has_method("step_field"): world.step_field(on, mirrors_windows(tier))
	if probe:
		probe.ambient_mode = ReflectionProbe.AMBIENT_DISABLED if on else ReflectionProbe.AMBIENT_COLOR
		# (taken from 70 m over the camera's place, it hid what each window works out for itself: water alone mirrors it then. Nor does
		# water with the part "sea", which knows the town's outline from every spot of its own. What nothing mirrors is not drawn)
		var mirrors := Layers.WATER if on and PhotoLook.has("glass") else 0xFFFFF
		if PhotoLook.has("sea"): mirrors &= ~Layers.WATER      # (on Medium too: under the probe the harbour stayed blue up to a straight edge 6 km off)
		if mirrors != 0 and probe.reflection_mask != mirrors: probe.reflection_mask = mirrors      # (the same value again has the whole city drawn into it again)
		var wanted := tier >= 1 and mirrors != 0
		if wanted and not probe.visible: _probe_hours = -100.0
		probe.visible = wanted
	if not on:
		street_light.end()
		RenderingServer.global_shader_parameter_set("city_light_hold", Vector4(1.0, 0.0, 1.0, 0.0))      # (glass reads it at every setting)
		return
	street_light.strength(1.0)
	bounce_light.visible = false
	sky_light.visible = false
	street_light.light(day)
	_open_dome = day.dome_light.dot(Vector3(0.3, 0.59, 0.11))
	_hold_shade()
	if is_instance_valid(world):
		if world.get("roofs_mat") is ShaderMaterial: world.roofs_mat.set_shader_parameter("canyon_strength", 0.0)
		for walls in [world.get("wall_mat")] + world.get("wall_mats").values():
			if walls is ShaderMaterial:
				walls.set_shader_parameter("indirect_fill", 0.0)
				walls.set_shader_parameter("canyon_strength", 0.0)


# the photographic look on or off, at once
func set_photo(on: bool) -> void:
	if on == PhotoLook.on: return
	PhotoLook.on = on
	again()


# ... or parts of it left out or put back (PhotoLook.without)
func again() -> void:
	PhotoLook.apply()
	_contact = -1.0
	_contact_shadows()
	_near_light()
	_far_look()
	_update()


# THE CAMERA (photo_look.gd): the exposure a photographer would set, the curve of a default development, and nothing after it:
# no tint, no local contrast. The curve lies in the colour table, so the engine's mapper only scales the light to it.
# `meter` opens up a little on a shaded street, as the eye and any camera do: up to two thirds of a stop, where the light
# there is a stop and a half less.
var meter: CameraAttributesPractical      # city.gd's

func _photo_camera(el: float, dull: float) -> void:
	env.tonemap_mode = Environment.TONE_MAPPER_LINEAR
	env.adjustment_saturation = 1.0
	_grade_key = Vector3(-1, -1, -1)      # (the other look builds its table again)
	env.glow_blend_mode = Environment.GLOW_BLEND_MODE_SCREEN
	env.glow_intensity = 0.05
	env.glow_bloom = 0.0
	env.glow_hdr_threshold = 0.9
	env.glow_hdr_luminance_cap = 3.0      # (a lens scatters about a hundredth of the light: no halo round a white wall)
	if photo_pass != null: photo_mat.set_shader_parameter("grade", 0.0)
	_gain = PhotoLook.expose(el, PhotoLook.clearness(_haze, month)) * lerpf(1.0, 2.6, dull)
	_closed = dull
	env.set_meta("studio_exposure", _gain * PhotoLook.ALONE / PhotoLook.CLIP)
	_open_up()


# DOWN IN A STREET a photographer opens the lens: half of what is seen from the air lies in the sun, and little of a street does.
# In 473 daylight pictures of New York the middle one from the air was taken at 14.1 EV and the middle one in a street at 12.6.
# How far ours may go the road itself says: in four photos from streets it stands at codes 119 to 168 of 255 in the sun and 29 to 68
# in the shade. With up to 2.4 stops ours came to 190 and 78 and the sky lost its blue. So OPEN stops and no more, at any height:
# that gives 116 to 169 and 27 to 56.
# Settings without the meter open by up to that, by how much of the sky the houses hide from the place under the camera (0.45 on
# average in Manhattan, Middel 2018): that is where Ultra's meter stands in the same streets, give or take 0.4 stops.
const OPEN := 1.3
var _gain := 1.0
var _sky_seen := 0.55
var _sky_to := 0.55
var _looked_at := Vector3(INF, 0.0, INF)
var _looked_from := Vector3(INF, 0.0, INF)
var _toward := 0.0         # how much of what is seen are the town's shaded sides: 1 with the sun ahead, 0 with it behind
func _look_up(delta: float) -> void:
	var cam := get_viewport().get_camera_3d()
	if cam != null and sun != null:
		var ahead := cam.global_basis.z      # (both point backward: away from what is seen, and from what is lit)
		var lit := sun.global_basis.z
		var toward := smoothstep(-0.55, 0.75, -Vector2(ahead.x, ahead.z).dot(Vector2(lit.x, lit.z).normalized()))
		if absf(toward - _toward) > 0.05:
			_toward = toward
			_open_up()
	if cam != null and view_dist == 0.0:      # (on foot nobody tells how high the eye is: up a tower it sees what the map sees)
		var off := maxf(cam.global_position.y, 0.0) * 1.6
		if absf(off - _eye_off) > 0.5 + 0.02 * _eye_off:
			_eye_off = off
			_open_up()
	if not PhotoLook.has("camera") or _eye_off > 250.0 or not is_instance_valid(world): return
	if cam == null or (meter != null and cam.attributes == meter): return
	var at := cam.global_position - cam.global_basis.z * minf(view_dist, _eye_off * 2.0)
	var eye := cam.global_position
	if Vector2(at.x - _looked_at.x, at.z - _looked_at.z).length() > 8.0 or eye.distance_to(_looked_from) > 8.0:
		var field = world.get("reflection_field")
		if field == null or field.image == null: return
		_looked_at = at
		_looked_from = eye
		# (An eye above the roofs looks at roofs in the sun, however narrow the street in the middle of the picture is.)
		var under := smoothstep(0.0, 0.25, 1.0 - float(field.sky_seen(Vector2(eye.x, -eye.z), maxf(eye.y, 0.0))))
		_sky_to = lerpf(1.0, field.sky_seen(Vector2(at.x, -at.z)), under)
	if absf(_sky_to - _sky_seen) < 0.002: return
	_sky_seen = lerpf(_sky_seen, _sky_to, 1.0 - exp(-1.5 * delta))
	_open_up()


# how near a street the eye is: 1 from 60 m down, 0 from 250 m up
func _nearness() -> float:
	return 1.0 - smoothstep(log(60.0), log(250.0), log(maxf(_eye_off, 1.0)))


var _open_dome := 1.0      # the sky's light on an open place
var _closed := 0.0         # how far the cloud has closed: under a lid of it all light is shade, and there is none to open up for

func _hold_shade() -> void:
	if not street_light_on: return
	var hold := Vector2(lerpf(PhotoLook.HOLD.x, PhotoLook.HOLD_NEAR, _nearness() * (1.0 - _closed)), PhotoLook.HOLD.y) if PhotoLook.has("camera") else Vector2(1.0, 0.0)
	RenderingServer.global_shader_parameter_set("city_light_hold", Vector4(hold.x, hold.y, _open_dome, 0.0))


func _open_up() -> void:
	_hold_shade()
	if not PhotoLook.has("camera"): return
	var near := _nearness()
	var curve := PhotoLook.curve(maxf(near, _toward * PhotoLook.TOWARD) * (1.0 - _closed))
	if env.adjustment_color_correction != curve: env.adjustment_color_correction = curve
	var cam := get_viewport().get_camera_3d() if is_inside_tree() else null
	if meter != null and cam != null and cam.attributes == meter:
		env.tonemap_exposure = _gain / PhotoLook.CLIP
		# The mean light of 27 daylight photos from the air is 0.22 to 0.25 of white. That of 17 in New York's streets is 0.28, but those
		# are wide and half full of sky and sunlit walls: with it our narrow ones were opened 1.5 to 2 times too far, by what the same
		# road, sky and brick are in both. An open place is taken as it is from the air, and no darker.
		# (100 of its scale is a mean light of 0.125)
		var aim := lerpf(0.225, 0.185, near) / _gain
		meter.auto_exposure_scale = aim
		meter.auto_exposure_min_sensitivity = 800.0 * aim / pow(2.0, OPEN)
		meter.auto_exposure_max_sensitivity = lerpf(950.0, 800.0, near) * aim
		meter.auto_exposure_speed = 0.8
	else:
		env.tonemap_exposure = _gain * pow(2.0, near * OPEN * (1.0 - _sky_seen)) / PhotoLook.CLIP


# What the sky's clouds and the far shore are lit with. A cloud in the sun is half as bright again as white paper on the ground.
func _photo_sky(day: Dictionary, land: Color, dull: float) -> void:
	sky_mat.set_shader_parameter("cloud_lit", PhotoLook.screen(day.sun * 0.5 + day.sky_level * 0.6))
	sky_mat.set_shader_parameter("cloud_shade", PhotoLook.screen(day.sun * 0.1 * (1.0 - dull) + day.sky_level * 0.9))
	var light: Vector3 = day.sun * maxf(day.dir.y, 0.0) + day.dome_light
	var l := land.srgb_to_linear()
	sky_mat.set_shader_parameter("shore_col", PhotoLook.screen(Vector3(l.r, l.g, l.b) * light * 0.6))
	sky_mat.set_shader_parameter("ground_col", PhotoLook.screen(light * 0.11))
	var k := PhotoLook.takes(day.clear) * PhotoLook.lost(_haze, day.clear) * 11000.0
	sky_mat.set_shader_parameter("shore_seen", Vector3(exp(-k.x), exp(-k.y), exp(-k.z)))


# THE HAZE (city_air.gd): one pass over the picture of the main camera. The engine's fog and its shafts of light rest meanwhile.
# Low draws with multisampling, where such a pass cannot write, and Medium has no time for one: they have the engine's fog, in the
# haze's colour the way one looks.
const CityAir := preload("res://city_air.gd")
var compositor := Compositor.new()       # city.gd's camera has it
var city_air: CompositorEffect
var shafts := false                      # the look before has light shafts (set_tier)
var _air_day := {}                       # the light of the haze
var _air_fog := false                    # the engine's fog stands in for the pass
var _haze_from := -1e9                   # how far off it begins, as last told

func _photo_air(day: Dictionary) -> void:
	var on := PhotoLook.has("air") and not day.is_empty()
	var pass_on: bool = on and tier >= 1 and not PhotoLook.lean and CityAir.possible()
	if pass_on:
		if city_air == null: city_air = CityAir.new()
		city_air.light(day, PhotoLook.lost(_haze, day.clear))
	var had := not compositor.compositor_effects.is_empty()
	if had != pass_on: compositor.compositor_effects = [city_air] if pass_on else []
	env.fog_enabled = not pass_on
	# (see-through things are drawn after the pass: those seen from afar thin out by as much)
	RenderingServer.global_shader_parameter_set("air_lost", PhotoLook.lost(_haze, day.clear) if pass_on else 0.0)
	env.volumetric_fog_enabled = shafts and not on
	_air_day = day if on else {}
	_air_fog = on and not pass_on
	_haze_from = -1e9
	if _air_fog:
		# (the engine's fog has one colour for the whole picture: what is seen to the horizon, sea and far land, brings its own)
		RenderingServer.global_shader_parameter_set("day_low", Vector4(day.low.x, day.low.y, day.low.z, PhotoLook.lost(_haze, day.clear)))
		env.fog_mode = Environment.FOG_MODE_DEPTH
		env.fog_depth_curve = 0.5
		env.fog_aerial_perspective = 0.0
		env.fog_sun_scatter = 0.0
		env.fog_height_density = 0.0
	if on: _look_fog()


func _look_fog() -> void:
	var cam := get_viewport().get_camera_3d() if is_inside_tree() else null
	var v := -cam.global_transform.basis.z if cam else Vector3(0, -0.6, -0.8)
	if _air_fog:
		# (and with it comes more blue than red, which one number for all three colours can't say: so the colour says it)
		var c := PhotoLook.screen(PhotoLook.glow(v, _air_day) * Vector3.ONE.lerp(PhotoLook.takes(_air_day.clear), 0.8))
		if absf(c.g - env.fog_light_color.g) > 0.004 or absf(c.r - env.fog_light_color.r) > 0.004: env.fog_light_color = c
	# It begins where the pass does (city_air.gd CLEARED), and the shaders that lay their own are told: sea and far land on Low and
	# Medium, from High up what is see-through and comes after the pass.
	var from: float = CityAir.CLEARED * CityAir.nearest_ground(cam.global_position.y, v, cam.global_basis.y / cam.get_camera_projection().y.y) if cam else 0.0
	if absf(from - _haze_from) <= 1.0 + 0.02 * from: return
	_haze_from = from
	RenderingServer.global_shader_parameter_set("day_side", Vector4(_air_day.side.x, _air_day.side.y, _air_day.side.z, from))
	if not _air_fog: return
	# The engine's exponential fog can't begin there, its depth fog can: with a curve of 0.5 and this end it takes what the haze
	# takes to within an eighth, over the 18 km it reaches on a clear day.
	var lost := PhotoLook.lost(_haze, _air_day.clear)
	var dull := smoothstep(1e-4, 4e-4, lost)
	env.fog_density = lerpf(0.8, 1.0, dull)      # (the most it takes: in rain, snow and fog all)
	env.fog_depth_begin = from
	env.fog_depth_end = from + lerpf(1.386, 2.4, dull) / lost


# all of it at once, for a picture
func settle_light() -> void:
	if is_instance_valid(far_shore): far_shore.settle()
	if is_instance_valid(world) and world.get("reflection_field") != null and world.cells_due.is_empty(): world.reflection_field.flush()
	_street_light_step()
	if street_light_on: street_light.settle()


func _street_light_step() -> void:
	if not street_light_on or not is_instance_valid(world): return
	if CityLight.broken: return _update()
	var field = world.get("reflection_field")
	if field == null or field.texture == null: return
	if street_light.town() != field:
		street_light.begin(field)
		street_light.strength(1.0)
	street_light.step()


# ------------------------------------------------------------------ reflections and water

var harbour := preload("res://sea_waves.gd").new()      # the water of the photographic look

func _refresh_probe() -> void:
	if probe == null or tier == 0 or not probe.visible:
		return
	var cam := get_viewport().get_camera_3d() if is_inside_tree() else null
	var c := Vector3.ZERO if cam == null else Vector3(cam.global_position.x, 0, cam.global_position.z)
	_probe_at = c
	_near_in_reflection(c)
	_probe_refresh_ms = Time.get_ticks_msec()+1500
	if is_instance_valid(world) and world.get("reflection_revision") != null and world.all_stand():
		_captured_revision = world.reflection_revision
	_probe_hours = hours
	# A tiny alternating offset invalidates UPDATE_ONCE when a new
	# building goes up while the camera stays stationary.
	probe.global_position = c + Vector3(0, 0.005 if probe.global_position.y<=0.0 else -0.005, 0)
	# moving the probe re-renders it once (UPDATE_ONCE)
	probe.update_mode = ReflectionProbe.UPDATE_ONCE


# Within NEAR_REFLECTED of the place it is taken from, the reflection keeps the buildings' balconies, cornices and rooftops:
# there they are many pixels wide. (Farther off they are left out: layers.gd.)
const NEAR_REFLECTED := 120.0
var _near_parts: Array = []      # what stands in the reflection for being near it, since the last capture

func _near_in_reflection(c: Vector3) -> void:
	for n in _near_parts:
		if is_instance_valid(n): n.layers = Layers.SMALL
	_near_parts = []
	if not is_instance_valid(world) or world.get("chunks") == null:
		return
	for chunk in world.chunks.values():
		var box: AABB = chunk.global_transform * chunk.get_aabb()
		if Vector2(c.x - clampf(c.x, box.position.x, box.end.x), c.z - clampf(c.z, box.position.z, box.end.z)).length() < NEAR_REFLECTED:
			for n in chunk.get_children():
				if n is GeometryInstance3D:
					n.layers = Layers.SMALL | Layers.REFLECTION_ONLY
					_near_parts.append(n)


const SPROBE := Vector3(180, 70, 180)
# How the wet streets round the camera mirror the shopfronts: its own small capture, all six faces in one frame. Whole and
# with shadows one was 50 million triangles in a small town, every 30 m of travel at any height. So it is drawn from the
# large shapes and the near buildings' parts (layers.gd), without the sun's shadows (in rain they are a twentieth as dark), no more
# often than STREET_EVERY, and only while the camera is low enough to see into a puddle: it fades out on the way up.
const STREET_EVERY := 1500          # ms
const STREET_FADE := Vector2(60.0, 110.0)   # metres up: from here the reflection fades, and is gone
var _sprobe_ms := 0
func _street_probe_step(f: Vector3) -> void:
	var cam := get_viewport().get_camera_3d() if is_inside_tree() else null
	var seen := 1.0 - smoothstep(STREET_FADE.x, STREET_FADE.y, cam.global_position.y if cam else 0.0)
	if tier < 1 or _wet <= 0.01 or seen <= 0.0:
		if street_probe:
			street_probe.visible = false
		_sprobe_at = Vector3(INF, 0, INF)      # (what it holds is of another place or a dry day by the time it is wanted)
		return
	if street_probe == null:
		street_probe = ReflectionProbe.new()
		street_probe.size = SPROBE
		street_probe.box_projection = true
		street_probe.interior = false
		street_probe.enable_shadows = false
		street_probe.blend_distance = 30.0
		street_probe.max_distance = 400.0
		street_probe.cull_mask = 1 | Layers.WATER | Layers.REFLECTION_ONLY
		street_probe.mesh_lod_threshold = 2.0
		add_child(street_probe)
	street_probe.visible = true
	street_probe.intensity = seen
	var mirrors := 0xFFFFF & ~Layers.WATER if _own_mirror() else 0xFFFFF      # (_street_light)
	if street_probe.reflection_mask != mirrors: street_probe.reflection_mask = mirrors
	street_probe.ambient_mode = ReflectionProbe.AMBIENT_DISABLED if street_light_on else ReflectionProbe.AMBIENT_COLOR
	street_probe.ambient_color = env.ambient_light_color
	street_probe.ambient_color_energy = env.ambient_light_energy
	if f.distance_to(_sprobe_at) > 30.0 and Time.get_ticks_msec() >= _sprobe_ms:
		_sprobe_at = f
		_sprobe_ms = Time.get_ticks_msec() + STREET_EVERY
		if probe == null or not probe.visible: _near_in_reflection(f)      # (else the city's reflection has seen to it)
		# the box sits on the street; it captures from eye height (2 m)
		street_probe.global_position = f + Vector3(0, SPROBE.y * 0.5 - 4.0, 0)
		street_probe.origin_offset = Vector3(0, 2.0 - (SPROBE.y * 0.5 - 4.0), 0)
		street_probe.update_mode = ReflectionProbe.UPDATE_ONCE


# THE FAR SHORE (far_shore.gd): a low city across the water, with the photographic look alone. The town's own coast and the names of
# its waters say where; they are kept, for the town lets go of its map once it stands.
const FarShore := preload("res://far_shore.gd")
const FAR_REACH := 52000.0       # metres the camera sees with it: the last hills are 45 km off
var lens: Camera3D               # city.gd's
var far_shore: Node3D
var _coast := []                 # [the town's ring, its waters, its seed]

func _take_coast(C) -> void:
	var was := _coast
	_coast = []
	if typeof(C) == TYPE_DICTIONARY and not C.get("ground", {}).get("land", []).is_empty():
		var flat: Array = C["ground"]["land"][0]["r"][0]
		var ring := PackedVector2Array()
		for i in range(0, flat.size() - 1, 2): ring.append(Vector2(flat[i], flat[i + 1]))
		var waters := []
		for l in C.get("labels", []):
			if l.get("kind", "") == "water": waters.append([l["name"], Vector2(l["at"][0], l["at"][1])])
		if ring.size() >= 3: _coast = [ring, waters, int(C.get("source", {}).get("seed", 1))]
	if _coast != was:      # (the same town sent again keeps its far shore)
		if is_instance_valid(far_shore): far_shore.queue_free()
		far_shore = null
	_far_look()


func _far_look() -> void:
	var on := PhotoLook.has("shore") and not _coast.is_empty()
	if on and far_shore == null:
		far_shore = FarShore.new()
		add_child(far_shore)
		far_shore.begin(_coast[0], _coast[1], _coast[2])
	if is_instance_valid(far_shore):
		far_shore.visible = on
		var full: bool = tier == 2 and is_instance_valid(world) and world.get("finish_quality") in ["extreme", "ultra"]
		if on: far_shore.set_tier(0 if PhotoLook.lean else 3 if full else tier)
	if is_instance_valid(lens): lens.far = FAR_REACH if on else 9000.0


func _take_water() -> void:
	water_mats = []
	if world == null:
		return
	if world.has_method("water_materials"):
		water_mats = world.water_materials()
	var ts := Time.get_ticks_usec()
	_shore_field()
	print("WORLD light shore field %.0f ms" % ((Time.get_ticks_usec() - ts) / 1000.0))
	_take_leaves()
	_make_cloud_shadows()
	_ensure_city_probe()
	_refresh_probe()
	_make_rain()


func _ensure_city_probe() -> void:
	if probes_enabled and probe == null:
		probe = ReflectionProbe.new()
		# Forward+ squares the box fade. Keep full coverage over the harbour
		# while returning the upper windows to the sky and district reflections.
		# The capture stays at 70 m independently of the sea-level box centre.
		probe.size = Vector3(12000, 600, 12000)
		probe.origin_offset = Vector3(0, 70, 0)
		probe.blend_distance = 300.0
		probe.max_distance = 8000.0
		probe.box_projection = false
		probe.interior = false
		probe.enable_shadows = false
		probe.intensity = 0.9
		# COLOR (set from the environment's fill every update), not DISABLED: DISABLED means
		# no ambient light at all inside the box, and every shaded street went navy-black
		probe.ambient_mode = ReflectionProbe.AMBIENT_DISABLED if street_light_on else ReflectionProbe.AMBIENT_COLOR   # (unless every spot has its own: _street_light)
		probe.mesh_lod_threshold = 8.0
		probe.update_mode = ReflectionProbe.UPDATE_ONCE
		probe.cull_mask = 1 | Layers.WATER | Layers.REFLECTION_ONLY   # (the large shapes: layers.gd)
		add_child(probe)
		probe.visible = tier >= 1


# The shore, for the water's foam and shallows: the island ("land" rings and the
# beaches, sea walls and rocks) drawn once at load into a 1024 px mask (2 m a pixel),
# blurred at several scales. R = near (~8 m), G = far (~30 m), B = soft shore (beach,
# rock, marsh: surf allowed), A = tight (~4 m: the waterline at a wall or quay).
const SHORE_PX := 1024
func _shore_field() -> void:
	var C = get_parent().get("C")
	if typeof(C) != TYPE_DICTIONARY or not C.has("ground") or water_mats.is_empty():
		return
	var ex: Array = C.get("source", {}).get("extent", [-800, -800, 800, 800])
	var pad := 300.0
	var x0 := float(ex[0]) - pad
	var y0 := float(ex[1]) - pad
	var size := maxf(float(ex[2]) - float(ex[0]), float(ex[3]) - float(ex[1])) + pad * 2.0
	var k := SHORE_PX / size
	var img := Image.create(SHORE_PX, SHORE_PX, false, Image.FORMAT_L8)
	var soft := Image.create(SHORE_PX, SHORE_PX, false, Image.FORMAT_L8)   # beaches, rocks, marsh only
	for kind in ["land", "beach", "seawall", "rock", "marsh"]:
		for poly in C["ground"].get(kind, []):
			var rings: Array = poly["r"]
			for ri in rings.size():
				# the first ring is the outline; any others are holes (a pond, a basin)
				_fill_ring(img, rings[ri], x0, y0, k, Color(1, 1, 1) if ri == 0 else Color(0, 0, 0))
				if kind in ["beach", "rock", "marsh"] and ri == 0:
					_fill_ring(soft, rings[ri], x0, y0, k, Color(1, 1, 1))
	var near := _blurred(img, 4)      # ~8 m
	var far := _blurred(img, 16)      # ~30 m
	var tight := _blurred(img, 2)     # ~4 m: the waterline at a wall
	var sft := _blurred(soft, 16)     # where the shore is soft enough for surf (spread out over the water)
	# the share of land round each spot, a true mean (the others read single points, and along the bank calm water came in blocks)
	var calm: Image = img.duplicate()
	for i in 4: calm.shrink_x2()
	# one-channel textures (no per-pixel interleaving in script: that cost ~300 ms)
	var texs := [ImageTexture.create_from_image(near), ImageTexture.create_from_image(far),
		ImageTexture.create_from_image(sft), ImageTexture.create_from_image(tight), ImageTexture.create_from_image(calm)]
	for m in water_mats:
		m.set_shader_parameter("shore_near", texs[0])
		m.set_shader_parameter("shore_far", texs[1])
		m.set_shader_parameter("shore_calm", texs[4])
		m.set_shader_parameter("shore_soft", texs[2])
		m.set_shader_parameter("shore_tight", texs[3])
		m.set_shader_parameter("shore_rect", Vector4(x0, y0, size, size))


static func _blurred(src: Image, f: int) -> Image:
	var b: Image = src.duplicate()
	b.resize(SHORE_PX / f, SHORE_PX / f, Image.INTERPOLATE_BILINEAR)
	b.resize(SHORE_PX, SHORE_PX, Image.INTERPOLATE_CUBIC)
	return b


static func _fill_ring(img: Image, flat: Array, x0: float, y0: float, k: float, col: Color) -> void:
	var pts := PackedVector2Array()
	for i in range(0, flat.size() - 1, 2):
		pts.append(Vector2((float(flat[i]) - x0) * k, (float(flat[i + 1]) - y0) * k))
	var n := pts.size()
	if n < 3:
		return
	var lo := SHORE_PX
	var hi := 0
	for q in pts:
		lo = mini(lo, floori(q.y))
		hi = maxi(hi, ceili(q.y))
	for y in range(maxi(lo, 0), mini(hi, SHORE_PX - 1) + 1):
		var fy := y + 0.5
		var xs: Array = []
		for i in n:
			var a := pts[i]
			var b := pts[(i + 1) % n]
			if (a.y <= fy) != (b.y <= fy):
				xs.append(a.x + (fy - a.y) / (b.y - a.y) * (b.x - a.x))
		xs.sort()
		for j in range(0, xs.size() - 1, 2):
			var xa := clampi(roundi(xs[j]), 0, SHORE_PX)
			var xb := clampi(roundi(xs[j + 1]), 0, SHORE_PX)
			if xb > xa:
				img.fill_rect(Rect2i(xa, y, xb - xa, 1), col)


# Cloud shadows: one big decal of soft noise over the town, darkening what it covers,
# drifting with the wind. Fair-weather cumulus throw distinct shadows; a clear sky none;
# under full overcast the whole sky is the shade, so they fade out there too.
const CLOUD_D := 16000.0                     # metres the decal covers: its edges stay out in the haze
const CLOUD_WIND := Vector2(6.0, 2.5)        # m/s, east and north: a light breeze aloft
func _make_cloud_shadows() -> void:
	if clouds:
		return
	_cloud_noise = FastNoiseLite.new()
	_cloud_noise.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
	_cloud_noise.frequency = 0.024             # ~650 m cloud shadows at 15.6 m a pixel
	_cloud_noise.fractal_octaves = 4
	var nt := NoiseTexture2D.new()
	nt.width = 1024
	nt.height = 1024
	nt.seamless = false
	nt.noise = _cloud_noise
	nt.color_ramp = Gradient.new()
	nt.generate_mipmaps = true
	clouds = Decal.new()
	clouds.size = Vector3(CLOUD_D, 1200.0, CLOUD_D)
	clouds.texture_albedo = nt
	clouds.modulate = Color(0.1, 0.105, 0.12, 1.0)
	clouds.albedo_mix = 0.35
	clouds.normal_fade = 0.0
	clouds.upper_fade = 0.0
	clouds.lower_fade = 0.0
	clouds.distance_fade_enabled = false
	clouds.cull_mask = 1 | Layers.WATER | Layers.SMALL | Layers.REFLECTION_ONLY
	add_child(clouds)
	clouds.position = Vector3(0, 300.0, 0)
	_cloud_shadow_look(0.0)


func _cloud_shadow_look(dull: float) -> void:
	if clouds == null:
		return
	var nt: NoiseTexture2D = clouds.texture_albedo
	# the shadowed share follows the cloud cover; the dark is gone at clear and full overcast
	var cov := clampf(_cover, 0.0, 1.0)
	var g := nt.color_ramp
	var edge := lerpf(0.68, 0.3, cov)
	# (the photographic look has the edge of a real one, some 60 m wide, and the sky's measured share of the light)
	var photo := PhotoLook.has("sun")
	var soft := 0.05 if photo else 0.14
	g.set_offset(0, edge - soft)
	g.set_color(0, Color(1, 1, 1, 0))
	g.set_offset(1, edge + soft)
	g.set_color(1, Color(1, 1, 1, 1))
	# under a cloud the sun is gone and only the sky lights the ground: about half as bright
	clouds.albedo_mix = (0.68 if photo else 0.52) * smoothstep(0.12, 0.30, cov) * (1.0 - dull)
	clouds.visible = clouds.albedo_mix > 0.01


func _cloud_shadow_step(delta: float) -> void:
	if clouds == null or not clouds.visible:
		return
	# pictures (--shot) hold the clouds still, so the same view always gets the same shade
	if _shot_run():
		return
	_cloud_drift += CLOUD_WIND * delta
	# x east, z south in the world: the decal slides downwind; once it has gone a quarter
	# of its size, slide the noise the same distance and bring the decal back (no jump)
	clouds.position = Vector3(_cloud_drift.x, clouds.position.y, -_cloud_drift.y)
	if _cloud_drift.length() > CLOUD_D * 0.25:
		var px := 1024.0 / CLOUD_D
		_cloud_noise.offset -= Vector3(_cloud_drift.x * px, -_cloud_drift.y * px, 0.0)
		_cloud_drift = Vector2.ZERO
		clouds.position = Vector3(0, clouds.position.y, 0)


# Seasons on the trees, by month (the old renderer's calendar, RealCity.applyMonth):
# spring green, deep summer green, turning in October, bare December to March.
const LEAF_SEASON := [1.0, 1.0, 0.95, 0.1, 0.0, 0.2, 0.25, 0.3, 0.45, 0.6, 0.78, 0.95]
const LEAF_TURN := [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.05, 0.3, 0.85, 0.9, 0.2]
const LEAF_BARE := [1.0, 1.0, 0.85, 0.4, 0.02, 0.0, 0.0, 0.0, 0.0, 0.1, 0.6, 0.95]
func _take_leaves() -> void:
	leaf_mats = []
	var meshes: Array = world.get("prop_meshes").get("tree", []) if world.get("prop_meshes") != null else []
	for part in meshes:
		var m: Mesh = part[0]
		for si in m.get_surface_count():
			var mat := m.surface_get_material(si)
			if mat is StandardMaterial3D and mat.resource_name.contains("leaves"):
				leaf_mats.append(mat)
				# cut-out, not blended: blended leaves cast no shadow (no dappled shade under
				# the trees) and have to be sorted; alpha-to-coverage keeps the edges soft
				mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR
				mat.alpha_scissor_threshold = 0.45
				mat.alpha_antialiasing_mode = BaseMaterial3D.ALPHA_ANTIALIASING_ALPHA_TO_COVERAGE
				# sunlit leaves glow yellow-green from behind (thin leaves pass ~10-15% of the light)
				mat.backlight_enabled = true
				mat.backlight = Color(0.32, 0.4, 0.08)
	# a bare copy of each tree mesh (every surface but the leaves), swapped in out of leaf
	leaf_nodes = []
	var bare_of := {}
	for part in meshes:
		var m: Mesh = part[0]
		if not (m is ArrayMesh):
			continue
		var bare := ArrayMesh.new()
		for si in m.get_surface_count():
			if m.surface_get_material(si) in leaf_mats:
				continue
			bare.add_surface_from_arrays(m.surface_get_primitive_type(si), m.surface_get_arrays(si))
			bare.surface_set_material(bare.get_surface_count() - 1, m.surface_get_material(si))
		if bare.get_surface_count() < m.get_surface_count():
			bare_of[m] = bare
	for mmi in world.get("props") if world.get("props") != null else []:
		if mmi is MultiMeshInstance3D and mmi.multimesh and bare_of.has(mmi.multimesh.mesh):
			leaf_nodes.append([mmi.multimesh, mmi.multimesh.mesh, bare_of[mmi.multimesh.mesh]])

func _season_look() -> void:
	var i := month - 1
	RenderingServer.global_shader_parameter_set("city_season", LEAF_SEASON[i])
	var turn: float = LEAF_TURN[i]
	var bare: float = LEAF_BARE[i]
	# fresh spring green is lighter and yellower; autumn goes orange and red
	var tint := Color(1.0, 1.0, 1.0)
	if month in [4, 5]:
		tint = Color(1.08, 1.12, 0.85)
	tint = tint.lerp(Color(1.9, 0.95, 0.35), turn)
	for mat in leaf_mats:
		mat.albedo_color = tint
	# out of leaf: the trees wear a copy of their mesh without the leaves; branches stand bare
	for e in leaf_nodes:
		var want: Mesh = e[2] if bare >= 0.5 else e[1]
		if e[0].mesh != want:
			e[0].mesh = want


const VEIL_SHADER := """
shader_type canvas_item;
// Rain as the eye sees it: a veil of thin slanted streaks at three depths, scrolling down.
uniform float amt = 0.0;
uniform float slant = 0.12;
float h(float x) { return fract(sin(x * 127.1) * 43758.5453); }
void fragment() {
	vec2 uv = SCREEN_UV * vec2(SCREEN_PIXEL_SIZE.y / SCREEN_PIXEL_SIZE.x, 1.0);
	uv.x += uv.y * slant;
	float a = 0.0;
	for (int i = 0; i < 3; i++) {
		float fi = float(i);
		float cols = 90.0 + fi * 70.0;            // farther layers: more, finer streaks
		float x = uv.x * cols;
		float c = floor(x);
		float r = h(c + fi * 31.7);
		if (r < 0.55) continue;
		float fx = fract(x);
		float w = 0.06 + 0.04 * (2.0 - fi) / 2.0;
		float thin = smoothstep(0.5 - w, 0.5, fx) * smoothstep(0.5 + w, 0.5, fx);
		float spd = 2.2 - fi * 0.5;
		float y = fract(uv.y * (1.4 + fi * 0.6) - TIME * spd + r * 17.0);
		float len = 0.12 - fi * 0.025;
		float streak = smoothstep(0.0, 0.02, y) * smoothstep(len, len * 0.5, y);
		a += thin * streak * (0.22 - fi * 0.05);
	}
	COLOR = vec4(0.82, 0.85, 0.9, clamp(a, 0.0, 0.5) * amt);
}
"""
var veil: ColorRect
var veil_mat: ShaderMaterial
func _make_veil() -> void:
	var layer := CanvasLayer.new()
	layer.layer = 0
	add_child(layer)
	veil = ColorRect.new()
	veil.set_anchors_preset(Control.PRESET_FULL_RECT)
	veil.mouse_filter = Control.MOUSE_FILTER_IGNORE
	veil_mat = ShaderMaterial.new()
	veil_mat.shader = Shader.new()
	veil_mat.shader.code = VEIL_SHADER
	veil.material = veil_mat
	veil.visible = false
	layer.add_child(veil)


func _make_rain() -> void:
	if veil == null:
		_make_veil()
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
var _rain_kind_set := -1   # -1 until first set: rain's look was never applied when it began as rain
func _rain_kind(snow: bool) -> void:
	if rain == null or int(snow) == _rain_kind_set:
		return
	_rain_kind_set = int(snow)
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
		# small flakes (a few pixels at 30 m), many of them, over the whole view
		q.size = Vector2(0.07, 0.07)
		m.albedo_color = Color(0.96, 0.97, 1.0, 0.9)
		m.billboard_mode = BaseMaterial3D.BILLBOARD_ENABLED
		m.albedo_texture = _flake_tex()
		m.distance_fade_mode = BaseMaterial3D.DISTANCE_FADE_PIXEL_ALPHA
		# flakes within a few metres were big soft discs: fade them out under 4 m
		m.distance_fade_min_distance = 1.5
		m.distance_fade_max_distance = 4.0
		rain.lifetime = 20.0
		rain.amount = 60000
		pm.initial_velocity_min = 0.6
		pm.initial_velocity_max = 1.8                  # some flakes drift, some fall
	else:
		pm.initial_velocity_min = 22.0
		pm.initial_velocity_max = 28.0
		pm.gravity = Vector3(0, -9.8, 0)
		pm.spread = 3.0
		pm.direction = Vector3(0.22, -1, 0.08)        # slanted by the wind
		pm.turbulence_enabled = false
		# fine, faint streaks (a raindrop smeared over 1/60 s), many of them: rain reads as a
		# veil, never as a few bright rods
		# short, faint streaks, three times as many: a grey veil, not needles
		q.size = Vector2(0.01, 0.4)
		m.albedo_color = Color(0.8, 0.84, 0.92, 0.12)
		m.billboard_mode = BaseMaterial3D.BILLBOARD_FIXED_Y
		m.albedo_texture = null
		# drops right at the lens would be long bright needles: fade them out under 3 m
		m.distance_fade_mode = BaseMaterial3D.DISTANCE_FADE_PIXEL_ALPHA
		m.distance_fade_min_distance = 2.5
		m.distance_fade_max_distance = 8.0
		rain.lifetime = 2.0
		rain.amount = 40000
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
			# the falling volume sits where the camera looks, not round the lens: a box from just
			# in front of the camera out past the street it is looking at
			var p := cam.global_position
			var fwd := -cam.global_transform.basis.z
			var reach := clampf(p.y * 1.6, 12.0, 70.0)
			var c := p + fwd * reach * 0.55
			var half := reach * 0.6 + 6.0
			var pm: ParticleProcessMaterial = rain.process_material
			if _rain_kind_set == 1:
				rain.global_position = Vector3(c.x, maxf(c.y, 2.0) + half * 0.4, c.z)
				pm.emission_box_extents = Vector3(half, half * 0.6, half)
			else:
				rain.global_position = Vector3(c.x, maxf(c.y, 2.0) + 25.0, c.z)
				pm.emission_box_extents = Vector3(half, 1.0, half)
			rain.visibility_aabb = AABB(Vector3(-half - 5, -60, -half - 5), Vector3(half * 2 + 10, 90, half * 2 + 10))


# The camera can be hundreds of metres from the selected property.
# Measure the clear foreground from the focus as the player zooms out.
func set_view_dist(d: float) -> void:
	var cam := get_viewport().get_camera_3d() if is_inside_tree() else null
	var off := minf(d, maxf(cam.global_position.y, 0.0) * 1.6) if cam != null else d
	var moved := not is_equal_approx(d,view_dist)
	if not moved and absf(off - _eye_off) <= 0.02 * _eye_off:
		return
	view_dist = d
	_eye_off = off
	if moved:
		_view_fog()
		_near_light()
	_open_up()


# WHAT THE PICTURE ITSELF CAN ADD, WHERE IT CAN ADD IT. The shade that Godot finds for corners in the finished depth (SSAO)
# starts a hundredth of the distance off the wall (ssao.glsl), so with a reach of 0.7 m nothing is left of it 75 m away. The
# light spread the same way (SSIL) is faded out by 300 m. Both cost their full price from any height, at Ultra on four times
# the screen's pixels: so they run only where they show. (A tenth of slack, or a slow zoom would switch them to and fro.)
const CORNERS_TO := 170.0
const SPREAD_TO := 330.0
var _corners := false        # the setting has them
var _spread := false
var left_out := {}           # "ssao", "ssil": held off for a measurement (bench.gd)
func _near_light() -> void:
	var d := _near_part() if PhotoLook.on else 0.0      # (the look before has them from every height)
	env.set_meta("corners", _corners)                # (desk_preview.gd: its own camera stands close by)
	env.ssao_enabled = _corners and not left_out.has("ssao") and d < CORNERS_TO * (1.1 if env.ssao_enabled else 1.0)
	env.ssil_enabled = _spread and not left_out.has("ssil") and d < SPREAD_TO * (1.1 if env.ssil_enabled else 1.0)
	_contact_shadows()


# THE SUN'S SHADOWS FROM THE AIR. Godot looks up every point a little nearer to the sun than it is: `shadow_bias` hundredths of
# the depth of the shadow map's layer, more where the blur is over 1, and more again where two layers are blended
# (light_storage.cpp, scene_forward_clustered.glsl). From the usual 450 m those layers are a kilometre deep, and with the
# engine's own 0.1 that came to 1.5 and 3 m: no car, parapet, tank or cornice had a shadow. A seventh of it is still ten steps
# of a 16-bit map. Where there are layers they are cut round the spot one looks at and not the empty air before it, and one is
# read, not two.
#   And from above there is one layer, on the whole of the map, that ends where the ground leaves the picture. Four behind each
# other reached twice as far down as anything can be seen, the first held empty air, and each drew the same towers again: two to
# three times as much town as one. With the map to itself one is as fine as they were where one looks, and finer beyond.
#   Who looks along a street from far out has a sidewalk right in front of the eye. Cut round the spot they look at, the finest
# layer was 200 m long and a step of it as wide as a bollard: no walker, hydrant or sign had a shadow, and the one under a
# ledge ended in a comb. There the layers begin at the nearest ground in the picture, each so many times as long as the last.
var _sun_focus := 0.0        # how far off the spot is that one looks at; 0 on foot
var _sun_from := 0.0         # and the nearest ground in the picture; 0 in the look before
var _one_layer := false      # (also where the nearest roofs in the picture, 30 m up, are a good part of that way off)
func sun_reach(focus: float, reach: float) -> void:
	var fine := focus > 0.0 and _fine_shadows()
	var seen := _comes_down(0.0, -4.0) * 1.02 if fine else INF
	var one := fine and _comes_down(1.0, 30.0) > focus * (0.35 if _one_layer else 0.42)
	var from := _comes_down(1.0, 0.0) if _fine_shadows() else 0.0
	if from == INF: from = 0.0      # (no ground in the picture: who looks up at the towers)
	reach = minf(reach, seen)
	if absf(from - _sun_from) <= 0.04 * _sun_from: from = _sun_from
	if _sun_focus == focus and _sun_from == from and _one_layer == one and is_equal_approx(sun.directional_shadow_max_distance, reach): return
	sun.directional_shadow_max_distance = reach
	sun.directional_shadow_fade_start = 0.98 if reach == seen else 0.8      # (at its end there is nothing to fade into)
	_sun_focus = focus
	_sun_from = from
	_one_layer = one
	_sun_layers()
	_near_light()


# How far off, along the way one looks, the picture's upper edge (0) or lower edge (1) comes down to a height.
func _comes_down(edge: float, to: float) -> float:
	var cam := get_viewport().get_camera_3d()
	if cam == null: return INF if edge == 0.0 else 0.0
	var ray := cam.project_ray_normal(cam.get_viewport().get_visible_rect().size * Vector2(0.5, edge))
	return INF if ray.y > -0.02 else maxf(cam.global_position.y - to, 0.0) / -ray.y * ray.dot(-cam.global_basis.z)


# Where the first three layers end, in metres, for a spot so far off and the nearest ground in the picture. From above, where
# that is over three tenths of the way, only the spot counts.
static func layer_ends(spot: float, from: float) -> PackedFloat32Array:
	var out := PackedFloat32Array([0.5 * spot, 0.8 * spot, 1.25 * spot])
	if from > 0.0:
		from = maxf(from, 6.0)
		for i in 3: out[i] = minf(out[i], from * pow(2.5 * spot / from, 0.25 * (i + 1)))
	return out


# How far off the near part of the picture is: the spot one looks at, or nearer (as in layer_ends) for who looks along a street.
func _near_part() -> float:
	return minf(view_dist, 3.4 * _sun_from) if _sun_from > 0.0 else view_dist


func _fine_shadows() -> bool:
	return tier >= 1 and PhotoLook.has("shadows")


func _sun_layers() -> void:
	var fine := _fine_shadows()
	var far := sun.directional_shadow_max_distance
	var ends := layer_ends(maxf(_sun_focus, far / 2.5), _sun_from)
	sun.directional_shadow_split_1 = minf(ends[0] / far, 0.5) if fine else 0.06
	sun.directional_shadow_split_2 = minf(ends[1] / far, 0.75) if fine else 0.18
	sun.directional_shadow_split_3 = minf(ends[2] / far, 0.9) if fine else 0.45
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS if tier == 0 else (DirectionalLight3D.SHADOW_ORTHOGONAL if fine and _one_layer else DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS)
	sun.directional_shadow_blend_splits = not fine
	# (how far above a layer a tower may stand and still be drawn at its own height: with the engine's 20 m the soft edge of a
	# tall one came out kilometres wide, and let the sun through on to the street behind it)
	sun.directional_shadow_pancake_size = 200.0 if fine else 20.0
	sun.shadow_bias = ([0.1, 0.02, 0.015][tier]) if fine else 0.1
	sun.shadow_normal_bias = ([1.4, 1.0, 1.2][tier]) if fine else 1.4


# The last hand's breadth of a shadow, where a sill or a kerb is finer than the shadow map: a short ray toward the sun through
# the picture's own depth (Godot 4.8). It must be told how thick things are, as a share of their distance: 1.5 m here.
const CONTACT := "rendering/lights_and_shadows/contact_shadow/"
const CONTACT_TO := 260.0
var _contact := 0.0
func _contact_shadows() -> void:
	var near := _near_part()
	var on := tier == 2 and _fine_shadows() and near < CONTACT_TO * (1.1 if _contact > 0.0 else 1.0)
	var thick := clampf(1.5 / maxf(near, 8.0), 0.001, 0.02) if on else 0.0
	if (thick > 0.0) == (_contact > 0.0) and absf(thick - _contact) <= 0.1 * _contact: return
	_contact = thick
	ProjectSettings.set_setting(CONTACT + "enabled", on)
	if on:
		ProjectSettings.set_setting(CONTACT + "surface_thickness", thick)
		ProjectSettings.set_setting(CONTACT + "shadow_length", 1)
		sun.shadow_contact_shadows_blur = 0.25


func _view_fog() -> void:
	if _fog_street.is_empty() or PhotoLook.has("air"):      # (that haze is the air's own, the same from every height)
		return
	var k := smoothstep(120.0,1200.0,view_dist)
	var start: float = _fog_street[0]
	var end: float = _fog_street[1]
	if weather == "fog":
		# Preserve deliberately low visibility during a fog event.
		env.fog_depth_begin = lerpf(start,maxf(start,view_dist*0.9),k)
		env.fog_depth_end = lerpf(end,maxf(end,view_dist*4.0),k)
	else:
		# Never shorten visibility on an approach. Keep at least two
		# kilometres of gradual falloff beyond the clear part of the map.
		env.fog_depth_begin = maxf(start,220.0) + view_dist
		env.fog_depth_end = maxf(maxf(end,2400.0)+view_dist,view_dist*4.0)
		if weather not in ["rain", "snow"]:
			# Dry air tells within a few blocks of that, so those behind stand back from those in front.
			env.fog_depth_begin = maxf(minf(start,240.0),220.0) + view_dist
			env.fog_depth_end = env.fog_depth_begin + 2050.0 + view_dist*1.55
	env.fog_density = lerpf(_fog_street[2], _fog_street[2] * 0.85, k)
	env.fog_height_density = lerpf(_fog_street[3], 0.0, k)
