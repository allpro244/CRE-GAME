# THE PHOTOGRAPHIC LOOK: what makes the city read as a photograph of New York by day. Settings, City look: New, or Before for
# the one there was (city.gd apply_tier). Each part below also has a switch of its own, so that the benchmark can time it alone.
extends RefCounted

#   light   every spot's own shade (city_light.gd)
#   shadows the sun's shadows of small things from the air (atmosphere.gd sun_reach)
#   air     the haze between here and there (city_air.gd)
#   camera  exposure and the curve from light to picture
#   glass   what windows mirror
#   sea     the water
#   shore   the low city across it (far_shore.gd)
# Always with it, and free: the measured sun and sky, and what the ground gives back of them.
const PARTS := ["light", "shadows", "air", "camera", "glass", "sea", "shore"]
static var on := true
static var told := false      # a flag for pictures decides, not the player's choice
static var without := {}      # parts left out (bench.gd, pictures)


static func has(part: String) -> bool:
	return on and not without.has(part)


# --photo, --photo-off, --photo-off=air,sea: for pictures and for timing a part alone ("tones" and "sun" can be left out too)
static func from_args() -> void:
	for a in OS.get_cmdline_user_args():
		if a == "--photo" or a == "--photo-off":
			on = a == "--photo"
			told = true
		elif a.begins_with("--photo-off="):
			for k in a.get_slice("=", 1).split(",", false): without[k] = true
		elif a.begins_with("--photo-exposure="): exposure = float(a.get_slice("=", 1))


# What the ground gives back of the light that falls on it, red, green and blue. The game's roads gave back 2 to 3 parts in a
# hundred: next to walls of 50 they were black slots, and their shade had nothing in it. Weathered road asphalt measures 7 to
# 20 (SLUM, the spectral library of urban materials, Kotthaus et al. 2014, samples A001 to A010), weathered cement and
# concrete 21 to 38 (C001 to C008), granite 34 to 52 (G001 to G004), brick 13 to 26 (B004 to B013). Paint on the road is what
# is left of it after some years of wheels.
const GROUND := {
	"asphalt": Vector3(0.135, 0.129, 0.118), "avenue": Vector3(0.115, 0.111, 0.104), "alley": Vector3(0.15, 0.141, 0.126),
	"trench": Vector3(0.062, 0.061, 0.059), "gutter": Vector3(0.17, 0.163, 0.147),
	"sidewalk": Vector3(0.29, 0.277, 0.252), "kerbstone": Vector3(0.265, 0.258, 0.243), "land": Vector3(0.2, 0.19, 0.172),
	"forecourt": Vector3(0.225, 0.212, 0.19), "plazapave": Vector3(0.27, 0.25, 0.218), "plazastone": Vector3(0.29, 0.278, 0.258),
	"esplanade": Vector3(0.19, 0.178, 0.16), "coping": Vector3(0.25, 0.24, 0.222), "court": Vector3(0.24, 0.223, 0.19),
	"grass": Vector3(0.062, 0.085, 0.03), "meadow": Vector3(0.078, 0.1, 0.037),
	"vacant": Vector3(0.158, 0.136, 0.104), "shoulder": Vector3(0.15, 0.13, 0.096), "soil": Vector3(0.066, 0.051, 0.036),
	"playsoft": Vector3(0.165, 0.052, 0.032), "buslane": Vector3(0.26, 0.065, 0.05), "bikelane": Vector3(0.075, 0.19, 0.09),
}
const WALKS := [Vector3(0.295, 0.283, 0.258), Vector3(0.21, 0.13, 0.094), Vector3(0.245, 0.238, 0.224), Vector3(0.165, 0.166, 0.168),
	Vector3(0.305, 0.28, 0.238)]
const PAINT := {"white": Vector3(0.5, 0.49, 0.46), "yellow": Vector3(0.47, 0.3, 0.055)}


# the measured tones, handed to the paving's materials (streets.gd ground_materials)
static func tone_ground(M: Dictionary) -> void:
	for k in GROUND:
		if M.get(k) is ShaderMaterial: M[k].set_shader_parameter("photo_tone", GROUND[k])
	for i in mini(WALKS.size(), M.walks.size()): M.walks[i].set_shader_parameter("photo_tone", WALKS[i])
	for k in PAINT: M[k].set_shader_parameter("photo_tone", PAINT[k])


static func apply() -> void:
	RenderingServer.global_shader_parameter_set("photo_look", Vector4(float(has("tones")), float(has("glass")), float(has("sun")), float(has("sea"))))


# What the pictures of concrete and granite (world.gd _std: cornices and copings of the older buildings, curbs, quays) are
# multiplied by in kit.gdshader. The concrete's was taken in yellow light, its mean gives back 0.27 red, 0.24 green and 0.16
# blue: made neutral here, as bright as it was. The granite's gives back 0.08, which is soot: a clean curb measures about 0.27,
# so it is raised to that, and no tint of it past 0.35.
static func stone(picture: String, tint: Color) -> Vector3:
	if picture == "concrete_wall_008": return Vector3(0.895, 1.004, 1.475)
	if picture == "granite_tile": return Vector3.ONE * minf(4.4, 4.5 / maxf(tint.srgb_to_linear().g, 0.01))
	return Vector3.ONE


# DAYLIGHT AS NEW YORK MEASURES IT. The clear hours of Central Park, LaGuardia and Kennedy in the typical year that EnergyPlus
# publishes (2,408 of them), medians by the sun's height in degrees: thousand lux square to the sun, and from the whole sky on
# the flat. A unit of Godot's light is 25 thousand lux here, so the sun of an ordinary afternoon stays the 3.0 it was.
const KLX := 25.0
const HEIGHT := [5.0, 12.5, 22.5, 32.5, 42.5, 55.0, 70.0]
const BEAM := [12.0, 30.6, 58.5, 69.2, 75.7, 80.3, 82.5]
const DOME := [4.5, 8.0, 11.5, 14.7, 17.4, 19.3, 21.0]
# The colours are worked out, linear, for a camera balanced to 5,500 K: sunlight of 5,900 K through that much clean air, ozone
# and haze of 24 km visibility (the middle of those clear hours), scattered over and over between the sky and a town that gives
# back a tenth (city_air.gdshaderinc has the air). The light of the whole sky that comes out is within a fifth of the one
# measured above and is scaled to it (GAIN). The sun, luminance 1:
const SUN := [Vector3(1.524, 0.917, 0.283), Vector3(1.199, 0.981, 0.602), Vector3(1.092, 0.995, 0.777), Vector3(1.051, 0.999, 0.856),
	Vector3(1.031, 1.001, 0.899), Vector3(1.017, 1.002, 0.930), Vector3(1.009, 1.003, 0.949)]
# what the air near the ground hands on of all the light in it, looking down, level away from the sun, and more toward it
const LOW := [Vector3(0.057, 0.053, 0.043), Vector3(0.109, 0.112, 0.107), Vector3(0.185, 0.196, 0.203), Vector3(0.247, 0.267, 0.291),
	Vector3(0.301, 0.328, 0.368), Vector3(0.350, 0.383, 0.435), Vector3(0.390, 0.428, 0.490)]
const LEVEL := [Vector3(0.111, 0.110, 0.095), Vector3(0.188, 0.208, 0.216), Vector3(0.266, 0.307, 0.358), Vector3(0.330, 0.388, 0.478),
	Vector3(0.382, 0.455, 0.576), Vector3(0.424, 0.505, 0.650), Vector3(0.465, 0.555, 0.720)]
const SIDE := [Vector3(0.336, 0.261, 0.138), Vector3(0.543, 0.498, 0.359), Vector3(0.572, 0.575, 0.503), Vector3(0.491, 0.517, 0.501),
	Vector3(0.375, 0.408, 0.421), Vector3(0.233, 0.260, 0.283), Vector3(0.112, 0.128, 0.144)]
# the same for the whole column of air, at the horizon and overhead: the sky's light that was scattered more than once
const SKY_LEVEL := [Vector3(0.122, 0.121, 0.105), Vector3(0.206, 0.229, 0.239), Vector3(0.288, 0.335, 0.395), Vector3(0.353, 0.420, 0.523),
	Vector3(0.405, 0.487, 0.626), Vector3(0.445, 0.535, 0.699), Vector3(0.482, 0.581, 0.764)]
const SKY_TOP := [Vector3(0.124, 0.128, 0.120), Vector3(0.204, 0.234, 0.260), Vector3(0.285, 0.342, 0.425), Vector3(0.362, 0.445, 0.581),
	Vector3(0.440, 0.544, 0.727), Vector3(0.526, 0.648, 0.870), Vector3(0.634, 0.777, 1.034)]
const GAIN := [0.625, 0.915, 0.784, 0.855, 0.918, 0.949, 0.995]
const GREY := Vector3(0.975, 1.0, 1.04)      # the light under a lid of cloud


static func at_height(table: Array, el: float):
	for i in range(1, HEIGHT.size()):
		if el <= HEIGHT[i]: return lerp(table[i - 1], table[i], clampf((el - HEIGHT[i - 1]) / (HEIGHT[i] - HEIGHT[i - 1]), 0.0, 1.0))
	return table[-1]


# The light of an hour: the sun `el` degrees up toward `dir`, `dull` how far the cloud has closed. Under a closed sky the sun is
# an eighth of itself and the sky evenly grey, three times as bright overhead as at the horizon (the CIE's overcast sky).
static func day(el: float, dir: Vector3, dull: float) -> Dictionary:
	var sun: Vector3 = at_height(SUN, el) * (at_height(BEAM, el) / KLX * lerpf(1.0, 0.12, dull))
	var most := maxf(sun.x, maxf(sun.y, sun.z))
	var grey: Vector3 = GREY * at_height(DOME, el) / KLX * 1.1
	var d := {"dir": dir, "sun": sun, "color": screen(sun / most), "energy": most, "gain": at_height(GAIN, el), "deck": 12.0 * dull * dull,
		"low": lerp(at_height(LOW, el), grey * 0.25, dull), "level": lerp(at_height(LEVEL, el), grey * 0.55, dull),
		"side": at_height(SIDE, el) * (1.0 - dull),
		"sky_level": lerp(at_height(SKY_LEVEL, el), grey * 0.43, dull), "sky_top": lerp(at_height(SKY_TOP, el), grey * 1.29, dull)}
	return d


# The light in the shade of an open place, as one colour and its strength: what the whole sky gives, half of it on a wall, and
# what the sunlit ground before it hands on. In a street some half of it arrives (`seen`).
static func shade(d: Dictionary, seen := 1.0) -> Array:
	var c: Vector3 = (d.sky_level + d.sky_top) * 0.5 * seen * 0.75 + d.sun * maxf(d.dir.y, 0.2) * 0.09
	var most := maxf(c.x, maxf(c.y, c.z))
	return [screen(c / most), most]


static func screen(c: Vector3) -> Color:
	return Color(c.x, c.y, c.z).linear_to_srgb()


# the same numbers for every material (day_light.gdshaderinc)
static func publish(d: Dictionary) -> void:
	var tell := func(name: String, v: Vector3, w := 0.0): RenderingServer.global_shader_parameter_set(name, Vector4(v.x, v.y, v.z, w))
	tell.call("day_sun", d.dir, d.deck)
	tell.call("day_beam", d.sun * 0.25, d.gain)
	for k in ["low", "level", "side", "sky_level", "sky_top"]: tell.call("day_" + k, d[k])


# THE AIR. At 24 km of visibility a wall 1 km off keeps 85 parts in a hundred of its own light and gets the rest from the haze
# (city_air.gd). The share lost a metre, by how hazy the game's weather is: its clear days (0.6) have 80 km, which runs through
# the middle of six daylight air photos of New York whose darks could be measured near and far; a fair day (1.0) has 46.
const VISIBILITY := 24000.0

static func lost(haze: float) -> float:
	return 3.912 / VISIBILITY * maxf(haze, 0.6) * lerpf(0.5, 1.0, smoothstep(0.6, 3.5, haze))


# the haze's own light seen along `v` (city_air.gdshaderinc air_glow, for where the engine's fog has to do)
static func glow(v: Vector3, d: Dictionary) -> Vector3:
	var c := v.dot(d.dir)
	var toward := maxf(Vector2(v.x, v.z).normalized().dot(Vector2(d.dir.x, d.dir.z).normalized()), 0.0)
	return d.sun * 0.25 * (0.5102 * pow(maxf(1.4225 - 1.3 * c, 0.05), -1.5) + 0.0525 * (1.0 + c * c)) + d.low.lerp(d.level + d.side * toward * toward, exp(2.7 * minf(v.y, 0.0)))


# THE CAMERA. Its exposure follows the light, as a photographer's does: the same picture from a bright day and a dim one.
static var exposure := 0.72

static func expose(el: float) -> float:
	var light: float = at_height(BEAM, el) * 0.55 + at_height(DOME, el)
	var usual: float = at_height(BEAM, 38.0) * 0.55 + at_height(DOME, 38.0)
	return exposure * usual / light


# From light to picture as cameras draw it: the middle of what 14 cameras' own pictures do (Nikon, Canon, Sony, Fujifilm, Pentax
# and Olympus), in half stops from six under the middle grey to four over it. Steep in the middle, a soft toe, white 3.4 stops
# up (CLIP); the engine's own mappers lift the darks and hold the brights back in grey. Cameras and raw developers also take
# the lens's stray light off again: BLACK, as a share of the light that makes white paper.
const CAMERA := [3.8, 5.0, 6.6, 8.7, 11.7, 16.2, 22.2, 30.2, 40.0, 53.3, 71.2, 93.2, 117.6, 143.1, 169.4, 194.0, 217.4, 236.3, 248.1, 254.7, 255.0]
const CLIP := 1.912
const ALONE := 1.32      # a building by itself, or seen from a roof near by, is taken 0.4 stops more open than a city from the air
const BLACK := 0.006
static var _curve: ImageTexture

static func developed(light: float) -> float:
	var x := maxf(light - BLACK, 0.0) * CLIP / (CLIP - BLACK)
	if x <= 0.0: return 0.0
	var at := 2.0 * (log(x / 0.18) / log(2.0) + 6.0)
	if at < 0.0: return CAMERA[0] / 255.0 * pow(2.0, 0.5 * at)
	var i := mini(int(at), CAMERA.size() - 2)
	return cubic_interpolate(CAMERA[i], CAMERA[i + 1], CAMERA[maxi(i - 1, 0)], CAMERA[mini(i + 2, CAMERA.size() - 1)], minf(at - i, 1.0)) / 255.0


# as the table the engine reads each color through, in even steps of the screen's own scale
static func curve() -> ImageTexture:
	if _curve == null:
		var n := 1024
		var a := Image.create(n, 1, false, Image.FORMAT_RGBAH)
		for i in n:
			var y := 1.0 if i == n - 1 else clampf(developed(Color((i + 0.5) / n, 0.0, 0.0).srgb_to_linear().r * CLIP), 0.0, 1.0)
			a.set_pixel(i, 0, Color(y, y, y))
		_curve = ImageTexture.create_from_image(a)
	return _curve
