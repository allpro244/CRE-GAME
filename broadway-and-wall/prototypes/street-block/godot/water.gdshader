// Harbour water (world.gd's sea and shallows; atmosphere.gd sets wind and colour).
// One flat quad: the waves are normals only, two scrolling noise layers in world
// space, so the sky, the sun's glitter and (tier 2) the city in SSR ride on them.
shader_type spatial;
render_mode cull_back;

uniform vec3 deep_col : source_color = vec3(0.04, 0.13, 0.15);   // deep blue-green, not navy-black
uniform vec3 shallow_col : source_color = vec3(0.10, 0.2, 0.22);
uniform float shallow = 0.0;      // 1 = the lighter shallows band
uniform float rough = 0.04;
uniform float chop = 0.55;        // wave strength (wind)
uniform float wave_m = 9.0;       // metres per large wave
// the shore (atmosphere.gd _shore_field): R near (~8 m), G far (~30 m), B soft shore, A tight (~4 m)
uniform sampler2D shore_near : hint_default_black, filter_linear, repeat_disable;
uniform sampler2D shore_far : hint_default_black, filter_linear, repeat_disable;
uniform sampler2D shore_soft : hint_default_black, filter_linear, repeat_disable;
uniform sampler2D shore_tight : hint_default_black, filter_linear, repeat_disable;
uniform vec4 shore_rect = vec4(-1000.0, -1000.0, 2000.0, 2000.0);   // payload metres x0, y0 (north), w, h
uniform vec3 foam_col : source_color = vec3(0.92, 0.94, 0.95);

varying vec3 wpos;

float hash12(vec2 p) {
	vec3 p3 = fract(vec3(p.xyx) * 0.1031);
	p3 += dot(p3, p3.yzx + 33.33);
	return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y);
}

float waves(vec2 p) {
	float t = TIME;
	// swell, chop and ripples: the small ones keep near water from reading as smooth blobs
	return vnoise(p + vec2(t * 0.18, t * 0.07)) * 0.45
		+ vnoise(p * 2.3 - vec2(t * 0.11, -t * 0.21)) * 0.28
		+ vnoise(p * 5.1 + vec2(-t * 0.3, t * 0.25)) * 0.15
		+ vnoise(p * 11.7 + vec2(t * 0.45, -t * 0.38)) * 0.08
		+ vnoise(p * 23.0 - vec2(t * 0.6, t * 0.52)) * 0.04;
}

void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec2 p = wpos.xz / wave_m;
	float e = 0.02;   // small enough for the finest ripples
	float h0 = waves(p);
	float hx = waves(p + vec2(e, 0.0));
	float hz = waves(p + vec2(0.0, e));
	// fade the waves with distance so far water reads as a calm mirror, not noise
	float dist = length(wpos - CAMERA_POSITION_WORLD);
	float k = chop * mix(1.0, 0.25, smoothstep(150.0, 1500.0, dist));
	vec3 n_world = normalize(vec3(-(hx - h0) / e * k, 1.0, -(hz - h0) / e * k));
	NORMAL = normalize((VIEW_MATRIX * vec4(n_world, 0.0)).xyz);
	// payload metres (x east, y north) from world (x east, z south)
	vec2 sp = (vec2(wpos.x, -wpos.z) - shore_rect.xy) / shore_rect.zw;
	vec4 sh = vec4(texture(shore_near, sp).r, texture(shore_far, sp).r, texture(shore_soft, sp).r, texture(shore_tight, sp).r);
	// lighter, greener water over the shelf near the shore
	vec3 base = mix(deep_col, shallow_col, max(shallow, smoothstep(0.02, 0.35, sh.g) * 0.8));
	float lap = 0.5 + 0.5 * sin(TIME * 0.8 - sh.r * 14.0);
	float broken = vnoise(wpos.xz * 0.35 + vec2(TIME * 0.15, 0.0)) * 0.6 + vnoise(wpos.xz * 1.3 - TIME * 0.2) * 0.4;
	// surf only on soft shores (beach, rock, marsh): a broken band lapping in and out
	float soft = smoothstep(0.005, 0.06, sh.b);   // beach strips are thin: any trace of one nearby counts
	float band = max(sh.r, sh.g * 0.6);                  // a beach's surf zone is wider than a wall's
	// broken lines of white water rolling in: the noise decides where, the band how far out
	float rollers = 0.5 + 0.5 * sin(TIME * 0.9 - band * 30.0 + broken * 3.0);
	float surf = smoothstep(0.1, 0.4, band) * smoothstep(0.55, 0.85, broken * 0.7 + rollers * 0.45) * soft;
	surf = max(surf, smoothstep(0.42, 0.55, sh.r) * soft * 0.8);   // the wash right at the sand
	// at a sea wall or quay: a thin lapping line right at the stone, and the water darker
	// in its lee; no surf
	float hard = 1.0 - soft;
	float line = smoothstep(0.32, 0.48, sh.a) * (0.55 + 0.45 * lap) * hard;
	base *= 1.0 - 0.25 * smoothstep(0.1, 0.45, sh.a) * hard;
	float foam = max(surf, line * 0.7);
	foam *= 1.0 - smoothstep(600.0, 2000.0, dist);
	ALBEDO = mix(base, foam_col, foam * 0.85);
	ROUGHNESS = mix(rough + 0.08 * smoothstep(400.0, 2500.0, dist), 0.6, foam);
	METALLIC = 0.0;
	SPECULAR = 0.6;
}
