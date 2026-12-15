// Fallen leaves under a tree (streets.gd puts one card under each): a scatter of small
// leaves, thick near the trunk and thinning out, that shows from early autumn into winter
// (city_season, step 4's atmosphere) and is gone in spring and summer. Alpha-scissored.
shader_type spatial;
render_mode cull_disabled;

global uniform float city_season;
varying vec3 tint;

void vertex() {
	tint = COLOR.rgb;
}

float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void fragment() {
	float amount = smoothstep(0.45, 0.7, city_season) * (1.0 - smoothstep(0.92, 1.0, city_season) * 0.5);
	if (amount < 0.01) discard;
	vec2 g = UV * 26.0;
	vec2 id = floor(g);
	vec2 f = fract(g) - 0.5;
	float r = h1(id);
	vec2 o = (vec2(h1(id + 3.1), h1(id + 7.3)) - 0.5) * 0.6;
	float a = r * 6.2832;
	vec2 d = mat2(vec2(cos(a), sin(a)), vec2(-sin(a), cos(a))) * (f - o);
	float leaf = 1.0 - smoothstep(0.8, 1.0, length(d / vec2(0.42, 0.22)));
	float rad = length(UV - 0.5) * 2.0;
	float dens = (1.0 - smoothstep(0.2, 1.0, rad)) * amount;
	if (leaf < 0.5 || h1(id * 1.7) > dens) discard;
	vec3 c = mix(vec3(0.62, 0.38, 0.1), vec3(0.45, 0.18, 0.06), h1(id + 2.2));
	c = mix(c, vec3(0.68, 0.56, 0.18), step(0.7, h1(id + 5.5)));
	ALBEDO = c * tint * (0.8 + 0.3 * r);
	ROUGHNESS = 0.9;
}
