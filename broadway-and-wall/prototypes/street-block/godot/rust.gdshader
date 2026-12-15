// Rust run off a fire escape onto the brick below each landing (world.gd _wall_kit): one quad
// 2 cm in front of the wall, a lit stain blended over it. UV.x metres along the escape (0..W), UV.y metres
// down from the top landing; UV2.x the storey height (one landing every storey).
shader_type spatial;
render_mode blend_mix, cull_disabled, shadows_disabled, depth_draw_never;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
	vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}

void fragment() {
	float fh = max(UV2.x, 2.5);
	float below = mod(UV.y, fh);                        // metres under the landing above
	// streaks hang from the platform's front bars and bracket feet, uneven in length
	float col = vnoise(vec2(UV.x * 5.0, floor(UV.y / fh) * 3.1));
	float len = 0.6 + 1.6 * col;
	float st = smoothstep(0.6, 0.85, vnoise(vec2(UV.x * 9.0, UV.y * 0.25))) * exp(-below / len);
	st += 0.3 * exp(-below / 0.2);                    // the stain right under the deck
	st *= smoothstep(0.0, 0.3, UV.x) * smoothstep(0.0, 0.3, (UV2.y - UV.x));
	vec3 rust = vec3(0.2, 0.09, 0.045);
	ALBEDO = rust * (0.8 + 0.3 * vnoise(UV * 20.0));
	ROUGHNESS = 0.9;
	ALPHA = clamp(st * 0.6, 0.0, 0.45);
}
