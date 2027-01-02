// The painted faces of the buildings drawn from rules (broadway-and-wall/mason): one material for all of them, so a
// block's designed buildings are one surface. What a face is made of rides on its corners:
//   COLOR.rgb = its paint as it looks on a screen (sRGB); COLOR.a = its row of `kinds` with the optional SRGB flag
//   kinds[i]  = (roughness, metalness, grain): the grains are src/mats.rs GRAINS
// The relief is modelled, so what is drawn here is only what a hand could feel: brick courses, stone joints, boards,
// leaves, grit. Each grain fades to its own average before a pixel can no longer hold it.
shader_type spatial;
#include "res://city_light.gdshaderinc"
#include "res://day_light.gdshaderinc"
render_mode cull_back;
#include "res://snow.gdshaderinc"
#include "res://roof_look.gdshaderinc"
global uniform vec4 photo_look;
#include "res://wall_look.gdshaderinc"
global uniform float city_wet;
global uniform float city_season;    // 0 spring .. 0.25 summer .. 0.6 autumn .. 1 bare (atmosphere.gd)
global uniform float pixel_share;   // how much of a drawn pixel the picture resolves (city.gd _pixel_share)

uniform vec3 kinds[128];
uniform float lamp_gain = 0.12;   // mason.gd: how far a lamp outshines the day (evening raises it)

varying flat vec3 v_kind;
varying flat float v_own;   // a number that is this building's: each has its own batch of paint
varying vec3 w_p;
varying vec3 w_n;
varying flat float v_roof;    // the photographic look: what a roof face is made of (roof_look.gdshaderinc), 0 on all else,
varying flat vec3 v_first;    // the corner its face begins at,
varying vec3 v_at;            // and where on it this is

void vertex() {
	v_kind = kinds[int(round(COLOR.a * 255.0)) & 127];
	vec3 paint = COLOR.rgb;
	COLOR.rgb = mix(COLOR.rgb / 12.92, pow((COLOR.rgb + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), COLOR.rgb));
	v_own = fract(dot(COLOR.rgb, vec3(97.0, 57.0, 131.0)));
	w_p = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	w_n = (MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz;
	v_roof = 0.0;
	if (photo_look.x > 0.5) {
		v_roof = roof_paint(paint, COLOR.rgb, v_kind, w_n.y, w_p.y);
		// (from November to March the beds and rows on the roofs are straw and bare stems. Box, yew and pine stay green: the paints with least red)
		if (abs(v_kind.z - 4.0) < 0.5) COLOR.rgb = mix(COLOR.rgb, vec3(0.15, 0.12, 0.075), smoothstep(0.62, 0.86, city_season) * mix(0.25, 0.9, smoothstep(0.73, 0.78, paint.r / max(paint.g, 0.004))));
		v_at = roof_corner(VERTEX_ID);
		v_first = vec3(w_p.xz, v_at.z);
		if (v_roof == 0.0 || floor(v_roof) == ROOF_PAVE || (floor(v_roof) == ROOF_EDGE && fract(v_roof) < 0.985)) COLOR.rgb = wall_paint(COLOR.rgb, v_kind, abs(w_n.y) < 0.72);
		// The metal, enamel and glass between the windows of a tower, picked under a yellower light, came out powder blue in the sun.
		// On real ones they are grey: a blue one keeps a third of its blue. (Navy, teal, dark glazed tile, pools and slate keep all.)
		float grey = dot(COLOR.rgb, WALL_LIGHT);
		float blue = COLOR.b - COLOR.r;
		if (v_roof == 0.0 && v_kind.z < 0.5 && COLOR.g > COLOR.r && COLOR.b - COLOR.g > 0.25 * blue && blue > 0.1 * grey
			&& (v_kind.x > 0.28 && v_kind.x < 0.7 ? v_kind.y > 0.04 || grey > 0.12 : v_kind.x > 0.09 && v_kind.x < 0.82 && abs(w_n.y) < 0.3))
			COLOR.rgb = mix(COLOR.rgb, grey * vec3(0.98, 1.0, 1.03), 0.67 * smoothstep(0.1, 0.4, blue / grey) * smoothstep(0.04, 0.08, grey));
		// (roofs, leaves, lamps and matt paint, most awnings and doors, keep their color; a glossy door goes with the wall)
		if (v_roof == 0.0 && v_kind.z < 3.5 && v_kind.x > 0.28) COLOR.rgb = wall_calm(COLOR.rgb);
	}
}

// 1 on a joint of width w every p metres; a pixel covers f metres
float joint(float x, float p, float w, float f) {
	float d = (0.5 - abs(fract(x / p) - 0.5)) * p;
	return clamp((w * 0.5 - d) / max(f, 0.001) + 0.5, 0.0, 1.0) * min(1.0, w / max(f, 0.001) * 1.5);
}

// How long and how tall the upright face here is, in metres, if it is a rectangle; 0 if it has other corners. What its corners are
// numbered by rides on them (roof_look.gdshaderinc roof_face works out a roof's sides the same way). eye: this spot as the camera
// has it; up: which way is up for it.
vec2 face_size(vec3 eye, vec3 up) {
	int turn = int(v_first.z + 0.5) & 3;
	vec2 on = v_at.xy - roof_corner(turn).xy;
	on = turn == 0 ? on : (turn == 1 ? vec2(on.y, -on.x) : (turn == 2 ? -on : vec2(-on.y, on.x)));
	float n = v_at.z - v_first.z;
	// (of twice the points: the roofs ask for the slopes of the points themselves, and a compiler that shares those keeps ten
	// numbers from here to there, which made every pixel of a wall a tenth dearer)
	vec3 px = pixel_share*dFdx(2.0 * eye), py = pixel_share*dFdy(2.0 * eye);
	vec2 ax = pixel_share*dFdx(2.0 * on), ay = pixel_share*dFdy(2.0 * on);
	float det = ax.x * ay.y - ax.y * ay.x;
	if (abs(det) < 1e-14 || min(abs(n - on.x - on.y), abs(n - 3.0 * on.y + on.x)) > 0.01) return vec2(0.0);
	vec3 a = (px * ay.y - py * ax.y) / det;
	vec3 b = (py * ax.x - px * ay.x) / det;
	float h = max(max(abs(dot(a, up)), abs(dot(b, up))), 0.001);
	return vec2(length(cross(a, b)) / h, h);
}

void fragment() {
	vec3 n = normalize(w_n);
	bool lies = abs(n.y) > 0.72;
	vec2 along = lies ? vec2(1.0, 0.0) : normalize(vec2(-n.z, n.x) + vec2(1e-5, 0.0));
	vec2 u = lies ? w_p.xz : vec2(dot(w_p.xz, along), w_p.y);
	vec3 px = pixel_share*dFdx(w_p), py = pixel_share*dFdy(w_p);
	float f = max(length(px), length(py));   // metres a pixel
	vec3 bent = abs(pixel_share*dFdx(n)) + abs(pixel_share*dFdy(n));
	vec3 alb = COLOR.rgb;
	float rough = v_kind.x;
	float metal = v_kind.y;
	int grain = int(v_kind.z + 0.5);
	if (photo_look.x > 0.5 && (grain == 4 || (!lies && grain < 4))) {   // the photographic look's upright faces, and all leaves
		// A face that is shaded round (a bush, the bent corner of a brick wall) has a direction of its own at every point, and far
		// from the middle of the town a metre on it would be hundreds "along" that: it is measured along the nearer axis of the map.
		vec2 line = along;
		if (!lies && bent.x + bent.y + bent.z > 2e-5) line = abs(n.x) > abs(n.z) ? vec2(0.0, sign(n.x)) : vec2(-sign(n.z), 0.0);
		if (!lies) u.x = dot(w_p.xz, line);
		vec2 wide = lies ? vec2(length(vec2(px.x, py.x)), length(vec2(px.z, py.z))) : vec2(length(vec2(dot(px.xz, line), dot(py.xz, line))), length(vec2(px.y, py.y)));
		vec2 lean = wall_face(u, wide, v_kind, v_own, alb, rough);
		if (grain == 0 && photo_look.x > 0.75 && v_kind.x > 0.72 && v_kind.y < 0.05 && wide.x < 0.7) {      // a long band of smooth stone
			vec2 size = face_size(VERTEX, VIEW_MATRIX[1].xyz);
			if (size.x > 2.0 && size.y < 1.1) {
				vec2 stones = wall_stones(u.x, wide.x);
				alb *= stones.x;
				lean.x += stones.y;
			}
		}
		vec3 turn = lies ? vec3(lean.x, 0.0, lean.y) : vec3(along.x * lean.x, lean.y, along.y * lean.x);
		NORMAL = normalize(NORMAL + (VIEW_MATRIX * vec4(turn, 0.0)).xyz);
		grain = 0;
	} else   // slow, faint weathering, so that no long wall is one flat tone
	alb *= 0.95 + 0.10 * csn_noise(u * vec2(0.23, 0.11) + 3.7);
	if (grain == 1) {   // brick: three courses to 0.2 m, stretchers half over
		float row = floor(u.y / 0.0667);
		vec2 b = vec2(u.x / 0.21 + 0.5 * mod(row, 2.0), row);
		float near = 1.0 - smoothstep(0.03, 0.09, f);
		alb *= mix(1.0, 0.84 + 0.32 * csn_hash(floor(b) + 5.0), near);
		float j = max(joint(u.y, 0.0667, 0.011, f), joint(u.x + 0.105 * mod(row, 2.0), 0.21, 0.011, f)) * near;
		alb = mix(alb, vec3(0.42, 0.39, 0.35), j * 0.55);
	} else if (grain == 2 && !lies) {   // cut stone: blocks 0.45 m high
		float row = floor(u.y / 0.45);
		float near = 1.0 - smoothstep(0.10, 0.30, f);
		alb *= mix(1.0, 0.94 + 0.12 * csn_hash(vec2(floor(u.x / 0.95 + 0.5 * mod(row, 2.0)), row)), near);
		alb *= 1.0 - 0.34 * near * max(joint(u.y, 0.45, 0.018, f), joint(u.x + 0.475 * mod(row, 2.0), 0.95, 0.014, f));
	} else if (grain == 3) {   // boards, 0.14 m wide
		float near = 1.0 - smoothstep(0.03, 0.10, f);
		float x = lies ? u.x : u.y;
		alb *= mix(1.0, 0.86 + 0.28 * csn_hash(vec2(floor(x / 0.14), 9.0)), near);
		alb *= 1.0 - 0.45 * near * joint(x, 0.14, 0.012, f);
	} else if (grain == 4) {   // leaves
		float near = 1.0 - smoothstep(0.08, 0.35, f);
		float l = csn_noise(w_p.xz * 5.3 + w_p.y * 3.1) * 0.6 + csn_noise(w_p.xy * 11.0 + w_p.z * 4.0) * 0.4;
		alb *= mix(1.0, 0.62 + 0.76 * l, near);
	} else if (grain == 5 && (v_roof < 0.5 || photo_look.x < 0.75)) {   // grit: gravel, asphalt, render
		float near = 1.0 - smoothstep(0.02, 0.08, f);
		alb *= mix(1.0, 0.82 + 0.36 * csn_noise(u * 21.0), near);
	} else if (grain == 6) {   // a lamp, a lit window
		EMISSION = COLOR.rgb * lamp_gain * (v_roof > 0.5 ? 2.0 : 1.0);      // (roof_paint halves the panes' paint)
		if (photo_look.x > 0.5 && v_roof < 0.5) {      // off by day: grey glass, a little of the ceilings' light left
			// (as long as the sun stands over 8 degrees: with the lamps of the rooms they burned until half past ten in December)
			float off = smoothstep(0.07, 0.14, day_sun.y);
			alb = mix(alb, vec3(0.145, 0.14, 0.125), off);
			EMISSION = mix(EMISSION, 0.02 * COLOR.rgb, off);
		}
	}
	if (floor(v_roof) == ROOF_PATINA) {
		vec2 eave = normalize(vec2(-n.z, n.x) + vec2(1e-4, 0.0));
		// (a dome is shaded round: a metre along its eave is none there, and its seams would be noise)
		if (photo_look.x > 0.75 && bent.x + bent.y + bent.z < 2e-5) alb *= abs(n.y) < 0.3 ? cornice_sheet(dot(w_p.xz, eave), w_p.y, f) : roof_pans(dot(w_p.xz, eave), w_p.y, f);
	} else if (v_roof > 0.5) {
		vec2 lean = vec2(0.0);
		roof_face(v_roof, w_p.xz, v_at, v_first, VERTEX, f, pixel_share, photo_look.x > 0.75, alb, rough, metal, lean);   // (the low settings: tones alone)
		if (lean != vec2(0.0)) NORMAL = normalize(NORMAL + (VIEW_MATRIX * vec4(lean.x, 0.0, lean.y, 0.0)).xyz);
		metal *= 1.0 - city_snow;
	}
	// rain darkens what faces up and leaves a sheen
	float wet = city_wet * smoothstep(0.4, 0.9, n.y);
	alb *= 1.0 - 0.28 * wet;
	rough = mix(rough, 0.22, 0.7 * wet);
	ALBEDO = alb;
	// Compatibility expects sRGB. A finish marked SRGB (high bit of the row, mats.rs)
	// keeps its dark metal from being decoded twice. Older finishes keep their tones.
	if (OUTPUT_IS_SRGB && COLOR.a > 0.5) {
		ALBEDO = mix(12.92*alb, 1.055*pow(max(alb, vec3(0.0)), vec3(1.0/2.4)) - 0.055, step(vec3(0.0031308), alb));
	}
	ROUGHNESS = rough;
	METALLIC = metal;
	SPECULAR = 0.5;
	city_snow_apply(ALBEDO, ROUGHNESS, NORMAL, INV_VIEW_MATRIX, MODEL_MATRIX, VERTEX);
	mat4 lit = city_lit(VERTEX, NORMAL, VIEW, INV_VIEW_MATRIX, ROUGHNESS, METALLIC, 1.0);
	IRRADIANCE = lit[0];
	RADIANCE = lit[1];
}
