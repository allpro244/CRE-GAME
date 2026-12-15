// Carriageway wear (streets.gd _wear): a strip laid along a lane, darkened most down its
// middle and feathered to nothing at its edges (UV.y runs 0..1 across), broken up by noise
// so it reads as polish and oil, not paint.
shader_type spatial;
render_mode blend_mix, depth_draw_never, shadows_disabled;

uniform sampler2D noise : filter_linear_mipmap, repeat_enable;
uniform vec4 tone : source_color = vec4(0.05, 0.05, 0.05, 1.0);
uniform float amount = 0.25;
uniform float rough = 0.5;

varying vec3 wp;

void vertex() {
	wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	float across = 1.0 - abs(UV.y * 2.0 - 1.0);
	float n = texture(noise, wp.xz / 9.0).r;
	float n2 = texture(noise, wp.xz / 1.7 + 0.3).r;
	ALBEDO = tone.rgb;
	ROUGHNESS = rough;
	ALPHA = amount * smoothstep(0.0, 0.7, across) * (0.55 + 0.6 * n) * (0.8 + 0.4 * n2);
}
