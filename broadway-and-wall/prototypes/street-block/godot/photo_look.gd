# THE PHOTOGRAPHIC LOOK: what makes the city read as a photograph of New York by day. Settings, City look: New, or Before for
# the one there was (city.gd apply_tier). Each part below also has a switch of its own, so that the benchmark can time it alone.
extends RefCounted

#   light   every spot's own shade (city_light.gd)
#   shadows the sun's shadows of small things from the air (atmosphere.gd sun_reach)
#   air     the haze between here and there (city_air.gd)
#   camera  exposure and the curve from light to picture
#   glass   what windows mirror
#   sea     the water
#   shore   the low city across it (far_shore.gd), and docks and rocks along this one (photo_shore.gd)
#   lots    empty lots in use, yards between the houses, cars parked at both kerbs (open_lots.gd)
# Always with it, and free: the measured sun and sky, and what the ground gives back of them.
const PARTS := ["light", "shadows", "air", "camera", "glass", "sea", "shore", "lots"]
static var on := true
static var told := false      # a flag for pictures decides, not the player's choice
static var without := {}      # parts left out (bench.gd, pictures)
static var lean := false      # Low and Medium (city.gd apply_tier): of the new look only what costs nothing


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
# A city's ground lies at the dark end of those: nobody washes it. In twelve photographs of New York from the air sunlit asphalt
# is drawn at 96 to 135 and sidewalks at 155 to 211, which is 8 to 10 and 18 to 23 in a hundred: two to one.
const GROUND := {
	"asphalt": Vector3(0.093, 0.091, 0.089), "avenue": Vector3(0.090, 0.087, 0.082), "alley": Vector3(0.102, 0.099, 0.093),
	"trench": Vector3(0.050, 0.049, 0.048), "gutter": Vector3(0.130, 0.124, 0.112),
	"sidewalk": Vector3(0.212, 0.203, 0.186), "kerbstone": Vector3(0.245, 0.240, 0.229), "land": Vector3(0.165, 0.157, 0.142),
	"forecourt": Vector3(0.150, 0.142, 0.128), "plazapave": Vector3(0.212, 0.197, 0.173), "plazastone": Vector3(0.234, 0.224, 0.208),
	"esplanade": Vector3(0.168, 0.158, 0.142), "coping": Vector3(0.213, 0.204, 0.189), "court": Vector3(0.200, 0.186, 0.160),
	"grass": Vector3(0.053, 0.071, 0.027), "meadow": Vector3(0.060, 0.075, 0.031),
	"vacant": Vector3(0.158, 0.136, 0.104), "shoulder": Vector3(0.15, 0.13, 0.096), "soil": Vector3(0.066, 0.051, 0.036),
	"playsoft": Vector3(0.165, 0.052, 0.032), "buslane": Vector3(0.26, 0.065, 0.05), "bikelane": Vector3(0.075, 0.19, 0.09),
}
const WALKS := [Vector3(0.214, 0.205, 0.187), Vector3(0.165, 0.122, 0.099), Vector3(0.190, 0.184, 0.172), Vector3(0.152, 0.157, 0.159),
	Vector3(0.222, 0.208, 0.184)]
const PAINT := {"white": Vector3(0.50, 0.495, 0.47), "yellow": Vector3(0.48, 0.275, 0.06)}


# the measured tones, handed to the paving's materials (streets.gd ground_materials)
static func tone_ground(M: Dictionary) -> void:
	for k in GROUND:
		if M.get(k) is ShaderMaterial: M[k].set_shader_parameter("photo_tone", GROUND[k])
	for i in mini(WALKS.size(), M.walks.size()): M.walks[i].set_shader_parameter("photo_tone", WALKS[i])
	for k in PAINT: M[k].set_shader_parameter("photo_tone", PAINT[k])


# (x is 1, and 0.6 on Low and Medium: a shader whose measured surface costs more than its colours asks for more than 0.75)
static func apply() -> void:
	RenderingServer.global_shader_parameter_set("photo_look", Vector4((0.6 if lean else 1.0) * float(has("tones")), float(has("glass")), float(has("sun")), float(has("sea"))))


# What the pictures of concrete and granite (world.gd _std: cornices and copings of the older buildings, curbs, quays) are
# multiplied by in kit.gdshader. The concrete's was taken in yellow light, its mean gives back 0.27 red, 0.24 green and 0.16
# blue: made neutral here, as bright as it was. The granite's gives back 0.08, which is soot: a clean curb measures about 0.27,
# so it is raised to that, and no tint of it past 0.35.
static func stone(picture: String, tint: Color) -> Vector3:
	if picture == "concrete_wall_008": return Vector3(0.895, 1.004, 1.475)
	if picture == "granite_tile": return Vector3.ONE * minf(4.4, 4.5 / maxf(tint.srgb_to_linear().g, 0.01))
	return Vector3.ONE


# A material of one plain stone: what makes its color the one that wall_look.gdshaderinc wall_paint gives its wall.
static func plain_stone(stone_color: Color) -> Vector3:
	var c := stone_color.srgb_to_linear()
	var red := c.r / maxf(c.g, 0.0001)
	var blue := c.b / maxf(c.g, 0.0001)
	var light := c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722
	var less := (minf(light, 0.16) + 0.34 * maxf(light - 0.16, 0.0) + 0.21 * maxf(light - 0.45, 0.0)) / maxf(light, 0.001)
	var own := Vector3(maxf(c.r, 0.0001), maxf(c.g, 0.0001), maxf(c.b, 0.0001))
	var slate := smoothstep(1.04, 1.16, blue / maxf(red, 1.0))
	var apart := maxf(slate, (1.0 - smoothstep(0.94, 1.0, red)) * (1.0 - smoothstep(0.96, 1.02, blue)))
	var mine := own.lerp(Vector3.ONE * light, lerpf(0.34, 0.66, slate))
	var pale := smoothstep(0.12, 0.28, light) * (1.0 - smoothstep(1.5, 2.2, red))
	blue = minf(blue, lerpf(blue, 0.86, 0.5 * pale)) + 0.03 * pale
	blue = maxf(blue, lerpf(blue, 0.5, 0.6))
	red = lerpf(red, 1.0, 0.5 * pale) if red < 0.98 else red * (1.0 + 0.05 * pale)
	var o := Vector3(red, 1.0, blue)
	o *= light / o.dot(Vector3(0.2126, 0.7152, 0.0722))
	red = (o.x - o.z) / maxf(light, 0.001)
	if red > 0.85: o = Vector3.ONE * light + (o - Vector3.ONE * light) * (0.85 + 0.42 * (red - 0.85)) / red
	return o.lerp(mine, apart) * less / own


# DAYLIGHT AS NEW YORK MEASURES IT. The clear hours of Central Park, LaGuardia and Kennedy in the typical year that EnergyPlus
# publishes (about 3,000), by the sun's height in degrees: thousand lux square to the sun (beam), and from the whole sky on
# the flat (dome). A unit of Godot's light is 25 thousand lux here. Two airs: the middle of those hours, 24 km of visibility,
# and their clearest tenth, 80 km, which is the air of the photos one takes from a helicopter.
# The colours are worked out, linear, for a camera balanced to 5,500 K: sunlight of 5,900 K through that much clean air, ozone
# and haze, scattered over and over between the sky and a town that gives back a tenth (city_air.gdshaderinc has the air).
# The light of the whole sky that comes out is scaled to the one measured (gain). `sun` has luminance 1; `dome_light` is what
# the whole sky gives level ground. What the air near the ground hands on of all the light in it: `low` looking down, `level`
# away from the sun, `side` more toward it. The same for the whole column, `sky_level` at the horizon and `sky_top` overhead:
# the sky's light that was scattered more than once.
const KLX := 25.0
const HEIGHT := [5.0, 12.5, 22.5, 32.5, 42.5, 55.0, 70.0]
const AIRS := [{
	"beam": [12.0, 30.6, 58.5, 69.2, 75.7, 80.3, 82.5],
	"dome": [4.5, 8.0, 11.5, 14.7, 17.4, 19.3, 21.0],
	"gain": [0.625, 0.915, 0.784, 0.855, 0.918, 0.949, 0.995],
	"sun": [Vector3(1.524, 0.917, 0.283), Vector3(1.199, 0.981, 0.602), Vector3(1.092, 0.995, 0.777), Vector3(1.051, 0.999, 0.856),
		Vector3(1.031, 1.001, 0.899), Vector3(1.017, 1.002, 0.930), Vector3(1.009, 1.003, 0.949)],
	"dome_light": [Vector3(0.172, 0.183, 0.178), Vector3(0.280, 0.326, 0.375), Vector3(0.382, 0.469, 0.602), Vector3(0.477, 0.598, 0.811),
		Vector3(0.556, 0.708, 0.990), Vector3(0.611, 0.784, 1.123), Vector3(0.659, 0.853, 1.241)],
	"low": [Vector3(0.057, 0.053, 0.043), Vector3(0.109, 0.112, 0.107), Vector3(0.185, 0.196, 0.203), Vector3(0.247, 0.267, 0.291),
		Vector3(0.301, 0.328, 0.368), Vector3(0.350, 0.383, 0.435), Vector3(0.390, 0.428, 0.490)],
	"level": [Vector3(0.111, 0.110, 0.095), Vector3(0.188, 0.208, 0.216), Vector3(0.266, 0.307, 0.358), Vector3(0.330, 0.388, 0.478),
		Vector3(0.382, 0.455, 0.576), Vector3(0.424, 0.505, 0.650), Vector3(0.465, 0.555, 0.720)],
	"side": [Vector3(0.336, 0.261, 0.138), Vector3(0.543, 0.498, 0.359), Vector3(0.572, 0.575, 0.503), Vector3(0.491, 0.517, 0.501),
		Vector3(0.375, 0.408, 0.421), Vector3(0.233, 0.260, 0.283), Vector3(0.112, 0.128, 0.144)],
	"sky_level": [Vector3(0.122, 0.121, 0.105), Vector3(0.206, 0.229, 0.239), Vector3(0.288, 0.335, 0.395), Vector3(0.353, 0.420, 0.523),
		Vector3(0.405, 0.487, 0.626), Vector3(0.445, 0.535, 0.699), Vector3(0.482, 0.581, 0.764)],
	"sky_top": [Vector3(0.124, 0.128, 0.120), Vector3(0.204, 0.234, 0.260), Vector3(0.285, 0.342, 0.425), Vector3(0.362, 0.445, 0.581),
		Vector3(0.440, 0.544, 0.727), Vector3(0.526, 0.648, 0.870), Vector3(0.635, 0.777, 1.034)],
}, {
	"beam": [17.0, 46.0, 76.0, 86.0, 89.5, 91.0, 91.0],
	"dome": [4.6, 7.1, 9.0, 10.5, 12.2, 14.0, 15.1],
	"gain": [1.388, 1.212, 1.000, 1.028, 1.134, 1.259, 1.340],
	"sun": [Vector3(1.337, 0.959, 0.414), Vector3(1.121, 0.993, 0.709), Vector3(1.048, 1.001, 0.852), Vector3(1.021, 1.003, 0.914),
		Vector3(1.007, 1.003, 0.947), Vector3(0.997, 1.004, 0.970), Vector3(0.992, 1.004, 0.985)],
	"dome_light": [Vector3(0.155, 0.188, 0.224), Vector3(0.222, 0.290, 0.408), Vector3(0.272, 0.366, 0.557), Vector3(0.312, 0.427, 0.672),
		Vector3(0.360, 0.495, 0.796), Vector3(0.411, 0.568, 0.925), Vector3(0.441, 0.612, 1.008)],
	"low": [Vector3(0.072, 0.077, 0.077), Vector3(0.125, 0.142, 0.161), Vector3(0.196, 0.222, 0.261), Vector3(0.253, 0.286, 0.343),
		Vector3(0.303, 0.344, 0.419), Vector3(0.352, 0.401, 0.494), Vector3(0.387, 0.440, 0.545)],
	"level": [Vector3(0.140, 0.157, 0.158), Vector3(0.210, 0.254, 0.309), Vector3(0.271, 0.335, 0.438), Vector3(0.317, 0.393, 0.529),
		Vector3(0.362, 0.450, 0.616), Vector3(0.407, 0.506, 0.702), Vector3(0.437, 0.542, 0.757)],
	"side": [Vector3(0.246, 0.214, 0.132), Vector3(0.333, 0.330, 0.272), Vector3(0.310, 0.329, 0.318), Vector3(0.244, 0.269, 0.284),
		Vector3(0.184, 0.209, 0.235), Vector3(0.120, 0.140, 0.166), Vector3(0.058, 0.069, 0.086)],
	"sky_level": [Vector3(0.144, 0.161, 0.162), Vector3(0.215, 0.261, 0.317), Vector3(0.278, 0.343, 0.450), Vector3(0.324, 0.402, 0.544),
		Vector3(0.369, 0.459, 0.634), Vector3(0.413, 0.515, 0.720), Vector3(0.442, 0.550, 0.773)],
	"sky_top": [Vector3(0.123, 0.142, 0.154), Vector3(0.183, 0.228, 0.293), Vector3(0.236, 0.302, 0.417), Vector3(0.280, 0.360, 0.514),
		Vector3(0.330, 0.425, 0.614), Vector3(0.389, 0.500, 0.725), Vector3(0.442, 0.562, 0.812)],
}]
const GREY := Vector3(0.975, 1.0, 1.04)      # the light under a lid of cloud


static func at_height(what: String, el: float, clear: float):
	var k := 1
	while k < HEIGHT.size() - 1 and el > HEIGHT[k]: k += 1
	var t := clampf((el - HEIGHT[k - 1]) / (HEIGHT[k] - HEIGHT[k - 1]), 0.0, 1.0)
	var a: Array = AIRS[0][what]
	var b: Array = AIRS[1][what]
	return lerp(lerp(a[k - 1], a[k], t), lerp(b[k - 1], b[k], t), clear)


# The light of an hour: the sun `el` degrees up toward `dir`, `dull` how far the cloud has closed, `clear` how clear the air is
# (0 and 1: the two above). Under a closed sky the sun is an eighth of itself and the sky evenly grey, three times as bright
# overhead as at the horizon (the CIE's overcast sky).
static func day(el: float, dir: Vector3, dull: float, clear := 1.0) -> Dictionary:
	var sun: Vector3 = at_height("sun", el, clear) * (at_height("beam", el, clear) / KLX * lerpf(1.0, 0.12, dull))
	var most := maxf(sun.x, maxf(sun.y, sun.z))
	var grey: Vector3 = GREY * at_height("dome", el, 0.0) / KLX * 1.1
	var d := {"dir": dir, "sun": sun, "color": screen(sun / most), "energy": most, "gain": at_height("gain", el, clear), "deck": 12.0 * dull * dull,
		"clear": clear, "side": at_height("side", el, clear) * (1.0 - dull)}
	var closed := {"low": 0.25, "level": 0.55, "sky_level": 0.43, "sky_top": 1.29, "dome_light": 1.0}
	for k in closed: d[k] = lerp(at_height(k, el, clear), grey * closed[k], dull)
	return d


# The light in the shade of an open place, as one colour and its strength: what the whole sky gives, half of it on a wall, and
# what the sunlit ground before it hands on. In a street some half of it arrives (`seen`).
static func shade(d: Dictionary, seen := 1.0) -> Array:
	var c: Vector3 = d.dome_light * 0.55 * seen + d.sun * maxf(d.dir.y, 0.2) * 0.09
	var most := maxf(c.x, maxf(c.y, c.z))
	return [screen(c / most), most]


static func screen(c: Vector3) -> Color:
	return Color(c.x, c.y, c.z).linear_to_srgb()


# the same numbers for every material (day_light.gdshaderinc)
static func publish(d: Dictionary) -> void:
	var tell := func(name: String, v: Vector3, w := 0.0): RenderingServer.global_shader_parameter_set(name, Vector4(v.x, v.y, v.z, w))
	tell.call("day_sun", d.dir, d.deck)
	tell.call("day_beam", d.sun * 0.25, d.gain)
	tell.call("day_dome", d.dome_light, d.clear)
	for k in ["low", "level", "side", "sky_level", "sky_top"]: tell.call("day_" + k, d[k])


# THE AIR. At 24 km of visibility a wall 1 km off keeps 85 parts in a hundred of its own light and gets the rest from the haze
# (city_air.gd). The share lost a metre, by how hazy the game's weather is: its clear days (0.6) have 80 km, which runs through
# the middle of six daylight air photos of New York whose darks could be measured near and far; a fair day (1.0) has 46.
const VISIBILITY := 24000.0

static func lost(haze: float, clear := 1.0) -> float:
	return maxf(3.912 / VISIBILITY * maxf(haze, 0.6) * lerpf(0.5, 1.0, smoothstep(0.6, 3.5, haze)), 3.912 / lerpf(40000.0, 80000.0, clear))


# Which of the two airs that is: 1 the clearest, 0 the middle one and everything thicker. Summer's clear days are never as clear
# as winter's: the clearest tenth of each month's own clear hours (2,586 hours at three New York stations, EnergyPlus typical
# year), on this scale, each month with half of its neighbours'.
const MONTHS := [1.0, 1.0, 0.98, 0.83, 0.50, 0.28, 0.30, 0.40, 0.52, 0.67, 0.89, 1.0]

static func clearness(haze: float, month := 1) -> float:
	return MONTHS[clampi(month, 1, 12) - 1] * (1.0 - smoothstep(0.6, 1.6, haze))


# how fast each colour goes, against green: small particles take more blue than red, clean air still more so
static func takes(clear: float) -> Vector3: return Vector3(0.83, 1.0, 1.35).lerp(Vector3(0.79, 1.0, 1.46), clear)


# the haze's own light seen along `v` (city_air.gdshaderinc air_glow, for where the engine's fog has to do)
static func glow(v: Vector3, d: Dictionary) -> Vector3:
	var c := v.dot(d.dir)
	var toward := maxf(Vector2(v.x, v.z).normalized().dot(Vector2(d.dir.x, d.dir.z).normalized()), 0.0)
	var clean := lerpf(0.07, 0.24, d.clear)
	var drawn := Vector3(0.90, 1.0, 1.0) * Vector3.ONE.lerp(Vector3(d.sun.y / d.sun.x, 1.0, d.sun.y / d.sun.z), 0.10)
	return drawn * (d.sun * 0.25 * ((1.0 - clean) * 0.5486 * pow(maxf(1.4225 - 1.3 * c, 0.05), -1.5) + clean * 0.75 * (1.0 + c * c)) + d.low.lerp(d.level + d.side * toward * toward, exp(2.7 * minf(v.y, 0.0))))


# THE CAMERA. Its exposure follows the light, as a photographer's does: the same picture from a bright day and a dim one.
static var exposure := 0.72

static func expose(el: float, clear := 1.0) -> float:
	var light: float = at_height("beam", el, clear) * 0.55 + at_height("dome", el, clear)
	var usual: float = at_height("beam", 38.0, 0.0) * 0.55 + at_height("dome", 38.0, 0.0)
	return exposure * usual / light


# A street deep between towers has a tenth of the light of an open square, its walls a twentieth of a wall in the sun. Cameras and
# developers hold the shade against that: in 22 daylight air photos the same wall is 4.4 to 23 times as bright in the sun as in
# the shade, in the middle 6.7, where the light alone with a camera's contrast would make it 30 to 100 down there. So a deep
# spot is lifted, the deeper the more: by the power HOLD.y of what it gets against an open place, which itself keeps its light
# (HOLD.x; lifted by a third as well, the same wall stood only 3.8 to 1 and the town looked lit from everywhere). That is done to
# the light and not to the picture, so no edge can have a halo (city_light.gdshaderinc).
# Down in a street all of it is lifted, by HOLD_NEAR: whoever takes a picture there opens for the shade they stand in. In four
# daylight photos from streets the road is 7 to 20 times as bright in the sun as in the shade, on the screen; with the lift of the
# air ours is 17 to 40 times as bright, with this one 9 to 21, and with 1.9 white cars shone in the shade.
static var HOLD := Vector2(0.95, 0.35)
static var HOLD_NEAR := 1.5

# From light to picture as cameras draw it: the middle of what 14 cameras' own pictures do (Nikon, Canon, Sony, Fujifilm, Pentax
# and Olympus), in half stops from six under the middle grey to four over it. Steep in the middle, a soft toe, white 3.4 stops
# up (CLIP); the engine's own mappers lift the darks and hold the brights back in grey. Cameras and raw developers also take
# the lens's stray light off again: BLACK, as a share of the light that makes white paper.
const CAMERA := [3.8, 5.0, 6.6, 8.7, 11.7, 16.2, 22.2, 30.2, 40.0, 53.3, 71.2, 93.2, 117.6, 143.1, 169.4, 194.0, 217.4, 236.3, 248.1, 254.7, 255.0]
const CLIP := 1.912
const ALONE := 1.32      # a building by itself, or seen from a roof near by, is taken 0.4 stops more open than a city from the air
const BLACK := 0.006
static var _curves: Array[ImageTexture] = []      # one for each step of the white balance
static var _codes := PackedFloat32Array()      # the curve alone

static func developed(light: float) -> float:
	var x := maxf(light - BLACK, 0.0) * CLIP / (CLIP - BLACK)
	if x <= 0.0: return 0.0
	var at := 2.0 * (log(x / 0.18) / log(2.0) + 6.0)
	if at < 0.0: return CAMERA[0] / 255.0 * pow(2.0, 0.5 * at)
	var i := mini(int(at), CAMERA.size() - 2)
	return cubic_interpolate(CAMERA[i], CAMERA[i + 1], CAMERA[maxi(i - 1, 0)], CAMERA[mini(i + 2, CAMERA.size() - 1)], minf(at - i, 1.0)) / 255.0


# THE WHITE BALANCE goes with the eye: from the air the sun's light is white. Down in a street, where much of what is seen has only
# the sky's blue light, a camera sets itself for both: in those 16 photos the road in the sun has b* +3 and in the shade -5, with
# the sun's light as white ours had -2 and -10. Red and blue are weighed by this much (WARM) down there.
#   From the air the same goes for a look toward the sun, which shows the town its shaded sides. In ten photos with the sun ahead or to
# the side the middle tones have as much blue as red (1.01), and in those with the sun behind it is the same; ours stood at 0.88 with
# the sun behind and at 1.12 to 1.22 toward it. So there it goes a fifth further than in a street (TOWARD).
const WARM := Vector2(1.05, 0.88)
const WARM_STEPS := 5
const TOWARD := 1.2

# as the table the engine reads each color through, in even steps of the screen's own scale; `warm` from 0 (the air) to 1 (a street)
# and TOWARD
static func curve(warm := 0.0) -> ImageTexture:
	if _curves.is_empty():
		for i in 1024: _codes.append(1.0 if i == 1023 else clampf(developed(Color((i + 0.5) / 1024.0, 0.0, 0.0).srgb_to_linear().r * CLIP), 0.0, 1.0))
		for step in ceili(WARM_STEPS * TOWARD) + 1: _curves.append(_balanced(float(step) / WARM_STEPS))
	return _curves[roundi(clampf(warm, 0.0, TOWARD) * WARM_STEPS)]


static func _balanced(warm: float) -> ImageTexture:
	# (a color's light times g: on the screen's scale, above its first few steps, a shift of the whole by g to the power 1/2.4)
	var red := pow(lerpf(1.0, WARM.x, warm), 1.0 / 2.4)
	var blue := pow(lerpf(1.0, WARM.y, warm), 1.0 / 2.4)
	var n := _codes.size()
	var a := Image.create(n, 1, false, Image.FORMAT_RGBAH)
	for i in n:
		var c := _codes[i]
		if warm > 0.0:
			var x := (i + 0.5) / n + 0.055
			var burnt := smoothstep(0.94, 1.0, (i + 0.5) / n)      # (what is burnt out is white in any light)
			a.set_pixel(i, 0, Color(lerpf(_code_at((x * red - 0.055) * n - 0.5), 1.0, burnt * burnt), c, lerpf(_code_at((x * blue - 0.055) * n - 0.5), 1.0, burnt * burnt)))
		else: a.set_pixel(i, 0, Color(c, c, c))
	return ImageTexture.create_from_image(a)


static func _code_at(at: float) -> float:
	var i := clampi(int(at), 0, _codes.size() - 2)
	return lerpf(_codes[i], _codes[i + 1], clampf(at - i, 0.0, 1.0))
