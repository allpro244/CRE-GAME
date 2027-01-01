// Weed tufts and tall grass in a vacant lot (street kit weeds_low / weeds_tall): blades two
// sided, each tuft its own green-yellow (instance colour), darker at the base, a little sway;
// green in spring, seeding yellow late in summer, straw through autumn and winter.
shader_type spatial;
#include "res://city_light.gdshaderinc"
render_mode cull_disabled;

global uniform float city_season;
global uniform vec4 photo_look;         // x: 1 the photographic look, 0 the look before (photo_look.gd)
varying float hgt;

void vertex() {
	hgt = VERTEX.y;
	vec3 w = (MODEL_MATRIX * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
	float sway = sin(TIME * 1.3 + w.x * 0.37 + w.z * 0.21) * 0.04 * hgt;
	VERTEX.x += sway;
	VERTEX.z += sway * 0.6;
}

void fragment() {
	vec3 c = COLOR.rgb;
	float sz = city_season;
	c = mix(c, c * vec3(1.25, 1.1, 0.6), smoothstep(0.2, 0.45, sz) * 0.6);
	c = mix(c, photo_look.x > 0.5 ? vec3(0.255, 0.208, 0.130) : vec3(0.5, 0.43, 0.27), smoothstep(0.45, 0.8, sz));      // (dead grass gives back a quarter of the light)
	c *= 0.55 + 0.45 * smoothstep(0.0, 0.35, hgt);
	ALBEDO = c;
	ROUGHNESS = 0.9;
	BACKLIGHT = vec3(0.1, 0.13, 0.04);
	IRRADIANCE = city_shade(VERTEX, NORMAL, INV_VIEW_MATRIX);
}
