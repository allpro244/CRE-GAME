// Keep the stripes readable at map zoom, even on narrow lot edges.
shader_type spatial;
render_mode unshaded, cull_disabled, shadows_disabled, fog_disabled;

uniform vec4 paper : source_color;
uniform vec4 ink : source_color = vec4(0.0902, 0.1294, 0.1882, 1.0);

void fragment() {
	float across = (FRAGCOORD.x + FRAGCOORD.y) * 0.707107;
	float d = abs(mod(across, 8.0) - 4.0);
	ALBEDO = mix(ink.rgb, paper.rgb, smoothstep(1.0, 2.0, d));
}
