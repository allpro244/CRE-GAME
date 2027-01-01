// Leaves and flowers one can walk up to (street kit: medianbed, planters, tree tubs). COLOR.rgb is the leaf's own green, COLOR.a what it is:
// 1 box, green all year; 0.75 a bedding plant's leaf, gone in winter; 0.5 a petal, whose colour is this stretch of street's; 0.25 its eye.
shader_type spatial;
#include "res://city_light.gdshaderinc"
render_mode cull_disabled;

global uniform vec4 photo_look;       // x: the plants as photographs have them
global uniform float city_season;    // 0 spring .. 0.25 summer .. 0.6 autumn .. 1 bare (atmosphere.gd)
varying float low;

const vec3 PETAL[8] = vec3[](vec3(0.62, 0.02, 0.025), vec3(0.8, 0.42, 0.02), vec3(0.78, 0.76, 0.7), vec3(0.24, 0.05, 0.42),
	vec3(0.72, 0.13, 0.27), vec3(0.8, 0.16, 0.015), vec3(0.09, 0.12, 0.5), vec3(0.75, 0.62, 0.08));

float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void vertex() {
	vec3 at = MODEL_MATRIX[3].xyz;
	low = VERTEX.y;
	if (COLOR.a < 0.6) {
		// two colours a planting: the side of the hedge it is on, over a stretch of 60 m
		vec2 bed = floor(at.xz / 60.0);
		float side = step(0.0, VERTEX.z);
		int pick = int(h1(bed + side * 7.3) * 7.999);
		if (COLOR.a > 0.4) COLOR.rgb = PETAL[pick] * (0.82 + 0.36 * h1(floor(VERTEX.xz * 9.0) + at.xz));
		// (white petals round a gold eye; the rest a dark one)
		else if (pick != 2 && pick != 6) COLOR.rgb *= vec3(0.35, 0.22, 0.4);
	}
	if (COLOR.a < 0.9) {
		// (dying back, and then under the ground)
		float gone = smoothstep(0.72, 0.9, city_season);
		VERTEX.y = VERTEX.y * (1.0 - 0.97 * gone) - 0.12 * gone;
	}
	VERTEX.xz += vec2(sin(TIME * 1.7 + at.x * 0.4 + VERTEX.x * 3.0), cos(TIME * 1.4 + at.z * 0.3)) * 0.02 * max(0.0, low - 0.05);
}

void fragment() {
	vec3 c = COLOR.rgb;
	float leaf = step(0.6, COLOR.a);
	// deep between the leaves it is dark; autumn yellows them a little
	c *= mix(1.0, 0.5 + 0.5 * smoothstep(0.0, 0.14, low), leaf);
	c = mix(c, c * vec3(1.5, 1.05, 0.6), leaf * step(COLOR.a, 0.9) * smoothstep(0.5, 0.75, city_season));
	if (photo_look.x > 0.5) {
		// (no leaf is that green: box gives back 4 parts in a hundred of red light, 6 of green and 2 of blue, a petunia's leaf 7, 9 and 3)
		float of_it = 0.105 * (1.0 - exp(-dot(c, vec3(0.25, 0.62, 0.13)) / 0.085));
		c = mix(mix(vec3(dot(c, vec3(0.25, 0.62, 0.13))), c, 0.86) * 0.85, of_it * mix(vec3(0.86, 1.14, 0.44), vec3(1.25, 1.02, 0.42), step(COLOR.a, 0.9) * smoothstep(0.5, 0.75, city_season)), leaf);
	}
	ALBEDO = c;
	ROUGHNESS = 0.75;
	SPECULAR = 0.3;
	BACKLIGHT = photo_look.x > 0.5 ? vec3(0.45, 0.45, 0.20) : c * 0.45;
	IRRADIANCE = city_shade(VERTEX, NORMAL, INV_VIEW_MATRIX);
}
