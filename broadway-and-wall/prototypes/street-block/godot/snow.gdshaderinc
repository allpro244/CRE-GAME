// Snow lying on what faces up: roofs, ledges, sills, cornices, the tops of things.
// Step 4 (light) owns it; any spatial shader may use it. atmosphere.gd sets the global
// city_snow (0 none .. 1 deep), from the game's snowpack (cityVisualState.snowCover).
//
//   #include "res://snow.gdshaderinc"
//   ... last thing in fragment():
//   city_snow_apply(ALBEDO, ROUGHNESS, NORMAL, INV_VIEW_MATRIX, MODEL_MATRIX, VERTEX);
//
// NORMAL and VERTEX are the fragment's view-space ones; the snow is decided in world space
// (how much the surface faces up, plus a patchy noise so a light dusting lies in drifts).
// Do not also declare `global uniform float city_snow;` in a shader that includes this.
global uniform float city_snow;

float csn_hash(vec2 p) {
	vec3 p3 = fract(vec3(p.xyx) * 0.1031);
	p3 += dot(p3, p3.yzx + 33.33);
	return fract((p3.x + p3.y) * p3.z);
}

float csn_noise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(mix(csn_hash(i), csn_hash(i + vec2(1, 0)), u.x), mix(csn_hash(i + vec2(0, 1)), csn_hash(i + vec2(1, 1)), u.x), u.y);
}

// 0..1: how much snow lies here. n_world: unit world normal; w: world position.
float city_snow_amount(vec3 n_world, vec3 w) {
	if (city_snow <= 0.001) return 0.0;
	float up = smoothstep(0.55, 0.85, n_world.y);                  // flat and gently sloped tops
	float drift = csn_noise(w.xz * 0.35) * 0.6 + csn_noise(w.xz * 1.7) * 0.4;
	// a dusting lies in patches; deep snow covers everything that faces up
	float cover = smoothstep(1.0 - city_snow * 1.25, 1.15 - city_snow, drift);
	return up * cover;
}

void city_snow_apply(inout vec3 albedo, inout float roughness, vec3 n_view, mat4 inv_view, mat4 model, vec3 v_view) {
	vec3 n_world = normalize((inv_view * vec4(n_view, 0.0)).xyz);
	vec3 w = (inv_view * vec4(v_view, 1.0)).xyz;
	float s = city_snow_amount(n_world, w);
	albedo = mix(albedo, vec3(0.86, 0.88, 0.92), s);
	roughness = mix(roughness, 0.75, s);
}
