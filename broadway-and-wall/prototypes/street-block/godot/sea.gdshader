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
uniform float chop = 0.55;        // the wind: 0.55 a breeze of 6 m/s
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
const float WAVES = 0.0100;                 // the mean square slopes of the two pictures (sea_waves.gd SLOPES)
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

// threads of foam between clear water, `size` metres across
float lace(vec2 at, float size) { return 1.0 - smoothstep(0.0, 0.16, abs(vnoise(at / size) - 0.5)); }

// What boats leave. Behind each a band of churned water, white at the stern, then a pale green lace with two brighter edges, last
// a smooth track; and from its bow two arms of waves. They lie 19.5 degrees off its way whatever the speed, and the waves in
// them are two thirds of 2 pi x speed squared / g long and cross them slantwise (Kelvin 1887). `white` is foam, `green` the air
// under it, `calm` how far the small waves are gone.
void wakes(vec2 at, float deep, inout vec2 slope, inout float white, inout float green, inout float calm) {
	for (int i = 0; i < BOATS; i++) {
		vec4 b = boat_is[i];
		vec2 q = at - boat_at[i].xy;
		float r = length(q);
		float off = r - boat_at[i].z;      // beside its way, outward
		float side = abs(off);
		float v = abs(b.x);
		if (v < 0.5 || side > 380.0) continue;
		float way = sign(b.x);
		float x = mod((boat_at[i].w - atan(q.y, q.x)) * way, TAU) * r;     // behind its middle
		if (x > TAU * r - b.z - 4.0) x -= TAU * r;
		float bow = x + b.z;
		if (bow < 0.0 || bow > 1500.0) continue;
		// the arms
		float wave = 4.189 * v * v / 9.81;
		float broad = 0.5 * pow(bow * wave * wave, 0.3333) + 0.5;
		float u = side - 0.354 * bow;
		float arm = exp(-pow(u / (broad * (u > 0.0 ? 0.35 : 1.5)), 2.0)) * (1.0 - smoothstep(600.0, 1500.0, bow)) * (1.0 - smoothstep(0.22, 0.55, deep / wave));
		if (arm > 0.01) {
			vec2 out_ = q / max(r, 1.0);
			vec2 back = vec2(out_.y, -out_.x) * way;
			float k = TAU / wave;
			slope += (0.8165 * back + 0.5774 * sign(off) * out_) * (0.11 * pow(40.0 / (bow + 40.0), 0.3333) * arm * b.w * cos(k * (0.8165 * bow + 0.5774 * side)));
		}
		white += b.w * (1.0 - smoothstep(8.0, 45.0, bow)) * (1.0 - smoothstep(0.4, 1.6, abs(side - b.y * min(bow / b.y, 1.0) - 0.22 * bow))) * 0.8;
		// the track
		float aft = x - b.z;
		if (aft < -2.0) continue;
		float wide = b.y * (1.9 - 1.0 * exp(-aft / (8.0 * v))) + 0.006 * aft;
		float in_ = side / wide + (vnoise(at * 0.09) - 0.5) * 0.35 * smoothstep(0.0, 60.0, aft);
		if (in_ > 1.15) continue;
		float body = 1.0 - smoothstep(0.82, 1.1, in_);
		float age = max(aft, 0.0) / v;
		float fine = 1.0 - smoothstep(1.2, 5.0, deep);
		float threads = mix(0.32, max(lace(at, 7.0), 0.8 * lace(at.yx + 9.0, 2.7)), fine);
		float edge = smoothstep(0.55, 0.9, in_) * exp(-age / 55.0);
		white += b.w * body * max(exp(-age / 4.5) * (0.75 + 0.25 * threads), threads * (0.62 * exp(-age / 17.0) + 0.5 * edge));
		green = max(green, b.w * body * exp(-age / 24.0));
		calm = max(calm, body * exp(-age / 90.0));
	}
}

void fragment() {
	vec2 at = wpos.xz;
	vec2 dx = pixel_share*dFdx(at);
	vec2 dy = pixel_share*dFdy(at);
	// Metres of water to a pixel. For a flat look it is long and narrow: the waves are read nearly as fine as it is narrow, and
	// the steps of the antialiasing average them along it.
	float deep = max(length(dx), length(dy));
	float pixel = max(min(length(dx), length(dy)), 0.3 * deep);
	vec3 ray = normalize(wpos - CAMERA_POSITION_WORLD);
	float dist = length(wpos - CAMERA_POSITION_WORLD);

	// the shore: payload metres (x east, y north) from the world's (x east, z south)
	vec2 sp = (vec2(at.x, -at.y) - shore_rect.xy) / shore_rect.zw;
	float still = step(0.5, shallow);
	vec4 sh = vec4(0.0);
	sh.g = textureLod(shore_far, sp, 0.0).r;
	if (sh.g > 0.002) sh.rba = vec3(textureLod(shore_near, sp, 0.0).r, textureLod(shore_soft, sp, 0.0).r, textureLod(shore_tight, sp, 0.0).r);
	float soft = smoothstep(0.005, 0.06, sh.b);     // (beach strips are thin: any trace of one nearby counts)

	// The wind comes in gusts: patches of 50 to 300 m where it is half or twice as strong, and the small waves with it.
	float keep = 1.0 - smoothstep(40.0, 130.0, deep);
	float gust = 0.5;
	if (keep > 0.0) gust = mix(0.5, vnoise(at * 0.0052 - TIME * vec2(0.020, -0.008)) * 0.62 + vnoise(at.yx * 0.0161 + TIME * vec2(0.021, -0.046)) * 0.38, keep);
	float blow = chop / 0.55 * mix(0.45, 1.55, smoothstep(0.22, 0.78, gust)) * (1.0 - 0.45 * sh.g);
	blow = mix(blow, park_pond ? 0.07 : 0.16, still);

	vec2 swell = vec2(0.0);
	float foam = 0.0;
	float green = 0.0;
	float calm = 0.0;
	if (still < 0.5 && dist < 5000.0) wakes(at, deep, swell, foam, green, calm);
	foam = 0.55 * min(foam, 1.0);
	blow *= 1.0 - 0.6 * calm;

	// the waves: steepness held by this pixel, scatter of the rest
	vec2 slope = vec2(0.0);
	float rest = (SEA_SLOPES - WAVES - RIPPLES) * blow;
	if (worked_out) {
		float much = 0.7071 * sqrt(mix(1.0, blow, 0.6)) * (1.0 - 0.75 * still);
		lay(waves, at, pixel, 256.0, WIND, much, slope, rest);
		lay(waves, at + 37.0, pixel, 187.0, ACROSS, much, slope, rest);
		if (pixel < 0.8) lay(ripples, at, pixel, 24.0, WIND, sqrt(blow), slope, rest);
		else rest += RIPPLES * blow;
	} else {
		rest += (WAVES + RIPPLES) * blow;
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
	vec3 body = SEA_BODY * (0.85 + 0.3 * vnoise(at * 0.0023 + 5.0));
	body = mix(body, vec3(0.070, 0.074, 0.050), 0.75 * soft * smoothstep(0.03, 0.55, sh.g));
	body = mix(body, vec3(0.055, 0.085, 0.070), 0.6 * green);      // air under the surface
	if (park_pond) body = vec3(0.012, 0.015, 0.008);

	// White water. On soft shores broken lines of it roll in and out; at a wall a thin one laps against the stone.
	float band = max(sh.r, sh.g * 0.6);      // (a beach's surf is wider than a wall's)
	if (sh.g > 0.002 && still < 0.5 && deep < 12.0) {
		float broken = vnoise(at * 0.35 + vec2(TIME * 0.15, 0.0)) * 0.6 + vnoise(at * 1.3 - TIME * 0.2) * 0.4;
		float rollers = 0.5 + 0.5 * sin(TIME * 0.9 - band * 30.0 + broken * 3.0);
		float surf = smoothstep(0.12, 0.4, band) * smoothstep(0.62, 0.9, broken * 0.7 + rollers * 0.45);
		surf = 0.55 * soft * max(surf, smoothstep(0.42, 0.55, sh.r) * (0.5 + 0.4 * broken));      // the wash right at the sand
		float lap = 0.6 + 0.4 * sin(TIME * 0.8 - sh.r * 14.0);
		surf = max(surf, (1.0 - soft) * smoothstep(0.34, 0.48, sh.a) * lap * 0.35 * smoothstep(0.3, 0.75, broken));
		foam = max(foam, surf * (1.0 - smoothstep(3.0, 12.0, deep)));
	}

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
		float crack = smoothstep(0.02, 0.0, abs(vnoise(at * 0.9) - 0.5)) * 0.6 * (1.0 - smoothstep(0.1, 0.6, pixel));
		ice_tone = mix(vec3(0.16, 0.20, 0.21), vec3(0.38, 0.43, 0.44), blot) + crack * 0.3;      // dark clear ice, paler where frosted
		lying = ice_snow * smoothstep(0.35, 0.6, blot + ice_snow * 0.3) * (park_pond ? 0.75 : 1.0);
		ice_tone = mix(ice_tone, vec3(0.80, 0.82, 0.85), lying);
	}

	open_water = (1.0 - foam) * (1.0 - frozen);
	ALBEDO = mix(mix(body * (1.0 - sea_mirror(c, rest)), vec3(0.58, 0.60, 0.59), foam), ice_tone, frozen);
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
