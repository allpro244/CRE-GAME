// Fallen leaves under a tree (streets.gd puts one card under each): a scatter of small
// leaves, thick near the trunk and thinning out, that shows from early autumn into winter
// (city_season, step 4's atmosphere) and is gone in spring and summer. Alpha-scissored.
shader_type spatial;
#include "res://city_light.gdshaderinc"
render_mode cull_disabled;

global uniform float city_season;
global uniform float city_snow;
varying vec3 tint;

void vertex() {
	tint = COLOR.rgb;
}

float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void fragment() {
	// under snow the leaves are buried
	float amount = smoothstep(0.45, 0.7, city_season) * (1.0 - smoothstep(0.92, 1.0, city_season) * 0.5) * (1.0 - smoothstep(0.08, 0.4, city_snow));
	if (amount < 0.01) discard;
	float rad = length(UV - 0.5) * 2.0;
	bool hit = false;
	vec3 col = vec3(0.0);
	// two offset layers of leaves, so the carpet by the trunk is close
	for (int layer = 0; layer < 2; layer++) {
		vec2 g = UV * 40.0 + float(layer) * vec2(0.5, 0.37);
		vec2 id = floor(g) + float(layer) * 101.0;
		vec2 f = fract(g) - 0.5;
		float r = h1(id);
		vec2 o = (vec2(h1(id + 3.1), h1(id + 7.3)) - 0.5) * 0.6;
		float a = r * 6.2832;
		vec2 d = mat2(vec2(cos(a), sin(a)), vec2(-sin(a), cos(a))) * (f - o);
		// a leaf: an ellipse with a lobed edge
		float e = length(d / vec2(0.5, 0.3 + 0.07 * sin(d.x * 18.0)));
		if (e > 0.95) continue;
		// drifts: thick by the trunk and where the wind piled them, thinning out
		float drift = 0.55 + 0.45 * h1(floor(g / 7.0) + 11.0);
		float dens = min(1.0, (1.0 - smoothstep(0.1, 1.0, rad)) * amount * drift * 1.5);
		if (h1(id * 1.7) > dens) continue;
		// dry leaf colours (linear): browns, ochre, a few still red, some dark and rotting
		float k = h1(id + 2.2);
		vec3 c = mix(vec3(0.17, 0.085, 0.028), vec3(0.24, 0.15, 0.04), k);
		c = mix(c, vec3(0.26, 0.06, 0.02), step(0.86, h1(id + 5.5)));
		c = mix(c, vec3(0.07, 0.04, 0.02), step(0.68, h1(id + 8.8)) * 0.8);
		c *= 0.8 + 0.3 * smoothstep(0.95, 0.3, e);
		col = c * (0.7 + 0.2 * r);
		hit = true;
		break;
	}
	if (!hit) discard;
	ALBEDO = col * tint;
	ROUGHNESS = 0.9;
	IRRADIANCE = city_shade(VERTEX, NORMAL, INV_VIEW_MATRIX);
}
