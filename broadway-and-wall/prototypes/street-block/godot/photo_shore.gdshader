// THE TOWN'S OWN SHORE in the photographic look, from High up (photo_shore.gd lays the sheet and says what stands on it): sand, broken
// stone, rough grass, reeds in mud, and bulkheads, each with a ragged edge to the next. Every pattern goes to its mean before a pixel
// can no longer hold it.
shader_type spatial;
#include "res://city_light.gdshaderinc"
#include "res://snow.gdshaderinc"
global uniform float pixel_share;   // how much of a drawn pixel the picture resolves (city.gd _pixel_share)
global uniform float city_season;   // 0 spring .. 0.25 summer .. 0.6 autumn .. 1 bare winter
global uniform float city_wet;
uniform sampler2D sand_tex : source_color, filter_linear_mipmap_anisotropic, repeat_enable;     // the plain look's photos of sand and
uniform sampler2D grass_tex : source_color, filter_linear_mipmap_anisotropic, repeat_enable;    // grass: their grain alone, over its mean

varying vec3 wp;
varying vec4 make;                  // stone, bushes, bulkhead, reeds; what is left is sand

void vertex() {
	wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	make = COLOR;
}

// how much of a pixel `px` wide the bars `wide` wide, one every `pitch`, cover
float bars(float x, float pitch, float wide, float px) {
	float a = (x - 0.5 * px) / pitch, b = (x + 0.5 * px) / pitch, k = wide / pitch;
	return clamp(((floor(b) + min(fract(b) / k, 1.0)) - (floor(a) + min(fract(a) / k, 1.0))) * wide / px, 0.0, 1.0);
}

// what part of the ground is of a make that has the share `k` here: none to all across where two meet, in tongues as `t` has it
float part(float k, float t) { return smoothstep(-0.12, 0.12, 2.0 * k - 1.0 + 4.0 * k * (1.0 - k) * t); }

float soft(vec2 p, float metres, float px) { return mix(csn_noise(p / metres), 0.5, smoothstep(0.35, 1.1, px / metres)); }

// the same as photo_shore.gd `grass` and `reeds`, which say where the tufts stand
float grass(vec2 p, float u, float deep, float green, float px) {
	float reach = -2.0 + 15.0 * csn_noise(p / 17.0 + vec2(5.3, 2.1)) * csn_noise(p / 47.0 + vec2(1.9, 8.8)) + 7.0 * green;
	return smoothstep(-0.35 - px, 0.35 + px, reach - (deep - u) + 3.4 * (csn_noise(p / 3.1) - 0.5) + 2.0 * (soft(p + 71.0, 0.95, px) - 0.5) + 1.8 * (soft(p.yx + 13.0, 0.33, px) - 0.5));
}
float creeks(vec2 p) { return abs(csn_noise(p / 27.0 + vec2(4.4, 9.7)) + 0.22 * csn_noise(p / 7.0 + 2.2) - 0.60); }      // (they wind through the reeds, and hold the tide's water)
float reeds(vec2 p, float px, out float creek) {
	creek = creeks(p);
	float torn = 0.12 * (csn_noise(p / 2.6 + 41.0) - 0.5) + 0.14 * (soft(p + 41.0, 0.9, px) - 0.5) + 0.10 * (soft(p.yx, 0.37, px) - 0.5);
	return smoothstep(0.355 - 0.03 * px, 0.395 + 0.03 * px, torn + 0.62 * csn_noise(p / 19.0 + vec2(2.7, 4.1)) + 0.38 * csn_noise(p / 6.3 + vec2(8.1, 3.3)) - 0.3 * (1.0 - smoothstep(0.03, 0.08, creek)));
}

// Rough growth in clumps: y how high it stands here (0 to 1), and which way it faces there, as far as a pixel can show it
float clump(vec2 p, float px) { return 0.62 * soft(p + 17.0, 1.25, px) + 0.38 * soft(p.yx + 29.0, 0.52, px); }
vec3 clumps(vec2 p, float px, float high, out float h) {
	h = clump(p, px);
	vec2 up = vec2(clump(p + vec2(0.17, 0.0), px), clump(p + vec2(0.0, 0.17), px)) - h;
	return normalize(vec3(-up.x * high, 1.0, up.y * high));
}

// Broken stone: blocks about a unit across, heaped. x: the block's own number, y: 0 in the gap between two to 1 on the block;
// `lean` is how its face is tilted there (it is round, and lies askew).
vec2 stones(vec2 p, out vec2 lean) {
	vec2 i = floor(p), f = p - i;
	float near = 9.0, next = 9.0;
	vec2 who = vec2(0.0), mid = vec2(0.0);
	for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) {
		vec2 g = vec2(float(x), float(y));
		vec2 r = g + 0.12 + 0.76 * vec2(csn_hash(i + g + 3.0), csn_hash(i + g + 41.0)) - f;
		float d = max(abs(r.x + 0.35 * r.y), abs(0.95 * r.y - 0.2 * r.x)) * 0.7 + 0.3 * length(r);
		if (d < near) { next = near; near = d; who = i + g; mid = r; } else if (d < next) next = d;
	}
	float own = csn_hash(who + 9.0);
	lean = (vec2(own, csn_hash(who + 23.0)) - 0.5) * 1.2 + 1.7 * vec2(-mid.x, mid.y);
	return vec2(own, smoothstep(0.02, 0.20, next - near));
}

void fragment() {
	float u = UV.x, run = UV.y, deep = UV2.x;
	vec2 p = vec2(wp.x, -wp.z);
	float px = max(pixel_share * length(fwidth(wp.xz)) * 0.7, 0.004);
	// (it ends inland in a broken line over the walk's paving, past the straight edge of the plan's strip; behind a bulkhead in a kerb)
	if (u > deep + 0.15 + 2.2 * csn_noise(p / 1.9) * (1.0 - smoothstep(0.4, 0.6, make.b))) discard;
	if (UV2.y < -0.001 && -UV2.y > 0.6 + 8.0 * csn_noise(p / 5.0 + 3.0) + 2.0 * (csn_noise(p / 1.3) - 0.5)) discard;      // (run on over the next make)
	float above = wp.y + 0.7;                                     // the sea
	// (a marsh's bank crumbles into the water, and its creeks run out through it. Up here, not where the reeds are worked out:
	// a discard further down makes the whole shader cost nearly three times as much)
	float gone = -9.0;
	if (u < 0.0 && make.a > 0.5) gone = 0.02 + 0.16 * csn_noise(p / 1.9 + 7.0) + 0.06 * csn_noise(p / 0.45) + 0.45 * (1.0 - smoothstep(0.016, 0.040, creeks(p)));
	if (above < gone) discard;
	float n1 = csn_noise(p / 47.0 + 1.3);
	float n2 = soft(p + 9.0, 11.0, px);
	float n3 = soft(p, 2.3, px);
	float n4 = soft(p.yx + 5.0, 0.42, px);
	float shore = u > 0.0 ? u + above / 0.25 : above / 0.25;      // metres up a beach from the water's line
	float rough = 0.95;
	vec3 n = vec3(0.0, 1.0, 0.0);
	float ao = 1.0;

	// Which make this spot is of. No stretch ends in a line across the shore: it runs out in tongues, and what the one leaves is the
	// other's (so the two take the same noise the opposite way). Bulkheads end square.
	float torn = make.b > 0.0 ? 0.0 : 2.8 * (csn_noise(p / 7.7 + 12.0) - 0.5) + 0.8 * (n3 - 0.5);
	float reedy = part(make.a, torn), bushy = part(make.g, make.a > 0.0 ? -torn : torn);
	float stony = part(make.r, make.a + make.g > 0.0 ? -torn : torn), bare = max(bushy, stony);
	// (the photo laid two ways, in patches: its dimples would stand in rows)
	float grain = dot(mix(texture(sand_tex, p / 3.3).rgb, texture(sand_tex, mat2(vec2(0.13, 0.17), vec2(-0.17, 0.13)) * p).rgb, smoothstep(0.35, 0.65, n3)), vec3(0.2126, 0.7152, 0.0722)) / 0.1806;

	// sand, a river's and not the ocean's: pale and dry above, trodden, raked in lanes along the shore, coarser and grayer in places, dark and firm where the waves reach
	vec3 sand = mix(vec3(0.270, 0.233, 0.175), vec3(0.172, 0.151, 0.120), smoothstep(0.30, 0.74, 0.55 * n1 + 0.45 * n2));
	sand *= (0.86 + 0.16 * n3 + 0.16 * soft(p + 21.0, 0.95, px) + 0.10 * (n4 - 0.5)) * mix(1.0, grain, 0.8);
	float across = max(pixel_share * fwidth(u), 0.004);
	sand *= 1.0 + 0.10 * (bars(u + 2.4 * csn_noise(vec2(run / 31.0, 2.0)), 4.2, 2.1, across) - 0.5) * smoothstep(0.35, 0.6, csn_noise(vec2(run / 60.0, 13.0)));
	float lap = shore - 1.6 - 3.2 * csn_noise(vec2(run / 13.0, 4.0)) - 1.2 * n3;
	float wet = 1.0 - smoothstep(-0.9, 1.1, lap);
	sand *= mix(vec3(1.0), vec3(0.40, 0.385, 0.37), wet);
	sand *= 1.0 - 0.30 * smoothstep(20.0, 30.0, deep);            // (among the marshes silt)
	// two lines of weed and wood that the tides left
	float line = shore - 5.2 - 2.6 * csn_noise(vec2(run / 17.0, 9.0)) - 0.8 * n3;
	float wrack = (1.0 - smoothstep(0.05, 0.25 + px, abs(line))) + 0.6 * (1.0 - smoothstep(0.05, 0.18 + px, abs(line - 2.3)));
	wrack *= smoothstep(0.28, 0.50, csn_noise(vec2(run / 19.0, 21.0))) * (0.3 + 0.7 * smoothstep(0.3, 0.6, soft(p + 3.0, 0.7, px))) * min(1.0, 0.30 / max(px, 0.30));
	sand = mix(sand, vec3(0.095, 0.078, 0.054) * (0.6 + 0.9 * n4), clamp(wrack, 0.0, 0.6));
	vec3 col = sand;
	rough = mix(rough, 0.42, wet);

	// earth and gravel under the grass and behind the stone
	vec3 earth = mix(vec3(0.118, 0.098, 0.072), vec3(0.205, 0.187, 0.156), smoothstep(0.25, 0.75, 0.5 * n2 + 0.5 * n3)) * (0.80 + 0.24 * soft(p + 33.0, 0.8, px) + 0.16 * n4) * grain;
	col = mix(col, earth * (1.0 - 0.45 * wet), bare * smoothstep(0.0, 4.0, shore - 3.0));

	float pool = 0.0, grown = 0.0;
	float tuft;
	// (and blades stand up: the lower the eye, the more it sees of their sides)
	vec3 to_eye = (INV_VIEW_MATRIX * vec4(VIEW, 0.0)).xyz;
	vec3 tufted = normalize(clumps(p, px, 0.9, tuft) + 0.45 * vec3(to_eye.x, 0.0, to_eye.z));
	float blades = dot(texture(grass_tex, p / 2.9).rgb, vec3(0.2126, 0.7152, 0.0722)) / 0.1223;

	// mud and reeds
	if (reedy > 0.0) {
		float creek;
		float bed = reeds(p, px, creek);
		bed *= smoothstep(-0.05, 0.05, above - 0.06 - 0.62 * csn_noise(p / 4.3 + 17.0) - 0.16 * (n3 - 0.5));      // (at the water a bank of mud, and the grass ends in bites)
		vec3 mud = vec3(0.092, 0.080, 0.061) * (0.75 + 0.5 * n3) * grain * mix(0.55, 1.0, smoothstep(0.05, 0.40, above));
		float ragged = 0.3 * (n3 - 0.5) + 0.3 * (soft(p + 41.0, 0.9, px) - 0.5);
		pool = reedy * max(smoothstep(0.58, 0.64, csn_noise(p / 9.0 + vec2(4.0, 7.0)) + ragged), 1.0 - smoothstep(0.016, 0.034 + 0.01 * px, creek + 0.05 * ragged)) * (1.0 - bed);
		pool *= smoothstep(-0.6, 0.4, u);
		mud = mix(mud, vec3(0.044, 0.047, 0.042), pool / reedy);
		vec3 reed = mix(mix(vec3(0.078, 0.094, 0.036), vec3(0.160, 0.131, 0.082), smoothstep(0.42, 0.78, city_season + 0.2 * (n2 - 0.5))), vec3(0.19, 0.156, 0.098), smoothstep(0.8, 1.0, city_season));
		reed = mix(reed, reed * vec3(1.22, 1.14, 1.02), smoothstep(0.4, 0.7, n1)) * (0.44 + 0.40 * n3 + 0.72 * smoothstep(0.15, 0.85, tuft)) * blades;
		grown = bed * reedy;
		n = mix(n, tufted, 0.8 * grown);
		col = mix(col, mix(mud, reed, bed), reedy);
		rough = mix(rough, mix(0.5, 0.95, bed), reedy);
		rough = mix(rough, 0.2, pool);
	}

	// the stone: from under the water to some way up the bank
	float up_to = 2.6 + 5.0 * csn_noise(vec2(run / 9.0, 3.0)) + 2.0 * (n3 - 0.5);
	float rocks = stony * (1.0 - smoothstep(-0.8 - px, 0.8 + px, u - up_to));
	if (u < 0.0) rocks = max(rocks, smoothstep(0.3, 0.6, make.b));
	if (rocks > 0.01) {
		vec3 stone_col = vec3(0.118, 0.111, 0.098);                            // (from afar, the dark between them in it)
		float block = 1.0 - smoothstep(0.5, 1.5, px);
		if (block > 0.0) {
			vec2 lean, lean2;
			vec2 big = stones(p / 1.15, lean);
			vec2 small = stones(p / 0.50 + 7.3, lean2);
			bool fill = big.x > 0.66;                                      // (smaller ones in some of the gaps)
			vec2 s = fill ? small : big;
			if (fill) lean = lean2;
			vec3 own = mix(vec3(0.110, 0.102, 0.090), vec3(0.262, 0.250, 0.226), s.x) * mix(vec3(1.0), vec3(1.10, 0.98, 0.86), step(0.8, fract(s.x * 7.0)));
			own *= mix(0.16, 1.0, s.y) * (0.9 + 0.2 * n4);
			stone_col = mix(stone_col, own, block);
			n = normalize(mix(n, vec3(lean.x, 1.0, lean.y), rocks * block));
			ao = mix(1.0, mix(0.35, 1.0, s.y), rocks * block);
			// (their rim is theirs, block by block)
			rocks = mix(rocks, smoothstep(0.35, 0.65, rocks + 0.5 * (big.x - 0.5)), block);
		}
		// green and black with weed up to the tide's line, and wet a little over it
		float tide = smoothstep(1.05, 0.45, above + 0.5 * (n3 - 0.5));
		stone_col = mix(stone_col, stone_col * vec3(0.42, 0.44, 0.34), tide);
		col = mix(col, stone_col, rocks);
		rough = mix(rough, mix(0.9, 0.5, tide), rocks);
	}

	// rough grass from the walk down
	float turf = grass(p, u, deep, bushy + 0.35 * stony, px);
	turf = max(turf, smoothstep(0.50, 0.57, 0.55 * csn_noise(p / 9.0 + 51.0) + 0.30 * n3 + 0.15 * soft(p + 61.0, 0.7, px)) * bare * smoothstep(3.0, 7.0, shore));
	turf *= (1.0 - reedy) * (1.0 - rocks) * mix(1.0, smoothstep(0.18, 0.42, tuft), 0.8);      // (bare ground between the tufts)
	vec3 green = mix(vec3(0.062, 0.078, 0.032), vec3(0.108, 0.104, 0.052), smoothstep(0.3, 0.75, 0.6 * n2 + 0.4 * n3));
	green = mix(green, green * vec3(1.75, 1.25, 1.05), smoothstep(0.45, 0.80, city_season));
	green *= (0.45 + 0.40 * n3 + 0.70 * smoothstep(0.15, 0.85, tuft)) * mix(1.0, blades, 0.9);

	// a bulkhead: its granite cap, and behind it a lawn, or paving down to the cap
	float wall = smoothstep(0.45, 0.55, make.b);
	if (wall > 0.0 && u >= 0.0 && UV2.y < 0.5) {
		float span = max(pixel_share * fwidth(run), 0.004);
		vec3 cap = vec3(0.285, 0.276, 0.256) * (0.9 + 0.2 * csn_hash(vec2(floor(run / 1.5), 5.0))) * (1.0 - 0.5 * bars(run, 1.5, 0.03, span));
		vec2 flag = floor(vec2(run, u) / vec2(1.8, 1.2));
		float seam = max(bars(run, 1.8, 0.03, span), bars(u, 1.2, 0.03, across));
		vec3 paved = vec3(0.222, 0.212, 0.194) * mix(0.84 + 0.32 * csn_hash(flag), 1.0, smoothstep(0.5, 1.5, px)) * (0.86 + 0.28 * n2) * (1.0 - 0.45 * seam);
		vec3 tar = vec3(0.098, 0.096, 0.092) * (0.80 + 0.30 * n2 + 0.24 * (n3 - 0.5)) * mix(1.0, grain, 0.6);
		// (the walk along the cap, a lawn or a yard behind it, and ways through at uneven steps: one every 23 m made a ladder of it)
		float kept = step(0.28, csn_hash(vec2(floor(run / 92.0), 27.0)));
		float lawn = smoothstep(-0.03 - 0.5 * across, 0.03 + 0.5 * across, 2.6 + 0.14 * deep - abs(u - 0.58 * deep)) * (1.0 - bars(run, 23.0, 3.0, span) * step(0.62, csn_hash(vec2(floor((run + 10.0) / 23.0), 41.0))));
		vec3 behind = mix(paved, mix(tar, green * 0.92, kept), mix(smoothstep(4.0 - 0.5 * across, 4.0 + 0.5 * across, u), lawn, kept));
		col = mix(col, mix(cap, behind, smoothstep(0.80 - 0.5 * px, 0.80 + 0.5 * px, u)), wall);
		turf *= 1.0 - wall;
		rough = mix(rough, 0.85, wall);
		n = normalize(mix(n, vec3(0.0, 1.0, 0.0), wall));
	}
	col = mix(col, green, turf);
	n = mix(n, tufted, turf * (1.0 - make.b));
	grown = max(grown, turf * (1.0 - make.b));
	rough = mix(rough, 0.95, turf);
	ao = mix(ao, 0.9, turf);

	vec3 world_n = normalize((INV_VIEW_MATRIX * vec4(NORMAL, 0.0)).xyz);
	if (UV2.y > 0.5) {
		// the bulkhead's face: courses of granite blocks, wet and green at the foot
		vec2 span = max(pixel_share * vec2(fwidth(run), fwidth(wp.y)), vec2(0.004));
		float course = floor(wp.y / 0.42);
		float joint = max(bars(run + 0.7 * course, 1.4, 0.04, span.x), bars(wp.y, 0.42, 0.04, span.y));
		col = vec3(0.232, 0.222, 0.202) * (0.82 + 0.36 * csn_hash(vec2(floor((run + 0.7 * course) / 1.4), course))) * (1.0 - 0.6 * joint);
		col = mix(col, vec3(0.045, 0.048, 0.030), smoothstep(0.55, 0.15, above + 0.2 * (n4 - 0.5)));
		rough = 0.85;
		ao = 0.8;
		n = world_n;
	} else {
		n = normalize(n + vec3(world_n.x, 0.0, world_n.z));
	}
	col *= 1.0 - 0.35 * city_wet;
	rough = mix(rough, min(rough, 0.5), city_wet * 0.7);
	ALBEDO = col;
	ROUGHNESS = rough;
	AO = ao;
	BACKLIGHT = vec3(0.16, 0.16, 0.12) * grown;                   // (against the sun the light comes through the blades)
	NORMAL = normalize((VIEW_MATRIX * vec4(n, 0.0)).xyz);
	vec3 dry = NORMAL;
	city_snow_apply(ALBEDO, ROUGHNESS, NORMAL, INV_VIEW_MATRIX, MODEL_MATRIX, VERTEX);
	float washed = max(wet * (1.0 - wall), pool);                 // (no snow lies where the tide has been)
	ALBEDO = mix(ALBEDO, col, washed);
	ROUGHNESS = mix(ROUGHNESS, rough, washed);
	NORMAL = normalize(mix(NORMAL, dry, washed));
	mat4 lit = city_lit(VERTEX, NORMAL, VIEW, INV_VIEW_MATRIX, ROUGHNESS, METALLIC, AO);
	IRRADIANCE = lit[0];
	RADIANCE = lit[1];
}
