// The low city across the water (far_shore.gd): plain boxes and one sheet of land, seen from most of a kilometre and more. Their
// lots, windows, crowns of trees and the shade of their streets are worked out here, and each fades into its own mean before it
// is smaller than a pixel. The tones are the town's own measured ones (photo_look.gd, `GROUND` and the sources there).
shader_type spatial;
render_mode cull_back, specular_disabled;
#include "res://day_light.gdshaderinc"
#include "res://snow.gdshaderinc"
global uniform float city_season;     // 0 spring .. 0.25 summer .. 0.6 autumn .. 1 bare (atmosphere.gd)
global uniform float pixel_share;     // how much of a drawn pixel the picture resolves (city.gd _pixel_share)
global uniform vec4 photo_look;       // x: from High up what lies along the water is drawn out (Low and Medium: bare ground)

uniform vec2 centre;                  // the town's middle, metres (x, z)
uniform float built = 5200.0;         // metres inland to which houses stand as boxes
uniform float strip[128];             // what each `stretch` metres of the bank are: 0 park, 1 yards, 2 highway, 3 rails, 4 houses, 5 wild
uniform float stretch = 120.0;

varying flat vec4 what;               // the box's kind, its tone, how far off the next wall stands and how high that is
varying flat vec3 size;
varying flat vec3 side;               // the face's way in the box
varying flat vec3 right;              // the box's own x in the world (a fragment's MODEL_MATRIX knows nothing of a list's rows)
varying vec3 at;                      // metres in the box, from the middle of its foot
varying vec3 place;                   // metres in the world
varying vec3 face;
varying float sunlit;                 // the share of the sun that gets here past the neighbours
varying float through;                // and of a crown's, how much comes round and through its leaves

float one(vec2 p) { return csn_hash(p + 0.5); }

void vertex() {
#ifdef LAND                           // (far_shore.gd: the sheet of land. Nothing in it is see-through, so it goes into the depth first)
	NORMAL = vec3(0.0, 1.0, 0.0);
#endif
	what = INSTANCE_CUSTOM;
	size = vec3(length(MODEL_MATRIX[0].xyz), length(MODEL_MATRIX[1].xyz), length(MODEL_MATRIX[2].xyz));
	side = NORMAL;
	right = normalize(MODEL_MATRIX[0].xyz);
	at = VERTEX * size;
	place = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	face = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

vec3 leaves(float t) {
	// plane, oak and locust in leaf, the turn of the year, and the bare crowns' grey-brown
	vec3 green = mix(vec3(0.052, 0.068, 0.023), vec3(0.029, 0.040, 0.016), smoothstep(0.0, 0.22, city_season)) * (0.72 + 0.56 * t);
	vec3 turned = mix(vec3(0.10, 0.050, 0.018), vec3(0.13, 0.092, 0.028), t);
	green = mix(green, turned, smoothstep(0.48, 0.80, city_season + 0.20 * (t - 0.5)));
	return mix(green, vec3(0.082, 0.071, 0.060) * (0.8 + 0.4 * t), smoothstep(0.66, 0.92, city_season + 0.1 * (t - 0.5)));
}

// A crown by itself: its own tone, and its own time to turn. Locusts and lindens go yellow, maples orange, oaks rust and late,
// and by the end of November every third tree is bare.
vec3 crown_tone(float t, float k) {
	vec3 green = mix(vec3(0.060, 0.078, 0.026), vec3(0.031, 0.043, 0.017), smoothstep(0.0, 0.22, city_season)) * (0.70 + 0.6 * t);
	vec3 turned = k < 0.20 ? vec3(0.172, 0.128, 0.044) : k < 0.40 ? vec3(0.138, 0.078, 0.036) : k < 0.66 ? vec3(0.104, 0.060, 0.040) : vec3(0.082, 0.080, 0.042);
	green = mix(green, turned * (0.75 + 0.5 * t), smoothstep(0.42, 0.72, city_season + 0.34 * (t - 0.5)));
	return mix(green, vec3(0.094, 0.081, 0.069) * (0.8 + 0.4 * t), smoothstep(0.76, 0.90, city_season + 0.24 * (k - 0.5)));
}

vec3 roof(float t) {
	// tar, gravel, silver paint, and one in four a white sheet: New York's low roofs are brushed with aluminum or white against the
	// heat, and it is they that glitter across the river in every photograph
	if (t < 0.29) return vec3(0.064, 0.062, 0.060) * (0.8 + 1.2 * t);
	if (t < 0.48) return vec3(0.186, 0.178, 0.164) * (0.58 + t);
	if (t < 0.74) return vec3(0.400, 0.398, 0.388) * (0.34 + t);
	return vec3(0.66, 0.66, 0.65);
}

// The houses of a row by the size a pixel can show: single lots near by, then two together, four, and so on, so that a far row
// is as uneven as it is in a photograph and not one grey. `along` metres down the row; gives a number that is the piece's own.
float piece(float along, float px, float seed) {
	float level = max(log2(max(px, 0.01) / 2.6), 0.0);
	float k = floor(level);
	float a = one(vec2(floor(along / (6.1 * exp2(k))), seed * 117.0 + k * 31.0));
	float b = one(vec2(floor(along / (6.1 * exp2(k + 1.0))), seed * 117.0 + (k + 1.0) * 31.0));
	return fract(level) > 0.5 + 0.5 * (one(vec2(a, b) * 91.0) - 0.5) ? b : a;
}

// bars `broad` wide, one every `pitch`: the share of a pixel `px` wide that they cover, at any distance
float bars(float x, float pitch, float broad, float px) {
	float a = (x - 0.5 * px) / pitch, b = (x + 0.5 * px) / pitch, k = broad / pitch;
	return clamp(((floor(b) + min(fract(b) / k, 1.0)) - (floor(a) + min(fract(a) / k, 1.0))) * broad / max(px, 0.001), 0.0, 1.0);
}

vec3 front(float t) {
	// red and brown brick, brownstone, tan brick, limestone and paint, white boards and stucco, grey
	// (on a clear day the houses across the river come out 156 to 169 bright in the middle, and the lightest twentieth 209 to 228)
	if (t < 0.30) return mix(vec3(0.240, 0.118, 0.080), vec3(0.180, 0.106, 0.078), t / 0.30);
	if (t < 0.42) return vec3(0.150, 0.108, 0.084);
	if (t < 0.60) return vec3(0.345, 0.262, 0.178);
	if (t < 0.75) return vec3(0.46, 0.42, 0.35);
	if (t < 0.91) return vec3(0.64, 0.63, 0.60);
	return vec3(0.240, 0.240, 0.238);
}

vec3 tall_front(float t) {
	// red and brown brick, tan brick, limestone, white brick, concrete, and from 0.87 on dark and pale glass
	if (t < 0.11) return vec3(0.215, 0.126, 0.090);
	if (t < 0.20) return vec3(0.160, 0.106, 0.082);
	if (t < 0.36) return vec3(0.310, 0.236, 0.168);
	if (t < 0.52) return vec3(0.400, 0.355, 0.290);
	if (t < 0.68) return vec3(0.560, 0.545, 0.510);
	if (t < 0.78) return vec3(0.300, 0.296, 0.282);
	if (t < 0.87) return vec3(0.250, 0.172, 0.124);
	if (t < 0.94) return vec3(0.085, 0.09, 0.093);
	return vec3(0.19, 0.205, 0.215);
}

vec3 car(float t) {
	// white, black, grey, silver, blue, red: as they stand in New York's lots
	if (t < 0.27) return vec3(0.58);
	if (t < 0.50) return vec3(0.022);
	if (t < 0.70) return vec3(0.115, 0.118, 0.122);
	if (t < 0.84) return vec3(0.30, 0.305, 0.31);
	if (t < 0.93) return vec3(0.030, 0.050, 0.115);
	return vec3(0.20, 0.022, 0.018);
}

// Cars side by side in rows: bays of 2.7 by 5.2 m, an aisle of 6.2 m after every second row. Their colour and how much of the
// pixel they cover; where a car is smaller than a pixel, what a lot of them comes to.
vec4 parked(vec2 p, vec2 px, float full) {
	float r = p.y / 16.6 - floor(p.y / 16.6);
	float line = floor(p.y / 16.6) * 2.0 + step(0.313, r);
	vec2 id = vec2(floor(p.x / 2.7), line);
	float here = step(one(id + 3.0), full) * step(r, 0.626);
	vec2 q = abs(vec2(fract(p.x / 2.7) * 2.7 - 1.35, mod(r * 16.6, 5.2) - 2.6));
	float fine = 1.0 - smoothstep(0.4, 1.1, max(px.x / 2.7, px.y / 5.2));
	vec3 col = mix(vec3(0.205, 0.205, 0.21), car(one(id + 11.0)), fine * 0.85 + 0.15 * step(0.5, fine));
	return vec4(col, mix(0.34 * full, here * step(q.x, 0.93) * step(q.y, 2.3), fine));
}

// Low city from straight above where no box stands: its roofs, yards and trees in the sizes that a pixel still shows
vec3 from_above(vec2 p, float px) {
	float lots = mix(0.5, csn_noise(p / 13.0), 1.0 - smoothstep(0.3, 1.0, px / 13.0));
	float yards = mix(0.5, csn_noise(mat2(vec2(0.83, 0.55), vec2(-0.55, 0.83)) * p / 31.0), 1.0 - smoothstep(0.3, 1.0, px / 31.0));
	float blocks = csn_noise(p / 130.0 + 7.0);
	float quarters = csn_noise(p / 840.0 + 31.0);
	vec3 roofs = mix(vec3(0.085, 0.082, 0.078), vec3(0.330, 0.326, 0.312), smoothstep(0.25, 0.8, lots * 0.7 + 0.3 * blocks));
	roofs = mix(roofs, vec3(0.17, 0.112, 0.085), 0.35 * (1.0 - lots));
	float green = smoothstep(0.42, 0.72, 0.45 * yards + 0.25 * blocks + 0.42 * quarters);
	return mix(roofs, leaves(lots) * 0.8 + 0.01, 0.16 + 0.72 * green);
}

// Past the last boxes the town goes on, then suburbs among trees, then wooded hills. Seen that flat it is fronts, roofs and crowns
// standing up out of the land, a few pixels each: here cells of a picture painted round the town's middle, as a look from 420 m
// over it divides the land (way round, and how far down it is seen), so they keep their place while the camera moves.
// `roofs` is their share in what is seen of a house. Gives the tone; in `up`, how much the cell faces the sky and not the eye, and
// in `lit` how much of it the sun reaches: of the walls one in two stands in shade, and a wood is half shade between its crowns.
vec3 far_off(vec2 p, float inland, float roofs, out float up, out float lit) {
	vec2 q = p - centre;
	float r = length(q);
	vec2 cell = vec2(atan(q.x, q.y) / 0.0012, 420.0 / r / 0.0006);
	vec2 wide = vec2(length(vec2(dFdx(q.x), dFdy(q.x)) * q.y - vec2(dFdx(q.y), dFdy(q.y)) * q.x) / (r * r) / 0.0012, fwidth(420.0 / r) / 0.0006) * pixel_share;
	cell.y += 1.5 * csn_noise(vec2(cell.x * 0.045, cell.y * 0.05));      // (or their rows would lie across the land as ruled lines)
	// where a cell is smaller than a pixel two, four, eight of them are one, each way by itself: seen from beside, a pixel is long
	vec2 level = clamp(log2(max(wide, vec2(0.01)) / 0.8), 0.0, 6.0);
	// (and weaker from 5 km on: as sharp as near by, single houses lay on that land like the dots of a print)
	float fine = exp2(-0.4 * max(level.x, level.y)) * mix(1.0, 0.42, smoothstep(5000.0, 10500.0, r));
	level = max(level, clamp(log2(vec2(9.0, 14.0) / vec2(0.0012 * r, 0.0006 * r * r / 420.0)), 0.0, 6.0));      // (nor is one smaller than a house)
	vec2 two = exp2(floor(level) + 1.0);
	float pick = one(floor(cell / two) + 41.0);
	cell /= exp2(floor(level) + step(vec2(pick), fract(level)));
	float shift = one(vec2(floor(cell.y), 3.0));
	vec2 id = vec2(floor(cell.x + shift), floor(cell.y));
	float t = one(id);
	float town = csn_noise(p / 950.0 + 31.0) * 0.6 + csn_noise(p / 2700.0 + 11.0) * 0.55;
	float trees = clamp(0.26 + 0.80 * smoothstep(3200.0, 17000.0, inland) + 1.5 * (town - 0.56), 0.12, 0.97);
	vec3 wood = leaves(one(id + 7.0)) * 0.9 + 0.006;
	float k = one(id + 19.0);
	// (a cell is a house with its yard and its neighbor's wall, so none is all white and none all in shade: toward the middle of them)
	float flat_roof = smoothstep(k - 0.06, k + 0.06, roofs);
	vec3 house = mix(vec3(0.205, 0.189, 0.170), mix(min(front(fract(k * 13.0)), vec3(0.32, 0.300, 0.275)), roof(fract(k * 13.0)), flat_roof), 0.52 + 0.14 * flat_roof);
	up = mix(mix(roofs, 0.62, trees), t < trees ? 0.62 : flat_roof, fine);
	float mean_lit = mix(0.5 + 0.5 * roofs, 0.72, trees);
	lit = mix(mean_lit, t < trees ? 0.44 + 0.56 * fract(k * 7.0) : max(flat_roof, mix(0.40, 0.66, step(0.5, fract(k * 29.0)))), fine);
	// (what the eye does hold there are whole quarters: here yards and white roofs of a harbor or a mall, there old brick under trees)
	float much = 1.0;
	if (photo_look.x > 0.75) {
		float quarter = csn_noise(p / 330.0 + 5.0) * 0.6 + csn_noise(p / 1150.0 + 17.0) * 0.55;
		much = 0.66 + 0.50 * quarter + 0.40 * smoothstep(0.70, 0.90, quarter);      // (at twice the tone they ran together into a white band)
	}
	return mix(mix(vec3(0.205, 0.189, 0.170), leaves(0.5) * 0.9 + 0.006, trees), t < trees ? wood : house, fine) * much;
}

// Crowns in a strip of trees, met by the look itself: `from` where it enters the box, `ray` its way, both in the box's metres,
// `fine` what a pixel spans there. Gives the crown's normal and, in w, how far up it is met; w below 0 where the look passes
// between them. `met` is the spot, in the box. A crown is no ball: its boughs stand out by a metre and more, so its rim is ragged.
vec4 crown(vec3 from, vec3 ray, vec3 box, float seed, float fine, out float tone, out vec3 met) {
	float wide = box.z > 12.0 ? 10.2 : 8.4;
	vec2 many = max(vec2(1.0), round(box.xz / wide));
	vec2 cell = box.xz / many;
	vec2 best_cell = vec2(0.0);
	float best = 1e6;
	vec3 n = vec3(0.0, 1.0, 0.0);
	float way = ray.x < 0.0 ? -1.0 : 1.0;
	float i = floor((from.x + box.x * 0.5) / cell.x) - way;
	float row = floor((from.z + box.z * 0.5) / cell.y);
	float boughs = 1.0 - smoothstep(0.9, 2.2, fine);
	for (int s = 0; s < 5; s++) {
		for (float r = -1.0; r < 1.5; r += 1.0) {
			vec2 id = vec2(i, row + r);
			if (min(id.x, id.y) < 0.0 || id.x >= many.x || id.y >= many.y) continue;
			float a = one(id + seed * 91.0);
			if (a < 0.07 && many.x > 1.5) continue;
			float b = one(id.yx + seed * 57.0 + 3.0);
			vec3 half_size = vec3(wide * (0.44 + 0.26 * a), min(3.0 + 2.1 * b, 0.48 * box.y), min(wide * (0.46 + 0.22 * b), 0.60 * cell.y));
			vec3 c = vec3((id.x + 0.5 + 0.34 * (b - 0.5)) * cell.x - box.x * 0.5, box.y - half_size.y - 0.30 * box.y * one(id + 11.0), (id.y + 0.5) * cell.y - box.z * 0.5);
			vec2 room = max(0.5 * box.xz - half_size.xz, vec2(0.0));
			c.xz = clamp(c.xz, -room, room);      // (whole crowns: a cut one showed as a thin slice)
			vec3 o = (from - c) / half_size;
			vec3 d = ray / half_size;
			float qa = dot(d, d);
			float qb = dot(o, d);
			float qc = dot(o, o) - 1.0;
			float q = qb * qb - qa * qc;
			if (q < 0.0 || sqrt(q) < qb) continue;      // (past it, or behind)
			float t = max((-qb - sqrt(q)) / qa, 0.0);      // (a crown that the box cuts is met at the box)
			if (t >= best) continue;
			vec3 spot = from + ray * t;
			vec3 out_to = normalize((o + d * t) / half_size);
			if (boughs > 0.0 && -dot(out_to, ray) < boughs * (0.95 * csn_noise((spot.xz + spot.y * vec2(0.63, -0.71)) / 1.7 + a * 37.0) - 0.16)) continue;
			best = t;
			n = out_to;
			met = spot;
			best_cell = id;
		}
		i += way;
	}
	tone = one(best_cell + seed * 13.0);
	if (best > 1e5) return vec4(n, -1.0);
	return vec4(n, clamp(met.y / box.y, 0.0, 1.0));
}

#ifdef LAND
// Where the sea wall has given way, or never was, half the way along: broken stone and bushes for some 15 to 50 m
bool no_wall(float along) { return one(vec2(floor(along / 17.0), 31.0)) * 0.5 + one(vec2(floor(along / 51.0), 37.0)) * 0.5 < 0.50; }

// The first 46 m behind the water as each stretch of it is (far_shore.gd `_by_water` puts what stands there): `along` metres along
// the bank, `u` inland, `px` what a pixel spans of each.
vec3 by_water(vec2 p, float along, float u, vec2 px) {
	float kind = strip[clamp(int(along / stretch), 0, 127)];
	float broad = csn_noise(p / 27.0 + 5.0);
	float n = mix(0.5, csn_noise(p / 5.0), 1.0 - smoothstep(1.5, 5.0, px.y));
	vec3 lawn = mix(vec3(0.040, 0.055, 0.021), vec3(0.108, 0.094, 0.054), smoothstep(0.55, 0.95, city_season)) * (0.72 + 0.3 * broad + 0.3 * n);
	vec3 walk = mix(vec3(0.136, 0.131, 0.122), vec3(0.262, 0.250, 0.228), step(0.5, one(vec2(floor(along / 73.0), 19.0)))) * (0.92 + 0.16 * n);      // (asphalt here, concrete there)
	float rock = one(floor(p / 1.4));
	vec3 stones = vec3(0.150, 0.143, 0.131) * mix(1.0, 0.35 + 1.3 * rock * rock * 1.5, 1.0 - smoothstep(0.5, 1.6, px.x));
	stones = mix(stones, lawn * 0.85, smoothstep(0.46, 0.58, 0.55 * broad + 0.45 * n) * smoothstep(0.5, 2.5, u));      // (weeds and bushes grow in it)
	vec3 dirt = mix(vec3(0.105, 0.092, 0.074), vec3(0.205, 0.192, 0.166), smoothstep(0.25, 0.75, 0.5 * n + 0.6 * broad));
	if ((kind < 1.5 || kind > 3.5 && kind < 4.5) && u < 4.5 + 5.0 * n && no_wall(along)) return mix(stones, lawn * (0.55 + 0.5 * n), step(0.8 + 1.5 * n, u));
	if (kind < 0.5) {          // a park: the sea wall, its walk, lawn with a path, now and then a ball field
		float path = abs(u - 20.0 - 6.0 * sin(along / 26.0) - 3.0 * sin(along / 11.0)) - 1.3;
		vec3 col = mix(walk, lawn, smoothstep(-0.5, 0.5, (path) / max(px.y, 0.3)));
		vec2 home = vec2(mod(along, stretch) - 0.5 * stretch, u - 9.0);
		float field = one(vec2(floor(along / stretch), 5.0)) < 0.45 && length(home) < 27.0 && home.y > abs(home.x) ? 1.0 : 0.0;
		col = mix(col, vec3(0.27, 0.185, 0.115), field);
		return mix(walk, col, smoothstep(-0.5, 0.5, (u - 7.0) / max(px.y, 0.3)));
	}
	if (kind < 1.5) {          // yards
		vec4 cars = parked(vec2(along, u - 7.0), px, 0.55 * step(0.45, one(vec2(floor(along / 37.0), 9.0))));
		vec3 col = mix(dirt, cars.rgb, cars.a);
		return mix(vec3(0.125, 0.110, 0.092), col, step(1.2, u));
	}
	if (kind < 2.5) {          // the highway, three lanes each way
		float lane = (u - 14.5) / 3.45;
		float which = floor(lane);
		float x = along / 15.0 + 7.0 * one(vec2(which, 2.0));
		float t = one(vec2(floor(x), which));
		float fine = 1.0 - smoothstep(0.4, 1.2, max(px.x / 4.6, px.y / 1.9));
		float here = mix(0.055, step(t, 0.42) * step(abs(fract(x) - 0.5), t < 0.05 ? 0.40 : 0.15) * step(abs(fract(lane) - 0.5), 0.28), fine);
		vec3 road = mix(vec3(0.098, 0.096, 0.092), mix(vec3(0.2), car(one(vec2(t, 3.0) * 97.0)), fine), here);
		road = mix(road, vec3(0.33, 0.325, 0.31), 0.8 * bars(u - 14.0, 11.5, 0.9, px.y));      // (its walls and the one between)
		vec3 green = mix(lawn, dirt, 0.35);
		vec3 col = mix(green, road, smoothstep(-0.5, 0.5, (min(u - 13.9, 37.9 - u)) / max(px.y, 0.3)));
		return mix(stones, col, smoothstep(-0.5, 0.5, (u - 5.0 - 2.0 * broad) / max(px.y, 0.3)));
	}
	if (kind < 3.5) {          // rails
		vec3 col = mix(vec3(0.152, 0.138, 0.120) * (0.8 + 0.4 * n), vec3(0.072, 0.062, 0.054), bars(u - 1.9, 4.6, 2.5, px.y));
		col = mix(lawn, col, smoothstep(-0.5, 0.5, (min(u - 6.5, 38.0 - u)) / max(px.y, 0.3)));
		return mix(stones, col, smoothstep(-0.5, 0.5, (u - 4.0 - 2.0 * broad) / max(px.y, 0.3)));
	}
	if (kind < 4.5) {          // houses: a promenade, hedges, gardens
		vec3 col = mix(lawn, walk, 0.8 * bars(along, 17.0, 3.0, px.x) * step(u, 20.0));
		return mix(walk, col, smoothstep(-0.5, 0.5, (u - 8.5) / max(px.y, 0.3)));
	}
	vec3 mud = vec3(0.098, 0.086, 0.068) * (0.7 + 0.6 * n);
	return mix(mix(mud, stones, step(0.55, broad)), mix(lawn, dirt, 0.4), smoothstep(-0.5, 0.5, (u - 3.0 - 6.0 * n) / max(px.y, 0.5)));
}
#else
// The openings of a wall: of a pixel `px` wide and high, how much is window, `hole` wide and high in every `bay`. `own` is the
// window's number, and where a pixel takes in several of them the number of that handful, weaker with every doubling.
float windows(vec2 p, vec2 bay, vec2 hole, vec2 px, float seed, out float own) {
	float level = max(ceil(log2(max(px.x / bay.x, px.y / bay.y) / 0.8)), 0.0);
	float k = exp2(level);
	own = 0.5 + (one(floor(p / bay / k) + seed * 57.0 + level * 13.0) - 0.5) / k;
	// (from two pixels to a bay on both ways go over into their mean: counted pixel by pixel, a grid of windows that fine broke up
	// into rings and diamonds on the far towers)
	vec2 k_mean = hole / bay, gone = smoothstep(vec2(0.62), vec2(1.15), px / bay);
	return mix(bars(p.x, bay.x, hole.x, px.x), k_mean.x, gone.x) * mix(bars(p.y - 0.34 * (bay.y - hole.y) - 0.3, bay.y, hole.y, px.y), k_mean.y, gone.y);
}
#endif

void fragment() {
	vec3 look = normalize(place - CAMERA_POSITION_WORLD);
	float off = length(place - CAMERA_POSITION_WORLD);
	float px = pixel_share * length(fwidth(place.xz + place.y));       // metres a pixel spans
	float flat_sun = length(day_sun.xz);
	float long_shade = flat_sun / max(day_sun.y, 0.06);                  // of a metre's height
	vec3 n = normalize(face);
	vec3 col;
	float open = 1.0;            // how much of the sky it sees
	sunlit = 1.0;
	through = 0.0;
#ifdef LAND
	float inland = UV.x;
	float deep = max(inland, length(place.xz - centre) - 9000.0 + built);      // (far_shore.gd `SEEN`: where the coast draws off the boxes end too)
	float streets = smoothstep(40.0, 110.0, inland) * (1.0 - smoothstep(built - 300.0, built + 200.0, deep));
	vec3 above = from_above(place.xz, px);
	float up;
	float lit;
	// (a house is 15 m deep and 8 high: the flatter the look, the less it sees of the roof)
	float down = 15.0 * max(-look.y, 0.0);
	vec3 distant = far_off(place.xz, inland, down / (down + 8.0 * length(look.xz)), up, lit);
	// (well before the last boxes, which stand thinner and thinner there)
	float beyond = smoothstep(0.52, 0.88, deep / max(built, 1.0) + 0.2 * (csn_noise(place.xz / 260.0) - 0.5));
	above = mix(above, distant, beyond);
	vec3 street = vec3(0.142, 0.136, 0.125) * (0.85 + 0.3 * csn_noise(place.xz / 9.0));
	// (between the houses there is more than asphalt: gardens, yards gone green, lots of gravel)
	if (photo_look.x > 0.75) {
		float yards = csn_noise(place.xz / 47.0 + 21.0) * 0.7 + csn_noise(place.xz / 16.0 + 4.0) * 0.45;
		street = mix(street, mix(vec3(0.200, 0.186, 0.160), leaves(0.55) + 0.010, smoothstep(0.50, 0.66, yards)), 0.72 * max(smoothstep(0.52, 0.62, yards), 1.0 - smoothstep(0.34, 0.44, yards)));
	}
	col = mix(above, street, streets * (1.0 - smoothstep(9.0, 30.0, px) * 0.6));
	sunlit = mix(1.0, clamp(1.0 - 0.33 * long_shade, 0.0, 1.0), smoothstep(40.0, 110.0, inland));
	open = mix(1.0, 0.72, smoothstep(40.0, 110.0, inland));
	if (photo_look.x > 0.75) {
		vec2 span = pixel_share * vec2(fwidth(UV.y), fwidth(UV.x));
		if (inland < 130.0) {
			// (behind it, where no block has room: weeds, trees and cars on old lots)
			float lots = csn_noise(place.xz / 34.0 + 3.0);
			vec4 cars = parked(vec2(UV.y, inland), span, 0.6 * step(0.5, csn_noise(place.xz / 41.0 + 9.0)));
			vec3 lot = mix(mix(street, cars.rgb, cars.a), leaves(0.5) * 0.9 + 0.012, smoothstep(0.50, 0.58, lots));
			lot = inland < 47.0 ? by_water(place.xz, UV.y, max(inland, 0.0), span) : lot;
			col = mix(lot, col, smoothstep(90.0, 130.0, inland));
			sunlit = mix(0.80, sunlit, smoothstep(50.0, 110.0, inland));
		}
		if (inland < -0.05) {      // the bulkhead, and broken stone where there is none
			float kind = strip[clamp(int(UV.y / stretch), 0, 127)];
			bool stone = kind > 1.5 && (kind < 3.5 || kind > 4.5) || no_wall(UV.y);
			vec3 wall = kind < 0.5 || kind > 3.5 ? vec3(0.235, 0.222, 0.198) : vec3(0.120, 0.104, 0.086);
			wall *= 1.0 - 0.35 * bars(UV.y, 3.1, 0.35, span.x);
			col = stone ? vec3(0.150, 0.143, 0.131) * (0.4 + 1.1 * one(floor(vec2(UV.y, place.y * 1.5) / 1.3))) : wall;
			if (stone) col = mix(col, leaves(0.5) * 0.7 + 0.008, smoothstep(0.42, 0.56, csn_noise(vec2(UV.y / 5.0, 3.0))) * step(0.6, place.y));
			col *= place.y < 0.3 ? 0.5 : 1.0;      // (wet, and green with weed, as high as the tide comes)
			n = stone ? normalize(vec3(-look.x, 0.9, -look.z)) : normalize(vec3(centre.x - place.x, 0.0, centre.y - place.z));
			open = 0.6;
		}
	} else {
		vec3 shore = mix(vec3(0.165, 0.157, 0.142), leaves(0.35) + 0.008, smoothstep(0.48, 0.62, csn_noise(place.xz / 140.0)));
		col = mix(shore, col, smoothstep(18.0, 60.0, inland + 24.0 * (csn_noise(place.xz / 37.0) - 0.5)));
		if (inland < -0.2) col = vec3(0.13, 0.122, 0.11);       // the bulkhead
	}
	// (what stands up out of the far land faces the eye, a little to one side or the other)
	n = normalize(mix(n, mix(normalize(vec3(-look.x, 0.25, -look.z)), vec3(0.0, 1.0, 0.0), up), beyond));
	sunlit = mix(sunlit, lit, beyond);
#else
	float kind = floor(what.x + 0.5);
	float tone = what.y;
	vec3 span = pixel_share * fwidth(at);                                 // metres a pixel spans of the box, each way
	vec3 back = vec3(-right.z, 0.0, right.x);
	vec3 ray = vec3(dot(look, right), look.y, dot(look, back));           // the look, in the box's own directions
	float across = max(span.x, max(span.y, span.z));
	if (kind == 4.0) {                                       // trees
		float t = tone;
		float up = at.y / size.y;
		float fine = pixel_share * off * max(length(dFdx(look)), length(dFdy(look)));      // metres a pixel spans square to the look
		float clumps = 0.5;
		if (fine < 4.5) {
			vec3 met = at;
			vec4 hit = crown(at, ray, size, tone, fine, t, met);
			if (hit.w < 0.0) discard;
			// boughs of a metre and a half or two, each with its own light and shade, and the leaves on them
			vec2 leaf = met.xz + met.y * vec2(0.63, -0.71);
			float keep = 1.0 - smoothstep(0.7, 1.9, fine);
			vec3 lump = vec3(csn_noise(leaf / 1.9 + t * 91.0), csn_noise(leaf.yx / 1.7 + 7.0), csn_noise(vec2(leaf.x - met.y, leaf.y) / 1.8 + 3.0)) - 0.5;
			hit.xyz = normalize(hit.xyz + 1.5 * keep * lump);
			clumps = 0.5 + 0.55 * keep * lump.y + 0.45 * (csn_noise(leaf / 0.62 + 5.0) - 0.5) * (1.0 - smoothstep(0.25, 0.7, fine));
			n = normalize(right * hit.x + vec3(0.0, hit.y + 0.45, 0.0) + back * hit.z);
			up = hit.w;
		} else {
			clumps = mix(csn_noise(place.xz / 6.0), 0.5, smoothstep(4.0, 9.0, fine));
			n = normalize(n + vec3(0.0, 0.8, 0.0));
		}
		col = crown_tone(t, fract(t * 37.0)) * (0.62 + 0.76 * clumps);
		open = mix(0.50, 1.0, up) * (0.72 + 0.28 * clumps);
		sunlit = smoothstep(0.0, 0.62, up + 0.4 * (clumps - 0.5)) * 0.95;
		through = 0.55;
	} else if (kind == 6.0) {                                // round: tanks, tall stacks
		vec3 eye = vec3(at.xz / (0.5 * size.xz), 0.0);
		vec2 way = ray.xz / (0.5 * size.xz);
		bool top = side.y > 0.5 && dot(eye.xy, eye.xy) < 1.0;
		float qa = max(dot(way, way), 1e-6);
		float qb = dot(eye.xy, way);
		float q = qb * qb - qa * (dot(eye.xy, eye.xy) - 1.0);
		float far_in = (-qb - sqrt(max(q, 0.0))) / qa;
		float y = at.y + ray.y * far_in;
		if (!top && (q < 0.0 || y < 0.0 || y > size.y)) discard;
		vec2 out_to = (eye.xy + way * far_in) / (0.5 * size.xz);
		n = top ? vec3(0.0, 1.0, 0.0) : normalize(right * out_to.x + back * out_to.y);
		col = tone < 0.3 ? vec3(0.115, 0.083, 0.060) : tone < 0.72 ? vec3(0.50, 0.495, 0.47) : tone < 0.86 ? vec3(0.30, 0.30, 0.29) : vec3(0.23, 0.29, 0.25);
		if (top) col *= 0.82 + 0.1 * step(0.45, length(eye.xy));
		else {
			col *= 1.0 - 0.10 * bars(y, 2.4, 0.25, span.y);
			open = mix(0.6, 0.95, smoothstep(0.0, 9.0, y));
		}
	} else if (kind == 7.0) {                                // things in a row: below 0.45 trailers side by side, to 0.9 rail cars, then boxes stacked
		bool rail = tone > 0.45 && tone < 0.90 && size.z < 4.0;
		bool boxes = tone >= 0.90;
		bool cars = tone >= 0.45 && !rail && !boxes;
		float unit = rail ? 15.6 : boxes ? 12.5 : cars ? 2.7 : 3.5;
		float x = at.x + size.x * 0.5;
		float which = floor(x / unit);
		float a = one(vec2(which + tone * 977.0, boxes ? floor(at.y / 2.6 - 0.02) + 5.0 * floor((at.z + size.z * 0.5) / 2.45) : 1.0));
		float gap = 1.0 - bars(x, unit, unit - (rail ? 0.9 : boxes ? 0.5 : cars ? 0.85 : 0.95), span.x);
		float gone = cars || !(rail || boxes) ? step(0.76, one(vec2(which, tone * 313.0))) : 0.0;
		if (gone > 0.5 && span.x < unit * 0.7) discard;
		if (gap > 0.6) discard;
		if (cars && (at.y > 1.5 || abs(at.z) < size.z * 0.5 - 4.7 && abs(at.z) > 0.0 && size.z > 9.9 && abs(at.z) < 0.9)) discard;
		if (rail) {
			float train = fract(tone * 37.0);
			col = train < 0.40 ? vec3(0.36, 0.365, 0.37) : train < 0.62 ? mix(vec3(0.17, 0.045, 0.035), vec3(0.20, 0.085, 0.05), a) : mix(vec3(0.060, 0.055, 0.050), vec3(0.24, 0.205, 0.15), a * a);
			if (side.y < 0.5 && train < 0.40) col = mix(col, vec3(0.05), 0.75 * bars(at.y - 1.9, 50.0, 0.95, span.y) * bars(x, 2.6, 1.9, span.x));
		} else if (boxes) {
			col = a < 0.24 ? vec3(0.155, 0.048, 0.036) : a < 0.46 ? vec3(0.040, 0.085, 0.165) : a < 0.62 ? vec3(0.27, 0.275, 0.27) : a < 0.74 ? vec3(0.33, 0.145, 0.045) : a < 0.86 ? vec3(0.045, 0.13, 0.085) : vec3(0.48, 0.48, 0.46);
		} else if (cars) col = car(a);
		else col = a < 0.80 ? vec3(0.56, 0.56, 0.55) * (0.8 + 0.3 * a) : a < 0.9 ? vec3(0.13, 0.14, 0.16) : vec3(0.24, 0.07, 0.045);
		col = mix(col, vec3(0.035), gap);
		if (side.y < 0.5) {
			if (!rail && !boxes && !cars) col = mix(vec3(0.045), col, smoothstep(0.95, 1.15, at.y));      // (the wheels)
			open = mix(0.5, 0.85, clamp(at.y / size.y, 0.0, 1.0));
		}
	} else if (kind == 8.0) {                                // barges
		float hull = one(vec2(tone * 91.0, 2.0));
		vec3 paint = hull < 0.45 ? vec3(0.045, 0.043, 0.042) : hull < 0.75 ? vec3(0.125, 0.050, 0.036) : vec3(0.060, 0.080, 0.105);
		if (side.y > 0.5) {
			float in_rim = smoothstep(0.0, 0.4 + across, min(size.x * 0.5 - abs(at.x), size.z * 0.5 - abs(at.z)) - 1.0);
			float heap = csn_noise(vec2(at.x / 7.0, at.z / 3.0) + tone * 37.0);
			vec3 load = hull < 0.3 ? vec3(0.27, 0.235, 0.18) : hull < 0.6 ? vec3(0.085, 0.080, 0.075) : vec3(0.19, 0.185, 0.175);
			col = mix(paint * 1.6, load * (0.55 + 0.9 * heap), in_rim);
			n = normalize(right * (csn_noise(vec2(at.x / 7.0 - 0.3, at.z / 3.0) + tone * 37.0) - heap) * 2.0 + vec3(0.0, 1.0, 0.0));
		} else {
			col = mix(paint, vec3(0.20, 0.19, 0.17), 0.7 * step(size.y - 0.5, at.y));
			open = 0.65;
		}
	} else if (kind == 9.0) {                                // boats at floating docks: a walk down the middle, fingers, a boat in most berths
		float berth = (at.x + size.x * 0.5) / 4.6;
		float way = abs(at.z) - 1.2;
		float boat = one(vec2(floor(berth), sign(at.z) + tone * 71.0));
		vec2 q = vec2(abs(fract(berth) - 0.5) * 4.6, (way - 7.2) / (4.4 + 2.2 * boat));
		float hull = boat < 0.45 + 0.4 * tone ? 1.55 * sqrt(max(1.0 - 0.8 * max(q.y, 0.0) * max(q.y, 0.0), 0.0)) - q.x : -1.0;
		bool deck = way < 0.0 || (abs(fract(berth * 0.5) - 0.5) > 0.455 && way < 11.0);
		if (span.x < 2.0 && hull < 0.0 && !deck || abs(q.y) > 1.0 && !deck) discard;
		col = deck ? vec3(0.185, 0.170, 0.150) : mix(vec3(0.46, 0.46, 0.45), vec3(0.07, 0.10, 0.16), step(0.70, fract(boat * 7.0)));
		if (!deck) col = mix(col, vec3(0.10, 0.12, 0.14), 0.7 * step(q.x, 0.8) * step(abs(q.y - 0.1), 0.35));
		if (side.y < 0.5) col *= 0.7;
	} else if (kind == 10.0) {                               // what is left of old piers: posts, and here and there a beam on them
		float x = at.x + size.x * 0.5;
		float here = bars(x + 0.7 * one(vec2(floor(x / 2.2), tone * 77.0)), 2.2, 0.55, span.x);
		float beam = step(0.72, csn_noise(vec2(x / 9.0, tone * 51.0))) * step(size.y - 0.9, at.y);
		float cover = max(here * step(at.y, size.y * (0.55 + 0.45 * one(vec2(floor(x / 2.2), tone * 33.0)))), beam);
		if (cover < 0.3) discard;
		col = mix(vec3(0.060, 0.052, 0.044), vec3(0.11, 0.100, 0.088), smoothstep(0.9, 1.6, at.y));
		open = 0.8;
	} else if (side.y > 0.5) {                               // roofs, yards, decks
		if (kind == 0.0) {
			float lot = (at.x + size.x * 0.5) / 6.1;
			float t = piece(at.x + size.x * 0.5, span.x, tone);
			col = mix(vec3(0.290, 0.286, 0.276), roof(t), 1.0 - 0.25 * smoothstep(0.6, 4.0, span.x / 6.1));
			// the parapets and the walls between the houses, and what stands on them
			float edge = smoothstep(0.42, 0.5, abs(fract(lot) - 0.5)) + smoothstep(size.z * 0.5 - 0.9, size.z * 0.5 - 0.4, abs(at.z));
			col = mix(col, vec3(0.20, 0.165, 0.135), min(edge, 1.0) * 0.7 * (1.0 - smoothstep(0.3, 1.1, across)));
			vec2 spot = vec2(fract(lot) * 6.1 - 1.2 - 3.0 * t, at.z - (one(vec2(floor(lot), 5.0)) - 0.5) * 7.0);
			col *= 1.0 - 0.5 * step(max(abs(spot.x), abs(spot.y)), 1.1) * (1.0 - smoothstep(0.6, 1.6, across));
		} else if (kind == 1.0 || kind == 11.0) {
			col = roof(fract(tone * 9.7)) * 0.9 + 0.02;
			if (kind == 1.0) {      // patches of another age, and machines in rows
				col *= 0.84 + 0.32 * csn_noise(at.xz / 8.0 + tone * 57.0);
				vec2 cell = at.xz / vec2(5.5, 4.5) + tone * 7.0;
				float unit = step(one(floor(cell) + 3.0), 0.20) * step(max(abs(fract(cell.x) - 0.5) * 5.5, abs(fract(cell.y) - 0.5) * 4.5), 1.35);
				col = mix(col, mix(vec3(0.40, 0.40, 0.39), vec3(0.07), step(0.55, one(floor(cell) + 9.0))), unit * (1.0 - smoothstep(0.8, 2.2, across)) * step(12.0, min(size.x, size.z)));
			}
			float rim = smoothstep(0.9, 0.4, min(size.x * 0.5 - abs(at.x), size.z * 0.5 - abs(at.z)));
			col = mix(col, tall_front(tone) * 1.15 + 0.02, rim * (1.0 - smoothstep(0.5, 1.8, across)));
		} else if (kind == 2.0) {
			float own = fract(tone * 7.3);
			col = roof(own * 0.72 + 0.24) * (0.86 + 0.28 * csn_noise(at.xz / 11.0 + tone * 31.0));
			if (own < 0.40) col *= 1.0 - 0.45 * bars(at.x + size.x, 9.0, 2.6, span.x);             // (lights set in the roof, row by row)
			else if (own < 0.70) {
				vec2 cell = at.xz / vec2(7.0, 8.0);
				float unit = step(one(floor(cell) + tone), 0.35) * step(max(abs(fract(cell.x) - 0.5) * 7.0, abs(fract(cell.y) - 0.5) * 8.0), 1.3);
				col = mix(col, vec3(0.42, 0.42, 0.41), unit * (1.0 - smoothstep(0.8, 2.4, across)));
			} else col = mix(col, vec3(0.60, 0.62, 0.62), 0.6 * bars(at.x + size.x, 6.0, 1.2, span.x) * bars(at.z + size.z, 9.0, 4.0, span.z));
		} else if (kind == 3.0) {
			vec3 yard = mix(vec3(0.165, 0.153, 0.132), leaves(0.6) + vec3(0.012, 0.01, 0.004), smoothstep(0.32, 0.62, csn_noise(place.xz / 7.0)));
			vec3 lawn = mix(vec3(0.040, 0.055, 0.021), vec3(0.108, 0.094, 0.054), smoothstep(0.55, 0.95, city_season));
			if (tone > 0.8) col = lawn * (0.8 + 0.4 * csn_noise(place.xz / 23.0));
			else if (tone < 0.2) {
				col = vec3(0.150, 0.143, 0.130) * (0.75 + 0.5 * csn_noise(place.xz / 9.0));
				vec4 cars = parked(at.xz, span.xz, 0.66 * step(0.35, one(floor(at.xz / vec2(54.0, 33.2)) + tone)));
				col = mix(col, cars.rgb, cars.a);
			} else col = yard;
			float walk = smoothstep(0.6, 0.0, min(size.x * 0.5 - abs(at.x), size.z * 0.5 - abs(at.z)) - 3.4);
			col = mix(col, vec3(0.27, 0.258, 0.235), walk);
			if (tone < 0.8) {
				sunlit = clamp(1.0 - 0.36 * long_shade, 0.0, 1.0);
				open = 0.62;
			}
		} else {                                             // a pier's deck
			col = (tone < 0.2 ? vec3(0.255, 0.240, 0.212) : tone < 0.6 ? vec3(0.128, 0.112, 0.094) : vec3(0.205, 0.198, 0.182)) * (0.75 + 0.5 * csn_noise(at.xz / vec2(9.0, 4.0) + tone * 31.0));
			vec4 cars = parked(at.xz + vec2(0.0, 5.2), span.xz, tone > 0.66 ? 0.5 : 0.0);
			col = mix(col, cars.rgb, cars.a);
			col = mix(col, vec3(0.10, 0.088, 0.072), smoothstep(0.9, 0.5, min(size.x * 0.5 - abs(at.x), size.z * 0.5 - abs(at.z))) * (1.0 - smoothstep(0.5, 1.5, across)));
		}
	} else if (kind == 3.0) {                                // curbs
		col = vec3(0.20, 0.19, 0.175);
	} else if (kind == 5.0) {                                // a pier's side: its edge, and under it the dark between the piles
		float x = (abs(side.x) > 0.5 ? at.z : at.x) + 200.0;
		float deck = clamp((at.y - size.y + 0.85) / max(span.y, 0.1) + 0.5, 0.0, 1.0);
		float pile = bars(x, 2.9, 0.75, max(span.x, span.z));
		col = mix(mix(vec3(0.022, 0.021, 0.019), vec3(0.115, 0.098, 0.078), pile), tone < 0.2 ? vec3(0.29, 0.278, 0.25) : vec3(0.150, 0.132, 0.110), deck);
		open = mix(0.35, 0.8, max(deck, pile));
	} else {                                                  // walls
		bool gable = abs(side.x) > 0.5;
		vec2 p = vec2(gable ? at.z + size.z * 0.5 : at.x + size.x * 0.5, at.y);
		vec2 fine = vec2(gable ? span.z : span.x, span.y);
		float t = kind == 0.0 ? piece(at.x + size.x * 0.5 + (side.z > 0.0 ? 2440.0 : 0.0), span.x, tone * 0.6) : fract(tone * 3.7);
		float own = fract(tone * 23.0);
		vec2 bay = vec2(2.03, 3.15);
		vec2 hole = vec2(0.95, 1.65);
		float glassy = 0.0;
		if (kind == 0.0) col = mix(vec3(0.300, 0.250, 0.210), front(t), 1.0 - 0.35 * smoothstep(0.4, 3.0, span.x / 6.1));
		else if (kind == 2.0) {
			col = mix(front(t), vec3(0.26, 0.262, 0.255), 0.4);
			bay = vec2(5.2, 4.6); hole = own < 0.5 ? vec2(3.4, 1.5) : vec2(3.0, 2.9);
		} else {
			col = tall_front(tone);
			glassy = step(0.87, tone) * step(kind, 1.5);
			bay = glassy > 0.5 ? vec2(1.6 + 1.4 * own, 3.6) : size.y < 46.0 && own < 0.34 ? vec2(4.4, 3.9) : own < 0.52 ? vec2(2.9, 3.0) : vec2(3.3 + 0.9 * own, 2.9);
			hole = glassy > 0.5 ? vec2(bay.x - 0.16, 2.75) : size.y < 46.0 && own < 0.34 ? vec2(3.3, 2.45) : own < 0.44 ? vec2(2.9, 1.5) : vec2(1.35, 1.55);
		}
		// its piece of wall: brick of another batch, a front of its own where a row was built in lengths
		col *= 0.93 + 0.14 * one(floor(vec2(p.x / (bay.x * 4.0), p.y / (bay.y * 6.0))) + tone * 19.0);
		float mine;
		float holes = windows(p, bay, hole, 1.6 * fine, t + tone, mine);
		if ((gable && kind == 0.0) || kind == 11.0) holes = 0.0;
		holes *= step(0.6, at.y) * clamp((size.y - 1.1 - at.y) / max(fine.y, 0.2) + 0.5, 0.0, 1.0);
		if (kind == 1.0 && glassy < 0.5 && own > 0.58 && size.y > 26.0) {      // flats with balconies: one bay in three or four is a pale front over a dark recess
			float every = 3.0 + floor(own * 7.0 - 4.0);
			float stack = mix(bars(p.x - bay.x, bay.x * every, bay.x * 0.94, fine.x), 0.94 / every, smoothstep(0.4, 0.8, fine.x / (bay.x * every))) * step(4.0, at.y);
			float front_of = mix(bars(p.y, bay.y, 1.15, fine.y), 1.15 / bay.y, smoothstep(0.4, 0.8, fine.y / bay.y));
			col = mix(col, mix(vec3(0.045, 0.043, 0.042), vec3(0.40, 0.385, 0.35), front_of), stack * 0.9);
			holes *= 1.0 - stack;
		}
		// the coping, pale or dark along the top, and the street's floor
		float top = clamp((at.y - size.y + 0.7) / max(fine.y, 0.15) + 0.5, 0.0, 1.0) * min(0.7 / max(fine.y, 0.7) * 1.4, 1.0);
		if (kind != 0.0) col = mix(col, own < 0.6 ? vec3(0.36, 0.345, 0.31) : col * 0.6, top * 0.8);
		if (kind == 1.0) {
			float foot = clamp((4.6 - at.y) / max(fine.y, 0.2) + 0.5, 0.0, 1.0);
			col = mix(col, vec3(0.20, 0.185, 0.165), foot * 0.5);
			holes = mix(holes, 0.5, foot * 0.8);
		}
		// what a window shows: a blind, a curtain, a room, and the sky or the houses over the way that its pane mirrors
		// (where a bay is two or three pixels wide all its windows are one tone: each with its own, they ran together into curls)
		float even = smoothstep(0.14, 0.42, max(fine.x / bay.x, fine.y / bay.y));
		vec3 glass = mine > 0.80 ? vec3(0.215, 0.206, 0.185) : vec3(0.030, 0.033, 0.036) + 0.09 * vec3(1.0, 0.98, 0.94) * mine;
		glass = mix(glass, vec3(0.094, 0.092, 0.087), even);
		mine = mix(mine, 0.5, even);
		if (glassy > 0.5) glass = vec3(0.040, 0.046, 0.050) + 0.10 * mine * mine;
		vec3 mirrored = reflect(look, n);
		float graze = pow(1.0 - clamp(-dot(look, n), 0.0, 1.0), 4.0);
		vec3 over_the_way = day_dome.rgb * 0.16 + 4.0 * day_beam.rgb * day_sun.y * 0.07;
		vec3 seen = mix(over_the_way, sky_from(normalize(vec3(mirrored.x, max(mirrored.y, 0.10), mirrored.z))), smoothstep(what.w * 0.3, what.w * 1.1 + 4.0, at.y));
		EMISSION = seen * holes * ((glassy > 0.5 ? 0.11 : 0.05) + 0.5 * graze) * (0.55 + 0.9 * mine);
		col = mix(col, glass, holes);
		// the shade of the houses over the way, as uneven as their roofs
		float toward = max(dot(n.xz, day_sun.xz), 0.001);
		float over = what.w * (0.55 + 0.75 * piece(p.x + 900.0 + 1.7 * what.z, 7.0, tone * 3.0));
		float edge = (kind == 1.0 ? over : what.w) - what.z * day_sun.y / toward;
		sunlit = clamp((at.y - edge) / max(1.0, fine.y) + 0.5, 0.0, 1.0);
		open = mix(0.66, 0.95, smoothstep(0.0, 1.0, at.y / clamp(what.w * 1.3, 6.0, 40.0)));
		float tall = size.y * (0.60 + 0.40 * sqrt(one(vec2(t * 97.0, tone * 13.0))));
		if (kind == 0.0 && !gable && at.y > tall && look.y < -0.04) {      // a lower house in the row: there its roof is seen
			col = roof(fract(t * 7.0));
			EMISSION = vec3(0.0);
			n = vec3(0.0, 1.0, 0.0);
			sunlit = 1.0;
			open = 0.95;
		}
	}
#endif
#ifndef LAND
	// toward the last rows the tones draw together, as the painted land's beyond them do: a white wall there stood out as a rim
	// (not the roofs: that far off they are all that still catches the sun)
	if (kind < 2.5 && side.y < 0.5) col = mix(col, min(col, vec3(0.38, 0.355, 0.320)), 0.8 * smoothstep(3200.0, 6000.0, off));
#endif
	float snow = city_snow_amount(n, place);
	col = mix(col, vec3(0.80, 0.82, 0.86), snow * 0.9);
	// the shade: the open sky's light, and what the sunlit ground about sends back up
	vec3 dome = day_dome.rgb;
	vec3 ground = (4.0 * day_beam.rgb * day_sun.y * 0.6 + dome) * mix(vec3(0.15, 0.142, 0.126), vec3(0.6), city_snow * 0.8);
	IRRADIANCE = vec4(mix(ground, dome, 0.5 + 0.5 * n.y) * open, 1.0);
	ALBEDO = col;
	ROUGHNESS = 1.0;
	SPECULAR = 0.0;
	NORMAL = normalize((VIEW_MATRIX * vec4(n, 0.0)).xyz);
#ifdef LAND
	FOG = haze_to(look, off, vec4(0.0));      // (Low and Medium have the land alone, and no pass of haze)
#endif
}

void light() {
	DIFFUSE_LIGHT += max(mix(dot(NORMAL, LIGHT), 1.0, through * 0.5), 0.0) * (1.0 - 0.3 * through) * ATTENUATION * sunlit * LIGHT_COLOR / PI;
}
