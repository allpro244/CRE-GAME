// Harbour water (world.gd's sea and shallows; atmosphere.gd sets wind and colour).
// One flat quad: the waves are normals only, two scrolling noise layers in world
// space, so the sky, the sun's glitter and (tier 2) the city in SSR ride on them.
shader_type spatial;
render_mode cull_back;

uniform vec3 deep_col : source_color = vec3(0.03, 0.08, 0.1);
uniform vec3 shallow_col : source_color = vec3(0.10, 0.2, 0.22);
uniform float shallow = 0.0;      // 1 = the lighter shallows band
uniform float rough = 0.04;
uniform float chop = 0.55;        // wave strength (wind)
uniform float wave_m = 9.0;       // metres per large wave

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
	return vnoise(p + vec2(t * 0.18, t * 0.07)) * 0.6
		+ vnoise(p * 2.3 - vec2(t * 0.11, -t * 0.21)) * 0.3
		+ vnoise(p * 5.1 + vec2(-t * 0.3, t * 0.25)) * 0.1;
}

void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec2 p = wpos.xz / wave_m;
	float e = 0.08;
	float h0 = waves(p);
	float hx = waves(p + vec2(e, 0.0));
	float hz = waves(p + vec2(0.0, e));
	// fade the waves with distance so far water reads as a calm mirror, not noise
	float dist = length(wpos - CAMERA_POSITION_WORLD);
	float k = chop * mix(1.0, 0.25, smoothstep(150.0, 1500.0, dist));
	vec3 n_world = normalize(vec3(-(hx - h0) / e * k, 1.0, -(hz - h0) / e * k));
	NORMAL = normalize((VIEW_MATRIX * vec4(n_world, 0.0)).xyz);
	ALBEDO = mix(deep_col, shallow_col, shallow);
	ROUGHNESS = rough + 0.08 * smoothstep(400.0, 2500.0, dist);
	METALLIC = 0.0;
	SPECULAR = 0.6;
}
