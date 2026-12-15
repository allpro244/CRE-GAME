// The chain-link mesh's shadow (streets.gd: a shadow-only copy of the fence): the wire
// diamonds cut out, so the fence throws a dappled shadow like the real one.
shader_type spatial;
render_mode cull_disabled;

varying vec2 lq;

void vertex() {
	lq = VERTEX.xy;
}

void fragment() {
	vec2 q = lq / 0.06;
	float d = min(abs(fract(q.x + q.y) - 0.5), abs(fract(q.x - q.y) - 0.5));
	if (d > 0.07) discard;
	ALBEDO = vec3(0.5);
}
