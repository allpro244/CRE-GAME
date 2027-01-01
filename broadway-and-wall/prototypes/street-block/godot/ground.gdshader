// Ground surfaces for streets.gd: textured paving with variation that does not tile
// (large and middle-scale tone from noise), and on carriageways repair patches and
// sealed cracks; procedural grass and sand. World-space UVs (x, z), metres.
shader_type spatial;
#include "res://city_light.gdshaderinc"
#include "res://day_light.gdshaderinc"
global uniform float pixel_share;   // how much of a drawn pixel the picture resolves (city.gd _pixel_share)

uniform sampler2D tex_diff : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D tex_nor : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D tex_arm : filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D noise : filter_linear_mipmap, repeat_enable;
uniform sampler2D patch_tex : filter_linear_mipmap, repeat_enable;
uniform float tex_m = 4.0;
uniform vec4 tint : source_color = vec4(1.0);
uniform vec3 photo_tone = vec3(0.0);   // the share of the light it gives back where it was measured (photo_look.gd)
global uniform vec4 photo_look;        // x: measured tones
uniform float var_amt = 0.3;
uniform float road = 0.0;
uniform float grass = 0.0;
uniform float sand = 0.0;
uniform float stain = 0.0;
uniform float wetband = 0.0;    // a band whose UV.x runs 0 at the water to 1 inland: wet, dark sand fading to dry
uniform float dry = 0.0;        // lawns: worn, sun-dried patches toward straw
uniform float detile = 0.6;     // blend in a second, rotated sample where the noise says, so tiles never line up

uniform float desat = 0.0;      // paving: pull the photo texture's own hue toward grey before the tint
uniform float park_lawn = 0.0;
uniform float park_path = 0.0;
uniform float lawn = 0.0;
uniform float meadow = 0.0;     // open land: grass that nobody mows (the photographic look from High up)
uniform float weeds = 0.0;      // a vacant lot: gravel and bare dirt with weeds in clumps, by the season
uniform float apron = 0.0;
uniform float plaza = 0.0;
uniform float flags = 0.0;      // poured concrete flags: UV in metres squared to the street
uniform float kerbstone = 0.0;  // UV.x metres along the kerb, UV.y 0 at the road edge: joints and a rounded arris
uniform float gutter = 0.0;     // UV.x along, UV.y 1 at the kerb: damper toward the kerb, grit, autumn leaves       // grass that follows the season
uniform float footway = 0.0;    // shovelled: snow lies thinner, puddles in the low flags
// weather and season from atmosphere.gd (step 4): 0..1 each; season 0 spring .. 0.25 summer
// .. 0.6 autumn .. 1 bare winter
#include "res://snow.gdshaderinc"
global uniform float city_wet;
global uniform float city_season;

varying vec3 wp;
varying flat vec3 photo_mean;         // what the photo gives back on the whole: its smallest level

void vertex() {
	wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	photo_mean = photo_look.x > 0.5 && photo_tone.x > 0.0 ? max(textureLod(tex_diff, vec2(0.5), 16.0).rgb, vec3(0.001)) : vec3(1.0);
	// At district zoom Compatibility can quantize the lawn, pond and gravel
	// to the same depth. Bias only the lawn away from the camera along its
	// view ray, preserving the projected outline and the world texture frame.
#if CURRENT_RENDERER == RENDERER_COMPATIBILITY
	if (park_lawn > 0.5) {
		float d = distance(CAMERA_POSITION_WORLD, wp);
		VERTEX += (inverse(MODEL_MATRIX) * vec4(wp - CAMERA_POSITION_WORLD, 0.0)).xyz
			* min(0.085 / max(d, 1.0), d * 0.000002) * smoothstep(60.0, 140.0, d);
	}
#endif
}

float hash(vec2 p) {
	return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

// Smooth, non-tiling value noise for broad changes in vacant lots.
float field(vec2 p) {
	vec2 i = floor(p);
	vec2 f = smoothstep(vec2(0.0),vec2(1.0),fract(p));
	return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
		mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
}

// A LAWN IN THE PHOTOGRAPHIC LOOK. Mown grass gives back 5 to 6 parts in a hundred of red light, 8 to 10 of green and 3 to 4 of blue.
// From a helicopter a park's lawn is a dull dark green, mottled in patches of 3 to 30 m: lusher here, yellower there, worn thin
// where people sit and along the ways they take; no stripes, those are for ball fields. Beside the Hudson its brightness goes up and
// down by a third from patch to patch, and it gives back six tenths of what the road beside it does. `blades` is the photograph's
// light and dark, 1 in the mean, and `px` what a pixel is, metres: each pattern goes to its mean before a pixel can no longer hold it. `steep`: how far down one looks.
vec3 lawn_green(vec2 at, float px, float steep, float wide, float middling, float blades, float season) {
	vec2 q = mat2(vec2(0.86, 0.51), vec2(-0.51, 0.86)) * at;
	bool full = photo_look.x > 0.75;      // (not on Low and Medium: photo_look.gd)
	vec2 bent = q;
	if (full) bent += 1.1 * (vec2(field(q / 1.9), field(q.yx / 2.1 + 7.0)) - 0.5) * (1.0 - smoothstep(0.4, 1.4, px));      // (no patch has a round edge)
	float patches = 0.30 * wide + 0.25 * middling + 0.25 * field(bent / 8.3 + 1.7) + 0.20 * mix(field(bent.yx / 3.1 + 3.1), 0.5, smoothstep(0.6, 1.9, px));
	float yellow = smoothstep(0.32, 0.68, patches);
	vec3 col = mix(vec3(0.030, 0.048, 0.018), vec3(0.070, 0.084, 0.030), yellow);
	// the tussocks in it, a foot to a metre across
	float tussock = 0.0;
	if (full) tussock = 0.55 * (field(bent / 0.43) - 0.5) * (1.0 - smoothstep(0.08, 0.32, px)) + 0.45 * (field(bent.yx / 1.07 + 2.0) - 0.5) * (1.0 - smoothstep(0.2, 0.8, px));
	col *= 1.0 + 0.34 * tussock;
	// trodden thin: straw and bare earth between the blades
	float trodden = smoothstep(0.58, 0.88, 0.66 * field(bent / 12.0 + 5.3) + 0.34 * (full ? mix(field(bent / 1.3 + 9.1), 0.5, smoothstep(0.35, 1.2, px)) : 0.5));
	if (full) {
		// (the short cuts over the grass: a pace wide, here trodden bare, there grown over again)
		float way = abs(0.8 * field(q / 43.0 + 11.0) + 0.2 * field(bent / 9.0 + 2.2) - 0.5) * 30.0;
		trodden = max(trodden, (1.0 - smoothstep(0.35, 0.9 + 0.5 * px, way)) / (1.0 + 0.5 * px) * smoothstep(0.36, 0.56, middling + 0.5 * patches - 0.25));
	}
	col = mix(col, vec3(0.108, 0.096, 0.056), 0.65 * trodden);
	// the seasons: fresh in spring, yellowing late in summer, tired in autumn, straw over dull green in winter
	col *= mix(vec3(1.04, 1.16, 0.90), vec3(1.0), smoothstep(0.0, 0.2, season));
	col = mix(col, col * vec3(1.14, 1.04, 0.86), smoothstep(0.24, 0.36, season) * yellow);
	col = mix(col, col * vec3(1.16, 0.98, 0.84), smoothstep(0.42, 0.62, season));
	col = mix(col, mix(vec3(0.074, 0.075, 0.038), vec3(0.116, 0.102, 0.057), yellow), smoothstep(0.65, 1.0, season));
	// close to: tufts a hand wide, then the blades; seen flat along the lawn only their tips show, and it is more even
	float near = 1.0 - smoothstep(0.03, 0.14, px);
	if (!full) {
		col *= 1.0 + near * 0.75 * (blades - 1.0);
	} else if (near > 0.0) {
		float hand = field(q * 6.1 + 7.0 * patches) - 0.5;
		float finger = (field(vec2(q.x * 31.0, q.y * 13.0)) - 0.5) * (1.0 - smoothstep(0.010, 0.045, px));
		float blade = (field(mod(vec2(q.x * 47.0, q.y * 150.0), 1024.0) + 9.0 * finger) - 0.5) * (1.0 - smoothstep(0.003, 0.012, px));
		col *= 1.0 + near * mix(0.55, 1.0, steep) * (0.34 * hand + 0.55 * finger + 0.75 * blade + 0.75 * (blades - 1.0));
		col = mix(col, col * vec3(1.20, 1.12, 0.80), near * clamp(1.6 * (hand + finger), 0.0, 1.0));
	}
	return col;
}

// OPEN LAND IS NO LAWN. Nobody mows it: grass gone to straw in sweeps of 5 to 50 m that run into each other, weeds and low brush in
// darker clumps, bare earth where it is poorest; the tufts fray every edge. On the whole as bright as the meadow was. `px`: what a
// pixel is, as in lawn_green.
vec3 rough_grass(vec3 col, vec2 at, float px, float season) {
	vec2 q = mat2(vec2(0.77, 0.64), vec2(-0.64, 0.77)) * at;
	float bend = field(q / 19.0 + 2.0) - 0.5;
	float tuft = mix(field(q / 0.62 + 5.0), 0.5, smoothstep(0.16, 0.5, px)) - 0.5;
	float small = mix(field(q.yx / 1.9 + 3.0), 0.5, smoothstep(0.5, 1.5, px)) - 0.5;
	float middle = mix(field((q + bend * vec2(5.0, -7.0)) / 5.1 + 17.0), 0.5, smoothstep(1.4, 4.0, px)) - 0.5;
	float wide = field((q.yx + bend * vec2(9.0, -6.0)) / 14.0 + 7.0) - 0.5;
	float sweep = field(q / 47.0 + 4.0) - 0.5;
	float straw = smoothstep(-0.42, 0.42, 0.75 * sweep + 0.55 * wide + 0.40 * middle + 0.38 * small + 0.30 * tuft);
	float brush = smoothstep(0.05, 0.55, 0.62 * middle - 0.30 * wide + 0.50 * small + 0.42 * tuft);
	float bare = smoothstep(0.30, 0.62, 0.62 * (field(q / 8.9 + 31.0) - 0.5) + 0.40 * sweep + 0.34 * small + 0.30 * tuft);
	col = mix(col * vec3(0.90, 0.96, 0.90), vec3(0.110, 0.097, 0.053), 0.80 * straw) * (1.0 + 0.34 * tuft + 0.22 * small);
	col = mix(col, mix(vec3(0.030, 0.043, 0.017), vec3(0.060, 0.050, 0.034), smoothstep(0.55, 0.95, season)), 0.78 * brush);
	return mix(col, vec3(0.125, 0.108, 0.082), 0.55 * bare * (1.0 - brush));
}

// Past 900 m the trees and the paths of the open land are not drawn any more (streets.gd `_meadow_items`, `_vacant_paths`), and from
// the air the fields at the edge of town lay bare as a board. There this paints both. The tracks: some 2 m wide and winding, two in
// five of them grown over. Gives how much of one lies here.
float tracks(vec2 at, float px) {
	const vec2 APART = vec2(83.0, 117.0);
	vec2 q = mat2(vec2(0.77, 0.64), vec2(-0.64, 0.77)) * at;
	q = vec2(q.x + 15.0 * sin(q.y / 31.0) + 5.0 * sin(q.y / 11.0 + 1.0), q.y + 0.4 * q.x + 12.0 * sin(q.x / 27.0 + 2.0)) / APART;
	vec2 off = (0.5 - abs(fract(q) - 0.5)) * APART;
	vec2 which = floor(q + 0.5);
	vec2 trodden = step(vec2(0.4), vec2(hash(vec2(which.x, 3.0)), hash(vec2(which.y, 8.0))));
	trodden *= 1.0 - smoothstep(vec2(0.9), vec2(1.3 + 0.8 * px), off);
	return max(trodden.x, trodden.y) / (1.0 + 0.35 * px);
}

// The crowns are looked for along the line of sight: each a ball of leaves in its own square of 9 m, standing up off the grass, with
// its light side, its dark side and its shade. `toward`: to the eye. Gives what of the ground is left to be seen in w.
vec4 copses(vec2 at, vec3 toward, float px, float season) {
	mat2 turn = mat2(vec2(0.891, 0.454), vec2(-0.454, 0.891));      // (their squares do not lie along the streets)
	vec2 q = turn * at / 9.0;
	vec3 sight = vec3(turn * toward.xz, max(toward.y, 0.10));
	vec3 light = vec3(turn * day_sun.xz, max(day_sun.y, 0.25));
	float wood = smoothstep(0.42, 0.64, 0.70 * field(at / 58.0 + 23.0) + 0.30 * field(at / 17.0 + 3.0));
	vec2 go = sight.xy / (9.0 * sight.z) + 0.00001;      // (squares passed for each meter up)
	vec2 cell = floor(q);
	vec2 border = (cell + step(vec2(0.0), go) - q) / go;
	vec4 seen = vec4(0.0, 0.0, 0.0, 1.0);
	// (the shade: the crown that stands between this spot and the sun)
	vec2 under = q + light.xy / (9.0 * light.z) * 4.6;
	vec2 by = floor(under);
	float shade = step(hash(by + 0.5), 0.92 * wood + 0.03) * (1.0 - smoothstep(0.24, 0.40, length(under - by - 0.5)));
	for (int i = 0; i < 6; i++) {
		float a = hash(cell + 0.5), b = hash(cell.yx + 7.5);
		float r = (1.7 + 2.6 * fract(b * 17.0)) * smoothstep(0.0, 0.10, 0.92 * wood + 0.06 - a);
		if (r > 0.6) {
			// (each may hang a metre over its square's border: kept inside, a wood stood in rows)
			vec3 o = vec3((cell + 0.5 + (0.62 - r / 9.0) * vec2(2.0 * b - 1.0, 2.0 * fract(a * 37.0) - 1.0) - q) * 9.0, 1.0 + r * (0.9 + 0.4 * b));
			float along = dot(o, sight);
			float near = sqrt(max(dot(o, o) - along * along, 0.0)) / r;
			float soft = 0.14 + 0.5 * px / r;
			float here = (1.0 - smoothstep(1.0 - soft, 1.0 + soft, near)) * step(0.0, along);
			vec3 face = (sight * (along + r * sqrt(max(1.0 - near * near, 0.0))) - o) / r;
			vec3 leaf = mix(vec3(0.060, 0.078, 0.026), vec3(0.031, 0.043, 0.017), smoothstep(0.0, 0.22, season)) * (0.70 + 0.6 * b);
			float kind = fract(a * 91.0);
			vec3 turned = kind < 0.16 ? vec3(0.150, 0.114, 0.042) : kind < 0.26 ? vec3(0.122, 0.072, 0.034) : kind < 0.42 ? vec3(0.096, 0.060, 0.038) : vec3(0.078, 0.078, 0.038);
			leaf = mix(leaf, turned * (0.75 + 0.5 * b), smoothstep(0.42, 0.72, season + 0.34 * (b - 0.5)));
			leaf = mix(leaf, vec3(0.094, 0.081, 0.069) * (0.8 + 0.4 * b), smoothstep(0.76, 0.90, season + 0.24 * (kind - 0.5)));
			// (lit from above and from the sun, darker down between its neighbors, and lumpy: boughs, not a ball)
			leaf *= (0.22 + 0.12 * face.z + 0.95 * max(dot(face, light), 0.0)) / (0.28 + 0.90 * light.z) * mix(0.55, 1.0, smoothstep(-0.5, 0.5, face.z));
			leaf *= 1.0 + 0.34 * sin(face.x * 7.0 + a * 60.0) * sin(face.y * 6.0 + face.z * 4.0 + b * 50.0) * (1.0 - smoothstep(0.8, 2.0, px));
			seen = mix(seen, vec4(leaf, 0.0), here);
		}
		float up = min(border.x, border.y);
		if (up > 8.4) break;
		vec2 over = step(border, border.yx);
		if (over.x > 0.5) over.y = 0.0;
		cell += over * sign(go);
		border += over / abs(go);
	}
	seen.w *= 1.0 - 0.60 * shade;
	return seen;
}

void fragment() {
	vec2 uv = wp.xz / tex_m;
	float n1 = texture(noise, wp.xz / 210.0).r;
	float n2 = texture(noise, wp.xz / 27.0 + 0.37).r;
	float n3 = texture(noise, wp.xz / 4.0 + 0.71).r;
	vec3 col;
	float rough = 0.9;
	float ao = 1.0;
	if (grass > 0.5) {
		// two greens and some dry straw, mottled at three scales, with mown bands
		vec3 g1 = tint.rgb;
		vec3 g2 = tint.rgb * vec3(0.75, 0.9, 0.7);
		vec3 straw = vec3(0.5, 0.47, 0.28);
		col = mix(g1, g2, smoothstep(0.35, 0.65, n2));
		col = mix(col, straw, smoothstep(0.62, 0.85, n1) * 0.35);
		col *= 0.88 + 0.24 * n3;
		col *= 1.0 + 0.05 * sign(sin(wp.x * 0.7 + wp.z * 0.25));
		rough = 0.95;
		NORMAL_MAP = vec3(0.5 + (n3 - 0.5) * 0.3, 0.5 + (n2 - 0.5) * 0.3, 1.0);
	} else if (sand > 0.5) {
		float rip = sin(wp.x * 1.3 + wp.z * 0.4 + n2 * 9.0);
		col = tint.rgb * (0.92 + 0.1 * n3 + 0.03 * rip);
		col = mix(col, col * 0.85, smoothstep(0.55, 0.8, n1) * 0.5);
		rough = 0.95;
		NORMAL_MAP = vec3(0.5 + rip * 0.06, 0.5, 1.0);
	} else {
		// two samples, the second turned and shifted, mixed by large-scale noise: no visible repeat
		vec2 uv2 = mat2(vec2(0.8, 0.6), vec2(-0.6, 0.8)) * uv * 0.93 + vec2(0.37, 0.71);
		float k = smoothstep(0.35, 0.65, n2) * detile;
		col = mix(texture(tex_diff, uv).rgb, texture(tex_diff, uv2).rgb, k);
		if (photo_look.x > 0.5 && photo_tone.x > 0.0) {
			// the photograph gives the grain, the measurement the tone
			vec3 grain = col / photo_mean;
			col = mix(grain, vec3(dot(grain, vec3(0.299, 0.587, 0.114))), 0.5 + 0.5 * desat) * photo_tone;
		} else {
			col = mix(col, vec3(dot(col, vec3(0.299, 0.587, 0.114))), desat) * tint.rgb;
		}
		vec3 arm = mix(texture(tex_arm, uv).rgb, texture(tex_arm, uv2).rgb, k);
		ao = arm.r;
		rough = arm.g;
		NORMAL_MAP = mix(texture(tex_nor, uv).rgb, texture(tex_nor, uv2).rgb, k);
		if (dry > 0.0) {
			float d = smoothstep(0.55, 0.8, n1) * 0.6 + smoothstep(0.6, 0.85, n3) * 0.25;
			col = mix(col, col * vec3(1.35, 1.15, 0.6), d * dry);
		}
	}
	col *= 1.0 + (n1 - 0.5) * var_amt + (n2 - 0.5) * var_amt * 0.5;
	if (road > 0.5) {
		if (UV2.y < -0.5) { col *= vec3(0.42,0.46,0.52); } // parking sealcoat
		// repair patches: a rectangle in some cells of a 9 x 5.5 m grid, fresh tar or old
		vec2 g = wp.xz / vec2(9.0, 5.5);
		vec2 id = floor(g);
		vec2 f = fract(g);
		float h = hash(id);
		vec2 sz = vec2(0.25 + 0.6 * hash(id + 3.1), 0.25 + 0.6 * hash(id + 7.7));
		vec2 o = vec2(hash(id + 1.3), hash(id + 2.9)) * (1.0 - sz);
		vec2 e = min(f - o, o + sz - f);
		// Filter the tar seam in metres, including at oblique angles.
		float edge_m = min(e.x * 9.0, e.y * 5.5);
		float px = max(0.006, length(pixel_share*fwidth(wp.xz)) * 0.5);
		float inside = smoothstep(-px, px, edge_m);
		if (h < 0.15) {
			float seal = (1.0 - smoothstep(0.015, 0.04 + px, abs(edge_m))) * min(1.0, 0.04 / px);
			col *= 1.0 - 0.38 * seal;
			rough = mix(rough, 0.52, seal);
		}
		if (h < 0.1) { col = mix(col, col * 0.8, inside); rough = mix(rough, 0.7, inside); }
		else if (h < 0.15) { col = mix(col, col * 1.07 + 0.01, inside); }
		// sealed cracks: thin dark lines along noise iso-lines
		float pn = texture(patch_tex, wp.xz / 36.0).r;
		// Integrate the isoline over the local pixel footprint. Once a
		// repair is subpixel it should leave a faint line, not black dots.
		float span = max(0.006, 0.5 * (pixel_share*fwidth(pn)));
		float crack = (1.0 - smoothstep(0.0, span + 0.003, abs(pn - 0.5))) * (0.006 / span);
		crack *= 1.0 - smoothstep(0.07, 0.36, px);
		crack *= smoothstep(0.4, 0.6, texture(noise, wp.xz / 60.0 + 0.5).r);
		col = mix(col, vec3(0.04), crack * 0.75);
		rough = mix(rough, 0.45, crack * 0.75);
	}
	if (stain > 0.5) {
		// gum spots and old stains on a footway
		// sparse small dark gum dots (a hash per 0.4 m cell), broad faint grime by the noise
		vec2 gc = floor(wp.xz / 0.4);
		vec2 gf = fract(wp.xz / 0.4) - 0.5;
		float gum = step(0.985, hash(gc)) * (1.0 - smoothstep(0.04, 0.09, length(gf)));
		col *= 1.0 - gum * 0.35;
		col *= 1.0 - smoothstep(0.55, 0.85, n2) * 0.1;
	}
	if (wetband > 0.5) {
		float w = 1.0 - smoothstep(0.0, 0.8 + 0.3 * (n3 - 0.5), UV.x);
		col *= 1.0 - 0.55 * w;
		rough = mix(rough, 0.3, w);
	}
	if (apron > 0.5) {
		// UV is measured from the wall's first corner. Follow the door grid,
		// including its end bays and the gaps between pairs of loading doors.
		float count = max(1.0, floor(UV2.x / 4.6));
		float pitch = UV2.x / count;
		float bay = floor(UV.x / pitch);
		float x = UV.x - (bay + 0.5) * pitch;
		float y = UV.y;
		vec2 px = max(pixel_share*fwidth(UV),vec2(0.005));
		float grit = texture(tex_diff,wp.xz * 0.91).r;
		float age = hash(vec2(bay, floor(y/5.0)));
		col = mix(col,vec3(0.31,0.305,0.30),0.29) * (0.85 + 0.25 * age) * (0.92 + 0.15 * grit);
		vec2 seam = abs(fract(UV / vec2(pitch,5.0) + 0.5) - 0.5) * vec2(pitch,5.0);
		vec2 saw = (1.0-smoothstep(vec2(0.008),vec2(0.022)+px,seam))*min(vec2(1.0),0.045/px);
		col *= 1.0 - 0.62*max(saw.x,saw.y);
		col *= 0.73 + 0.27*smoothstep(0.0,1.2,y);
		if (bay > 0.0 && bay < count-1.0 && mod(bay,3.0)!=0.0) {
			float h = hash(vec2(bay, UV2.x));
			float taper = 1.0-smoothstep(UV2.y*0.23,UV2.y*(0.63+0.37*h),y);
			float drift = (h-0.5)*y*y*0.005;
			float wheel = abs(abs(x-drift)-0.94);
			float track = (1.0-smoothstep(0.08,0.41,wheel))*taper*smoothstep(0.4,2.1,y);
			float oil_mark = 1.0-smoothstep(0.25,1.15,length(vec2(x, (y-2.4-h)*0.56))+n3*0.55);
			col *= 1.0 - (0.09+0.23*h)*track - 0.24*oil_mark;
			rough = mix(rough,0.55,oil_mark*0.65+track*0.35);
			float edge = abs(abs(x)-1.93);
			float stripe = (1.0-smoothstep(0.047,0.072+px.x,edge))*min(1.0,0.14/px.x);
			stripe *= step(0.8,y)*step(y,0.8+min(UV2.y*0.67,15.0));
			col = mix(col,vec3(0.9,0.59,0.075),stripe*(0.5+0.47*smoothstep(0.1,0.48,grit)));
		}
	}
	if (plaza > 0.5) {
		// A light central walk between darker granite ribbons. Pavers and
		// margins share the same local origin across all triangles of the lot.
		vec2 size = vec2(1.2,0.8);
		vec2 slab = UV/size;
		vec2 px = max(pixel_share*fwidth(UV),vec2(0.002));
		vec2 dist = abs(fract(slab+0.5)-0.5)*size;
		vec2 joint = (1.0-smoothstep(vec2(0.003),vec2(0.012)+px,dist))*min(vec2(1.0),0.028/px);
		float x = abs(UV.x);
		float approach = 1.0-smoothstep(UV2.x,UV2.x+0.15,UV.y);
		float walk = approach*(1.0-smoothstep(2.4-px.x,2.4+px.x,x));
		float border = approach*(1.0-smoothstep(0.18,0.2+px.x,abs(x-2.6)));
		float trim = 1.0-smoothstep(0.075,0.09+px.y,abs(mod(UV.y+2.4,4.8)-2.4));
		col *= mix(vec3(0.90,0.94,1.0),vec3(1.48,1.41,1.29),walk);
		float wear = (1.0-clamp(UV2.y,0.0,1.0));
		float plaza_stain = smoothstep(0.36,0.66,texture(noise,wp.xz/6.7).r);
		col *= mix(vec3(1.08),vec3(0.63,0.57,0.48),wear*(0.35+0.65*plaza_stain));
		col *= 0.89+0.22*hash(floor(slab));
		col *= 1.0-0.46*max(joint.x,joint.y);
		col *= 1.0-0.56*max(border,trim*(1.0-walk)*0.63);
	}
	if (flags > 0.5) {
		// 1.5 m flags with tooled joints and a smooth trowelled margin; each flag its own
		// pour: newer patches lighter, a few stained, some cracked (more near the kerb's trees)
		vec2 fu = UV / 1.5;
		vec2 cell = floor(fu);
		vec2 f = fract(fu);
		float jd = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)) * 1.5;
		float footprint_m = max(0.004, length(pixel_share*fwidth(UV)) * 0.5);
		float joint = (1.0 - smoothstep(0.004, 0.014 + footprint_m, jd)) * min(1.0, 0.014 / footprint_m);
		// Rain collects fines along panel edges. Keep the broad stain
		// visible a little longer than the narrow expansion joint.
		float fines = (1.0 - smoothstep(0.0, 0.14, jd)) * smoothstep(0.24, 0.72, n3);
		col *= 1.0 - vec3(0.14, 0.16, 0.19) * fines * (1.0 - smoothstep(0.06, 0.32, footprint_m));
		float margin = smoothstep(0.02, 0.05, jd) * (1.0 - smoothstep(0.05, 0.09, jd));
		float age = hash(cell);
		col *= age > 0.88 ? 1.13 : (age < 0.1 ? 0.88 : 0.96 + 0.08 * hash(cell + 2.1));
		col *= 1.0 + margin * 0.06;
		if (hash(cell + 5.3) < 0.14) {
			float cr = abs((f.x - 0.5) * 0.8 - (f.y - 0.5) + 0.15 * sin(f.x * 19.0 + hash(cell) * 6.0));
			col *= 1.0 - (1.0 - smoothstep(0.0, 0.012, cr)) * 0.5;
		}
		if (hash(cell + 9.7) < 0.1) {
			col *= 1.0 - 0.18 * (1.0 - smoothstep(0.0, 0.5, length(f - vec2(hash(cell + 1.0), hash(cell + 2.0)))));
		}
		col *= 1.0 - joint * 0.5;
		rough = mix(rough, 0.92, joint);
	}
	if (kerbstone > 0.5) {
		// stones of 1.2 m with dark joints; the road edge rounded and worn lighter
		float j = abs(fract(UV.x / 1.2 + 0.5) - 0.5) * 1.2;
		float joint = 1.0 - smoothstep(0.004, 0.012, j);
		col *= 1.0 - joint * 0.55;
		col *= 1.0 + 0.14 * (1.0 - smoothstep(0.0, 0.18, UV.y)) - 0.08 * smoothstep(0.85, 1.0, UV.y);
		col *= 0.93 + 0.14 * hash(vec2(floor(UV.x / 1.2), 3.0));
	}
	if (gutter > 0.5) {
		// damp and darker against the kerb, grit and litter collected there
		float k = smoothstep(0.2, 1.0, UV.y);
		col *= 1.0 - 0.3 * k;
		rough = mix(rough, 0.35, k * 0.7);
		float grit = step(0.93, hash(floor(wp.xz / 0.07))) * k;
		col *= 1.0 - grit * 0.4;
		float fall = smoothstep(0.45, 0.7, city_season) * (1.0 - smoothstep(0.9, 1.0, city_season));
		vec2 lc = floor(wp.xz / 0.09);
		float leaf = step(1.0 - 0.35 * fall * k, hash(lc + 7.7));
		col = mix(col, mix(vec3(0.5, 0.25, 0.06), vec3(0.62, 0.45, 0.1), hash(lc + 1.3)), leaf * fall);
	}
	if (park_path > 0.5 && UV2.x > 0.0) {
		// Foot traffic compacts the middle. Soil, fine gravel and turf
		// mingle along the untrafficked edges. UV.x is signed metres.
		float edge_m = UV2.x-abs(UV.x);
		float grain = texture(noise,wp.xz / 1.6).r;
		float wear = 0.51 * (n2-0.5) + 0.29 * (n3-0.5) + 0.24 * (grain-0.5);
		float px = min(0.55,pixel_share*fwidth(UV.x));
		float shoulder = 1.0-smoothstep(-0.06-px,0.48+px,edge_m+wear);
		vec3 verge = mix(vec3(0.32,0.27,0.17),vec3(0.21,0.255,0.11),smoothstep(0.27,0.68,n3));
		col *= vec3(0.90,0.93,0.98) * (0.93+0.14*n2);
		col = mix(col,verge,0.73*shoulder);
		rough = mix(rough,0.94,shoulder);
	}
	if (lawn > 0.5 && photo_look.x > 0.5) {
		float px = length(pixel_share*fwidth(wp.xz))*0.7;
		float mean_lum = photo_tone.x > 0.0 ? dot(photo_tone,vec3(0.299,0.587,0.114)) : dot(textureLod(tex_diff,vec2(0.5),16.0).rgb*tint.rgb,vec3(0.299,0.587,0.114));
		float blades = clamp(dot(col,vec3(0.299,0.587,0.114))/max(mean_lum,0.001),0.3,2.2);
		vec3 eye = normalize((INV_VIEW_MATRIX*vec4(VIEW,0.0)).xyz);
		col = lawn_green(wp.xz,px,smoothstep(0.05,0.6,eye.y),n1,n2,blades,city_season);
		if (photo_tone.x > 0.0) col *= photo_tone/vec3(0.062,0.085,0.030);      // (a meadow is paler than a lawn: photo_look.gd GROUND)
		if (meadow > 0.5 && photo_look.x > 0.75) {
			col = rough_grass(col,wp.xz,px,city_season);
			float far_trees = smoothstep(880.0,1050.0,length(VERTEX));
			if (far_trees > 0.0) {
				col = mix(col,vec3(0.128,0.112,0.080),0.8 * far_trees * tracks(wp.xz,px));
				vec4 trees = copses(wp.xz,eye,px,city_season);
				col = mix(col,col * trees.w + trees.rgb,far_trees);
			}
		}
		// Seen against the light the sun comes through the blades.
		float against = pow(clamp(0.5-0.5*dot(eye,day_sun.xyz),0.0,1.0),2.0)*(1.0-abs(eye.y));
		col *= mix(vec3(1.0),vec3(1.30,1.30,0.75),against);
		float far_lawn = smoothstep(0.02,0.12,px);
		NORMAL_MAP = mix(NORMAL_MAP,vec3(0.5,0.5,1.0),0.35+0.65*far_lawn);
		ao = mix(ao,1.0,0.3+0.7*far_lawn);
		rough = 0.95;
	} else if (lawn > 0.5) {
		// a park lawn is never one green: muted (no photo saturation), darker clover in
		// drifts, dry tired spots, the mower's stripes, and close up the blades themselves.
		// Spring fresh and yellow-green, summer deep then yellowing late, autumn tired and
		// patchy, winter straw (city_season: 0 spring, 0.25 summer, 0.6 autumn, 1 winter)
		float sz = city_season;
		float lum = dot(col, vec3(0.299, 0.587, 0.114));
		col = mix(vec3(lum), col, 0.88);
		float clover = smoothstep(0.58, 0.72, texture(noise, wp.xz / 7.0 + 0.77).r);
		col = mix(col, col * vec3(0.78, 0.86, 0.8), clover * 0.8);
		float tired = smoothstep(0.6, 0.78, texture(noise, wp.xz / 13.0 + 0.19).r);
		col = mix(col, col * vec3(1.12, 1.05, 0.78), tired * 0.4);
		// blades: a speckle of lighter and darker blades and a rough normal, faded out with
		// distance before it can shimmer
		float px = length(pixel_share*fwidth(wp.xz));
		float near = 1.0 - smoothstep(0.012, 0.06, px);
		float blade = hash(floor(wp.xz * vec2(55.0, 23.0)));
		float tuft = texture(noise, wp.xz / 0.35 + 0.13).r;
		col *= 1.0 + ((blade - 0.5) * 0.3 + (tuft - 0.5) * 0.35) * near;
		NORMAL_MAP = mix(NORMAL_MAP, vec3(0.5 + (blade - 0.5) * 0.5, 0.5 + (hash(floor(wp.xz * vec2(23.0, 55.0))) - 0.5) * 0.5, 1.0), near * 0.6);
		// Let wider patches take over from the small tiled grass at map scale.
		if (park_lawn > 0.5) {
			// The 3.5 m grass scan repeats at every tile boundary.
			// Retire its normals and occlusion with its colour so that
			// the same patch cannot keep printing through the mip chain.
			float far_lawn = smoothstep(0.025, 0.19, px);
			NORMAL_MAP = mix(NORMAL_MAP,vec3(0.5,0.5,1.0),far_lawn);
			ao = mix(ao,0.96,far_lawn);
			// Break up the small texture repeat with broad swaths of
			// cooler regrowth and drier, well-used grass.
			float swath = texture(noise, wp.xz / 155.0 + n1 * 0.09).r;
			vec2 drift = mat2(vec2(.86,.51),vec2(-.51,.86))*wp.xz;
			float regrowth = field(drift/4.7+vec2(n1,n2)*0.65);
			float vigor = smoothstep(0.21,0.84,0.68*swath + 0.17*regrowth + 0.15*n2);
			vec3 turf = mix(vec3(0.12,0.188,0.082), vec3(0.282,0.324,0.13), vigor);
			// Retain fine grass structure without repeating the broad
			// albedo patches. Filter the detail in world space as the
			// footprint grows or the camera looks along the ground.
			float grain = field(drift*4.2+vec2(n2,n3)*0.47);
			float blades = 1.0-smoothstep(0.12,0.42,px);
			turf *= 0.93 + 0.14*n3 + 0.24*(grain-0.5)*blades;
			turf *= vec3(0.50,0.53,0.33);      // (the sun and the tone curve bleach a lighter one to mint)
			// Close to, the photograph's blades in the lawn's own colours, standing in tufts a hand wide.
			float standing = 1.0-smoothstep(0.035,0.15,px);
			float hand = field(drift*7.3+vec2(n3,n2)*1.7);
			float finger = field(drift*21.0+3.1);
			turf *= 1.0 + standing*(0.7*(hand-0.5) + 0.6*(finger-0.5)*(1.0-smoothstep(0.012,0.055,px)));
			turf *= mix(1.0,clamp(dot(col,vec3(0.299,0.587,0.114))/0.115,0.6,1.5),standing*0.7);
			col = mix(col, turf, 0.82 + far_lawn * 0.18);
			col = mix(vec3(dot(col,vec3(0.299,0.587,0.114))),col,0.84);
		}
		vec3 spring = col * vec3(1.0, 1.1, 0.8);
		vec3 late = mix(col, col * vec3(1.15, 1.06, 0.68), 0.2 + 0.35 * smoothstep(0.4, 0.7, n2));
		vec3 autumn = col * vec3(1.2, 1.0, 0.58);
		vec3 winter = mix(col, vec3(0.42, 0.37, 0.24), 0.65);
		if (park_lawn > 0.5) {
			float frost = smoothstep(.32,.73,texture(noise, wp.xz / 44.0).r);
			winter = mix(col * vec3(.93,.88,.84), vec3(.36,.32,.21), .25 + .52*frost);
		}
		// mown in stripes through the growing season, a shade lighter and darker by turns
		float stripe = step(0.5, fract(dot(wp.xz, vec2(0.8, 0.6)) / 5.0));
		if (park_lawn > 0.5) {
			// A single low-contrast mowing direction, softened across
			// wheel turns and filtered before the rows become subpixel.
			float row = sin(dot(wp.xz,vec2(0.86,0.51))*1.24 + 0.65*n1);
			stripe = 0.5 + (smoothstep(-0.65,0.65,row)-0.5)
				*(1.0-smoothstep(0.42,1.55,px))*(0.22+0.44*n1);
		}
		col *= 1.0 + (stripe - 0.5) * 0.07 * (1.0 - smoothstep(0.55, 0.8, sz));
		vec3 c2 = mix(spring, col, smoothstep(0.0, 0.2, sz));
		c2 = mix(c2, late, smoothstep(0.21, 0.36, sz));
		c2 = mix(c2, autumn, smoothstep(0.42, 0.62, sz) * (0.6 + 0.4 * n2));
		c2 = mix(c2, winter, smoothstep(0.65, 1.0, sz));
		col = c2;
		rough = 0.95;
	}
	if (weeds > 0.5) {
		// Distances to the four main parcel edges. Noise bends the verge,
		// never the parcel boundary. The same coordinates span every triangle.
		float edge = min(min(UV.x,UV.y),min(UV2.x,UV2.y));
		float mode = floor(COLOR.r*3.0+0.5);
		vec2 p = wp.xz;
		vec2 warp = vec2(field(p/15.7),field(p.yx/9.3+3.2))-0.5;
		vec2 q = p+warp*3.8;
		vec2 skew = mat2(vec2(0.8,0.6),vec2(-0.6,0.8))*q;
		float moss = field(skew/1.87+warp);
		// Only resolve individual stones where they cover a pixel.
		float footprint = length(pixel_share*fwidth(p));
		float grain = 1.0-smoothstep(0.018,0.077,footprint);
		float grit = mix(field((p+warp)*2.6+0.51*moss),0.5,smoothstep(0.13,0.52,footprint));
		float chip = mix(0.5,hash(floor(p*19.0)),grain);
		float drift = field(skew/12.9)*0.48+field(q.yx/4.7)*0.31+moss*0.21;
		float growth = drift+0.21*(grit-0.5)+0.045*(chip-0.5);
		float fringe = 1.0-smoothstep(0.0,0.85+5.8*growth*growth,edge);
		float w = smoothstep(0.32,0.74,growth+0.29*fringe+(mode<0.5 ? 0.09 : -0.07));
		col = mix(col,vec3(0.125,0.104,0.076),0.30+drift*0.42);
		if (mode>1.5) {
			// A continuous weathered surface with meandering fractures.
			// The smaller branches die out a short distance from the main split.
			float split = field(q/8.3+0.14*warp)+0.053*(grit-0.5)-0.52;
			float hair = field(q.yx/2.83+warp*0.15)-0.46;
			float px = max(0.004,pixel_share*fwidth(split));
			float crack = (1.0-smoothstep(0.001,0.005+px,abs(split)))*min(1.0,0.009/px);
			float fine = (1.0-smoothstep(0.0,0.012+(pixel_share*fwidth(hair)),abs(hair)))*(1.0-smoothstep(0.02,0.12,abs(split)));
			vec3 pavement = mode<2.5 ? vec3(0.085,0.085,0.083) : vec3(0.135,0.126,0.11);
			pavement *= 0.64+0.38*drift+0.16*grit+0.18*chip+0.13*(moss-0.5);
			pavement *= 1.0-0.49*crack-0.22*fine;
			float breakup = smoothstep(0.58,0.86,growth+0.41*fringe+0.12*crack);
			col = mix(pavement,col,0.13+0.74*breakup);
			w = smoothstep(0.52,0.91,growth+0.45*fringe)*0.94+0.22*crack*smoothstep(0.5,0.7,growth);
		}
		float sz = city_season;
		vec3 weed = mix(vec3(0.065, 0.108, 0.04), vec3(0.120, 0.128, 0.06), smoothstep(0.25, 0.5, sz));
		weed = mix(weed, vec3(0.4, 0.35, 0.22), smoothstep(0.6, 0.95, sz));
		// tufts and blades inside a clump: never one flat colour
		float blade = hash(floor(wp.xz * vec2(41.0, 17.0)));
		float tuft = 0.5*grit+0.5*chip;
		weed *= 0.7 + 0.45 * tuft + 0.25 * (blade - 0.5)*grain;
		weed *= 0.78+0.43*moss;
		weed = mix(weed,weed*vec3(0.76,0.88,0.78),fringe);
		col = mix(col, weed, w * 0.92);
		rough = 0.95;
	}
	// wet: everything darkens and shines; puddles stand in the low spots of roads and flags
	if (city_wet > 0.001 && grass < 0.5 && lawn < 0.5 && sand < 0.5) {
		float soak = city_wet * (road > 0.5 ? 1.0 : 0.85);
		col *= 1.0 - 0.38 * soak;
		// Damp aggregate retains its grain. Only standing water has a smooth film.
		float wet_rough = mix(0.23, 0.41, n3);
		rough = mix(rough, wet_rough, soak * 0.9);
		NORMAL_MAP = mix(NORMAL_MAP, vec3(0.5, 0.5, 1.0), soak * 0.5);   // [city-light] water fills the grain
		float low = texture(noise, wp.xz / 14.0 + 0.19).r * 0.7 + n3 * 0.3;
		float puddle = smoothstep(1.0 - city_wet * 0.5, 1.04 - city_wet * 0.5, low) * (road > 0.5 || footway > 0.5 ? 1.0 : 0.0);
		// [city-light, weather board] water stands along the kerb in the gutter, in pools
		if (gutter > 0.5) {
			puddle = max(puddle, smoothstep(0.35, 0.75, UV.y) * smoothstep(0.35, 0.5, low));
		}
		// [city-light] standing water: a dark, flat mirror (no grain of the asphalt under it)
		col = mix(col, col * 0.56, puddle);   // (an inch of water: the paving shows through it, darker)
		rough = mix(rough, 0.065, puddle);
		NORMAL_MAP = mix(NORMAL_MAP, vec3(0.5, 0.5, 1.0), puddle * 0.9);
		// rain rings on the puddles (and in the gutters' film of water)
		vec2 rc = floor(wp.xz / 0.6);
		vec2 rf = fract(wp.xz / 0.6) - 0.5 + (vec2(hash(rc), hash(rc + 3.3)) - 0.5) * 0.5;
		float rt = fract(TIME * 0.9 + hash(rc + 7.1));
		float ring = 1.0 - smoothstep(0.0, 0.03, abs(length(rf) - rt * 0.4));
		float wetzone = max(puddle, gutter > 0.5 ? smoothstep(0.3, 1.0, UV.y) : 0.0);
		NORMAL_MAP = mix(NORMAL_MAP, vec3(0.5 + rf.x * ring, 0.5 + rf.y * ring, 1.0), ring * (1.0 - rt) * wetzone * city_wet);
		col *= 1.0 + ring * (1.0 - rt) * 0.25 * wetzone * city_wet;
	} else if (city_wet > 0.001) {
		col *= 1.0 - 0.2 * city_wet;
	}
	// snow: lies on the lawns and the sand; the roads are ploughed, packed pale grey with the
	// wheel tracks cut dark (wear.gdshader), the footways shovelled thinner
	if (city_snow > 0.001) {
		float drift = csn_drift(wp.xz);
		float cover = csn_cover(drift);
		if (road > 0.5) {
			// [city-light, weather board] ploughed and salted, as a New York avenue the day
			// after: dark wet asphalt with grey slush lying in patches, not a white sheet
			float slush = smoothstep(0.52, 0.84, drift) * smoothstep(0.2, 0.7, city_snow);
			col *= 1.0 - 0.4 * smoothstep(0.1, 0.5, city_snow);
			rough = mix(rough, 0.25, smoothstep(0.1, 0.5, city_snow));
			vec3 grey = vec3(0.55, 0.56, 0.58) * (0.85 + 0.2 * drift);
			col = mix(col, grey, slush * 0.85);
			rough = mix(rough, 0.55, slush);
			cover = 0.0;
		} else if (footway > 0.5) {
			cover = max(cover, smoothstep(0.1, 0.5, city_snow)) * 0.92;
		} else if (gutter > 0.5) {
			cover = max(cover, smoothstep(0.1, 0.4, city_snow));
		}
		// Packed gravel tracks stay legible through deep snow. Broad drifts
		// break up open lawns without repeating a texture at map scale.
		if (park_path > 0.5) cover *= 0.58 + 0.22 * drift;
		vec3 snow_tint = vec3(0.86, 0.88, 0.92);
		if (park_lawn > 0.5) snow_tint *= 0.82 + 0.20 * drift;
		col = mix(col, snow_tint, cover);
		rough = mix(rough, 0.75, cover);
	}
	ALBEDO = col;
	ROUGHNESS = clamp(rough, 0.045, 1.0);
	AO = ao;
	mat4 lit = city_lit(VERTEX, NORMAL, VIEW, INV_VIEW_MATRIX, ROUGHNESS, 0.0, AO);
	IRRADIANCE = lit[0];
	RADIANCE = lit[1];
}
