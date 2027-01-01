// Chain-link fence mesh (street kit "chainlink", streets.gd vacant lots): galvanized wire in
// 6 cm diamonds in its own plane (local x along, y up). The wire's edge is anti-aliased by
// its screen footprint, and as the diamonds shrink below a few pixels the coverage eases to
// their mean (about a third): close up wire, far off a soft grey veil, never sparkle.
shader_type spatial;
render_mode blend_mix, cull_disabled, depth_draw_opaque;
#include "res://city_light.gdshaderinc"
global uniform float air_lost;         // what the air takes of a light a metre (atmosphere.gd), where a pass draws the haze before these
global uniform vec4 day_side;          // its last number: how far off that haze begins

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
	float wire = 1.0 - smoothstep(0.05 - fw, 0.05 + fw, d);   // 3 mm wire in 6 cm diamonds: about a fifth covered
	float far = smoothstep(0.15, 0.45, fw);
	ALPHA = mix(wire, 0.22, far) * exp(-air_lost * max(length(VERTEX) - day_side.w, 0.0));
	ALBEDO = vec3(0.46, 0.47, 0.47);
	METALLIC = 0.6;
	ROUGHNESS = 0.45;
	IRRADIANCE = city_shade(VERTEX, NORMAL, INV_VIEW_MATRIX);
}
