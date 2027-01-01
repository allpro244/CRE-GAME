// Falling water (a fountain's jet and the sheets spilling from its bowls): thin white
// streaks running down, broken and moving, mostly see-through.
shader_type spatial;
#include "res://city_light.gdshaderinc"
global uniform float air_lost;         // what the air takes of a light a metre (atmosphere.gd), where a pass draws the haze before these
global uniform vec4 day_side;          // its last number: how far off that haze begins
render_mode blend_mix, depth_draw_never, cull_disabled, shadows_disabled;

varying vec3 wp;
varying vec3 centre;

void vertex() {
	wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	centre = (MODEL_MATRIX * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
}

float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(mix(h1(i), h1(i + vec2(1, 0)), u.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), u.x), u.y);
}

void fragment() {
	vec2 d = wp.xz - centre.xz;
	float ang = atan(d.y, d.x);
	float y = wp.y - centre.y;
	float streak = vn(vec2(ang * 18.0, y * 1.5 + TIME * 4.0)) * 0.7 + vn(vec2(ang * 45.0, y * 3.0 + TIME * 6.0)) * 0.3;
	ALBEDO = vec3(0.92, 0.95, 0.97);
	ROUGHNESS = 0.25;
	ALPHA = smoothstep(0.45, 0.85, streak) * 0.75 * exp(-air_lost * max(length(VERTEX) - day_side.w, 0.0));
	IRRADIANCE = city_shade(VERTEX, NORMAL, INV_VIEW_MATRIX);
}
