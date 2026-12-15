// The wash line where the water meets the shore (streets.gd _shoreline): a band laid on
// the water outward from every coast, beach and seawall edge. UV.x is 0 at the shore and
// 1 at the band's outer edge. Foam breaks up by noise and drifts in and out with TIME;
// a darker wet sheen sits right against the land.
shader_type spatial;
render_mode blend_mix, depth_draw_never, cull_disabled, shadows_disabled;

uniform sampler2D foam_noise : filter_linear_mipmap, repeat_enable;

varying vec3 wp;

void vertex() {
	wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	float d = UV.x;
	float n = texture(foam_noise, wp.xz / 7.0 + vec2(TIME * 0.01, 0.0)).r;
	float n2 = texture(foam_noise, wp.xz / 2.1 - vec2(0.0, TIME * 0.02)).r;
	{
		// a solid wash right at the shore, breaking into lace further out; it breathes with TIME
		float edge = 0.3 + 0.12 * sin(TIME * 0.6 + n * 6.0);
		float wash = (1.0 - smoothstep(0.02, edge, d)) * (0.6 + 0.4 * n2);
		float lace = smoothstep(0.5, 0.62, n2 * 0.7 + n * 0.4) * (1.0 - smoothstep(0.25, 1.0, d)) * 0.6;
		ALBEDO = vec3(0.88, 0.92, 0.92);
		ROUGHNESS = 0.6;
		ALPHA = clamp(wash * 0.9 + lace, 0.0, 0.92);
	}
}
