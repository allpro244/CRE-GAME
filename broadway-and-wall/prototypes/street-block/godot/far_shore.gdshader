// The low city across the water (far_shore.gd): plain boxes and one sheet of land, seen from most of a kilometre and more. Their
// lots, windows, crowns of trees and the shade of their streets are worked out here, and each fades into its own mean before it
// is smaller than a pixel. The tones are the town's own measured ones (photo_look.gd, `GROUND` and the sources there).
shader_type spatial;
render_mode cull_back, specular_disabled;
#include "res://day_light.gdshaderinc"
#include "res://snow.gdshaderinc"
global uniform float city_season;     // 0 spring .. 0.25 summer .. 0.6 autumn .. 1 bare (atmosphere.gd)
global uniform float pixel_share;     // how much of a drawn pixel the picture resolves (city.gd _pixel_share)

#ifdef LAND                           // (far_shore.gd: the sheet of land. Nothing in it is see-through, so it goes into the depth first)
const float land = 1.0;
#else
const float land = 0.0;
#endif
uniform vec2 centre;                  // the town's middle, metres (x, z)
uniform float built = 5200.0;         // metres inland to which houses stand as boxes

varying flat vec4 what;               // the box's kind, its tone, how far off the next wall stands
varying flat vec3 size;
varying flat vec3 side;               // the face's way in the box
varying vec3 at;                      // metres in the box, from the middle of its foot
varying vec3 place;                   // metres in the world
varying vec3 face;
varying float sunlit;                 // the share of the sun that gets here past the neighbours

float one(vec2 p) { return csn_hash(p + 0.5); }

void vertex() {
	if (land > 0.5) NORMAL = vec3(0.0, 1.0, 0.0);
	what = INSTANCE_CUSTOM;
	size = vec3(length(MODEL_MATRIX[0].xyz), length(MODEL_MATRIX[1].xyz), length(MODEL_MATRIX[2].xyz));
	side = NORMAL;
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

vec3 roof(float t) {
	// tar, gravel, silver paint, and one in ten a white sheet
	if (t < 0.38) return vec3(0.064, 0.062, 0.060) * (0.8 + 1.2 * t);
	if (t < 0.62) return vec3(0.186, 0.178, 0.164) * (0.5 + t);
	if (t < 0.90) return vec3(0.300, 0.298, 0.288) * (0.15 + t);
	return vec3(0.64, 0.64, 0.63);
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
	if (t < 0.34) return mix(vec3(0.192, 0.092, 0.062), vec3(0.135, 0.080, 0.060), t / 0.34);
	if (t < 0.52) return vec3(0.108, 0.078, 0.062);
	if (t < 0.68) return vec3(0.30, 0.222, 0.145);
	if (t < 0.80) return vec3(0.42, 0.385, 0.32);
	if (t < 0.91) return vec3(0.62, 0.61, 0.58);
	return vec3(0.190, 0.190, 0.190);
}

vec3 tall_front(float t) {
	// tan and brown brick, limestone and white brick, concrete, dark and pale glass
	if (t < 0.20) return vec3(0.265, 0.198, 0.137);
	if (t < 0.36) return vec3(0.165, 0.108, 0.082);
	if (t < 0.46) return vec3(0.56, 0.55, 0.52);
	if (t < 0.56) return vec3(0.36, 0.328, 0.272);
	if (t < 0.70) return vec3(0.25, 0.246, 0.234);
	if (t < 0.84) return vec3(0.085, 0.09, 0.093);
	return vec3(0.19, 0.205, 0.215);
}

// Low city from straight above where no box stands: its roofs, yards and trees in the sizes that a pixel still shows
vec3 from_above(vec2 p, float px) {
	float lots = mix(0.5, csn_noise(p / 13.0), 1.0 - smoothstep(0.3, 1.0, px / 13.0));
	float yards = mix(0.5, csn_noise(mat2(vec2(0.83, 0.55), vec2(-0.55, 0.83)) * p / 31.0), 1.0 - smoothstep(0.3, 1.0, px / 31.0));
	float blocks = csn_noise(p / 130.0 + 7.0);
	float quarters = csn_noise(p / 840.0 + 31.0);
	vec3 roofs = mix(vec3(0.085, 0.082, 0.078), vec3(0.265, 0.258, 0.242), smoothstep(0.25, 0.8, lots * 0.7 + 0.3 * blocks));
	roofs = mix(roofs, vec3(0.17, 0.112, 0.085), 0.35 * (1.0 - lots));
	float green = smoothstep(0.42, 0.72, 0.45 * yards + 0.25 * blocks + 0.42 * quarters);
	return mix(roofs, leaves(lots) * 0.8 + 0.01, 0.16 + 0.72 * green);
}

// Past the last boxes the town goes on, then suburbs among trees, then wooded hills. Seen that flat it is fronts, roofs and crowns
// standing up out of the land, a few pixels each: here cells of a picture painted round the town's middle, as a look from 420 m
// over it divides the land (way round, and how far down it is seen), so they keep their place while the camera moves.
// `roofs` is their share in what is seen of a house. Gives the tone and, in `up`, how much the cell faces the sky and not the eye.
vec3 far_off(vec2 p, float inland, float roofs, out float up) {
	vec2 q = p - centre;
	float r = length(q);
	vec2 cell = vec2(atan(q.x, q.y) / 0.0021, 420.0 / r / 0.0011);
	vec2 wide = vec2(length(vec2(dFdx(q.x), dFdy(q.x)) * q.y - vec2(dFdx(q.y), dFdy(q.y)) * q.x) / (r * r) / 0.0021, fwidth(420.0 / r) / 0.0011) * pixel_share;
	cell.y += 1.5 * csn_noise(vec2(cell.x * 0.045, cell.y * 0.05));      // (or their rows would lie across the land as ruled lines)
	// where a cell is smaller than a pixel two, four, eight of them are one, each way by itself: seen from beside, a pixel is long
	vec2 level = clamp(log2(max(wide, vec2(0.01)) / 0.8), 0.0, 6.0);
	vec2 two = exp2(floor(level) + 1.0);
	float pick = one(floor(cell / two) + 41.0);
	cell /= exp2(floor(level) + step(vec2(pick), fract(level)));
	float fine = exp2(-0.4 * max(level.x, level.y));
	float shift = one(vec2(floor(cell.y), 3.0));
	vec2 id = vec2(floor(cell.x + shift), floor(cell.y));
	float t = one(id);
	float town = csn_noise(p / 950.0 + 31.0) * 0.6 + csn_noise(p / 2700.0 + 11.0) * 0.55;
	float trees = clamp(0.26 + 0.80 * smoothstep(3200.0, 17000.0, inland) + 1.5 * (town - 0.56), 0.12, 0.97);
	vec3 wood = leaves(one(id + 7.0)) * 0.9 + 0.006;
	float k = one(id + 19.0);
	// (a cell is several houses, so none is all white: toward the middle of them)
	float flat_roof = smoothstep(k - 0.06, k + 0.06, roofs);
	vec3 house = mix(vec3(0.186, 0.170, 0.152), min(mix(front(fract(k * 13.0)), roof(fract(k * 13.0)), flat_roof), vec3(0.44, 0.43, 0.41)), 0.55);
	up = mix(mix(roofs, 0.62, trees), t < trees ? 0.62 : flat_roof, fine);
	return mix(mix(vec3(0.186, 0.170, 0.152), leaves(0.5) * 0.9 + 0.006, trees), t < trees ? wood : house, fine);
}

// Crowns in a strip of trees, met by the look itself: `from` where it enters the box, `ray` its way, both in the box's metres.
// Gives the crown's normal and, in w, how far up it is met; w below 0 where the look passes between them.
vec4 crown(vec3 from, vec3 ray, vec3 box, float seed, out float tone) {
	vec2 cell = vec2(8.2, box.z / max(1.0, round(box.z / 8.5)));
	vec2 best_cell = vec2(0.0);
	float best = 1e6;
	vec3 n = vec3(0.0, 1.0, 0.0);
	float way = ray.x < 0.0 ? -1.0 : 1.0;
	float i = floor(from.x / cell.x) - way;
	for (int s = 0; s < 5; s++) {
		float row = floor((from.z + box.z * 0.5) / cell.y);
		for (float r = -1.0; r < 1.5; r += 1.0) {
			vec2 id = vec2(i, row + r);
			if (id.y < 0.0 || id.y * cell.y > box.z - 1.0) continue;
			float a = one(id + seed * 91.0);
			if (a < 0.10) continue;
			float b = one(id.yx + seed * 57.0 + 3.0);
			vec3 half_size = vec3(3.1 + 2.0 * a, 2.9 + 1.5 * b, min(3.1 + 1.9 * b, 0.62 * cell.y));
			vec3 c = vec3((i + 0.5 + 0.34 * (b - 0.5)) * cell.x, box.y - half_size.y - 3.2 * one(id + 11.0), (id.y + 0.5 + 0.2 * (a - 0.5)) * cell.y - box.z * 0.5);
			vec3 o = (from - c) / half_size;
			vec3 d = ray / half_size;
			float qa = dot(d, d);
			float qb = dot(o, d);
			float qc = dot(o, o) - 1.0;
			float q = qb * qb - qa * qc;
			if (q < 0.0) continue;
			float t = (-qb - sqrt(q)) / qa;
			if (t < best && t > -0.5) {
				best = t;
				n = normalize((o + d * t) / half_size);
				best_cell = id;
			}
		}
		i += way;
	}
	tone = one(best_cell + seed * 13.0);
	if (best > 1e5) return vec4(n, -1.0);
	return vec4(n, clamp((from.y + ray.y * best) / box.y, 0.0, 1.0));
}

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
	if (land > 0.5) {
		float inland = UV.x;
		float streets = smoothstep(40.0, 110.0, inland) * (1.0 - smoothstep(built - 300.0, built + 200.0, inland));
		vec3 above = from_above(place.xz, px);
		float up;
		// (a house is 15 m deep and 8 high: the flatter the look, the less it sees of the roof)
		float down = 15.0 * max(-look.y, 0.0);
		vec3 distant = far_off(place.xz, inland, down / (down + 8.0 * length(look.xz)), up);
		// (well before the last boxes, which stand thinner and thinner there)
		float beyond = smoothstep(0.52, 0.88, inland / max(built, 1.0) + 0.2 * (csn_noise(place.xz / 260.0) - 0.5));
		above = mix(above, distant, beyond);
		vec3 street = vec3(0.142, 0.136, 0.125) * (0.85 + 0.3 * csn_noise(place.xz / 9.0));
		col = mix(above, street, streets * (1.0 - smoothstep(9.0, 30.0, px) * 0.6));
		vec3 bank = mix(vec3(0.165, 0.157, 0.142), leaves(0.35) + 0.008, smoothstep(0.48, 0.62, csn_noise(place.xz / 140.0)));
		col = mix(bank, col, smoothstep(18.0, 60.0, inland + 24.0 * (csn_noise(place.xz / 37.0) - 0.5)));
		if (inland < -0.2) col = vec3(0.13, 0.122, 0.11);       // the bulkhead
		sunlit = mix(1.0, clamp(1.0 - 0.33 * long_shade, 0.0, 1.0), smoothstep(40.0, 110.0, inland));
		open = mix(1.0, 0.72, smoothstep(40.0, 110.0, inland));
		// (what stands up out of the far land faces the eye, a little to one side or the other)
		n = normalize(mix(n, mix(normalize(vec3(-look.x, 0.25, -look.z)), vec3(0.0, 1.0, 0.0), up), beyond));
		sunlit = mix(sunlit, 0.5 + 0.5 * up, beyond);
	} else {
		float kind = floor(what.x + 0.5);
		float tone = what.y;
#ifndef LAND
		if (kind > 3.5 && kind < 4.5) {                          // trees
			vec3 right = normalize(MODEL_MATRIX[0].xyz);
			vec3 back = normalize(MODEL_MATRIX[2].xyz);
			float t = tone;
			float up = at.y / size.y;
			if (px < 2.6) {
				vec4 hit = crown(at, vec3(dot(look, right), look.y, dot(look, back)), size, tone, t);
				if (hit.w < 0.0) discard;
				n = normalize(right * hit.x + vec3(0.0, hit.y, 0.0) + back * hit.z);
				up = hit.w;
			} else {
				n = normalize(n + vec3(0.0, 0.8, 0.0));
			}
			float clumps = csn_noise(place.xz / 1.7 + place.y) * (1.0 - smoothstep(0.5, 1.6, px)) + 0.5 * smoothstep(0.5, 1.6, px);
			col = leaves(t) * (0.62 + 0.76 * clumps);
			open = mix(0.30, 0.95, up) * (0.7 + 0.3 * clumps);
			sunlit = smoothstep(0.05, 0.75, up + 0.5 * (clumps - 0.5)) * 0.92;
		} else
#endif
		if (side.y > 0.5) {                                       // roofs, yards, decks
			if (kind < 0.5) {
				float lot = (at.x + size.x * 0.5) / 6.1;
				float t = piece(at.x + size.x * 0.5, px, tone);
				col = mix(vec3(0.190, 0.184, 0.174), roof(t), 1.0 - 0.25 * smoothstep(0.4, 3.0, px / 6.1));
				// the parapets and the walls between the houses, and what stands on them
				float edge = smoothstep(0.42, 0.5, abs(fract(lot) - 0.5)) + smoothstep(size.z * 0.5 - 0.9, size.z * 0.5 - 0.4, abs(at.z));
				col = mix(col, vec3(0.20, 0.165, 0.135), min(edge, 1.0) * 0.7 * (1.0 - smoothstep(0.3, 1.1, px)));
				vec2 spot = vec2(fract(lot) * 6.1 - 1.2 - 3.0 * t, at.z - (one(vec2(floor(lot), 5.0)) - 0.5) * 7.0);
				col *= 1.0 - 0.5 * step(max(abs(spot.x), abs(spot.y)), 1.1) * (1.0 - smoothstep(0.6, 1.6, px));
			} else if (kind < 1.5) {
				col = roof(tone * 0.9) * 0.9 + 0.02;
				vec2 house = abs(at.xz) - size.xz * vec2(0.16, 0.2);        // the lifts' house and the tank
				col = mix(col, tall_front(tone), 0.4 * step(max(house.x, house.y), 0.0) * step(18.0, size.x));
				float rim = smoothstep(1.2, 0.5, min(size.x * 0.5 - abs(at.x), size.z * 0.5 - abs(at.z)));
				col = mix(col, tall_front(tone) * 1.1, rim * (1.0 - smoothstep(0.5, 1.6, px)));
			} else if (kind < 2.5) {
				col = roof(fract(tone * 7.3) * 0.75 + 0.25);
				float ribs = abs(fract(at.x / 9.0) - 0.5);
				col *= mix(1.0, 0.82 + 0.3 * step(0.2, ribs), 1.0 - smoothstep(1.5, 4.0, px));
			} else if (kind < 3.5) {
				vec3 yard = mix(vec3(0.165, 0.153, 0.132), leaves(0.6) + vec3(0.012, 0.01, 0.004), smoothstep(0.32, 0.62, csn_noise(place.xz / 7.0)));
				vec3 lawn = mix(vec3(0.053, 0.071, 0.027), vec3(0.135, 0.115, 0.066), smoothstep(0.55, 0.95, city_season));
				col = tone > 0.8 ? lawn * (0.8 + 0.4 * csn_noise(place.xz / 23.0)) : tone < 0.2 ? vec3(0.175, 0.168, 0.152) : yard;
				float walk = smoothstep(0.6, 0.0, min(size.x * 0.5 - abs(at.x), size.z * 0.5 - abs(at.z)) - 3.4);
				col = mix(col, vec3(0.27, 0.258, 0.235), walk);
				if (tone < 0.8) {
					sunlit = clamp(1.0 - 0.36 * long_shade, 0.0, 1.0);
					open = 0.62;
				}
			} else col = vec3(0.158, 0.150, 0.134) * (0.7 + 0.6 * csn_noise(place.xz / vec2(5.0, 19.0)));
		} else {                                                  // walls
			bool gable = abs(side.x) > 0.5;
			float along = gable ? at.z : at.x;
			float storey = kind < 0.5 ? 3.15 : kind < 1.5 ? 2.95 : 4.6;
			float bay = kind < 0.5 ? 2.03 : kind < 1.5 ? 3.1 : 5.2;
			float t = kind < 0.5 ? piece(at.x + size.x * 0.5 + (side.z > 0.0 ? 2440.0 : 0.0), px, tone * 0.6) : fract(tone * 3.7);
			col = kind > 0.5 && kind < 1.5 ? tall_front(tone) : front(t);
			if (kind < 0.5) col = mix(vec3(0.210, 0.160, 0.130), col, 1.0 - 0.25 * smoothstep(0.4, 3.0, px / 6.1));
			if (kind > 1.5 && kind < 2.5) col = mix(col, vec3(0.26, 0.262, 0.255), 0.4);
			if (kind > 4.5) col = vec3(0.10, 0.092, 0.082);
			bool glassy = kind > 0.5 && kind < 1.5 && tone > 0.70;
			vec2 pane = abs(fract(vec2(along / bay, at.y / storey)) - 0.5);
			float holes = step(pane.x, glassy ? 0.46 : kind > 1.5 ? 0.40 : 0.24) * step(pane.y, glassy ? 0.40 : 0.27);
			float share = glassy ? 0.74 : kind > 1.5 ? 0.43 : 0.26;
			holes = mix(holes, share, smoothstep(0.35, 0.95, px / bay));
			if ((gable && kind < 0.5) || kind > 4.5) holes = 0.0;
			if (kind > 0.5 && kind < 1.5 && size.y < 9.0) holes = 0.0;       // (the lifts' house on a roof)
			holes *= step(0.6, at.y) * step(at.y, size.y - 0.9);
			vec3 mirrored = reflect(look, n);
			vec3 glass = vec3(0.045, 0.052, 0.055);
			if (kind > 0.5 && kind < 1.5 && size.y > 20.0) {      // what a tower still shows from two kilometres: its piers or its bands, its base and its crown
				float own = fract(tone * 23.0);
				float wide = bay * (2.0 + floor(own * 3.0));
				float pier = own < 0.62 ? bars(along + size.x, wide, glassy ? 0.5 : 1.5, px) : bars(at.y, storey * (own < 0.8 ? 1.0 : 4.0), own < 0.8 ? 1.35 : 2.6, px);
				holes *= 1.0 - 0.9 * pier;
				float top = smoothstep(-0.5, 0.5, (at.y - size.y + 5.0 + 4.0 * own) / max(px, 0.5));
				holes *= 1.0 - 0.75 * top;
				col *= mix(1.0, own < 0.5 ? 1.22 : 0.74, max(top, smoothstep(0.5, -0.5, (at.y - 9.0) / max(px, 0.5))));
			}
			col = mix(col, glass, holes);
			EMISSION = sky_from(normalize(vec3(mirrored.x, max(mirrored.y, 0.12), mirrored.z))) * holes * (glassy ? 0.16 : 0.07) * smoothstep(0.1, 0.9, at.y / size.y);
			float toward = max(dot(n.xz, day_sun.xz), 0.001);
			float edge = min(size.y, 60.0) * 0.95 - what.z * day_sun.y / toward;
			sunlit = smoothstep(edge - 0.6 - px, edge + 0.6 + px, at.y);
			open = mix(0.42, 0.92, smoothstep(0.0, 1.0, at.y / min(size.y, 40.0)));
			float tall = size.y * (0.60 + 0.40 * sqrt(one(vec2(t * 97.0, tone * 13.0))));
			if (kind < 0.5 && !gable && at.y > tall && look.y < -0.04) {      // a lower house in the row: there its roof is seen
				col = roof(fract(t * 7.0));
				EMISSION = vec3(0.0);
				n = vec3(0.0, 1.0, 0.0);
				sunlit = 1.0;
				open = 0.95;
			}
		}
	}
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
	DIFFUSE_LIGHT += max(dot(NORMAL, LIGHT), 0.0) * ATTENUATION * sunlit * LIGHT_COLOR / PI;
}
