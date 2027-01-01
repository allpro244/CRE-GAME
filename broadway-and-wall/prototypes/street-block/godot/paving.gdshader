// FOOTWAYS, KERBS AND OPEN ASPHALT of the photographic look (streets.gd _photo_roads: their materials have this shader while it is
// on, ground.gdshader otherwise). In New York whoever owns the house looks after the flags before it, so a footway changes every
// few metres: another year, another mix, another size of flag, a few squares broken out and poured again, iron doors down to the
// cellars, gratings over the subway.
shader_type spatial;
#include "res://city_light.gdshaderinc"
#include "res://snow.gdshaderinc"
global uniform float pixel_share;   // how much of a drawn pixel the picture resolves (city.gd _pixel_share)
global uniform float city_wet;
global uniform vec4 photo_look;     // x: 1, and 0.6 on Low and Medium, which go without the seams of the open asphalt

uniform sampler2D tex_diff : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D tex_nor : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D noise : filter_linear_mipmap, repeat_enable;
uniform vec3 photo_tone = vec3(0.28);   // the share of the light it gives back (photo_look.gd)
uniform float tex_m = 3.0;              // metres the photograph covers
uniform float kind = 0.0;               // 0 concrete flags, 1 bricks or pavers as photographed, 2 bluestone, 3 kerb stones, 4 open asphalt

varying vec3 wp;
varying flat vec2 walk;     // how wide the footway is here, in metres, and a number of its block's own

// Footways: UV2 metres round the block and in from its kerb. Kerb stones: UV metres along, and 0 at the road edge to 1.
void vertex() {
	wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	walk = COLOR.rg * vec2(16.0, 1.0);
}

float pick(float a, float b, float seed) { return csn_hash(vec2(a + seed * 211.0, b + seed * 37.0)); }

// how much of a pixel `px` wide round x lies between lo and hi
float within(float x, float lo, float hi, float px) {
	return clamp((min(x + 0.5 * px, hi) - max(x - 0.5 * px, lo)) / px, 0.0, 1.0);
}

// bars `wide` wide, one every `pitch`, the first starting at 0: the share of the pixel they cover, at any distance
float bars(float x, float pitch, float wide, float px) {
	float a = (x - 0.5 * px) / pitch, b = (x + 0.5 * px) / pitch, k = wide / pitch;
	return clamp(((floor(b) + min(fract(b) / k, 1.0)) - (floor(a) + min(fract(a) / k, 1.0))) * wide / px, 0.0, 1.0);
}

void fragment() {
	vec2 at = kind < 2.5 ? UV2 : UV;
	vec2 px = max(pixel_share * fwidth(at), vec2(0.004));
	float pixel = max(pixel_share * length(fwidth(wp.xz)) * 0.7, 0.004);
	float n1 = texture(noise, wp.xz / 61.0).r - 0.5;
	// (pushed about by the coarse one: no quilt of 8 m squares. Less on asphalt: over a wide crossing it lay in folds like a cloth)
	float n2 = texture(noise, wp.xz / (kind > 3.5 ? 12.7 : 8.3) + 0.37 + (kind > 3.5 ? vec2(0.6, -0.6) : vec2(2.5, -2.5)) * n1).r - 0.5;
	float n3 = texture(noise, vec2(wp.x * 0.23 + wp.z * 0.10, wp.z * 0.23 - wp.x * 0.10)).r - 0.5;      // (4 m a tile and turned: no rows)
	vec3 col = photo_tone;
	float rough = 0.88;
	float photo = 0.0;      // how much of the photograph's own light and dark
	float even = 6.0;       // (and how large the spots in it are that count as its tone)
	vec2 uv = wp.xz / tex_m;
	float curb = 1e3;       // metres from the kerb
	if (kind < 2.5) {
		uv = at / tex_m;
		curb = at.y;
		float seed = walk.y;
		// whose flags these are: a stretch of 5 to 20 m
		float lot = floor(at.x / 12.0);
		lot += step((lot + 0.2 + 0.6 * pick(lot, 1.0, seed)) * 12.0, at.x);
		float h = pick(lot, 2.0, seed);
		col *= 0.84 + 0.32 * h;
		col *= mix(vec3(1.04, 1.0, 0.94), vec3(1.0, 1.0, 1.0), pick(lot, 3.0, seed));
		photo = 0.45;      // (poured concrete: the photograph is of a stone with twice its speckle)
		if (kind > 0.5 && kind < 1.5) {
			even = 16.0;
			photo = 0.8;
		} else {
			// Flags of five feet square, or four. One in twelve was poured again and is still pale, one in ten is stained.
			// Bluestone was sawn to no one length, and each row of it begins somewhere else.
			bool blue = kind > 1.5;
			vec2 flag = vec2(h < 0.7 ? 1.52 : 1.22);
			vec2 on = at;
			if (blue) {
				flag = vec2(1.35 + 0.5 * h, 1.05);
				on.x += flag.x * pick(floor(at.y / flag.y), 8.0, seed);
			}
			vec2 id = floor(on / flag);
			float g = pick(id.x, id.y + 9.0, seed);
			float own = 0.91 + 0.18 * fract(g * 17.0);
			own *= blue ? 0.94 + 0.12 * g : (g > 0.92 ? 1.18 : (g < 0.10 ? 0.84 : 1.0));
			col *= mix(own, 1.0, smoothstep(0.35 * flag.x, 1.1 * flag.x, pixel));
			vec2 joint = vec2(bars(on.x + 0.009, flag.x, 0.018, px.x), bars(on.y + 0.009, flag.y, 0.018, px.y));
			col *= 1.0 - 0.55 * max(joint.x, joint.y);
			// every fourth joint of the concrete is a wide one, filled with tar
			if (blue) photo = 0.0;
			else col *= 1.0 - 0.6 * bars(at.x + 0.015, flag.x * 4.0, 0.03, px.x);
			rough = 0.9;
		}
		// The feet of the houses, the edge of the kerb and the lines people take are darker; old gum, as black spots a thumb wide.
		col *= 1.0 - 0.14 * smoothstep(1.0, 0.0, walk.x - at.y) - 0.10 * smoothstep(0.9, 0.0, at.y);
		col *= 1.0 + n1 * 0.24 + n2 * 0.34 + n3 * 0.20;
		if (pixel < 0.06) {
			vec2 spot = at / 0.34;
			vec2 c = floor(spot);
			float gum = step(0.965, pick(c.x, c.y + 31.0, seed)) * (1.0 - smoothstep(0.05, 0.05 + pixel / 0.34, length(fract(spot) - 0.5)));
			col *= 1.0 - 0.45 * gum * (1.0 - smoothstep(0.02, 0.06, pixel));
		}
		// Iron doors over the cellars, against the houses, and gratings over the subway, near the kerb
		float cell = floor(at.x / 9.0);
		h = pick(cell, 20.0, seed);
		if (h < 0.16 && walk.x > 2.6) {
			float a = (cell + 0.15 + 0.5 * pick(cell, 21.0, seed)) * 9.0;
			float deep = 1.1 + 0.5 * pick(cell, 22.0, seed);
			float in_ = walk.x - at.y;
			float door = within(at.x, a, a + 1.45, px.x) * within(in_, 0.12, 0.12 + deep, px.y);
			float rim = door - within(at.x, a + 0.05, a + 1.40, px.x) * within(in_, 0.17, 0.07 + deep, px.y);
			float split = within(at.x, a + 0.715, a + 0.735, px.x);
			vec3 steel = vec3(0.16, 0.165, 0.165) * (h < 0.05 ? 0.45 : 1.0) * (1.0 + 1.2 * n3);
			col = mix(col, steel * (1.0 - 0.5 * max(rim, split)), door);
			rough = mix(rough, 0.55, door);
			photo *= 1.0 - door;
		}
		cell = floor(at.x / 31.0);
		h = pick(cell, 24.0, seed);
		if (h < 0.17 && walk.x > 3.4) {
			float a = (cell + 0.1 + 0.4 * pick(cell, 25.0, seed)) * 31.0;
			float long_ = 3.0 + 9.0 * pick(cell, 26.0, seed);
			float grate = within(at.x, a, a + long_, px.x) * within(at.y, 0.75, 2.05, px.y);
			float iron = bars(at.y, 0.04, 0.011, px.y);
			col = mix(col, mix(vec3(0.010), vec3(0.15, 0.145, 0.14), max(iron, bars(at.x - a, 1.0, 0.06, px.x))), grate);
			rough = mix(rough, 0.6, grate);
			photo *= 1.0 - grate;
		}
	} else if (kind < 3.5) {
		// Kerb stones: granite a shade paler than the flags, its joints 1.8 m apart, the edge to the road rubbed black by tyres.
		uv = vec2(at.x, at.y * 0.3) / tex_m;
		float stone = floor(at.x / 1.83);
		col *= 0.90 + 0.20 * csn_hash(vec2(stone, 3.0));
		col *= 1.0 - 0.5 * bars(at.x + 0.008, 1.83, 0.016, px.x);
		col *= 1.0 + n2 * 0.25 + n3 * 0.2;
		col *= 1.0 - 0.28 * smoothstep(0.35, 0.0, at.y) * (0.6 + 1.6 * n2);
		photo = 0.5;
	} else {
		// Asphalt where no street is: yards, car parks, the odd corner. (A sealed car park is black.)
		if (UV2.y < -0.5) col = vec3(0.058, 0.058, 0.060);
		float spots = 1.0 - 0.75 * smoothstep(0.4, 1.3, pixel);      // (its spots come again every 60 m, which shows from high up)
		vec2 p = mat2(vec2(0.86, 0.51), vec2(-0.51, 0.86)) * wp.xz;
		vec2 id = floor(p / vec2(13.0, 8.0));
		float h = pick(id.x, id.y, 0.3);
		if (h < 0.3) {
			vec2 size = vec2(2.0, 1.5) + vec2(7.0, 4.0) * vec2(pick(id.x, id.y, 0.5), pick(id.x, id.y, 0.6));
			vec2 lo = id * vec2(13.0, 8.0) + (vec2(13.0, 8.0) - size) * pick(id.x, id.y, 0.7);
			col *= mix(1.0, h < 0.24 ? 0.72 : 1.18, within(p.x, lo.x, lo.x + size.x, pixel) * within(p.y, lo.y, lo.y + size.y, pixel) * spots);
		}
		col *= 1.0 + (n1 * 0.30 + n2 * 0.34) * spots + n3 * 0.16;
		if (photo_look.x > 0.75 && pixel < 0.5) {
			// (a wide crossing is the same road as the streets that meet there: the seams between the strips it was laid in, trenches
			// closed again, and the cracks across them, sealed with tar)
			float strip = floor((p.y + 0.5 * n2) / 3.66), bay = floor(p.x / 19.0);
			float k = pick(bay, strip, 0.9);
			float dug = k < 0.22 ? within(p.x, (bay + 0.1) * 19.0, (bay + 0.95) * 19.0, pixel) * within(fract((p.y + 0.5 * n2) / 3.66) * 3.66, 1.0 + 4.0 * k, 1.9 + 5.0 * k, pixel) : 0.0;
			col *= mix(1.0, k < 0.11 ? 0.70 : 1.14, dug);
			float w = 0.05 * clamp(0.7 + 2.6 * n3, 0.08, 1.7);      // (they swell and run out)
			float tar = bars(p.y + 0.5 * n2 + 0.12 * n3, 3.66, w, pixel) * smoothstep(-0.10, 0.04, n1 + 0.6 * n2);
			tar = max(tar, bars(p.x + 2.4 * n2 + 0.7 * n3, 12.5, w, pixel) * step(pick(floor(p.x / 12.5), strip, 0.8), 0.45));
			col *= 1.0 - 0.55 * tar * (1.0 - smoothstep(0.30, 0.50, pixel));
		}
		photo = 0.9;
		curb = 1e3;
	}
	col *= 1.0 - 0.15 * smoothstep(0.25, 0.0, curb);

	// close up: the grain of the stone, as light and dark and as a rough surface
	vec3 lay = vec3(0.0, 1.0, 0.0);      // the surface's own up, in the world
	float close = kind > 0.5 && kind < 1.5 ? 1.0 : 1.0 - smoothstep(0.02, 0.07, pixel);
	if (close > 0.0 && photo > 0.0) {
		vec2 gx = dFdx(uv), gy = dFdy(uv);
		if (kind > 3.5) {
			// (the photographed asphalt has two cracks in it: the strip between them, turned over at either edge)
			vec2 st = uv * 1.3;
			uv = vec2(0.19 + 0.27 * abs(fract(st.x * 1.85) * 2.0 - 1.0), st.y);
		}
		const vec3 grey = vec3(0.333);
		float grain = dot(textureGrad(tex_diff, uv, gx, gy).rgb, grey) / max(dot(textureLod(tex_diff, uv, even).rgb, grey), 0.001);
		col *= mix(1.0, clamp(grain, 0.3, 1.9), photo * close);
		vec2 tilt = textureGrad(tex_nor, uv, gx, gy).rg * 2.0 - 1.0;
		lay = normalize(vec3(tilt.x * close, 1.8, tilt.y * close));
	}

	// rain and snow, as ground.gdshader has them
	if (city_wet > 0.001) {
		bool road = kind > 3.5;
		float soak = city_wet * (road ? 1.0 : 0.85);
		col *= 1.0 - 0.38 * soak;
		rough = mix(rough, mix(0.23, 0.41, n3 + 0.5), soak * 0.9);
		float low = (texture(noise, wp.xz / 14.0 + 0.19).r) * 0.7 + (n3 + 0.5) * 0.3;
		float pool = kind > 2.5 && !road ? 0.0 : smoothstep(1.0 - city_wet * 0.5, 1.04 - city_wet * 0.5, low);
		col = mix(col, col * 0.56, pool);
		rough = mix(rough, 0.065, pool);
		lay = normalize(mix(lay, vec3(0.0, 1.0, 0.0), max(soak * 0.5, pool * 0.9)));
	}
	if (city_snow > 0.001) {
		float drift = csn_drift(wp.xz);
		if (kind > 3.5) {
			float lies = smoothstep(0.1, 0.5, city_snow);
			float slush = smoothstep(0.52, 0.84, drift) * smoothstep(0.2, 0.7, city_snow);
			col *= 1.0 - 0.4 * lies;
			rough = mix(rough, 0.25, lies);
			col = mix(col, vec3(0.55, 0.56, 0.58) * (0.85 + 0.2 * drift), slush * 0.85);
			rough = mix(rough, 0.55, slush);
		} else {
			float cover = max(csn_cover(drift), smoothstep(0.1, 0.5, city_snow)) * 0.92;
			col = mix(col, vec3(0.86, 0.88, 0.92), cover);
			rough = mix(rough, 0.75, cover);
		}
	}
	ALBEDO = max(col, vec3(0.004));
	ROUGHNESS = clamp(rough, 0.045, 1.0);
	NORMAL = normalize((VIEW_MATRIX * vec4(lay, 0.0)).xyz);
	mat4 lit = city_lit(VERTEX, NORMAL, VIEW, INV_VIEW_MATRIX, ROUGHNESS, 0.0, 1.0);
	IRRADIANCE = lit[0];
	RADIANCE = lit[1];
}
