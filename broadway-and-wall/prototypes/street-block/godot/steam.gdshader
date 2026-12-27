// The steam over a street stack (streets.gd): two crossed cards, a plume that climbs, leans and thins out. Few of them, no light.
shader_type spatial;
render_mode blend_mix, cull_disabled, unshaded, shadows_disabled, depth_draw_never, fog_disabled;
uniform sampler2D noise : filter_linear_mipmap, repeat_enable;
varying float seed;
varying float eye;

void vertex() {
	vec3 at = MODEL_MATRIX[3].xyz;
	seed = fract(at.x * 0.137 + at.z * 0.071);
	float h = UV.y;                       // 0 at the mouth, 1 at the top
	VERTEX.x += h * h * (1.1 + 0.5 * sin(TIME * 0.5 + seed * 6.3)) * 1.3;
	eye = distance(CAMERA_POSITION_WORLD, at);
}

void fragment() {
	vec2 q = vec2(UV.x * 0.22 + seed, UV.y * 0.34 - TIME * 0.075);
	float n = texture(noise, q).r * 0.65 + texture(noise, q * 2.3 + 0.37).r * 0.35;
	float side = 1.0 - smoothstep(0.1, 0.5, abs(UV.x - 0.5));
	float a = side * smoothstep(0.0, 0.04, UV.y) * (1.0 - smoothstep(0.25, 1.0, UV.y)) * smoothstep(0.3, 0.62, n);
	ALBEDO = vec3(0.8, 0.82, 0.85) * (0.75 + 0.25 * n);
	ALPHA = a * 0.62 * (1.0 - smoothstep(140.0, 230.0, eye));
}
