// Chain-link fence mesh (street kit "chainlink", streets.gd vacant lots): galvanized wire in
// 6 cm diamonds in its own plane (local x along, y up). The wire's edge is anti-aliased by
// its screen footprint, and as the diamonds shrink below a few pixels the coverage eases to
// their mean (about a third): close up wire, far off a soft grey veil, never sparkle.
shader_type spatial;
render_mode blend_mix, cull_disabled, depth_draw_opaque;

varying vec2 lq;

void vertex() {
	lq = VERTEX.xy;
}

void fragment() {
	vec2 q = lq / 0.06;
	float d1 = abs(fract(q.x + q.y) - 0.5);
	float d2 = abs(fract(q.x - q.y) - 0.5);
	float d = min(d1, d2);
	float fw = max(fwidth(q.x), fwidth(q.y)) * 1.4;
	float wire = 1.0 - smoothstep(0.09 - fw, 0.09 + fw, d);
	float far = smoothstep(0.15, 0.45, fw);
	ALPHA = mix(wire, 0.33, far);
	ALBEDO = vec3(0.5, 0.52, 0.52);
	METALLIC = 0.6;
	ROUGHNESS = 0.45;
}
