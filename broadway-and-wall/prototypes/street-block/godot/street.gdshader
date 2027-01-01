// A STRETCH OF STREET from one junction to the next, as a photograph shows it (photo_streets.gd lays one flat sheet for each). In
// pictures of New York from the air no two blocks of road have the same grey: they were paved in different years, dug up for pipes
// and closed again, and painted over that. All of it is drawn here from a few numbers a sheet carries and its own metres: nothing
// is laid on the road as geometry, and every line is measured against the pixel, so that it grows faint with distance and never crawls.
shader_type spatial;
#include "res://city_light.gdshaderinc"
#include "res://snow.gdshaderinc"
global uniform float pixel_share;   // how much of a drawn pixel the picture resolves (city.gd _pixel_share)
global uniform float city_wet;
global uniform vec4 photo_look;     // x: 1, and 0.6 on Low and Medium, which go without the flakes of the paint: no more reads than the plain road

uniform sampler2D tex_diff : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D tex_nor : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D noise : filter_linear_mipmap, repeat_enable;
uniform sampler2D chipped : filter_linear_mipmap, repeat_enable;      // (a finer one: lumps a tenth to a thirtieth of it across)

// Reflectances, red, green, blue. From nineteen photographs, each measured against its own sidewalk: weathered road 0.07 to 0.12 and
// neutral, road closed again a few years ago 0.07, bus lanes brick red, bike lanes hardly green, painted corners tan, cast iron half as
// bright as the road round it. Paint: 0.6 when new, what the wheels leave of it 0.35 (day_light.gdshaderinc has the units).
const vec3 WHITE = vec3(0.60, 0.595, 0.57);
const vec3 YELLOW = vec3(0.50, 0.288, 0.062);
const vec3 BUS = vec3(0.170, 0.082, 0.068);
const vec3 BIKE = vec3(0.068, 0.106, 0.075);
const vec3 TAN = vec3(0.265, 0.220, 0.165);
const vec3 IRON = vec3(0.048, 0.044, 0.042);
const vec3 TAR = vec3(0.025, 0.025, 0.027);

varying flat vec4 sheet;    // where it starts and ends along the street, and its kerbs, right and left of the middle, in metres
varying flat vec4 own;      // the middles of its crosswalks at the start and the end (-1: none, -2: it bends there), its seed, its tone
							// (a junction has the box to keep clear there, from where to where along the street, or -1, -1; road that is
							// painted off the way across its bars, and -2)
varying flat vec2 what;     // what is painted (see below), and how far the line between the two ways lies to the left
varying flat vec3 shape;    // half the width of its planted middle, how old its paint is, and which of its corners are painted tan
							// (1 at the start on the right, 2 on the left, 4 and 8 at the end)
// What was dug up along the whole of it, worked out once a corner: {from, its right edge, till, its left edge}
varying flat vec4 strip;    // a lane, or from a kerb to the middle, paved again
varying flat vec4 trench;   // for a pipe
varying flat vec4 trench2;
varying flat vec4 grey;     // how bright those three are beside the road; w how old the road is: 0 fresh, 1 old
varying flat vec4 seams;    // seams along the street, metres off its middle
varying flat vec4 pipes;    // what lies under its right and left half, metres off its middle, how often it was dug up, how bright that is
varying vec3 wp;

// a number 0 to 1 for each square of a grid, another for each sheet
float pick(float a, float b, float seed) { return csn_hash(vec2(a + seed * 211.0, b + seed * 37.0)); }

// UV: metres along the street and off its middle, to the left above zero.
// what.x counts up: middle line (0 none, 1 double yellow, 2 either side of a planted middle, 3 double at the ends and broken between)
//   + 4 x the right side + 32 x the left side (0 bare, 1 parked row and its line, 2 bus lane, 3 bike lane, 4 parked row without)
//   + 256 x the crosswalks (0 bars, 1 bars between two lines, 2 two lines) + 1024 where it is a junction
//   + 2048 x the ends whose crosswalk has no line to stop at (1 its start, 2 its end, 3 both)
float taken(float side) { return side < 0.5 ? 0.3 : (side < 1.5 ? 2.45 : (side < 2.5 ? 3.75 : (side < 3.5 ? 2.12 : 2.3))); }

void vertex() {
	wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	wp.y = 20.0 - 20.0 * COLOR.a;      // (its height is not asked for: metres from the edge of road that is painted off)
	sheet = CUSTOM0;
	own = CUSTOM1;
	what = UV2;
	shape = vec3(COLOR.r * 4.0, COLOR.g, floor(COLOR.b * 255.0 + 0.5));
	float seed = own.z, len = sheet.y - sheet.x;
	float age = smoothstep(0.050, 0.080, own.w);
	float dug_up = 0.35 + 0.65 * age;      // (a pipe bursts under a new street too)
	float sides = mod(what.x, 256.0);
	float right = -sheet.z + taken(floor(mod(sides, 32.0) / 4.0)), left = sheet.w - taken(floor(sides / 32.0));
	// (one lane, a half, or the row along a kerb; older roads have more of it)
	float h = pick(1.0, 1.0, seed), k = pick(1.0, 4.0, seed);
	float from = sheet.x + len * (0.6 * pick(1.0, 2.0, seed) - 0.25);
	vec2 wide = h < 0.5 ? vec2(-sheet.z - 1.0, k < 0.5 ? right : what.y) : vec2(k < 0.5 ? left : what.y, sheet.w + 1.0);
	strip = vec4(from, wide.x, from + 12.0 + len * (0.25 + 0.9 * pick(1.0, 3.0, seed)), wide.y);
	grey.x = pick(1.0, 5.0, seed) < 0.72 ? 0.70 + 0.16 * pick(1.0, 6.0, seed) : 1.12 + 0.12 * pick(1.0, 6.0, seed);
	if (pick(1.0, 7.0, seed) > 0.5 * dug_up) strip = vec4(-1e4);
	for (int i = 0; i < 2; i++) {
		float s = 20.0 + float(i) * 10.0;
		float mid = mix(-sheet.z + 1.5, sheet.w - 1.5, pick(s, 2.0, seed));
		float half_ = 0.35 + 0.4 * pick(s, 3.0, seed);
		float a = mix(sheet.x, sheet.y, 0.8 * pick(s, 4.0, seed) - 0.15);
		vec4 t = vec4(a, mid - half_, a + 9.0 + 60.0 * pick(s, 5.0, seed), mid + half_);
		if (pick(s, 7.0, seed) > 0.6 * dug_up) t = vec4(-1e4);
		float g = pick(s, 6.0, seed) < 0.8 ? 0.66 + 0.20 * pick(s, 8.0, seed) : 1.2;
		if (i == 0) { trench = t; grey.y = g; } else { trench2 = t; grey.z = g; }
	}
	grey.w = age;
	seams = vec4(right, left, mix(right, what.y, 0.5), mix(left, what.y, 0.5)) + 0.12;
	for (int i = 0; i < 4; i++) if (pick(50.0, float(i), seed) > 0.75 * age) seams[i] = 1e4;
	h = pick(60.0, 3.0, seed);
	pipes = vec4(mix(-sheet.z + 1.3, what.y - 1.3, pick(60.0, 1.0, seed)), mix(what.y + 1.3, sheet.w - 1.3, pick(60.0, 2.0, seed)),
		0.75 * h * h * dug_up, 0.60 + 0.18 * pick(60.0, 4.0, seed));
}

// how much of a pixel `px` wide round x lies between lo and hi
float within(float x, float lo, float hi, float px) {
	return clamp((min(x + 0.5 * px, hi) - max(x - 0.5 * px, lo)) / px, 0.0, 1.0);
}
float box(vec2 p, vec2 lo, vec2 hi, vec2 px) { return within(p.x, lo.x, hi.x, px.x) * within(p.y, lo.y, hi.y, px.y); }

// bars `wide` wide, one every `pitch`, the first starting at 0: the share of the pixel they cover, at any distance
float bars(float x, float pitch, float wide, float px) {
	float a = (x - 0.5 * px) / pitch, b = (x + 0.5 * px) / pitch, k = wide / pitch;
	return clamp(((floor(b) + min(fract(b) / k, 1.0)) - (floor(a) + min(fract(a) / k, 1.0))) * wide / px, 0.0, 1.0);
}

// a slow wandering -0.5 to 0.5 along x
float wander(float x, float salt, float seed) {
	float i = floor(x), f = fract(x);
	return mix(pick(i, salt, seed), pick(i + 1.0, salt, seed), f * f * (3.0 - 2.0 * f)) - 0.5;
}

// Road dug up between lo and hi and closed again `k` times as bright, with a seam of tar round it, `thick` or not there at all: as wide
// as `w`, which swells and runs out along the edge. Gives back how much of the pixel it covers.
float dug(vec2 p, vec2 px, vec2 lo, vec2 hi, float k, float thick, float w, inout float tone, inout float tar) {
	float here = box(p, lo, hi, px);
	tone *= mix(1.0, k, here);
	if (thick > 0.0) tar = max(tar, thick * (box(p, lo - w, hi + w, px) - box(p, lo + w, hi - w, px)));
	return here;
}

void fragment() {
	vec2 at = UV;
	vec2 px = max(pixel_share * fwidth(at), vec2(0.004));
	float pixel = max(px.x, px.y);
	// (small things are left out where a pixel is too large to show them: lines of tar 5 cm wide, and lids, grates and drips)
	float fine = 1.0 - smoothstep(0.30, 0.50, pixel);
	float things = 1.0 - smoothstep(0.26, 0.80, pixel);
	float seed = own.z;
	float age = grey.w;
	float quiet = floor(what.x / 2048.0);
	float painted = mod(what.x, 2048.0);
	bool junction = painted > 1023.5;
	painted = mod(painted, 1024.0);
	float walks = floor(painted / 256.0);
	painted = mod(painted, 256.0);
	float to_left = floor(painted / 32.0), to_right = floor(mod(painted, 32.0) / 4.0), line = mod(painted, 4.0);

	// the half of the street this is, the metres from its kerb, and its lanes, from the kerb in
	float off = at.y - what.y;
	bool left = off > 0.0;
	float side = left ? to_left : to_right;
	float kerb = left ? sheet.w - what.y : sheet.z + what.y;
	float from_kerb = kerb - abs(off);
	float in_kerb = junction ? 9.0 : from_kerb;      // (a junction's own kerbs are its corners)
	float row = taken(side);
	float room = max(kerb - row - shape.x, 1.0);
	float lanes = room >= 5.6 ? 2.0 : 1.0;
	float lane = room / lanes;
	float in_lane = from_kerb - row;      // metres from the outer edge of the first lane
	float off_lane = in_lane - (clamp(floor(in_lane / lane), 0.0, lanes - 1.0) + 0.5) * lane;      // from a lane's middle
	if (line < 0.5 && shape.x <= 0.0 && kerb - row < 2.57) off_lane = off;      // (one way, one lane down the middle of what the rows leave)
	float moving = step(0.0, in_lane);      // (the bigger street's lanes run on over a junction: one road, no slab let into it)

	// THE ROAD
	// (its stains are drawn out along the street, the way the wheels carry them)
	float n1 = texture(noise, wp.xz / 53.0 + seed).r - 0.5;
	// (pushed about by the coarse ones and off to the side: straight, a lane went light and dark again every 34 m)
	// (less over a wide junction, where 20 m side by side showed the folds of it)
	float n2 = texture(noise, vec2(at.x / 34.0 + (junction ? 0.3 : 0.8) * n1, at.y / 7.0 + at.x / 93.0) + seed * 3.0).r - 0.5;
	// (the fine ones turned against the street, 4 m a tile: straight and smaller, the same spot came back every two metres down a lane)
	vec2 turned = vec2(at.x * 0.23 + at.y * 0.10, at.y * 0.23 - at.x * 0.10) + seed;
	float n3 = texture(noise, turned).r - 0.5;
	float tone = own.w;
	float tar = 0.0;
	// (the saw's straight line has crumbled a little, a hole broken out by hand has no straight line at all)
	float w = 0.018 * clamp(0.7 + 5.0 * n3, 0.0, 2.0);
	vec2 sawn = at + n3 * 0.07;
	dug(sawn, px, strip.xy, strip.zw, grey.x, fine, w, tone, tar);
	dug(sawn, px, trench.xy, trench.zw, grey.y, 0.8 * fine, w, tone, tar);
	dug(sawn, px, trench2.xy, trench2.zw, grey.z, 0.8 * fine, w, tone, tar);
	float bare = 0.0;      // (dug up since the lines were painted)
	// a trench across the street, or half of it
	float cell = floor(at.x / 17.0);
	float h = pick(cell, 3.0, seed);
	if (h < 0.10 + 0.20 * age) {
		float reach = pick(cell, 3.2, seed), k = pick(cell, 3.3, seed);
		float a = (cell + 0.1 + 0.6 * pick(cell, 3.1, seed)) * 17.0 + (k - 0.5) * 0.2 * at.y;
		float s0 = reach < 0.55 ? -sheet.z - 1.0 : mix(-sheet.z, sheet.w, 0.15 + k * 0.4);
		float s1 = reach > 0.45 ? sheet.w + 1.0 : mix(-sheet.z, sheet.w, 0.45 + k * 0.4);
		// (filled by the barrow: one end of it darker than the other)
		bare = dug(at + n3 * 0.16, px, vec2(a, s0), vec2(a + 0.5 + 0.9 * reach, s1), h < 0.05 ? 1.2 : clamp(0.72 + 0.16 * k + 0.55 * n2 + 0.3 * n3, 0.58, 0.98), 0.8 * fine, w, tone, tar);
	}
	// and holes down to a pipe, one behind the other along it: a street has many of them or hardly any
	cell = floor(at.x / 6.3);
	float half_ = left ? 40.0 : 41.0;
	float holes = 1.0 - smoothstep(0.9, 1.5, pixel);
	if (holes > 0.0 && pick(cell, half_, seed) < pipes.z) {
		float k = pick(cell, half_ + 4.0, seed), m = pick(cell, half_ + 8.0, seed);
		vec2 size = vec2(0.9 + 4.6 * k * k, 0.8 + 1.4 * m * k);
		vec2 lo = vec2(cell * 6.3 + (6.3 - size.x) * pick(cell, half_ + 12.0, seed), (left ? pipes.y : pipes.x) - 0.5 * size.y + 0.5 * (m - 0.5));
		float as = mix(1.0, m > 0.9 ? 1.2 : pipes.w * (0.88 + 0.24 * fract(m * 9.0)), holes);
		if (fract(m * 7.0) < 0.45) {
			// (shoveled full and rolled: round, its edge ragged)
			vec2 from = at + n3 * 0.5 - lo - 0.5 * size;
			float here = clamp((1.0 - length(from / (0.5 * size))) * 0.5 * size.y / pixel + 0.5, 0.0, 1.0);
			tone *= mix(1.0, as, here);
			bare = max(bare, here * holes);
		} else bare = max(bare, holes * dug(at + n3 * 0.07, px, lo, lo + size, as, fract(m * 13.0) * fine, w, tone, tar));
	}
	float closed = tone / own.w;      // (below 1 where it was dug up and closed again)
	// IRON: a cover here and there down the middle of a lane, never on a line, some in a collar of concrete or newer asphalt, and valves
	// (the grates at the kerb are the town's own: streets.gd "drain")
	float lid = 0.0, iron = 1.0;
	cell = floor(at.x / 17.0);
	bool whole = line < 0.5 && shape.x <= 0.0 && kerb - row < 2.57;      // (one lane, both halves of it)
	float salt = whole ? 0.0 : floor(in_lane / lane) * 3.0 + (left ? 7.0 : 0.0);
	h = pick(cell, 8.0 + salt, seed);
	if (things > 0.0 && h < 0.46 && moving > 0.5 && (whole || lane > 2.3)) {
		float m = pick(cell, 8.2 + salt, seed);
		bool fresh = own.w < 0.055;
		float r = h < 0.10 ? 0.12 : 0.36;
		vec2 d = vec2(at.x - (cell + 0.1 + 0.8 * pick(cell, 8.1 + salt, seed)) * 17.0, off_lane - 0.5 * (m - 0.5));
		// (the collar's own grey is the road's, a shade up or down; its edge broken, as the holes'. Some hold two covers)
		vec2 e = abs(d + n3 * 0.12);
		if (h > 0.39) d.x = abs(d.x) - 0.56;
		float away = length(d);
		float soft = max(dot(px, abs(d)) / max(away, 0.001), 0.004);
		float small = min(1.0, 2.0 * r / soft);      // (smaller than the pixel: as faint as its share of it)
		lid = within(away, -r, r, soft) * small * things;
		float collar = h < 0.24 ? 0.0 : (h < 0.32 ? within(length(e), -0.62, 0.62, soft) * min(1.0, 1.2 / soft) : within(e.x, -0.72, h > 0.39 ? 1.30 : 0.72, px.x) * within(e.y, -0.66, 0.66, px.y));
		tone *= mix(1.0, m < 0.5 || fresh ? 1.32 : 0.74, collar * things);
		bare = max(bare, collar * things);
		iron = 1.0 + 0.35 * sin(away * 70.0) * sin(atan(d.y, d.x) * 12.0) * (1.0 - smoothstep(0.006, 0.03, pixel));
		iron *= 1.0 - 0.6 * within(away, r - 0.05, r - 0.02, soft);      // (the gap between it and its frame)
		// (polished by tyres: brighter than fresh asphalt, darker than old and than its collar)
		iron *= (fresh && h < 0.24 ? 1.5 : 0.95) * (0.8 + 0.4 * m);
	}
	// what the years do: a little lighter and darker, tyres that polish two tracks a lane, the oil between them where cars wait
	// (First Avenue and East Broadway: these blotches are 2 parts in 100, no more than its stones at 40 m)
	tone *= 1.0 + n1 * 0.08 + n2 * 0.14 + n3 * 0.08;
	float near_end = (own.y < 0.0 ? sheet.y : own.y) - at.x, near_start = at.x - (own.x < 0.0 ? sheet.x : own.x);
	float stands = junction ? 0.0 : moving * (1.0 - smoothstep(0.0, 24.0, left ? near_start - 3.0 : near_end - 3.0)) * step(0.0, left ? own.x : own.y);
	float oil = exp(-off_lane * off_lane / 0.16) * moving * (0.14 + 0.11 * stands) * clamp(1.0 + 1.6 * n2 + 1.0 * n3, 0.15, 1.5) * (0.4 + 0.6 * age);
	float track = abs(off_lane) - 0.84;
	track = exp(-track * track / 0.075) * moving;
	tone *= (1.0 - oil) * (1.0 + 0.09 * track * (1.0 + 2.0 * n2));
	if (things > 0.0 && (side > 0.5 && side < 1.5 || side > 3.5)) {
		// (and under the engines of the parked row)
		float bay = floor(at.x / 5.9);
		vec2 drip = vec2(at.x - (bay + 0.3 + 0.4 * pick(bay, 5.0, seed)) * 5.9, in_kerb - 1.25);
		tone *= 1.0 - 0.30 * things * age * pick(bay, 5.1, seed) * exp(-dot(drip, drip) / 0.22) * (1.0 + 1.5 * n3);
	}
	// dirt along the kerb, where no wheel goes
	tone *= 1.0 - 0.22 * smoothstep(0.7, 0.0, in_kerb) * (1.0 + 2.0 * n2);
	// CRACKS. The picture the stones come from has a wide one from top to bottom and a row of broken ones beside it: laid along the
	// street where two lanes meet, and aslant here and there. Drawn as lines they were ribbons of one width.
	float gap = 0.0;      // how wide open it is here
	float thin_ = 1.0;
	vec2 crack = vec2(0.0);      // metres across it and along it
	bool along = false;
	float kind = 0.0;
	if (pixel < 0.3 && (!junction || photo_look.x > 0.75)) {
		vec4 far = abs(vec4(at.y) - seams);
		float near = min(min(far.x, far.y), min(far.z, far.w));
		if (near < 0.55) {
			kind = near == far.x ? 7.0 : (near == far.y ? 7.2 : (near == far.z ? 7.4 : 7.6));
			float bend = wander(at.x * 0.13, kind, seed);
			crack = vec2(at.y - (near == far.x ? seams.x : (near == far.y ? seams.y : (near == far.z ? seams.z : seams.w))) - bend * 0.5 - wander(at.x * 0.8, kind + 0.1, seed) * 0.12, at.x + 2.0 * bend);      // (drawn out and pushed together: the same crack came back every 3.6 m)
			gap = smoothstep(-0.16, 0.04, wander(at.x * 0.055, kind + 0.05, seed)) * step(abs(crack.x), 0.18);
			along = gap > 0.0;
		}
		float bay = floor(at.x / 8.5);
		if (!along && pick(bay, 6.0, seed) < 0.55 * age) {
			float from = at.y - mix(-sheet.z, sheet.w, pick(bay, 6.3, seed)), reach = 1.0 + 4.0 * pick(bay, 6.4, seed);
			float off_ = at.x - (bay + 0.3 + 0.4 * pick(bay, 6.1, seed)) * 8.5 - from * (pick(bay, 6.2, seed) - 0.5) * 1.3 - wander(at.y * 0.9, 90.0 + bay, seed) * 0.5;
			crack = vec2(off_, at.y);
			kind = bay;
			gap = step(abs(off_), 0.18) * smoothstep(reach, reach * 0.6, abs(from));
		}
		// (none in iron, nor where the road was closed again since; 4 cm wide at most, and as faint as its share of a wider pixel)
		gap *= (1.0 - smoothstep(0.12, 0.3, pixel)) * (1.0 - max(bare, lid));
		thin_ = min(1.0, 0.04 / (along ? px.y : px.x));
	}

	// Asphalt is grey, black when fresh; only the palest has some of the warmth of its stones.
	vec3 col = tone * mix(vec3(1.0), vec3(1.05, 1.0, 0.92), smoothstep(0.075, 0.16, tone));
	float rough = 0.86 - 0.10 * track;

	// Close up: the stones in the asphalt. From a strip of a photograph between two of its cracks, turned over at either edge.
	// (Seen along a street a pixel is many times as long as it is wide, and holds fewer of them than that: they show to 60 m and more.)
	float close = 1.0 - smoothstep(0.02, 0.07, pixel);
	float held = photo_look.x > 0.75 ? 1.0 - smoothstep(0.08, 0.30, sqrt(px.x * px.y)) : close;
	vec2 st = at / 3.6 + vec2(seed * 7.0, floor(seed * 50.0) * 0.37);
	vec2 stone = vec2(0.19 + 0.27 * abs(fract(st.x * 1.85) * 2.0 - 1.0), st.y);
	vec2 gx = dFdx(st), gy = dFdy(st);
	float grain = 1.0;
	vec2 tilt = vec2(0.0);
	const vec3 even = vec3(0.333);
	if (held > 0.0) {
		tilt = (textureGrad(tex_nor, stone, gx, gy).rg * 2.0 - 1.0) * close;
		float apart = photo_look.x > 0.75 ? smoothstep(0.012, 0.03, pixel) : 0.0;
		if (apart < 1.0) grain = dot(textureGrad(tex_diff, stone, gx, gy).rgb, even) / max(dot(textureLod(tex_diff, stone, 6.0).rgb, even), 0.001);
		if (apart > 0.0) {
			// (turned over at its edges the strip makes rings and wings, which show from farther off than its stones. There it lies edge to edge,
			// each time farther along, and without its larger shapes)
			vec2 on = vec2(0.19 + 0.27 * fract(st.x * 3.7), st.y + 0.381 * floor(st.x * 3.7));
			grain = mix(grain, dot(textureGrad(tex_diff, on, gx, gy).rgb, even) / max(dot(textureLod(tex_diff, on, 5.0).rgb, even), 0.001), apart);
		}
	}
	if (gap > 0.0) {
		// (the wide crack at 0.122 of the picture's width, the broken ones at 0.755. Only its darks count, laid over the road's own stones:
		// taken whole, it was a strip of rougher grain with straight edges. Where a crack ends it grows narrower, not fainter)
		if (along) { gx = gx.yx; gy = gy.yx; }
		stone = vec2((fract(kind * 3.7 + seed * 9.0) < 0.3 ? 0.122 : 0.755) + crack.x / 2.7, crack.y / 3.6 + kind * 0.31);
		float dark = dot(textureGrad(tex_diff, stone, gx, gy).rgb, even) / 0.107;
		float below = gap * (1.0 - smoothstep(0.10, 0.18, abs(crack.x))) * mix(0.84, 1.0, smoothstep(0.003, 0.015, pixel));
		gap = 1.0 - smoothstep(0.3 * below, below + 0.001, dark);
		grain = mix(grain, min(grain, 0.7), gap);
	}

	// PAINT, and through it what the wheels have worn away
	float worn = shape.y;
	float chips = photo_look.x > 0.75 ? 1.0 - smoothstep(0.03, 0.25, pixel) : 0.0;      // (single chips, as long as a pixel can show them)
	vec3 white = WHITE * (1.0 - 0.28 * worn);
	float coat = 0.0;
	vec3 coating = white;
	if (!junction) {
		if (side > 1.5 && side < 2.5) {
			// a bus lane: whole for a few years, then thinned under the wheels and in spots, and gone where the road was dug up
			float red = within(in_kerb, 0.35, 3.55, px.y) * clamp(1.28 - 0.50 * worn - 0.25 * track * worn + n2 * 0.6 + n3 * 0.5, 0.0, 1.0);
			col = mix(col, BUS * (0.9 + 0.25 * n1 + 0.35 * n2) * clamp(0.55 + 4.0 * tone, 0.7, 1.15), red * smoothstep(0.76, 0.92, closed) * (1.0 - bare));
			coat = within(in_kerb, 3.55, 3.72, px.y);
		} else if (side > 2.5 && side < 3.5) {
			float green = within(in_kerb, 0.35, 1.98, px.y) * clamp(0.92 - 0.45 * worn + n2 * 0.9 + n3 * 0.7, 0.0, 1.0);
			col = mix(col, BIKE * (1.0 + 0.5 * n2), green * (1.0 - bare));
			coat = within(in_kerb, 1.98, 2.1, px.y);
		} else if (side > 0.5 && side < 1.5) {
			coat = within(in_kerb, 2.33, 2.44, px.y);
		}
		// these lines and the ones between the lanes stop where the crosswalk's stop line is, and go on round a bend (-2)
		float body = within(at.x, own.x < -1.5 ? sheet.x - 9.0 : (own.x < 0.0 ? sheet.x + 1.0 : own.x + 3.9), own.y < -1.5 ? sheet.y + 9.0 : (own.y < 0.0 ? sheet.y - 1.0 : own.y - 3.9), px.x);
		if (lanes > 1.5) coat = max(coat, within(in_lane, lane - 0.065, lane + 0.065, px.y) * bars(at.x - 1.5, 12.0, 3.0, px.x));
		coat *= body;
		// the line between the two ways
		float two = line < 0.5 ? 0.0 : (line < 1.5 || line > 2.5 ? within(off, 0.06, 0.18, px.y) + within(off, -0.18, -0.06, px.y) : within(abs(off), shape.x + 0.24, shape.x + 0.36, px.y));
		if (line > 2.5) {
			float mid = clamp(min(near_start, near_end) - 20.0, 0.0, 1.0);
			two = mix(two, within(off, -0.06, 0.06, px.y) * bars(at.x, 12.0, 3.0, px.x), mid);
		}
		two *= body;
		if (two > coat) { coat = two; coating = YELLOW * (1.0 - 0.25 * worn); }
		worn *= 0.6;      // (no wheel runs along a line: it lasts longer than a crosswalk)
		// The crosswalks: bars 0.33 m wide and 0.6 m apart, and behind each the line to stop at, for the half that comes to it.
		// Each was painted in its own year.
		for (int e = 0; e < 2; e++) {
			float mid = e == 0 ? own.x : own.y;
			float back = (e == 0 ? 1.0 : -1.0) * (at.x - mid);      // metres from the crosswalk's middle, away from the junction
			if (mid < 0.0 || back > 10.0) continue;
			// a corner where the parked row would begin: painted tan with two white lines round it, or barred aslant in one
			bool corner = mod(floor(shape.z / (e == 0 ? 1.0 : 4.0) / (left ? 2.0 : 1.0)), 2.0) > 0.5;
			if (corner) {
				float in_ = min(2.3 - in_kerb, 0.75 * (9.0 - back));      // (metres inside its edge)
				if (back > 1.9) {
					bool tan_ = photo_look.x < 0.75 || pick(13.0, float(e) + (left ? 2.0 : 0.0), seed) < 0.4;
					col = mix(col, TAN * (1.0 + 0.5 * n2 + 0.4 * n3), (tan_ ? 1.0 : 0.0) * within(in_, 0.0, 9.0, px.y) * (0.95 - 0.25 * worn) * (1.0 - bare));
					float second = tan_ ? within(in_, 0.16, 0.27, px.y) : within(in_, -0.05, 9.0, px.y) * bars((back + in_kerb) * 0.7071, 1.5, 0.28, pixel);
					coat = max(coat, max(within(in_, -0.14, -0.03, px.y), second));
				}
			}
			float wide = within(at.y, -sheet.z + 0.45, sheet.w - 0.45, px.y);
			float zebra = within(back, -1.55, 1.55, px.x) * bars(at.y + sheet.z - 0.5, 0.93, 0.33, px.y);
			float rails = within(abs(back), 1.55, 1.85, px.x);
			zebra = walks < 0.5 ? zebra : (walks < 1.5 ? max(zebra, rails) : rails);
			float stop = within(back, 3.5, 3.95, px.x) * within((e == 0 ? 1.0 : -1.0) * off, shape.x + 0.1, kerb - (corner ? 2.4 : 0.45), px.y);
			if (e == 0 ? mod(quiet, 2.0) > 0.5 : quiet > 1.5) stop = 0.0;
			zebra = max(zebra * wide, stop);
			if (zebra > coat) {
				coat = zebra;
				worn = 0.3 + 0.7 * pick(12.0, float(e), seed);
				coating = WHITE * (1.0 - 0.28 * worn);
			}
		}
	}
	if (junction && own.y > own.x && photo_look.x > 0.75) {
		// the box to keep clear (own.x to own.y along the street): a white net, slantwise, in a frame; every wheel that turns wears it
		vec2 in_ = min(at - vec2(own.x, 1.5 - sheet.z), vec2(own.y, sheet.w - 1.5) - at);
		float net = max(bars((at.x + at.y) * 0.7071, 1.83, 0.10, pixel), bars((at.x - at.y) * 0.7071, 1.83, 0.10, pixel));
		coat = within(min(in_.x, in_.y), 0.0, 99.0, pixel) * max(net, within(min(in_.x, in_.y), 0.0, 0.10, pixel));
		worn = 0.8 + 0.2 * shape.y;
	}
	if (junction && own.y < -1.5) {
		// road left over where streets meet askew: bars 0.4 m wide and 2.4 m apart, a line round them
		coat = within(wp.y, 0.0, 99.0, pixel) * max(bars(dot(at, vec2(cos(own.x), sin(own.x))), 2.4, 0.4, pixel), within(wp.y, 0.0, 0.15, pixel));
		worn = 0.3 + 0.5 * shape.y;
	}
	if (coat > 0.0) {
		// What is left of it. It lies on the road like a skin and comes off in whole pieces with ragged edges, most of them where the
		// wheels run, and what stays there is thinned: tyres grind it off the stones first, down to white specks between them, 1 cm and
		// less (First Avenue from the sidewalk). Where a pixel holds many stones it takes the share of them.
		float thin = 1.0 - worn * (0.10 + 0.50 * track) * clamp(1.0 + 3.0 * n3, 0.1, 1.7);
		float stays = thin * (0.96 - worn * (0.05 + 0.24 * track));
		if (chips > 0.0) {
			float lump = textureLod(chipped, turned * 0.7, max(log2(pixel * 256.0 / 5.7), 0.0)).r - 0.5;
			float piece = smoothstep(-0.05, 0.05, 0.34 - worn * (0.06 + 0.26 * track) + 0.35 * n3 + lump + 0.10 * (min(grain, 2.0) - 1.0));
			stays = mix(stays, thin * piece, chips);
			float by_stone = 1.0 - smoothstep(0.006, 0.03, pixel);
			float soft = mix(0.5, 0.14, by_stone);
			float low = mix(0.5, clamp(0.5 + 0.75 * (grain - 0.93), 0.0, 1.0), by_stone);
			stays = clamp((mix(stays, mix(-0.14, 1.14, stays), by_stone) - low) / (2.0 * soft) + 0.5, 0.0, 1.0);
		}
		coat *= stays * (1.0 - 0.95 * bare);
	}
	tar *= (0.35 + 0.65 * age) * (1.0 - 0.6 * coat);
	col = mix(col, TAR, tar * 0.8);
	rough = mix(rough, 0.7, tar * 0.8);
	col = mix(mix(col, coating, coat), IRON * iron, lid);
	rough = mix(mix(rough, 0.6, coat), 0.66, lid);
	col *= 1.0 - mix(0.5, 0.85, close) * thin_ * gap;

	// The stones again, as light and dark and as a rough surface.
	vec3 lay = vec3(0.0, 1.0, 0.0);      // the surface's own up, in the world
	if (held > 0.0) {
		// (old road has lost the tar between its stones, and the brightest are three times its mean; fresh road and wheel tracks are smooth.
		// Past 1, to give back what the card's filter takes: grain 0.43 to 0.57 of the mean on First Avenue, 0.30 here without)
		col *= max(1.0 + (grain - 1.0) * mix(0.75, 1.3, age) * (1.0 - 0.35 * track) * (1.0 - max(0.5 * coat, 0.8 * lid)) * held, 0.2);
		col = min(col, vec3(0.85));      // (no stone in the paint gives back more light than it gets)
		lay = normalize(vec3(tilt.x, 1.6 + coat, tilt.y));
	}

	// rain: dark and shining, standing water in the low places and along the kerb (as ground.gdshader has it)
	if (city_wet > 0.001) {
		col *= 1.0 - 0.38 * city_wet;
		rough = mix(rough, mix(0.23, 0.41, n3 + 0.5), city_wet * 0.9);
		float low = textureLod(noise, wp.xz / 14.0 + 0.19, clamp(log2(pixel * 256.0 / 14.0), 0.0, 8.0)).r * 0.7 + (n3 + 0.5) * 0.3;
		float pool = smoothstep(1.0 - city_wet * 0.5, 1.04 - city_wet * 0.5, low);
		pool = max(pool, smoothstep(0.35, 0.0, in_kerb) * smoothstep(0.35, 0.5, low) * city_wet);
		col = mix(col, col * 0.56, pool);
		rough = mix(rough, 0.065, pool);
		lay = normalize(mix(lay, vec3(0.0, 1.0, 0.0), max(city_wet * 0.5, pool * 0.9)));
	}
	// snow: ploughed and salted, dark wet asphalt with grey slush in patches, the wheels' tracks clear of it
	if (city_snow > 0.001) {
		float drift = csn_drift(wp.xz);
		float lies = smoothstep(0.1, 0.5, city_snow);
		float slush = smoothstep(0.52, 0.84, drift) * smoothstep(0.2, 0.7, city_snow) * (1.0 - 0.7 * track);
		col *= 1.0 - 0.4 * lies;
		rough = mix(rough, 0.25, lies);
		col = mix(col, vec3(0.55, 0.56, 0.58) * (0.85 + 0.2 * drift), slush * 0.85);
		rough = mix(rough, 0.55, slush);
	}
	ALBEDO = max(col, vec3(0.004));
	ROUGHNESS = clamp(rough, 0.045, 1.0);
	NORMAL = normalize((VIEW_MATRIX * vec4(lay, 0.0)).xyz);
	mat4 lit = city_lit(VERTEX, NORMAL, VIEW, INV_VIEW_MATRIX, ROUGHNESS, 0.0, 1.0);
	IRRADIANCE = lit[0];
	RADIANCE = lit[1];
}
