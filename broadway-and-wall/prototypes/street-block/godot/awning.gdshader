// Shop awnings (world.gd _awnings): canvas over a steel frame. UV.x = metres along the awning,
// UV.y = 0 at the wall to 1 at the foot of the valance (the slope ends at 0.78). COLOR.rgb the
// canvas (linear), COLOR.a the pattern: 0 plain, 1 striped, 2 striped with a scalloped valance.
// The underside is the same canvas with the sun coming through it, darker and warmer.
shader_type spatial;
#include "res://city_light.gdshaderinc"
render_mode cull_disabled;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void fragment() {
	int pat = int(round(COLOR.a * 255.0));
	vec3 c = COLOR.rgb;
	float x = UV.x;
	float v = UV.y;
	float span = fwidth(x);
	float resolved = 1.0 - smoothstep(0.05,0.22,span);
	if (pat >= 1) {
		float st = fract(x / 0.3);
		float seam = min(st, 1.0-st);
		float half_px = max(0.002, span/0.6);
		float stripe = 1.0-smoothstep(0.25-half_px,0.25+half_px,seam);
		c = mix(c, vec3(0.78,0.76,0.7), 0.85*mix(0.5,stripe,resolved));   // cream stripes
	}
	if (pat == 2 && v > 0.9) {
		float sc = abs(fract(x / 0.35) - 0.5) * 2.0;
		float hem = mix(0.967,1.0-0.1*sc*sc,resolved);
		if (v > hem) discard;
		if (v > hem-0.017) c *= 0.62;   // the scallops
	}
	// weave and weathering: a faint grain, dust collecting toward the wall, a fold line where it sags
	c *= 0.97 + 0.06 * (hash(floor(vec2(x * 60.0, v * 40.0)))-0.5) * (1.0-smoothstep(0.006,0.025,span));
	c *= 0.88 + 0.12 * smoothstep(0.0, 0.5, v);
	if (abs(v - 0.78) < 0.01) c *= 0.8;
	if (!FRONT_FACING) c *= vec3(0.6, 0.55, 0.5);
	ALBEDO = c;
	ROUGHNESS = 0.9;
	BACKLIGHT = c * 0.4;
	mat4 lit = city_lit(VERTEX, NORMAL, VIEW, INV_VIEW_MATRIX, ROUGHNESS, 0.0, 1.0);
	IRRADIANCE = lit[0];
	RADIANCE = lit[1];
}
