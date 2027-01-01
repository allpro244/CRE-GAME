// THE GROUND OF AN EMPTY LOT AND OF A YARD, as the photographic look has it from High up (open_lots.gd lays it; the other look and
// Low and Medium keep ground.gdshader's gravel and weeds). In photographs of New York from the air no two open lots are alike: a black
// car park lies beside pale trampled dirt, an old factory's floor, brush with paths through it. So each lot brings its kind and a few
// numbers of its own, and what tells it from the next is its tone and its wear, which still show from a kilometre off.
shader_type spatial;
#include "res://city_light.gdshaderinc"
#include "res://snow.gdshaderinc"
global uniform float pixel_share;   // how much of a drawn pixel the picture resolves (city.gd _pixel_share)
global uniform float city_wet;
global uniform float city_season;

uniform sampler2D asphalt : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D asphalt_nor : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D gravel : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D gravel_nor : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D concrete : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D noise : filter_linear_mipmap, repeat_enable;

// what a lot is (open_lots.gd has the same numbers)
const float WILD = 0.0;      // brush, weeds and bare earth
const float CARS = 1.0;      // a car park's asphalt
const float STALLS = 2.0;    // ... and a row of its bays, lying on it: UV metres along the row and out from its back
const float STORE = 3.0;     // a contractor's yard: rolled gravel and dirt
const float CLEARED = 4.0;   // what a wrecker leaves: pale dirt and brick dust
const float FLOOR = 5.0;     // the concrete floor of what stood there
const float GARDEN = 6.0;    // a community garden's paths
const float HEAP = 7.0;      // soil, sand, rubble or gravel in a pile
const float BED = 8.0;       // what grows in a garden's boxes
const float YARD = 9.0;      // the concrete or asphalt behind a house

varying flat vec4 lot;       // its kind, its own number, how worn it is, one more
varying flat vec4 size;      // where its gate is, how far in its lanes turn, how wide a bay is, its bearing
varying vec4 side;           // metres from its four longest sides
varying vec3 wp;

void vertex() {
	wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	lot = vec4(floor(COLOR.r * 15.0 + 0.5), COLOR.gba);
	side = CUSTOM0;
	size = CUSTOM1;
}

// (whole numbers: open_lots.gd works out the same, and stands its brush where the ground is green)
float pick(ivec2 p, uint salt) {
	uint h = uint(p.x) * 73856093u ^ uint(p.y) * 19349663u ^ salt * 83492791u;
	h = (h ^ (h >> 13u)) * 1274126177u;
	h ^= h >> 16u;
	return float(h & 65535u) / 65535.0;
}

float field(vec2 p, uint salt) {
	ivec2 i = ivec2(floor(p));
	vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(pick(i, salt), pick(i + ivec2(1, 0), salt), f.x), mix(pick(i + ivec2(0, 1), salt), pick(i + ivec2(1, 1), salt), f.x), f.y);
}

// how much of a pixel `px` wide round x lies between lo and hi
float within(float x, float lo, float hi, float px) {
	return clamp((min(x + 0.5 * px, hi) - max(x - 0.5 * px, lo)) / px, 0.0, 1.0);
}

// bars `wide` wide, one every `pitch`, the first starting at 0: the share of the pixel they cover, at any distance
float bars(float x, float pitch, float wide, float px) {
	float a = (x - 0.5 * px) / pitch, b = (x + 0.5 * px) / pitch, k = wide / pitch;
	return clamp(((floor(b) + min(fract(b) / k, 1.0)) - (floor(a) + min(fract(a) / k, 1.0))) * wide / px, 0.0, 1.0);
}

// how far to the side of a way one is that comes in at the gate `gx` and turns off, `deep` metres in, to the right (1) or left (-1)
float way_off(vec2 p, float gx, float deep, float r, float to) {
	vec2 q = vec2((p.x - gx) * to, p.y - deep);
	if (q.y < 0.0) return q.x;
	return q.x < r ? r - length(q - vec2(r, 0.0)) : r - q.y;
}

void fragment() {
	float kind = lot.x;
	float seed = lot.y;
	uint own = uint(seed * 255.0 + 0.5);
	vec2 at = UV;
	vec2 px = max(pixel_share * fwidth(at), vec2(0.004));
	float pixel = max(pixel_share * length(fwidth(wp.xz)) * 0.7, 0.004);
	// (turned with the lot, so that what was dug and poured there lies square to it)
	float cs = cos(size.w), sn = sin(size.w);
	vec2 p = vec2(wp.x * cs - wp.z * sn, -wp.x * sn - wp.z * cs);
	float n1 = texture(noise, p / 43.0 + seed * 7.0).r - 0.446;
	float n2 = texture(noise, vec2(p.x * 0.083 + p.y * 0.036, p.y * 0.083 - p.x * 0.036) + n1 * 0.6 + seed).r - 0.446;
	// (pushed about by the widest: left straight, the same spot came back every four metres)
	float n3 = texture(noise, vec2(p.x * 0.19 - p.y * 0.115, p.y * 0.19 + p.x * 0.115) + n1 * vec2(0.55, -0.45)).r - 0.446;
	float fine = 1.0 - smoothstep(0.30, 0.50, pixel);
	float worn = lot.z;
	vec3 col;
	float rough = 0.9;
	float photo = 0.9;
	int grain = 0;      // whose photograph it has close up: 0 gravel, 1 asphalt, 2 concrete
	float green = -1.0;      // how thick the weeds stand on the whole: none at 0, half the ground covered at 0.5

	// from the nearest sides in: sweepings, sand and weeds gather along some of them, on others nothing does
	float rim = 0.0;
	for (int i = 0; i < 4; i++) {
		float h = pick(ivec2(i, 77), own);
		float wide = h < 0.38 ? 0.25 : 2.6 * (h - 0.25);
		rim = max(rim, 1.0 - smoothstep(0.0, max(wide * (1.0 + 2.2 * n2 + 1.6 * n3), 0.06), side[i]));
	}

	if (kind == CARS || kind == STALLS) {
		// From the black of a fresh sealcoat to the grey of an old one's stones. Filled holes, seams of tar, the silt of dried puddles.
		grain = 1;
		col = mix(vec3(0.047, 0.047, 0.049), vec3(0.122, 0.117, 0.107), worn);
		float tar = 0.0;
		vec2 id = floor(p / vec2(11.0, 7.0));
		float h = pick(ivec2(id), own);
		if (h < 0.42) {
			vec2 s = vec2(1.6, 1.2) + vec2(7.0, 4.5) * vec2(pick(ivec2(id), own + 1u), pick(ivec2(id), own + 2u));
			vec2 lo = id * vec2(11.0, 7.0) + (vec2(11.0, 7.0) - s) * pick(ivec2(id), own + 3u);
			float in_ = within(p.x, lo.x, lo.x + s.x, pixel) * within(p.y, lo.y, lo.y + s.y, pixel);
			float over = within(p.x, lo.x - 0.03, lo.x + s.x + 0.03, pixel) * within(p.y, lo.y - 0.03, lo.y + s.y + 0.03, pixel);
			col *= mix(1.0, h < 0.3 ? 0.66 + 0.2 * worn : 1.3, in_);
			tar = (over - in_) * fine;
		}
		if (fine > 0.0) {
			// (one seam a strip, wandering; some strips have none)
			float strip = floor(p.x / 5.3);
			if (pick(ivec2(int(strip), 5), own) < 0.25 + 0.5 * worn) {
				float run = (strip + 0.5) * 5.3 + 2.2 * (field(vec2(p.y * 0.21, strip), own + 9u) - 0.5) + 0.5 * (field(vec2(p.y * 1.3, strip), own + 10u) - 0.5);
				tar = max(tar, within(p.x, run - 0.025, run + 0.025, pixel) * smoothstep(0.35, 0.55, field(vec2(p.y * 0.13, strip + 40.0), own + 11u)) * fine);
			}
		}
		// (quieter than dirt is: with as much of the wide patches it looked like the shadows of clouds)
		col *= 1.0 + n1 * 0.26 + n2 * 0.20 + n3 * 0.34;
		float silt = smoothstep(0.05, 0.50, n2 + 0.45 * n1 + 0.7 * n3) * (0.3 + 0.7 * worn);
		col = mix(col, vec3(0.136, 0.127, 0.110), silt * 0.26);
		col = mix(col, vec3(0.030, 0.030, 0.032), tar * 0.8);
		rough = 0.85 - 0.15 * tar;
		if (kind == STALLS) {
			// oil where the engines stood, the line between two bays, and at the back a concrete bumper in some lots
			float bay = floor(at.x / size.z);
			vec2 in_bay = vec2(at.x - (bay + 0.5) * size.z, at.y);
			float h = pick(ivec2(int(bay), 21), own + uint(size.x));
			vec2 drip = vec2(in_bay.x + 0.5 * (h - 0.5), (in_bay.y - (h < 0.7 ? 1.2 : 3.7)) * 0.7);
			col *= 1.0 - (0.18 + 0.34 * h) * exp(-dot(drip, drip) / (0.10 + 0.22 * h)) * (1.0 - smoothstep(0.8, 1.6, pixel));
			float line = bars(at.x + 0.05, size.z, 0.10, px.x) * within(at.y, 0.1, 4.9, px.y);
			line *= clamp(1.1 - 0.95 * lot.w + 2.0 * n3 + 1.2 * n2, 0.0, 1.0);
			col = mix(col, lot.w > 0.72 ? vec3(0.46, 0.29, 0.075) : vec3(0.52, 0.515, 0.49), line);
			if (fract(seed * 31.0) < 0.45) {
				float bar = within(in_bay.x, -0.85, 0.85, px.x) * within(at.y, 0.55, 0.72, px.y);
				col = mix(col, vec3(0.27, 0.265, 0.245), bar);
			}
		} else {
			col = mix(col, vec3(0.128, 0.113, 0.086), rim * 0.45);
			green = rim * (0.42 + 1.2 * n2);
		}
	} else if (kind == STORE || kind == CLEARED) {
		bool dirt = kind == CLEARED;
		// Dirt dries pale and holds its damp in the low places; a blade pushed it level, and its streaks run with the lot. Brick dust where
		// the walls came down.
		col = dirt ? mix(vec3(0.152, 0.131, 0.102), vec3(0.230, 0.205, 0.164), worn) : mix(vec3(0.120, 0.114, 0.103), vec3(0.200, 0.187, 0.162), worn);
		float streak = texture(noise, vec2(p.x * 0.014 + seed, p.y * 0.17 + 0.12 * n2)).r - 0.446;
		float crumbs = field(p / 0.36, own) - 0.5;
		float damp = 1.0 - smoothstep(-0.34, 0.12, n1 + 0.45 * n3 + 0.5 * streak);
		col *= mix(vec3(1.0), vec3(0.74, 0.71, 0.68), damp * (dirt ? 0.8 : 0.6));
		col = mix(col, dirt ? vec3(0.190, 0.136, 0.108) : vec3(0.208, 0.203, 0.190), smoothstep(0.04, 0.20, n1 - 0.5 * n3) * 0.5 * lot.w);
		col *= 1.0 + streak * 0.50 + n2 * 0.22 + n3 * 0.30 + 0.26 * crumbs * (1.0 - smoothstep(0.12, 0.36, pixel));
		// the ways its trucks take from the gate: beaten dark and hard, a track for either wheel, and a second one that turns off sooner
		float ruts = 0.0, beaten = 0.0;
		for (int i = 0; i < 3; i++) {
			float to = (pick(ivec2(i, 31), own) < 0.5) == (i == 1) ? 1.0 : -1.0;
			float deep = size.y * (0.10 + 0.34 * float(i)) + 2.0 * pick(ivec2(i, 32), own);
			float off = way_off(at, size.x + (pick(ivec2(i, 33), own) - 0.5) * 1.6, deep, 5.5 + 4.0 * pick(ivec2(i, 34), own), to) + 1.6 * n1;
			ruts = max(ruts, within(abs(off), 0.68, 1.05, pixel));
			beaten = max(beaten, smoothstep(2.3, 1.2, abs(off)));
		}
		col *= 1.0 - 0.13 * beaten;
		col = mix(col, col * (dirt ? vec3(0.66, 0.64, 0.62) : vec3(0.72, 0.71, 0.70)), ruts * clamp(0.75 + 3.0 * n3, 0.0, 1.0));
		if (!dirt) {
			// (oil, a drum's worth here and there)
			vec2 id = floor(p / 4.7);
			vec2 drop = p / 4.7 - id - 0.25 - 0.5 * vec2(pick(ivec2(id), own + 20u), pick(ivec2(id), own + 21u));
			float big = pick(ivec2(id), own + 22u);
			col *= 1.0 - (big < 0.22 ? 0.34 : 0.0) * (1.0 - smoothstep(0.0, 0.03 + 0.16 * big, dot(drop, drop) + 0.07 * n3)) * (1.0 - smoothstep(0.5, 1.4, pixel));
		}
		green = max(rim * (0.50 + 1.1 * n2), smoothstep(-0.10, 0.40, n1 + 0.4 * n2) * 0.62 * lot.w) * (1.0 - 0.8 * beaten) * (dirt ? 0.72 : 0.9);
	} else if (kind == FLOOR) {
		// The floor of what stood there, by its rooms: each poured or tiled for itself. Grass in the joints, holes where it is gone.
		grain = 2;
		vec2 bay = vec2(5.2, 6.4) + 2.5 * vec2(pick(ivec2(1, 41), own), pick(ivec2(2, 41), own));
		vec2 id = floor(p / bay);
		float h = pick(ivec2(id), own + 5u);
		float pair = pick(ivec2(floor(id * 0.5)), own + 6u);      // (rooms of four bays)
		col = mix(vec3(0.145, 0.139, 0.127), vec3(0.218, 0.209, 0.190), worn) * (0.86 + 0.28 * h);
		if (pair < 0.16) col *= vec3(0.80, 0.57, 0.46);                                    // red quarry tile
		else if (pair < 0.28) col *= vec3(0.50, 0.50, 0.52);                               // tarred
		else if (pair < 0.36) col *= vec3(0.66, 0.80, 0.68);                               // green paint
		col *= 1.0 + n1 * 0.6 + n2 * 0.45 + n3 * 0.35;
		vec2 f = abs(fract(p / bay + 0.5) - 0.5) * bay;
		float joint = max(within(f.x, -1.0, 0.03 + 0.05 * h, pixel), within(f.y, -1.0, 0.03 + 0.05 * h, pixel));
		col *= 1.0 - 0.5 * joint;
		float gone = smoothstep(0.10, 0.52, n2 + 0.45 * n3 + 0.16 * (field(wp.xz / 0.55, 14u) - 0.5));
		col = mix(col, vec3(0.140, 0.122, 0.095) * (1.0 + n3), gone * 0.7);
		green = max(joint * (0.45 + 1.4 * n2), max(gone * 0.62, rim * (0.5 + 1.2 * n2)));
	} else if (kind == WILD) {
		// Bare earth, and weeds over it in drifts as wide as a car to as wide as the lot, thickest along the back; people cut across.
		col = mix(vec3(0.145, 0.120, 0.086), vec3(0.215, 0.185, 0.138), worn) * (1.0 + n2 * 0.5 + n3 * 0.5);
		float drift = 0.62 * field(wp.xz / 8.7, own) + 0.38 * field(wp.xz / 3.1, own + 1u);
		green = clamp(0.5 + 2.1 * (drift - 0.52 + 0.36 * (lot.w - 0.5) + 0.10 * rim), 0.0, 1.0);
		float off = way_off(at, size.x, size.y * 0.3, 9.0, seed < 0.5 ? 1.0 : -1.0) + 3.0 * n1;
		float trod = 1.0 - smoothstep(0.20, 0.95, abs(off) + 1.2 * n3);
		green *= 1.0 - 0.9 * trod;
		col *= 1.0 + 0.12 * trod;
	} else if (kind == GARDEN) {
		// wood chips, and grass where nobody walks
		col = mix(vec3(0.150, 0.108, 0.070), vec3(0.215, 0.180, 0.130), worn) * (1.0 + 0.6 * n2 + 0.35 * n3);
		green = 0.42 + 1.3 * n2;
	} else if (kind == HEAP) {
		float h = lot.z;
		col = h < 0.35 ? vec3(0.118, 0.084, 0.056) : (h < 0.60 ? vec3(0.285, 0.240, 0.165) : (h < 0.80 ? vec3(0.182, 0.147, 0.118) : vec3(0.170, 0.166, 0.156)));
		col *= 1.0 + 0.9 * n3 + 0.5 * n2;
		col *= 1.0 + 0.6 * (field(wp.xz / 0.85, 2u) - 0.5) * (1.0 - smoothstep(0.25, 0.6, pixel));
		float lump = 0.6 * field(wp.xz / 0.31, 3u) + 0.4 * field(wp.xz / 0.13, 4u), shows = 1.0 - smoothstep(0.08, 0.25, pixel);
		// (a torn-down house: bricks and lumps of mortar in their own dust)
		if (h >= 0.60 && h < 0.80) col = mix(col, mix(vec3(0.155, 0.075, 0.052), vec3(0.235, 0.222, 0.200), smoothstep(0.42, 0.58, field(wp.xz / 0.23, 5u))), 0.7 * shows);
		col *= 1.0 + 0.75 * (lump - 0.5) * shows;
		green = (0.3 + 1.2 * n2) * lot.w;
	} else if (kind == BED) {
		// rows of something, each box another
		float h = pick(ivec2(int(floor(at.x / 0.45)), int(seed * 255.0)), 5u);
		vec3 crop = h < 0.45 ? vec3(0.052, 0.088, 0.028) : (h < 0.72 ? vec3(0.088, 0.120, 0.036) : (h < 0.86 ? vec3(0.090, 0.066, 0.046) : vec3(0.062, 0.084, 0.052)));
		float row = abs(fract(at.x / 0.45) - 0.5) * 0.45 + 0.35 * n3;
		col = mix(crop, vec3(0.070, 0.050, 0.034), smoothstep(0.11, 0.20, row) * (1.0 - smoothstep(0.1, 0.3, pixel)));
		col *= 1.0 + 0.9 * n3;
		col = mix(col, vec3(0.105, 0.082, 0.056), smoothstep(0.55, 0.85, city_season));
		photo = 0.5;
	} else {
		// BEHIND A HOUSE: concrete, or asphalt over it, patched by whoever needed a drain. Darker than the walk before the door: no one scrubs it.
		bool tarred = lot.w > 0.55;
		grain = tarred ? 1 : 2;
		col = tarred ? mix(vec3(0.056, 0.055, 0.055), vec3(0.112, 0.107, 0.098), worn) : mix(vec3(0.118, 0.112, 0.101), vec3(0.205, 0.195, 0.175), worn);
		vec2 cell = vec2(3.1, 2.6) + 1.5 * vec2(pick(ivec2(1, 51), own), pick(ivec2(2, 51), own));
		vec2 id = floor(p / cell);
		float h = pick(ivec2(id), own + 7u);
		float show = 1.0 - smoothstep(0.7, 2.0, pixel);
		col *= mix(1.0, h < 0.07 ? 0.78 : (h > 0.93 ? 1.18 : 0.94 + 0.12 * h), show * (tarred ? 0.55 : 1.0));
		vec2 f = abs(fract(p / cell + 0.5) - 0.5) * cell;
		if (!tarred) col *= 1.0 - 0.45 * max(within(f.x, -1.0, 0.018, pixel), within(f.y, -1.0, 0.018, pixel));
		col *= 1.0 + n1 * 0.6 + n2 * 0.45 + n3 * 0.35;
		col = mix(col, col * vec3(0.66, 0.68, 0.64), rim * 0.7);      // (the damp at the foot of the walls)
		green = rim * (0.24 + 1.2 * n2);
	}

	if (green > 0.02) {
		// Weeds: no lawn, but mugwort, ragweed and dry grass among them, straw from late summer on and brown by winter. Tufts from a
		// stride down to a hand across fray every edge, or the patches look cut out.
		float tall = field(wp.xz / 1.7 + 3.0, 7u) - 0.5;
		float tuft = mix(field(wp.xz / 0.62, 8u), 0.5, smoothstep(0.16, 0.5, pixel)) - 0.5;
		float leaf = mix(field(wp.xz / 0.22, 9u), 0.5, smoothstep(0.06, 0.18, pixel)) - 0.5;
		float thick = smoothstep(0.26, 0.74, green + 0.46 * tall + 0.48 * tuft + 0.34 * leaf) * smoothstep(0.02, 0.12, green);
		float straw = smoothstep(-0.42, 0.62, 0.9 * n2 + 0.5 * tuft - 0.5 * tall + 0.3 * leaf + 0.34 * smoothstep(0.2, 0.45, city_season) - 0.10);
		vec3 weed = mix(mix(vec3(0.045, 0.062, 0.024), vec3(0.078, 0.090, 0.036), tall + 0.5), vec3(0.142, 0.122, 0.072), 0.75 * straw);
		weed = mix(weed, vec3(0.150, 0.126, 0.084), smoothstep(0.50, 0.90, city_season) * 0.9);
		weed *= 1.0 + 0.5 * tuft + 0.7 * leaf;
		col = mix(col, weed, thick * 0.92);
		green = thick;
		photo *= 1.0 - 0.4 * thick;
	}

	// close up: the grain of the stones, as light and dark and as a rough surface
	vec3 lay = vec3(0.0, 1.0, 0.0);
	float close = 1.0 - smoothstep(0.02, 0.08, pixel);
	if (close > 0.0 && photo > 0.0) {
		vec2 uv = p / (grain == 0 ? 2.6 : (grain == 1 ? 4.0 : 3.0));
		vec2 gx = dFdx(uv), gy = dFdy(uv);
		const vec3 grey = vec3(0.333);
		float light;
		vec2 tilt = vec2(0.0);
		if (grain == 1) {
			// (the photographed asphalt has two cracks in it: the strip between them, turned over at either edge)
			vec2 st = uv * 1.3;
			uv = vec2(0.19 + 0.27 * abs(fract(st.x * 1.85) * 2.0 - 1.0), st.y);
			light = dot(textureGrad(asphalt, uv, gx, gy).rgb, grey) / max(dot(textureLod(asphalt, uv, 6.0).rgb, grey), 0.001);
			tilt = textureGrad(asphalt_nor, uv, gx, gy).rg * 2.0 - 1.0;
		} else if (grain == 0) {
			light = dot(textureGrad(gravel, uv, gx, gy).rgb, grey) / max(dot(textureLod(gravel, uv, 6.0).rgb, grey), 0.001);
			tilt = textureGrad(gravel_nor, uv, gx, gy).rg * 2.0 - 1.0;
		} else light = mix(1.0, dot(textureGrad(concrete, uv, gx, gy).rgb, grey) / max(dot(textureLod(concrete, uv, 6.0).rgb, grey), 0.001), 0.5);
		col *= mix(1.0, clamp(light, 0.3, 1.9), photo * close);
		lay = normalize(vec3(tilt.x * close, 1.7, tilt.y * close));
	}

	// rain and snow, as ground.gdshader has them
	if (city_wet > 0.001) {
		col *= 1.0 - 0.36 * city_wet;
		rough = mix(rough, mix(0.28, 0.45, n3 + 0.5), city_wet * 0.85 * (1.0 - max(green, 0.0)));
		float pool = smoothstep(1.0 - city_wet * 0.5, 1.04 - city_wet * 0.5, 0.95 - 1.6 * (n2 + 0.5 * n1)) * (1.0 - max(green, 0.0));
		if (kind == HEAP || kind == BED) pool = 0.0;
		col = mix(col, col * 0.56, pool);
		rough = mix(rough, 0.065, pool);
		lay = normalize(mix(lay, vec3(0.0, 1.0, 0.0), pool * 0.9));
	}
	if (city_snow > 0.001) {
		float drift = csn_drift(wp.xz);
		float cover = csn_cover(drift);
		if (kind == CARS || kind == STALLS) cover *= 0.45 + 0.4 * smoothstep(0.4, 0.7, drift);      // (ploughed)
		col = mix(col, vec3(0.86, 0.88, 0.92), cover);
		rough = mix(rough, 0.75, cover);
	}
	ALBEDO = max(col, vec3(0.004));
	ROUGHNESS = clamp(rough, 0.045, 1.0);
	// (a pile keeps its own slopes)
	vec3 up = normalize((INV_VIEW_MATRIX * vec4(NORMAL, 0.0)).xyz);
	NORMAL = normalize((VIEW_MATRIX * vec4(up + vec3(lay.x, 0.0, lay.z), 0.0)).xyz);
	mat4 lit = city_lit(VERTEX, NORMAL, VIEW, INV_VIEW_MATRIX, ROUGHNESS, 0.0, 1.0);
	IRRADIANCE = lit[0];
	RADIANCE = lit[1];
}
