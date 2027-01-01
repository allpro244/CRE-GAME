// THE WATER of the photographic look (photo_look.gd, part "sea"): harbour, stream and ponds. sea_waves.gd puts it in the place of
// water.gdshader, with the same parameters, and back.
// Water is two things. It gives back two or three parts in a hundred of the light that goes in, green-grey; and it mirrors the
// sky in every one of its slopes, which for looks flatter than some 20 degrees is most of what one sees. All of that comes from
// how steep the water is at a pixel and how widely the waves too small for it scatter (sea_waves.gd, day_light.gdshaderinc).
shader_type spatial;
render_mode cull_back, specular_occlusion_disabled;
global uniform float pixel_share;   // how much of a drawn pixel the picture resolves (city.gd _pixel_share)

uniform sampler2D waves : hint_default_black, filter_linear_mipmap, repeat_enable;
uniform sampler2D ripples : hint_default_black, filter_linear_mipmap, repeat_enable;
uniform bool worked_out = false;  // the two pictures above are there
uniform bool park_pond = false;
uniform float shallow = 0.0;      // 1: a stream or a pond
uniform float chop = 0.55;        // the wind: 0.55 a breeze of 7 m/s
// the shore (atmosphere.gd _shore_field): near (~8 m), far (~30 m), soft shore, tight (~4 m)
uniform sampler2D shore_near : hint_default_black, filter_linear, repeat_disable;
uniform sampler2D shore_far : hint_default_black, filter_linear, repeat_disable;
uniform sampler2D shore_soft : hint_default_black, filter_linear, repeat_disable;
uniform sampler2D shore_tight : hint_default_black, filter_linear, repeat_disable;
uniform vec4 shore_rect = vec4(-1000.0, -1000.0, 2000.0, 2000.0);   // payload metres x0, y0 (north), w, h
uniform float ice = 0.0;          // winter: 0 open water .. 1 ponds frozen hard, shelf ice on soft shores (atmosphere.gd)
uniform float ice_snow = 0.0;     // snow lying on the ice

#include "res://harbor_clouds.gdshaderinc"
#include "res://day_light.gdshaderinc"
#include "res://city_light.gdshaderinc"

const vec2 WIND = vec2(0.923, -0.385);      // where it blows, east and south: with the clouds (atmosphere.gd CLOUD_WIND)
const vec2 ACROSS = vec2(0.955, 0.296);     // 40 degrees off it, for the second reading
const float WAVES = 0.0130;                 // the mean square slopes of the two pictures (sea_waves.gd SLOPES)
const float RIPPLES = 0.0150;

// Boats (boats.gd). Each keeps to a wide circle: its middle, metres from there and where on it the boat is now (radians); its
// speed (m/s, below 0 the other way round), half its beam, metres from its middle to its stern, how much foam it makes.
const int BOATS = 6;
uniform vec4 boat_at[BOATS];
uniform vec4 boat_is[BOATS];

varying vec3 wpos;
varying vec2 steep;       // for light(): the pixel's own slope,
varying float scatter;    // that of the waves it cannot hold,
varying float open_water; // and how much of it is open water

void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

// One of the pictures laid on the water, `size` metres a side and turned to `way`: what `pixel` metres can hold of its waves goes
// to `slope`, how widely the rest of them scatter to `rest`.
void lay(sampler2D tile, vec2 at, float pixel, float size, vec2 way, float much, inout vec2 slope, inout float rest) {
	mat2 turn = mat2(vec2(way.x, -way.y), way.yx);
	vec4 t = textureLod(tile, turn * at / size, log2(pixel * 512.0 / size));
	slope += much * (t.xy * turn);
	vec2 lost = max(t.zw - t.xy * t.xy, vec2(0.0));
	rest += much * much * (lost.x + lost.y);
}

// The lower looks have no pictures: four trains of waves, their crests broken up by one noise, and the slopes of two noises.
void few(vec2 at, float pixel, float much, inout vec2 slope, inout float rest) {
	const vec4 LONG = vec4(10.7, 7.1, 5.3, 3.6);
	vec2 to[4] = vec2[](vec2(0.94, -0.34), vec2(0.72, -0.69), vec2(0.99, 0.14), vec2(0.60, 0.80));
	float bent = 5.0 * vnoise(at * 0.043);
	for (int i = 0; i < 4; i++) {
		float k = TAU / LONG[i];
		float own = 1.0 - smoothstep(0.06, 0.26, pixel / LONG[i]);
		slope += much * own * 0.077 * to[i] * cos(k * dot(to[i], at) - sqrt(9.81 * k) * TIME + bent * (1.0 + 0.45 * float(i)));
		rest += much * much * (1.0 - own * own) * 0.0030;
	}
	for (int i = 0; i < 2; i++) {
		float size = i == 0 ? 1.15 : 0.46;
		float own = 1.0 - smoothstep(0.2, 0.9, pixel / size);
		if (own > 0.0) {
			vec2 p = (i == 0 ? at : at.yx) / size - TIME * vec2(0.9, -0.5);
			vec2 a = floor(p);
			vec2 f = p - a;
			vec2 u = f * f * (3.0 - 2.0 * f);
			vec4 h = vec4(hash12(a), hash12(a + vec2(1.0, 0.0)), hash12(a + vec2(0.0, 1.0)), hash12(a + vec2(1.0)));
			vec2 g = own * 0.15 * 6.0 * f * (1.0 - f) * vec2(mix(h.y - h.x, h.w - h.z, u.y), mix(h.z - h.x, h.w - h.y, u.x));
			slope += much * (i == 0 ? g : g.yx);
		}
		rest += much * much * (1.0 - own * own) * 0.0066;
	}
}

float ridge(vec2 p) { return 1.0 - abs(2.0 * vnoise(p) - 1.0); }

// Foam as it lies on water: a closed sheet where there is much of it, then with holes, then only threads between them. `much` the
// share of the water it covers; `deep` metres to a pixel: each size of thread goes over into its mean before a pixel loses it.
float lace(vec2 at, float much, float deep) {
	much = clamp(much, 0.0, 1.0);
	vec3 own = 1.0 - smoothstep(vec3(1.2, 0.5, 0.2), vec3(3.6, 1.5, 0.6), vec3(deep));
	if (much <= 0.01 || own.x <= 0.0) return much;
	float h = 0.44 * own.x * (ridge(at * 0.27) - 0.65);
	if (own.y > 0.0) h += 0.34 * own.y * (ridge(mat2(vec2(0.57, 0.43), vec2(-0.43, 0.57)) * at) - 0.65);
	if (own.z > 0.0) h += 0.30 * own.z * (ridge(mat2(vec2(0.9, -1.6), vec2(1.6, 0.9)) * at) - 0.65);
	return mix(much, smoothstep(-0.32, 0.62, 1.9 * h + 1.1 * (much - 0.42)), own.x);
}

// What boats leave. Behind each a band of churned water, white at the stern, then a pale green lace with two brighter edges, last
// a smooth track; and from its bow two arms of waves. For their length (at most two thirds of 2 pi x speed squared / g, and
// not much above the boat's own) the slant of the waves and of the arms follows (Kelvin 1887; Rabaud and Moisy 2013): 19.5
// degrees behind a slow ship, 14 behind a fast boat. `much` is foam, `green` the air under it, `calm` how far the small waves
// are gone, `lie` where on the water the foam is, along the boat's way and across it: its threads lie more across.
void wakes(vec2 at, float deep, inout vec2 slope, inout float much, inout float green, inout float calm, inout vec2 lie) {
	for (int i = 0; i < BOATS; i++) {
		vec4 b = boat_is[i];
		vec2 q = at - boat_at[i].xy;
		float r = length(q);
		float off = r - boat_at[i].z;      // beside its way, outward
		float side = abs(off);
		float v = abs(b.x);
		if (v < 0.5 || side > 380.0) continue;
		float way = sign(b.x);
		float where = atan(q.y, q.x);
		float x = mod((boat_at[i].w - where) * way, TAU) * r;     // behind its middle
		if (x > TAU * r - b.z - 4.0) x -= TAU * r;
		float bow = x + b.z;
		if (bow < 0.0 || bow > 5000.0) continue;
		// the arms
		float whole = TAU * v * v / 9.81;
		float c2 = min(0.6667, 2.2 * b.z / whole);
		float wave = whole * c2;
		float sc = sqrt(c2 * (1.0 - c2));
		float slant = sc / (2.0 - c2);
		float broad = 0.5 * pow(bow * wave * wave, 0.3333) + 0.5;
		float u = side - slant * bow;
		float arm = exp(-pow(u / (broad * (u > 0.0 ? 0.35 : 1.5)), 2.0)) * (1.0 - smoothstep(600.0, 1500.0, bow)) * (1.0 - smoothstep(0.22, 0.55, deep / wave));
		if (arm > 0.01) {
			vec2 beside = q / max(r, 1.0);
			vec2 back = vec2(beside.y, -beside.x) * way;
			vec2 run = vec2(sqrt(c2), sqrt(1.0 - c2));
			slope += (run.x * back + run.y * sign(off) * beside) * (0.13 * pow(40.0 / (bow + 40.0), 0.3333) * arm * b.w * cos(TAU / wave * (run.x * bow + run.y * side)));
		}
		// the white of the bow wave: along the hull at first, then off it
		float hull = b.y * (1.0 - pow(max(1.0 - bow / (0.45 * b.z), 0.0), 2.2));
		float curl = side - hull + 0.25 - 0.45 * slant * bow;
		float thin = 0.35 + 0.018 * bow + 0.5 * deep;
		much += b.w * 1.15 * exp(-bow / (1.5 * b.z)) * (1.0 - smoothstep(0.4 * thin, 1.4 * thin, abs(curl))) * (0.35 + 0.018 * bow) / thin;
		// the track, wandering a little the older it is
		float aft = x - b.z;
		if (aft < -2.0) continue;
		float age = max(aft, 0.0) / v;
		float wide = b.y * (1.9 - 1.0 * exp(-aft / (8.0 * v))) + 0.006 * min(aft, 1200.0);
		float in_ = abs(off + (vnoise(at * 0.011) - 0.5) * 0.05 * min(aft, 900.0)) / wide + (vnoise(at * 0.09) - 0.5) * 0.35 * smoothstep(0.0, 60.0, aft);
		if (in_ > 1.25) continue;
		float body = 1.0 - smoothstep(0.65, 1.2, in_);
		float line = 1.0 - smoothstep(0.0, 0.25 + 0.6 * deep / wide, abs(in_ - 0.9));
		lie = vec2(where * boat_at[i].z * 1.5, off * 0.75);
		float fresh = exp(-age / 8.0);
		float streaks = 1.0 - smoothstep(0.3, 1.2, deep);
		if (fresh * streaks > 0.02) streaks *= vnoise(vec2(lie.x * 0.05, off * 1.4)) - 0.5;
		else streaks = 0.0;
		much += b.w * (body * (fresh * (0.86 + 1.3 * streaks) + 0.44 * exp(-age / 36.0)) + line * (0.36 * exp(-age / 45.0) + 0.12 * exp(-age / 220.0)));
		green = max(green, b.w * body * exp(-age / 26.0));
		calm = max(calm, body * exp(-age / 150.0));
	}
}

void fragment() {
	vec2 at = wpos.xz;
	vec2 dx = pixel_share*dFdx(at);
	vec2 dy = pixel_share*dFdy(at);
	// Metres of water to a pixel. For a flat look it is long and narrow: the waves are read nearly as fine as it is narrow, and
	// the steps of the antialiasing average them along it.
	float deep = max(length(dx), length(dy));
	float pixel = 0.8 * max(min(length(dx), length(dy)), 0.3 * deep);
	vec3 ray = normalize(wpos - CAMERA_POSITION_WORLD);
	float dist = length(wpos - CAMERA_POSITION_WORLD);

	// the shore: payload metres (x east, y north) from the world's (x east, z south)
	vec2 sp = (vec2(at.x, -at.y) - shore_rect.xy) / shore_rect.zw;
	float still = step(0.5, shallow);
	vec4 sh = vec4(0.0);
	sh.g = textureLod(shore_far, sp, 0.0).r;
	if (sh.g > 0.002) sh.rba = vec3(textureLod(shore_near, sp, 0.0).r, textureLod(shore_soft, sp, 0.0).r, textureLod(shore_tight, sp, 0.0).r);
	float soft = smoothstep(0.005, 0.06, sh.b);     // (beach strips are thin: any trace of one nearby counts)

	// The wind comes in gusts: patches of 50 m to a kilometre where it is half or twice as strong, and the small waves with it.
	float gust = 0.5 + 0.55 * (1.0 - smoothstep(150.0, 450.0, deep)) * (vnoise(at * 0.0012 + 3.0 - TIME * vec2(0.0046, -0.0018)) - 0.5);
	float keep = 1.0 - smoothstep(40.0, 130.0, deep);
	if (keep > 0.0) gust += keep * (0.55 * vnoise(at * 0.0052 - TIME * vec2(0.020, -0.008)) + 0.35 * vnoise(at.yx * 0.0161 + TIME * vec2(0.021, -0.046)) - 0.45);
	float blow = chop / 0.55 * mix(0.45, 1.55, smoothstep(0.22, 0.78, gust)) * (1.0 - 0.45 * sh.g);
	blow = mix(blow, park_pond ? 0.07 : 0.16, still);

	vec2 swell = vec2(0.0);
	float foam = 0.0;
	float green = 0.0;
	float calm = 0.0;
	vec2 lie = at;
	if (still < 0.5 && dist < 5000.0) wakes(at, deep, swell, foam, green, calm, lie);
	// Loose foam where currents meet, in bands some metres wide and hundreds long.
	if (worked_out && still < 0.5) {
		float web = vnoise(mat2(vec2(0.0012, 0.0022), vec2(-0.0006, 0.0040)) * at + TIME * 0.0006) + 0.06 * vnoise(at * 0.013);
		vec2 climb = vec2(pixel_share*dFdx(web), pixel_share*dFdy(web));
		float off = abs(web - 0.53) * inversesqrt(max(dot(climb, climb), 1e-14));      // pixels from its middle
		float broad = 2.6 / sqrt(max(length(dx) * length(dy), 1e-4));                  // and how many it is wide
		if (off < 3.0 * broad + 2.0 && deep < 20.0) {
			float some = smoothstep(0.45, 0.70, vnoise(at * 0.0056 + 21.0)) * (1.0 - smoothstep(8.0, 20.0, deep));
			foam = max(foam, mix(0.05, 0.16, smoothstep(0.5, 2.5, deep)) * some * min(broad, 1.0) * exp(-pow(off / (broad + 0.6), 2.0)));
		}
	}

	// On soft shores broken lines of white water roll in and out; at a wall a thin one laps against the stone.
	float band = max(sh.r, sh.g * 0.6);      // (a beach's surf is wider than a wall's)
	if (sh.g > 0.002 && still < 0.5 && deep < 20.0) {
		float broken = vnoise(at * 0.10 + vec2(TIME * 0.05, 0.0));
		float rollers = 0.5 + 0.5 * sin(TIME * 0.9 - band * 30.0 + broken * 5.0);
		float surf = soft * max(0.6 * smoothstep(0.10, 0.40, band) * smoothstep(0.60, 1.1, 0.55 * broken + 0.6 * rollers), 0.45 * smoothstep(0.45, 0.58, sh.r));
		surf = max(surf, (1.0 - soft) * 0.17 * smoothstep(0.34, 0.50, sh.a) * (0.5 + broken) * (0.7 + 0.3 * sin(TIME * 0.8 - sh.r * 14.0)));
		foam = max(foam, surf * (1.0 - smoothstep(8.0, 20.0, deep)));
	}
	foam = lace(lie, foam, deep);
	blow *= 1.0 - 0.6 * calm;

	// the waves: steepness held by this pixel, scatter of the rest
	vec2 slope = vec2(0.0);
	float rest = (SEA_SLOPES - WAVES - RIPPLES) * blow;
	if (worked_out) {
		float much = 0.7071 * sqrt(mix(1.0, blow, 0.6)) * (1.0 - 0.75 * still);
		lay(waves, at, pixel, 256.0, WIND, much, slope, rest);
		lay(waves, at + 37.0, pixel, 187.0, ACROSS, much, slope, rest);
		if (pixel < 0.8) {
			lay(ripples, at, pixel, 24.0, WIND, 0.7071 * sqrt(blow), slope, rest);      // (twice, like the waves: one alone repeats in rows)
			lay(ripples, at + 5.0, pixel, 17.3, ACROSS, 0.7071 * sqrt(blow), slope, rest);
		} else {
			rest += RIPPLES * blow;
		}
	} else {
		rest += (WAVES + RIPPLES - 0.0252) * blow;
		few(at, pixel, sqrt(blow) * (1.0 - 0.75 * still), slope, rest);
	}
	slope += swell;
	// Of waves that stand up one sees the near sides, not the far ones: on this flat sheet both would show.
	vec2 level = -ray.xz * inversesqrt(max(dot(ray.xz, ray.xz), 1e-6));      // toward the eye
	float down = -ray.y * inversesqrt(max(dot(ray.xz, ray.xz), 1e-6));
	float seen = down - dot(slope, level);
	float held = 0.5 * max(SEA_SLOPES * blow - rest, 0.0);
	slope -= level * (0.5 * (seen + sqrt(seen * seen + 4.4 * held)) - seen);

	vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
	float c = clamp(-dot(ray, n), 0.0, 1.0);
	vec3 r = sea_sky(ray + 2.0 * c * n, rest);
	vec3 facing = normalize(r - ray);

	// What it gives back itself: more where the mud of the rivers drifts in it, and over a beach where one sees the sand.
	vec3 body = SEA_BODY * (0.74 + 0.30 * vnoise(at * 0.0023 + 5.0) + 0.22 * vnoise(at.yx * 0.0008 + 9.0));
	body = mix(body, vec3(0.070, 0.074, 0.050), 0.75 * soft * smoothstep(0.03, 0.55, sh.g));
	body = mix(body, vec3(0.055, 0.085, 0.070), 0.6 * green);      // air under the surface
	if (park_pond) body = vec3(0.012, 0.015, 0.008);

	// Winter. Ponds and the stream freeze from the edges in, in irregular sheets; the harbour grows only shelf ice, over the
	// flats along soft shores, never against a wall where the tide keeps it broken.
	float frozen = 0.0;
	vec3 ice_tone = vec3(0.0);
	float lying = 0.0;
	if (ice > 0.001 && max(still, soft) > 0.0) {
		float blot = vnoise(at * 0.08) * 0.6 + vnoise(at * 0.5) * 0.3 + vnoise(at * 2.1) * 0.1;
		float pond = still * smoothstep(1.05 - ice, 1.15 - ice, blot + 0.25);
		float shelf = (1.0 - still) * soft * smoothstep(0.6, 1.0, ice) * smoothstep(0.6, 0.9, band * 1.6 + blot * 0.5 - (1.0 - ice) * 0.6);
		frozen = max(pond, shelf);
		float crack = smoothstep(0.012, 0.0, abs(vnoise(at * 0.17) + 0.16 * vnoise(at * 0.7) - 0.58)) * 0.4 * (1.0 - smoothstep(0.1, 0.6, pixel));
		ice_tone = mix(vec3(0.16, 0.20, 0.21), vec3(0.38, 0.43, 0.44), blot) + crack * 0.3;      // dark clear ice, paler where frosted
		lying = ice_snow * smoothstep(0.35, 0.6, blot + ice_snow * 0.3) * (park_pond ? 0.75 : 1.0);
		ice_tone = mix(ice_tone, vec3(0.80, 0.82, 0.85), lying);
	}

	open_water = (1.0 - foam) * (1.0 - frozen);
	float lit = 0.50;
	if (foam > 0.3 && deep < 1.5) lit += 0.28 * (1.0 - smoothstep(0.5, 1.5, deep)) * (vnoise(lie * 1.9 + 3.0) - 0.5);      // (churned, not flat)
	ALBEDO = mix(mix(body * (1.0 - sea_mirror(c, rest)), vec3(0.98, 1.02, 1.0) * lit, foam), ice_tone, frozen);
	facing = normalize(mix(facing, vec3(0.0, 1.0, 0.0), frozen));
	NORMAL = normalize((VIEW_MATRIX * vec4(facing, 0.0)).xyz);
	ROUGHNESS = mix(mix(clamp(0.92 * sqrt(rest), 0.03, 0.4), 0.7, foam), mix(0.3, 0.9, lying), frozen);
	SPECULAR = 0.3536;      // (a fiftieth, straight down)
	METALLIC = 0.0;
	IRRADIANCE = city_shade(VERTEX, (VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz, INV_VIEW_MATRIX);
	RADIANCE = vec4(vec3(0.0), foam * (1.0 - frozen));
	steep = slope;
	scatter = rest + 1e-4;

	// The sky goes on with the water where the camera's reach ends, 9 km off: the same light there, to the letter.
	float far = smoothstep(4000.0, 8300.0, dist) * (1.0 - still);
	if (far > 0.0) {
		ALBEDO *= 1.0 - far;
		open_water *= 1.0 - far;
		RADIANCE = vec4(vec3(0.0), far);
		EMISSION = sea_from(ray) * far;
	}
}

// The sun: on the water as on any flat thing, for what goes in and comes back; and in each slope that leans the right way, as a flash.
void light() {
	vec3 up = (VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
	DIFFUSE_LIGHT += max(dot(up, LIGHT), 0.0) * ATTENUATION * LIGHT_COLOR / PI;
	if (SPECULAR_AMOUNT > 0.0) {
		vec3 v = -(INV_VIEW_MATRIX * vec4(VIEW, 0.0)).xyz;
		vec3 sun = (INV_VIEW_MATRIX * vec4(LIGHT, 0.0)).xyz;
		SPECULAR_LIGHT += LIGHT_COLOR / PI * ATTENUATION * open_water * min(sun_on_sea(v, sun, steep, scatter), 4.0);
	}
}
