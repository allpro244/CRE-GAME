// Chain-link fence mesh (street kit "chainlink", streets.gd vacant lots): galvanized wire in
// 6 cm diamonds, cut out of a flat sheet in its own plane (local x along, y up). Far off, where
// the diamonds would shimmer, a dithered 35% screen instead.
shader_type spatial;
render_mode cull_disabled;

varying vec2 lq;

void vertex() {
	lq = VERTEX.xy;
}

void fragment() {
	vec2 q = lq / 0.06;
	float d1 = abs(fract(q.x + q.y) - 0.5);
	float d2 = abs(fract(q.x - q.y) - 0.5);
	float wire = 1.0 - step(0.09, min(d1, d2));
	float px = length(fwidth(q));
	float far = smoothstep(0.35, 0.8, px);
	float dither = fract(sin(dot(floor(FRAGCOORD.xy), vec2(12.9898, 78.233))) * 43758.5453);
	float keep = mix(wire, step(dither, 0.35), far);
	if (keep < 0.5) discard;
	ALBEDO = vec3(0.5, 0.52, 0.52);
	METALLIC = 0.6;
	ROUGHNESS = 0.45;
}
