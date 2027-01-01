// The dark under a driven car (drive.gd), as life_under.gdshader has it under the traffic's.
shader_type spatial;
render_mode unshaded, blend_mix, depth_draw_never, cull_disabled, shadows_disabled, fog_disabled;

uniform vec2 under_m = vec2(1.8, 4.6);    // the model's width and length
varying vec2 at_m;

void vertex() {
	at_m = VERTEX.xz * (under_m + 0.9);
	VERTEX = vec3(at_m.x, 0.03, at_m.y);
}

void fragment() {
	vec2 q = max(abs(at_m) - under_m * 0.5 + 0.35, 0.0);
	ALBEDO = vec3(0.012, 0.013, 0.016);
	ALPHA = 0.72 * (1.0 - smoothstep(0.0, 0.8, length(q)));
}
