// Rust run off a fire escape onto the brick below each landing (world.gd _wall_kit): one quad
// 2 cm in front of the wall, a lit stain blended over it. UV.x metres along the escape (0..W), UV.y metres
// down from the top landing; UV2.x the storey height (one landing every storey).
shader_type spatial;
render_mode blend_mix, cull_disabled, shadows_disabled, depth_draw_never;
#include "res://city_light.gdshaderinc"
global uniform float air_lost;         // what the air takes of a light a metre (atmosphere.gd), where a pass draws the haze before these
global uniform vec4 day_side;          // its last number: how far off that haze begins

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
	vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}

void fragment() {
	float fh = max(UV2.x, 2.5);
	float below = mod(UV.y, fh);                        // metres under the landing above
	// rust runs only from where the escape is fixed to the wall: the three bracket feet of each
	// landing (blender/build_kit.py: 0.3 m in from each end and the middle), and fades within 1.5 m
	float st = 0.0;
	for (int k = 0; k < 3; k++) {
		float ax = k == 0 ? 0.4 : (k == 1 ? 2.8 : 5.2);
		float w = 0.05 + 0.04 * vnoise(vec2(UV.y * 1.5, float(k) * 7.0));
		float run = exp(-below / (0.5 + 1.0 * vnoise(vec2(float(k), floor(UV.y / fh)))));
		st += smoothstep(w, 0.0, abs(UV.x - ax - 0.02 * sin(UV.y * 3.0))) * run * smoothstep(0.62, 0.8, below + 0.7);
	}
	vec3 rust = vec3(0.2, 0.09, 0.045);
	ALBEDO = rust * (0.8 + 0.3 * vnoise(UV * 20.0));
	ROUGHNESS = 0.9;
	ALPHA = clamp(st * 0.4, 0.0, 0.3) * exp(-air_lost * max(length(VERTEX) - day_side.w, 0.0));
	IRRADIANCE = city_shade(VERTEX, NORMAL, INV_VIEW_MATRIX);
}
